// A GM's command sent by the page itself.

import test from "node:test";
import assert from "node:assert/strict";

import { runSlashCommand } from "./gmWrites.ts";

function harness(reply: unknown = "Gave 1 x Tritanium.", refusal: Error | null = null) {
  const asked: unknown[][] = [];
  const act = async (...call: unknown[]) => { asked.push(call); if (refusal) throw refusal; return reply as never; };
  return { asked, act };
}

test("the slash service receives each complete operator command as one argument", async () => {
  for (const line of ["/create 222 5000", "/load me 222 5000", "/fit me 484", "/"]) {
    const { asked, act } = harness();
    assert.equal(await runSlashCommand(act, line), "Gave 1 x Tritanium.");
    // sm.RemoteSvc('slash').SlashCmd(line).
    assert.deepEqual(asked, [["slash", "SlashCmd", [line]]], line);
  }
});

test("the space round a command is taken off, and the command itself is not touched", async () => {
  const { asked, act } = harness();

  await runSlashCommand(act, "   /load   me 222   5000  ");

  assert.deepEqual(asked, [["slash", "SlashCmd", ["/load   me 222   5000"]]]);
});

test("the command returns text and treats other result types as silent success", async () => {
  assert.equal(await runSlashCommand(harness("Ready").act, "/tr me 60008494"), "Ready");
  for (const reply of [null, undefined, 42, true, ["Gave"], { message: "Gave" }]) {
    // (Answered here and not by the harness, whose answer of nothing is its usual one.)
    assert.equal(await runSlashCommand(async () => reply as never, "/heal 5001"), "", JSON.stringify(reply));
  }
});

test("reject empty input, bare words and obsolete dot commands locally", async () => {
  for (const [line, words] of [
    ["", /A command is required\./],
    ["   ", /A command is required\./],
    [".container1", /A GM command starts with \/\./],
    ["hello", /A GM command starts with \//],
    ["  help /me", /A GM command starts with \//],
  ] as const) {
    const { asked, act } = harness();
    await assert.rejects(runSlashCommand(act, line), words, JSON.stringify(line));
    assert.deepEqual(asked, [], JSON.stringify(line));
  }
});

test("a call the server refuses is the caller's, as it came", async () => {
  await assert.rejects(runSlashCommand(harness(null, new Error("Commands: ['/help']")).act, "/"), /Commands: \['\/help'\]/);
});
