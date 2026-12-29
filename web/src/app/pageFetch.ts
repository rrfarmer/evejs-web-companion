// Which way the page's requests go: over HTTP, or on the tab's socket.
//
// The plan's Phase 6a (docs/game-port-transport-plan.md) moves the page's
// requests from one HTTP request each to frames on one socket
// (app/socketFetch.ts). This is where that is chosen, in one place, for the
// three sites that ask: `requestJson` (app/api.ts), `callMethod`
// (bridge/callMethod.ts) and the fleet's fenced fetch (app/flow.ts).
//
// ⚠ THE SOCKET IS WHAT IT IS UNLESS SAID, AND HTTP IS THE WAY BACK. A pilot's
// requests and its pushed notices go on its socket. The routes still stand over
// HTTP, and so does the event stream: they carry what the socket cannot (a
// request with no token, a session's first two), everything while a socket is
// not to be had, and all of it where this browser is told so. To tell it: set
// `companion-transport:v1` to "http" in this browser's local storage and
// reload; remove the key to go back to the socket.
//
// (Until 2026-10-10 it was the other way about: HTTP unless the key said
// "socket". The brief's whole run then passed on the socket, making of the
// server the calls it makes over HTTP; docs/game-port-loop-log.md.)
//
// ⚠ NOT IN NODE. The hosted bots run this same code in the BFF's process
// (src/botHost.js) with a fetch of their own, and there is no page there: with
// no `location` or no `WebSocket`, the answer is the world's fetch, whatever
// the setting says.

import { createSocketFetch, type SocketFetch, type SocketLike } from "./socketFetch.ts";

export const TRANSPORT_SETTING_KEY = "companion-transport:v1";

export type PageTransport = "socket" | "http";

/** What the setting says: the socket, unless it says "http". Storage that cannot be read (a private window) says nothing. */
export function transportSetting(storage: Pick<Storage, "getItem"> | null = pageStorage()): PageTransport {
  try {
    return storage?.getItem(TRANSPORT_SETTING_KEY) === "http" ? "http" : "socket";
  } catch {
    return "socket";
  }
}

function pageStorage(): Pick<Storage, "getItem"> | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** The socket's address, from the page's own: the same host, `wss` where the page is `https`. */
export function socketAddress(at: Pick<Location, "protocol" | "host">): string {
  return `${at.protocol === "https:" ? "wss" : "ws"}://${at.host}/api/socket`;
}

let carried: SocketFetch | null = null;

/** The socket's fetch, once made: for the page to say how much went which way. Null while requests go over HTTP. */
export function socketTransport(): SocketFetch | null {
  return carried;
}

/**
 * The fetch the page's requests are made with.
 *
 * Asked at each request, not once: the setting is read as it stands, so a page
 * that is told to go back does so at its next request, and the socket's fetch
 * is made only when one is first wanted.
 */
export function pageFetch(): typeof fetch {
  return pageSocket()?.fetch ?? globalThis.fetch;
}

/**
 * The page's socket, where the page is set to it: for a request (`pageFetch`) and for a session's pushed notices
 * (`subscribeBridgeEvents` in app/api.ts). Null where requests go over HTTP and pushes come by the event stream.
 */
export function pageSocket(): SocketFetch | null {
  if (typeof location === "undefined" || typeof WebSocket === "undefined" || transportSetting() !== "socket") {
    return null;
  }
  carried ??= createSocketFetch({
    fetch: (input, init) => globalThis.fetch(input, init),
    openSocket: () => socketOver(new WebSocket(socketAddress(location))),
  });
  return carried;
}

/**
 * Whether this request, asked now, goes on a socket that is open, and so needs none of the browser's connections.
 * False wherever requests go over HTTP: with the setting off, and where no page has made the socket's fetch (Node).
 */
export function pageCarries(input: unknown, init: RequestInit | undefined): boolean {
  if (carried === null || transportSetting() !== "socket") {
    return false;
  }
  return carried.wouldCarry(input, init);
}

/** The browser's socket as the little of one the socket's fetch asks for. */
export function socketOver(socket: WebSocket): SocketLike {
  const like: SocketLike = {
    send: (data) => socket.send(data),
    close: (code, reason) => socket.close(code, reason),
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
  };
  socket.onopen = (event) => like.onopen?.(event);
  socket.onmessage = (event) => like.onmessage?.({ data: event.data });
  socket.onclose = (event) => like.onclose?.({ code: event.code });
  socket.onerror = (event) => like.onerror?.(event);
  return like;
}
