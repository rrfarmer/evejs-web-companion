"use strict";

// portraitManager.CapturePortrait sends a KeyVal with two camera vectors and a nested pose.
// The read service flattens the vectors and exposes server-only fields in the same packed row.
const POSE = ["portraitPoseNumber", "headTilt", "orientChar", "browLeftCurl", "browLeftTighten", "browLeftUpDown",
  "browRightCurl", "browRightTighten", "browRightUpDown", "eyeClose", "eyesLookVertical", "eyesLookHorizontal",
  "squintLeft", "squintRight", "jawSideways", "jawUp", "puckerLips", "frownLeft", "frownRight", "smileLeft", "smileRight"];

function portraitValue(row, frame) {
  const point = prefix => ["X", "Y", "Z"].map(axis => row[prefix + axis]);
  const pose = POSE.filter(key => Number.isFinite(row[key])).map(key => [key[0].toUpperCase() + key.slice(1), row[key]]);
  const gaze = point("headLookTarget");
  if (gaze.every(Number.isFinite)) pose.push(["HeadLookTarget", gaze]);
  return { type: "object", name: "utillib.KeyVal", args: { type: "dict", entries: Object.entries({
    cameraPosition: frame?.position ?? point("camera"),
    cameraFieldOfView: row.cameraFieldOfView,
    cameraPoi: frame?.target ?? point("cameraPoi"),
    backgroundID: row.backgroundID, lightID: row.lightID ?? null, lightColorID: row.lightColorID ?? null,
    lightIntensity: row.lightIntensity ?? null, poseData: { type: "dict", entries: pose },
  }) } };
}

// ccSvc.UpdateExistingCharacterLimited clears only the outgoing sculpt list.
// The server keeps the stored sculpt rows and an unspent resculpt entitlement.
function outgoingDoll(appearance, full) {
  if (appearance == null) return null;
  if (appearance.type !== "object" || appearance.args?.type !== "dict" || !Array.isArray(appearance.args.entries)) {
    throw new Error("This pilot’s appearance cannot be edited in this format.");
  }
  const entries = full ? appearance.args.entries :
    [...appearance.args.entries.filter(([key]) => key !== "sculpts"), ["sculpts", { type: "list", items: [] }]];
  return { type: "object", name: "utillib.KeyVal", args: { type: "dict", entries } };
}

async function updatePortrait(call, { characterID, appearance, portrait, frame, full, gender, dollExists }) {
  const args = [characterID, outgoingDoll(appearance, full), portraitValue(portrait, frame), dollExists];
  if (full) {
    await saveFullAppearance(call, args, gender);
  } else {
    await call("paperDollServer", "UpdateExistingCharacterLimited", args);
  }
}

async function saveFullAppearance(call, args, gender) {
  if (!args[1] || ![0, 1].includes(gender)) throw new Error("The pilot’s saved model could not be confirmed.");
  await call("charUnboundMgr", "UpdateCharacterGender", [args[0], gender]);
  await call("paperDollServer", "UpdateExistingCharacterFull", args, { flush: true });
}

module.exports = { portraitValue, updatePortrait, saveFullAppearance };
