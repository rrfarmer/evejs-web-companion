// R42 — the web session token, held PER TAB.
//
// The BFF used to hand the signed login token out as an httpOnly cookie and
// nothing else. Cookies belong to the browser profile, not to the tab, so a
// second tab logging in as another account overwrote the first tab's session
// and every open tab collapsed onto the last account to sign in. The operator
// wants ten tabs running ten accounts, so the token now lives in
// `sessionStorage` — which is per-tab by specification, and survives a reload
// of that tab — and is sent as `Authorization: Bearer <token>`.
//
// SECURITY TRADE, DELIBERATE AND LOCAL TO THIS POC: a token this module can
// read is a token an XSS bug can steal. `httpOnly` existed to stop exactly
// that, and moving off it gives that protection up. Acceptable HERE because
// the BFF is a companion to a local dev emulator. The token never carries the
// account's password (the BFF holds that in memory, src/heldCredentials.js),
// but a stolen token still drives its session. DO NOT COPY THIS into anything
// a network can reach; see the matching note above `setSessionCookie` in
// src/server.js.
//
// There is no per-call token override here on purpose. In a browser each tab is
// its own JavaScript realm with its own copy of this module, so "the module's
// token" IS "this tab's token" — modelling several tokens inside one realm
// would model something that cannot happen.

const STORAGE_KEY = "evejs_web_poc_session";

/** The slice of `Storage` this module needs; tests supply their own. */
export interface SessionTokenStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function detectStorage(): SessionTokenStorage | null {
  try {
    const candidate = (globalThis as { sessionStorage?: SessionTokenStorage | null })
      .sessionStorage;
    if (
      candidate &&
      typeof candidate.getItem === "function" &&
      typeof candidate.setItem === "function" &&
      typeof candidate.removeItem === "function"
    ) {
      return candidate;
    }
  } catch {
    // Some privacy modes throw on even touching sessionStorage. Fall back to
    // the in-memory copy below: the tab still works, it just forgets on reload.
  }
  return null;
}

let storage: SessionTokenStorage | null = detectStorage();
let allowCookie = true;
/** Standalone pages borrow bearers in memory. Drop any token left by the first page implementation. */
export function usePluginPageAuth(): void {
  allowCookie = false;
  clearSessionToken();
  setSessionTokenStorage(null);
}
export function allowSessionCookie(): boolean { return allowCookie; }

let cachedToken: string | null = null;

/**
 * Point this module at a different store (tests, and any host with no
 * sessionStorage). Passing null forces the in-memory fallback.
 */
export function setSessionTokenStorage(next: SessionTokenStorage | null): void {
  storage = next;
  cachedToken = null;
}

/** Remember this tab's session token. Passing null/"" forgets it. */
export function setSessionToken(token: string | null): void {
  cachedToken = typeof token === "string" && token.length > 0 ? token : null;
  if (!storage) {
    return;
  }
  try {
    if (cachedToken === null) {
      storage.removeItem(STORAGE_KEY);
    } else {
      storage.setItem(STORAGE_KEY, cachedToken);
    }
  } catch {
    // A full or unavailable store costs persistence across a reload, not the
    // session: cachedToken still carries it for the life of this page.
  }
}

// The token of each account this TAB signed in with a typed password, so a later sign-in of the same account with no
// password (a refresh's restore, the hangar's launch and roster refresh) can show the BFF that session and be let
// back in without typing it again (src/server.js loginOnGamePort). sessionStorage, like the tab's own token: gone
// with the tab, never the password itself.
const ACCOUNT_TOKENS_KEY = "evejs_web_poc_account_tokens";
let accountTokens: Record<string, string> = {};

function readAccountTokens(): Record<string, string> {
  if (storage) {
    try {
      const raw = storage.getItem(ACCOUNT_TOKENS_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
        return { ...(parsed as Record<string, string>) };
      }
    } catch {
      // Fall through to the in-memory copy.
    }
  }
  return { ...accountTokens };
}

function writeAccountTokens(next: Record<string, string>): void {
  accountTokens = next;
  if (!storage) {
    return;
  }
  try {
    storage.setItem(ACCOUNT_TOKENS_KEY, JSON.stringify(next));
  } catch {
    // Costs persistence across a reload, not the page's own copy.
  }
}

/** Remember the token a typed-password sign-in of `username` got. */
export function rememberAccountToken(username: string, token: string): void {
  if (token.length === 0) {
    return;
  }
  writeAccountTokens({ ...readAccountTokens(), [username.trim()]: token });
}

/** The token this tab last signed `username` in with a typed password, or null. */
export function recallAccountToken(username: string): string | null {
  const token = readAccountTokens()[username.trim()];
  return typeof token === "string" && token.length > 0 ? token : null;
}

/** Forget the token remembered for `username` (the exact name: the game server tells "Farmer" from "farmer"). */
export function forgetAccountTokenOf(username: string): void {
  const current = readAccountTokens();
  const key = username.trim();
  if (key in current) {
    const { [key]: _gone, ...kept } = current;
    void _gone;
    writeAccountTokens(kept);
  }
}

/** Forget a signed-out token wherever an account's entry holds it. */
export function forgetAccountToken(token: string | null | undefined): void {
  if (typeof token !== "string" || token.length === 0) {
    return;
  }
  const current = readAccountTokens();
  const kept = Object.fromEntries(Object.entries(current).filter(([, value]) => value !== token));
  if (Object.keys(kept).length !== Object.keys(current).length) {
    writeAccountTokens(kept);
  }
}

/** This tab's session token, or null when it is signed out. */
export function getSessionToken(): string | null {
  if (storage) {
    try {
      const stored = storage.getItem(STORAGE_KEY);
      if (typeof stored === "string" && stored.length > 0) {
        return stored;
      }
    } catch {
      // Fall through to the in-memory copy.
    }
  }
  return cachedToken;
}

/** Sign this tab out locally. The BFF clears its cookie separately. */
export function clearSessionToken(): void {
  setSessionToken(null);
}

/**
 * The Authorization header for an EXPLICIT token — Bearer when it is a non-empty
 * string, nothing at all when it is null/empty/undefined. An absent header lets
 * the legacy cookie carry the request during migration, where an empty one would
 * not. R107 multibox threads a per-session token through here so several flows
 * can share one tab without colliding on the per-tab global below.
 */
export function tokenAuthHeaders(
  token: string | null | undefined,
): Readonly<Record<string, string>> {
  return typeof token === "string" && token.length > 0
    ? { authorization: `Bearer ${token}` }
    : {};
}

/**
 * Put an EXPLICIT token in a URL's query string, or return the URL unchanged
 * when there is none. ONLY for the SSE stream, whose `EventSource` cannot set
 * headers — see `requireStreamAuth` in src/server.js for why a credential in a
 * URL is tolerable there and refused everywhere else.
 */
export function withTokenQuery(url: string, token: string | null | undefined): string {
  if (typeof token !== "string" || token.length === 0) {
    return url;
  }
  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}access_token=${encodeURIComponent(token)}`;
}

/**
 * The Authorization header for THIS TAB's global token, or nothing when signed
 * out. The single-session (pre-R107) carrier; per-session flows use
 * `tokenAuthHeaders` with their own token instead.
 */
export function sessionAuthHeaders(): Readonly<Record<string, string>> {
  return tokenAuthHeaders(getSessionToken());
}

/** As `withTokenQuery`, but for THIS TAB's global token (single-session path). */
export function withSessionTokenQuery(url: string): string {
  return withTokenQuery(url, getSessionToken());
}
