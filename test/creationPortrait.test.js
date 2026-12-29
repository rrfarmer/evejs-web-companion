"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { creationPortrait, portraitLightSettings, publishCreationPortrait, validPortraitFrame } = require("../src/clientData/creationPortrait");
const { characterArguments } = require("../src/gamePort/characterOrigins");
const { updatePortrait } = require("../src/gamePort/portraitUpdate");
const { finishAppearance } = require("../src/characterCreation");
const { encodeClient } = require("../src/gamePort/clientMarshal");
const { marshalDecodeExact } = require("../src/gameProtocol/marshal");
const { wireToBridgeJson } = require("../src/gamePort/bridgeJson");
const { portraitModifierID } = require("../src/clientData/portraitHair");
const { portraitColorID } = require("../src/clientData/portraitSkinTones");

const origin = { name: "Example", raceID: 1, bloodlineID: 1, genderID: 1, schoolID: 11 };
const choices = (...ids) => ids.map(id => ({ id }));
const catalog = {
  options: {
    model: "male", bloodlineID: 1, lights: choices(10743), lightColors: choices(10748), backgrounds: choices(1, 2),
    complexions: choices(200), hair: choices(300), brows: choices(400), eyes: [{ id: 500, palettes: choices(600) }],
    hairColors: { primary: choices(712), secondary: choices(735) },
    clothing: { topmiddle: choices(800), bottomouter: choices(801), feet: choices(802) },
  },
  positions: { skin: 131, hair: 5, eyes: 6, eyeColors: [7, 121], brows: 20, hairColor: 6,
    apparel: { topmiddle: { location: 26 }, bottomouter: { location: 25 }, feet: { location: 22 } } },
};
test("station lighting accepts only locally available scenes and cannot override camera, background or pose", () => {
  const edit = { lightID: 10743, lightColorID: 10748, lightIntensity: 0 };
  const select = changes => portraitLightSettings(catalog.options, { ...edit, ...changes });
  assert.deepEqual(select({ backgroundID: 2, cameraX: 4, poseData: { BrowLeftCurl: 1 } }), edit);
  assert.deepEqual(select({ lightIntensity: 1 }), { ...edit, lightIntensity: 1 });
  for (const lightIntensity of [1.2, -0.1, NaN, "0", null]) assert.equal(select({ lightIntensity }), null);
  assert.equal(select({ lightID: 10748 }), null);
  assert.equal(select({ lightColorID: 10743 }), null);
  assert.equal(portraitLightSettings(catalog.options, null), null);
});

// Minimal markers for the bridge's size and frame checks. No private photograph is kept.
const jpeg = Buffer.from("ffd8ffc0000b080200020001011100ffda0008010100003f00123456ffd9", "hex").toString("base64");
const shot = {
  model: "male", bloodlineID: 1, jpeg, frame: { position: [-0.22, 1.7, 1.1], target: [0, 1.65, 0] },
  lightID: 10743, lightColorID: 10748, backgroundID: 2, lightIntensity: 0.72, fieldOfView: 0.36,
  skin: 200, hair: 300, primary: 712, secondary: 735, hairDarkness: 0.3, brows: 400, eyes: 500, eyeColor: 600,
  topmiddle: 800, bottomouter: 801, feet: 802,
};

test("structured appearance and camera survive the ten-field game-port creation call", () => {
  const data = creationPortrait(catalog, shot);
  assert.ok(data);
  const args = characterArguments({ ...origin, ...data });
  assert.equal(args.length, 10);
  assert.deepEqual(args.slice(0, 5), ["Example", 1, 1, 1, 64]);
  assert.deepEqual(args.slice(7), [11, null, null]);
  const [, , , , , doll, portrait] = wireToBridgeJson(marshalDecodeExact(encodeClient(args)));
  assert.equal(doll.name, "utillib.KeyVal");
  assert.equal(portrait.name, "utillib.KeyVal");
  assert.deepEqual([131, 5, 20, 6, 26, 25, 22].map(slot => portraitModifierID(doll, slot)),
    [200, 300, 400, 500, 800, 801, 802]);
  assert.equal(portraitColorID(doll, [7]), 600);
  assert.equal(portraitColorID(doll, [6]), 712);
  const fields = Object.fromEntries(portrait.args.entries);
  assert.equal(fields.backgroundID, 2);
  assert.deepEqual(fields.cameraPosition, shot.frame.position);
  assert.deepEqual(fields.cameraPoi, shot.frame.target);
  assert.equal(fields.lightIntensity, 0.72);
  assert.equal(JSON.stringify(args).includes(shot.jpeg), false);
  const shaved = creationPortrait(catalog, { ...shot, hair: 0 });
  assert.equal(portraitModifierID(shaved.doll, 5), 0);
  assert.deepEqual(characterArguments(origin).slice(5, 7), [null, null]);
});

test("a stale origin, a forged item, bad camera settings and a damaged frame are refused", () => {
  for (const patch of [
    { model: "female" }, { bloodlineID: 2 }, { topmiddle: 9 }, { bottomouter: 0 }, { feet: 0 },
    { lightID: 10748 }, { lightColorID: 0 }, { backgroundID: 0 }, { hair: 1234 }, { eyeColor: 3 },
    { secondary: 0 }, { brows: 0 }, { hairDarkness: 1.2 }, { fieldOfView: 0.1 }, { lightIntensity: NaN },
    { frame: null }, { jpeg: "invalid" }, { jpeg: "A".repeat(60004) },
    { frame: { position: [1, 0, 0], target: [1, 0, 0] } }, { frame: { ...shot.frame, position: [NaN, 0, 0] } },
  ]) assert.equal(creationPortrait(catalog, { ...shot, ...patch }), null, Object.keys(patch).join(","));
  assert.equal(validPortraitFrame({ position: [0, 1], target: [1, 1, 1] }), false);
  assert.equal(validPortraitFrame({ position: [2, 1, 9], target: [1, 1, 1] }), false);
});

test("a limited save preserves the source doll and repacks the pose and camera without row metadata", async () => {
  const { doll } = creationPortrait(catalog, shot);
  const sculpts = Object.fromEntries(doll.args.entries).sculpts.items;
  sculpts.push([1, 2, 3]);
  const seen = [];
  await updatePortrait(async (...args) => { seen.push(args); }, { characterID: 42, appearance: doll,
    portrait: { cameraX: -0.22, cameraY: 1.7, cameraZ: 1.1, cameraPoiX: 0, cameraPoiY: 1.65, cameraPoiZ: 0,
      cameraFieldOfView: 0.36, backgroundID: 2, lightID: 10743, lightColorID: 10748, lightIntensity: 0,
      renderStatus: 1, paperdollState: 0, headLookTargetX: 0.1, headLookTargetY: 1.2, headLookTargetZ: 0.3,
      smileLeft: 0, jawUp: 0.12, portraitPoseNumber: 3 }, full: false, dollExists: true });
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].slice(0, 2), ["paperDollServer", "UpdateExistingCharacterLimited"]);
  const [id, sentDoll, info, exists] = wireToBridgeJson(marshalDecodeExact(encodeClient(seen[0][2])));
  assert.equal(id, 42);
  assert.equal(exists, true);
  assert.deepEqual(sculpts, [[1, 2, 3]]);
  assert.deepEqual(Object.fromEntries(sentDoll.args.entries).sculpts.items, []);
  assert.equal(portraitModifierID(sentDoll, 26), 800);
  assert.equal(info.name, "utillib.KeyVal");
  const { poseData, ...fields } = Object.fromEntries(info.args.entries);
  assert.deepEqual(fields, { cameraPosition: shot.frame.position, cameraPoi: shot.frame.target, cameraFieldOfView: 0.36,
    backgroundID: 2, lightID: 10743, lightColorID: 10748, lightIntensity: 0 });
  assert.deepEqual(Object.fromEntries(poseData.entries), { HeadLookTarget: [0.1, 1.2, 0.3], SmileLeft: 0, JawUp: 0.12, PortraitPoseNumber: 3 });
});

test("full saves stage the confirmed model before sending the appearance with flush", async () => {
  const { doll } = creationPortrait(catalog, shot);
  const seen = [];
  const call = async (...args) => { seen.push(args); };
  const edit = { characterID: 42, appearance: doll, portrait: { ...shot, cameraFieldOfView: shot.fieldOfView },
    frame: shot.frame, full: true, dollExists: false };
  await assert.rejects(updatePortrait(call, { ...edit, gender: null }), /model/);
  assert.deepEqual(seen, []);
  await updatePortrait(call, { ...edit, gender: 0 });
  assert.deepEqual(seen[0], ["charUnboundMgr", "UpdateCharacterGender", [42, 0]]);
  assert.deepEqual(seen[1].slice(0, 2), ["paperDollServer", "UpdateExistingCharacterFull"]);
  assert.deepEqual(seen[1][2][1], doll);
  assert.equal(seen[1][2][3], false);
  assert.deepEqual(seen[1][3], { flush: true });
});

function avatarCase(state, { station = false, after = 0, owner = "test", uploaded = true, pilot = 42, wrongGender = false } = {}) {
  const seen = [];
  const keyVal = fields => ({ type: "object", name: "util.KeyVal", args: { type: "dict", entries: Object.entries(fields) } });
  let committed = false;
  const request = {
    account: { username: "test" }, characterID: 42, shot, station,
    catalog: async data => {
      assert.deepEqual(data, { bloodlineID: 1, raceID: 1, genderID: 1 });
      return catalog;
    },
    call: async (service, method, args, kwargs) => {
      seen.push({ service, method, args, kwargs });
      if (method === "GetCharacterSelectionData") {
        return { result: [{ type: "list", items: [keyVal({ characterSlots: 3, userName: owner })] }, null,
          { type: "list", items: [keyVal({ characterID: pilot, characterName: "Pilot", bloodlineID: 1, raceID: 1,
            gender: committed && !wrongGender ? 1 : 0, paperdollState: committed ? after : state })] }, null] };
      }
      if (method === "UpdateExistingCharacterFull") committed = true;
      if (method === "Upload" && !uploaded) throw new Error("stream closed");
      return { result: method === "Upload" ? true : null };
    },
  };
  return { request, seen };
}

test("required appearance before entry and a paid model change use the same full save and verify the refreshed roster", async () => {
  for (const state of [1, 2, 4]) {
    const { request, seen } = avatarCase(state, { station: state === 1 });
    assert.deepEqual(await finishAppearance(request), { characterID: 42, portraitPublished: true });
    assert.deepEqual(seen.map(row => row.method), ["GetCharacterSelectionData", "UpdateCharacterGender",
      "UpdateExistingCharacterFull", "GetCharacterSelectionData", "Upload"]);
    assert.deepEqual(seen[1].args, [42, 1]);
    assert.equal(seen[2].args[3], state !== 2);
    assert.equal(seen[2].kwargs.flush, true);
  }
  const { request, seen } = avatarCase(2, { uploaded: false });
  assert.deepEqual(await finishAppearance(request), { characterID: 42, portraitPublished: false });
  assert.equal(seen.filter(call => call.method === "UpdateExistingCharacterFull").length, 1);
});

test("avatar edits recheck the account, pilot, customization mode and bloodline, and never upload through stale data", async () => {
  for (const attempt of [avatarCase(0), avatarCase(1), avatarCase(2, { station: true }), avatarCase(3),
    avatarCase(4, { owner: "another" }), avatarCase(2, { pilot: 43 })]) {
    await assert.rejects(finishAppearance(attempt.request));
    assert.equal(attempt.seen.length, 1);
  }
  for (const change of [{ bloodlineID: 8 }, { model: "other" }, { feet: -1 }]) {
    const { request, seen } = avatarCase(2);
    await assert.rejects(finishAppearance({ ...request, shot: { ...shot, ...change } }));
    assert.equal(seen.length, 1);
  }
  for (const mismatch of [{ after: 4 }, { wrongGender: true }]) {
    const { request, seen } = avatarCase(4, mismatch);
    await assert.rejects(finishAppearance(request), { code: "APPEARANCE_UNCONFIRMED" });
    assert.equal(seen.some(call => call.method === "Upload"), false);
  }
});

test("upload a raw JPEG after a confirmed new ID, never a recovered or unconfirmed pilot", async () => {
  const { bytes } = creationPortrait(catalog, shot);
  const seen = [];
  const call = async (...args) => { seen.push(args); return { result: true }; };
  for (const result of [null, 0, "2", -2]) assert.equal(await publishCreationPortrait({ result }, bytes, call), false);
  assert.equal(await publishCreationPortrait({ result: 42, recovered: true }, bytes, call), false);
  assert.equal(await publishCreationPortrait({ result: 42, recovered: false }, bytes, call), true);
  assert.deepEqual(seen, [["photoUploadSvc", "Upload", [42, Buffer.from(jpeg, "base64").toJSON()]]]);
  const failed = await publishCreationPortrait({ result: 42 }, bytes, async () => { throw new Error("disconnected"); });
  assert.equal(failed, false);
  assert.equal(await publishCreationPortrait({ result: 42 }, bytes, async () => ({ result: null })), false);
});
