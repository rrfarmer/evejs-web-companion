import assert from "node:assert/strict";
import test from "node:test";
import { decodeCombatLog, decodeCombatReport } from "./combatLog.ts";
import type { JsonValue } from "./wire.ts";

const contents = '<attackers><a c="140000006" w="561" d="174"/></attackers>' +
  '<items><i t="3812" f="5" s="0" d="0" x="2"></i></items>';

function killRow(killBlob: JsonValue): JsonValue {
  return {
    type: "packedrow",
    fields: { killID: 2, victimShipTypeID: 603, finalCharacterID: 140000001, finalWeaponTypeID: 561, killBlob },
  };
}

test("the combat log and linked report preserve the Unicode attacker and cargo list", () => {
  const row = killRow({ type: "wstring", value: contents });
  const [report] = decodeCombatLog({ list: [row] });
  assert.equal(report?.killBlob, contents);
  assert.equal(report?.finalWeaponTypeID, 561);
  assert.deepEqual(decodeCombatReport(row), report);
});

test("combat reports keep plain text but never turn arbitrary objects into markup", () => {
  assert.equal(decodeCombatReport(killRow(contents))?.killBlob, contents);
  const malformed: JsonValue[] = [null, { type: "token", value: contents }, { type: "wstring", value: 3 }, { value: contents }];
  for (const invalid of malformed) {
    assert.equal(decodeCombatReport(killRow(invalid))?.killBlob, "");
  }
});
