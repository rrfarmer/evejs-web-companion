// EveSharper checks Operator permissions on the game port. The legacy menus use the
// session's role bits to decide which actions to display. A selected command is one
// line sent to slash.SlashCmd. It can return a message or raise a native user error.

import type { Ask } from "./ask.ts";

/** carbon/common/script/sys/serviceConst.py ROLE_QA for scanner QA controls. */
export const ROLE_QA = 4503599627370496n;
/** carbon/common/script/sys/serviceConst.py ROLE_GML (33) and ROLE_WORLDMOD (63): the roles a GM's buttons go by. */
export const ROLE_GML = 18014398509481984n;
export const ROLE_WORLDMOD = 4096n;

// serviceConst.ROLEMASK_ELEVATEDPLAYER is a mask of *alternative* roles.
// Keep the 64-bit session value intact, including the high operator bits.
const ELEVATED_PLAYER_ROLES = 0x959c3fff7effffdfn;
export function hasElevatedPlayerRole(role: string | bigint | null | undefined): boolean {
  const bits = typeof role === "bigint" ? role : role && /^\d+$/.test(role) ? BigInt(role) : 0n;
  return bits > 0n && (bits & ELEVATED_PLAYER_ROLES) !== 0n;
}

/** session.role & role == role: whether the session has that role (its roles a 64-bit mask, as its digits). */
export function sessionHasRole(sessionRole: string | null | undefined, role: bigint): boolean {
  return typeof sessionRole === "string" && /^\d+$/.test(sessionRole) && (BigInt(sessionRole) & role) === role;
}

export function hasGmMenu(role: string | null | undefined): boolean {
  return sessionHasRole(role, ROLE_GML) || sessionHasRole(role, ROLE_WORLDMOD);
}

/** Sends one line to the world as a GM's command and answers the world's reply ("" where it said nothing). */
export async function runSlashCommand(act: Ask, command: string): Promise<string> {
  const line = command.trim();
  if (line === "") {
    throw new Error("A command is required.");
  }
  if (!line.startsWith("/")) {
    throw new Error("A GM command starts with /.");
  }
  const reply = await act("slash", "SlashCmd", [line]);
  return typeof reply === "string" ? reply : "";
}
