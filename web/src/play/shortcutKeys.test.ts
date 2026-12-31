import test from "node:test";
import assert from "node:assert/strict";
import { CLIENT_SHORTCUTS } from "./clientShortcuts.ts";
import { commandForKey, commandWithShortcut, parseShortcut, remapShortcut, restoreDefaultShortcuts, scannerControlCommand, shortcutFromKey } from "./shortcutKeys.ts";

const plain = { ctrlKey: false, altKey: false, shiftKey: false, metaKey: false };

test("the compass checkbox admits display shortcuts without letting keys through a text field", () => {
  const compass = { matches: (selector: string) => selector === ".legacy-sensor-options input[type=checkbox]" };
  const slider = { matches: (selector: string) => selector.includes(".ps-slider input[type=range]") };
  for (const cmd of ["CmdHideUI", "CmdToggleMap", "CmdToggleTacticalOverlay"]) {
    assert.ok(scannerControlCommand(cmd, compass));
    assert.equal(scannerControlCommand(cmd, { matches: () => false }), false);
    assert.equal(scannerControlCommand(cmd, slider), false);
  }
  for (const cmd of [null, "CmdRefreshProbeScan", "CmdActivateHighPowerSlot1", "CmdApproachItem"]) {
    assert.equal(scannerControlCommand(cmd, compass), false);
  }
  assert.ok(scannerControlCommand("CmdRefreshProbeScan", slider));
});

test("side button defaults and saved bindings resolve to the same window history commands", () => {
  for (const [button, command] of [[4, "CmdBack"], [5, "CmdForward"]] as const) {
    const event = { ...plain, code: "Mouse" + button };
    const name = shortcutFromKey(event);
    assert.equal(name, "MOUSE" + button);
    assert.equal(commandForKey(event), command);
    assert.equal(commandWithShortcut(name!), command);
    assert.equal(commandWithShortcut("Mouse " + button), command);
    assert.equal(commandForKey({ ...event, ctrlKey: true }), null);
  }
  try {
    remapShortcut("CmdBack", "");
    remapShortcut("OpenSeason", "MOUSE4");
    assert.equal(commandWithShortcut("Mouse 4"), "OpenSeason");
    assert.equal(commandWithShortcut("Ctrl"), "CmdLockTargetItem");
  } finally {
    restoreDefaultShortcuts();
  }
  assert.equal(commandForKey({ ...plain, code: "Mouse4" }), "CmdBack");
});

test("the flight command table resolves all stock chords in its own context", () => {
  for (const { cmd, keys, category } of CLIENT_SHORTCUTS) {
    if (!keys || category === "charactercreator" || /^(Ctrl|Shift|Alt|Ctrl-Shift)$/.test(keys)) continue;
    const parsed = parseShortcut(keys);
    assert.ok(parsed, cmd);
    assert.equal(commandForKey({ code: parsed.code, ctrlKey: parsed.ctrl, altKey: parsed.alt, shiftKey: parsed.shift, metaKey: false }), cmd);
  }
});
