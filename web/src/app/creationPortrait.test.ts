import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyAlbum, keepSnapshot, lightsFor, portraitLighting, portraitSlotForKey, sameSettings, savedLights, settingsOf, turnPortrait,
  type CreationShot, type PortraitLight } from "./creationPortrait.ts";
import { shortcutOf } from "../play/shortcutKeys.ts";

const shot: CreationShot = {
  model: "female", bloodlineID: 5, jpeg: "example", frame: { position: [-0.22, 1.7, 1.1], target: [0, 1.65, 0] },
  lightID: 10743, lightColorID: 10748, backgroundID: 2, lightIntensity: 0.72, fieldOfView: 0.36,
  skin: 200, hair: 300, primary: 712, secondary: 735, hairDarkness: 0.3, brows: 400, eyes: 500, eyeColor: 600,
  topmiddle: 800, bottomouter: 801, feet: 802, yaw: 12, pitch: 8, offset: -0.1,
};

test("each of four pictures restores its own settings and retaking one leaves the others intact", () => {
  const saved = keepSnapshot(emptyAlbum(), 3, shot);
  assert.deepEqual(saved.shots, [null, null, null, shot]);
  const second = keepSnapshot(saved, 1, { ...shot, yaw: 33, jpeg: "new" });
  assert.equal(second.active, 1);
  assert.equal(keepSnapshot(second, -1, shot), second);
  assert.equal(keepSnapshot(second, 4, shot), second);
  const edits = settingsOf(second.shots[1]!);
  assert.equal("jpeg" in edits, false);
  assert.equal("frame" in edits, false);
  assert.equal(sameSettings(edits, shot), false);
  assert.equal(sameSettings(edits, second.shots[1]!), true);
  edits.yaw = 12;
  assert.equal(sameSettings(edits, shot), true);
  assert.equal(second.shots[1]?.yaw, 33);
  const replaced = keepSnapshot(second, 3, { ...shot, lightIntensity: 1 });
  assert.equal(replaced.shots[1], second.shots[1]);
  assert.equal(replaced.shots[3]?.lightIntensity, 1);
  assert.equal(saved.shots[3]?.lightIntensity, 0.72);
});

test("the four portrait commands use only current creator bindings including pilot remaps", () => {
  for (const i of [1, 2, 3, 4]) assert.equal(portraitSlotForKey("F" + i, shortcutOf), i - 1);
  const binding = (cmd: string) => cmd === "CmdPickPortrait2" ? "Ctrl-2" : "";
  assert.equal(portraitSlotForKey("F3", binding), -1);
  assert.equal(portraitSlotForKey("Ctrl-2", binding), 2);
  assert.equal(portraitSlotForKey(null, binding), -1);
  assert.equal(portraitSlotForKey("", binding), -1);
});

test("moving a saved camera preserves distance, target and field of view, including off-center shots", () => {
  const frame = { ...shot.frame, fieldOfView: 0.34 };
  assert.equal(turnPortrait(frame, 0, 0, 0), frame);
  const moved = turnPortrait(frame, 30, -15, 0.02);
  assert.equal(moved.fieldOfView, 0.34);
  assert.deepEqual(moved.target, [0, 1.67, 0]);
  const restored = turnPortrait(moved, -30, 15, -0.02);
  restored.position.forEach((v, i) => assert.ok(Math.abs(v - frame.position[i]!) < 1e-12));
  assert.deepEqual(restored.target, frame.target);
});

test("the color scene changes matching lamps in place, applying the native intensity limits", () => {
  const lamp: PortraitLight = { name: "BackRight", position: [0, 2, 1], direction: [1, 2, 0], color: [1, 1, 1],
    radius: 3, inner: 24, outer: 36 };
  const lights = [lamp, { ...lamp, name: "FrontMain" }];
  const result = portraitLighting(lights, { FrontMain: [1, 0.5, 0.2], FrontAmbient: [0, 0, 1] }, 1);
  assert.deepEqual(result[0]?.color, [1.25, 1.25, 1.25]);
  assert.deepEqual(result[1]?.color, [1.25, 0.625, 0.25]);
  assert.deepEqual(result[1]?.direction, lamp.direction);
  assert.deepEqual(portraitLighting(lights, {}, 0.5), lights);
  assert.deepEqual(portraitLighting(lights, {}, 0)[0]?.color, [0.75, 0.75, 0.75]);
  const scenes = { lights: [{ id: 10743, name: "Head", lights }],
    lightColors: [{ id: 10748, name: "Cold", colors: {} }] };
  const settings = { lightID: 10743, lightColorID: 10748, lightIntensity: 0 };
  const read = (name: string) => settings[name as keyof typeof settings];
  assert.deepEqual(savedLights(scenes, read), settings);
  assert.deepEqual(lightsFor(scenes, settings)?.[1]?.color, [0.75, 0.75, 0.75]);
  assert.equal(savedLights(scenes, () => null), null);
  assert.equal(savedLights({ ...scenes, lightColors: [] }, read), null);
  assert.equal(savedLights(scenes, name => name === "lightIntensity" ? NaN : read(name)), null);
});
