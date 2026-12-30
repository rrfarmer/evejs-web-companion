import test from "node:test";
import assert from "node:assert/strict";
import { bracketIcon, bracketLabelsLeft } from "./brackets.ts";

test("compact bracket names avoid the Overview, chat and the viewport edges", () => {
  const icons = { left: 660, right: 686, top: 243, bottom: 382 };
  const host = { left: 0, right: 1440, top: 0, bottom: 900 };
  const overview = { left: 858, right: 1424, top: 190, bottom: 692 };
  const chat = { left: 64, right: 540, top: 300, bottom: 780 };
  assert.equal(bracketLabelsLeft(icons, 202, host, []), false);
  assert.equal(bracketLabelsLeft(icons, 202, host, [overview]), true);
  assert.equal(bracketLabelsLeft(icons, 172, host, [overview]), false);
  assert.equal(bracketLabelsLeft(icons, 202, host, [{ ...overview, top: icons.bottom }]), false);
  assert.equal(bracketLabelsLeft(icons, 202, host, [chat, overview]), false);
  assert.equal(bracketLabelsLeft(icons, 202, { ...host, right: 730 }, []), true);
});

test("the hacking security state overrides the default bracket texture", () => {
  const collection = { typeID: 85231, groupID: 306, categoryID: 2 };
  const directory = "/client-res/ui/texture/shared/brackets";
  assert.equal(bracketIcon(collection), null);
  assert.equal(bracketIcon({ ...collection, hackingSecurityState: 0 }), `${directory}/scattercontainerunopened.png`);
  assert.equal(bracketIcon({ ...collection, hackingSecurityState: 1 }), `${directory}/scattercontainerbeinghacked.png`);
  for (const hackingSecurityState of [2, 3]) {
    assert.equal(bracketIcon({ ...collection, hackingSecurityState }), `${directory}/scattercontainerempty.png`);
  }
});
