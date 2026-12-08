// The Industry Manager's window, rendered cold: no pilot signed in, nothing read.
//
// Core's first-mount sweep (web/src/ui/panelFirstMount.test.ts) rendered it
// while it was a core window; this keeps that check now it is the plugin's.
// (`onMount` does not run under the server generator, so nothing is asked.)

import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

register("../../../web/src/ui/svelteSsrHook.ts", import.meta.url);

const { render } = await import("svelte/server");
const IndustryManager = (await import("../ui/IndustryManager.svelte")).default;

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(path.join(TEST_DIR, "../ui/IndustryManager.svelte"), "utf8");

test("the window renders with nobody signed in", () => {
  const body = render(IndustryManager as never, { props: { sessions: [] } } as never).body;
  assert.match(body, /aria-label="Plans and blueprints"/);
});

test("the window selects no pilot", () => {
  // A plan spans every signed-in pilot; it reads each on its own session.
  assert.doesNotMatch(SOURCE, /selectCharacter|\/api\/bridge\/select|flow\.select/);
});
