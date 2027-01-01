// The client's audio as files a browser plays: a soundbank's embedded sounds (its DIDX index over its DATA chunk) and
// streamed .wem files, Wwise Vorbis rebuilt as Ogg Vorbis (lib/wwiseVorbis.mjs) with the codebook library read out of
// the client's own Wwise engine (tq/bin64/_audio2.dll); Wwise PTADPCM (0x8311: the turrets') decoded to 16-bit PCM
// with the engine's step table (lib/ptadpcm.mjs). Written to _local/client-assets/<build>/audio/<bank>/<id>.ogg / .wav.
//
//   node tools/client-extract/audio.mjs --client "<EVE install>" --bank interface [--bank common ...] [--limit N]

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openResFiles, clientBuild, findClient } from "./lib/resfiles.mjs";
import { wemToOgg, codebookLibrary, findCodebookLibrary } from "./lib/wwiseVorbis.mjs";
import { findPtadpcmTable, decodePtadpcm, wav } from "./lib/ptadpcm.mjs";
import { readBlack } from "./lib/black.mjs";
import { sdeGraphic } from "./lib/missile.mjs";
import { clientTable } from "./lib/clientTable.mjs";
import { conversationVoices } from "../../src/clientData/guidedConversation.js";

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const all = (name) => args.flatMap((a, i) => (a === name ? [args[i + 1]] : []));
const clients = opt("--client") ? [opt("--client")] : findClient();
if (clients.length !== 1) { console.error(`pass --client: ${clients.length} installs found`); process.exit(1); }
const client = clients[0];
const build = clientBuild(client);
const res = openResFiles(client);
const limit = Number(opt("--limit") ?? Infinity);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "_local", "client-assets", build, "audio");

const dll = fs.readFileSync(path.join(client, "tq", "bin64", "_audio2.dll"));
const offsets = findCodebookLibrary(dll);
const library = codebookLibrary(dll, offsets);
console.log(`codebook library: ${library.length} codebooks`);
const ptadpcm = findPtadpcmTable(dll).table;

/** A .wem as a file the browser plays: Vorbis rebuilt as Ogg, PTADPCM decoded to a WAV, an extensible WAV kept. */
function convert(wem) {
  const format = wem.length > 22 && String.fromCharCode(...wem.subarray(0, 4)) === "RIFF" ? wem[20] | (wem[21] << 8) : -1;
  if (format === 0x8311) return { ext: "wav", bytes: wav(decodePtadpcm(wem, ptadpcm)) };
  if (format === 0xfffe) return { ext: "wav", bytes: wem };
  return { ext: "ogg", bytes: wemToOgg(wem, library).ogg };
}
const existing = (dir, id) => ["ogg", "wav"].find((ext) => fs.existsSync(path.join(dir, `${id}.${ext}`))) ?? null;

/** A soundbank's sections and its embedded sounds (DIDX: id, offset, size over DATA). */
export function readBank(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks = {};
  for (let p = 0; p + 8 <= bytes.length;) {
    const tag = String.fromCharCode(...bytes.subarray(p, p + 4));
    const size = dv.getUint32(p + 4, true);
    chunks[tag] = { offset: p + 8, size };
    p += 8 + size;
  }
  const sounds = [];
  if (chunks.DIDX && chunks.DATA) {
    for (let i = 0; i < chunks.DIDX.size / 12; i++) {
      const o = chunks.DIDX.offset + i * 12;
      const id = dv.getUint32(o, true), off = dv.getUint32(o + 4, true), size = dv.getUint32(o + 8, true);
      sounds.push({ id, bytes: bytes.subarray(chunks.DATA.offset + off, chunks.DATA.offset + off + size) });
    }
  }
  return { chunks, sounds };
}

let written = 0, failed = 0, prefetched = 0, controls = 0;
const localStream = id => ["media", "essential_media"].map(dir => `res:/audio/${dir}/${id}.wem`).find(file => res.has(file));
const failures = new Map();
const fail = (e) => { failed++; const m = e instanceof Error ? e.message : String(e); failures.set(m, (failures.get(m) ?? 0) + 1); };
// --bank all: every soundbank under essential_media
const bankNames = all("--bank").includes("all")
  ? res.list("res:/audio/essential_media/", /\.bnk$/).map((r) => r.split("/").pop().replace(/\.bnk$/, ""))
  : all("--bank");
for (const bank of bankNames) {
  const bnk = res.read(`res:/audio/essential_media/${bank}.bnk`);
  const { sounds } = readBank(bnk);
  if (!sounds.length) continue;
  const dir = path.join(root, bank);
  fs.mkdirSync(dir, { recursive: true });
  for (const s of sounds.slice(0, limit)) {
    if (existing(dir, s.id)) continue;
    // Banks also contain MIDI and plugin records, and prefixes of streams.
    // Only skip an incomplete RIFF when the full local source exists.
    const tag = s.bytes.toString("ascii", 0, 4);
    if (tag === "MIDI" || tag === "PLUG") { controls++; continue; }
    if (tag === "RIFF" && s.bytes.length >= 8 && s.bytes.readUInt32LE(4) + 8 > s.bytes.length) {
      const stream = localStream(s.id);
      if (stream && res.entry(stream).size >= s.bytes.readUInt32LE(4) + 8) { prefetched++; continue; }
    }
    try { const c = convert(s.bytes); fs.writeFileSync(path.join(dir, `${s.id}.${c.ext}`), c.bytes); written++; } catch (e) { fail(e); }
  }
  console.log(`${bank}: ${sounds.length} embedded sounds`);
}
console.log(`embedded: written ${written}, prefetched ${prefetched}, control records ${controls}, failed ${failed}`, Object.fromEntries(failures));

// The events (HIRC across every bank, bank version 150): an Event (type 4: its id the FNV-1 hash of its lowercase
// name; a u8 count of action ids) whose Play action (type 3, action type 0x0403: its target id) plays a Sound (type 2:
// AkBankSourceData - plugin id, stream type at +8: 0 in the bank's data, 1 prefetched, 2 streamed; source id at +9) or
// a random / sequence container (type 5: its CAkPlayList last - a u16 count and (child id, weight) pairs - read from the
// object's end and checked against the hierarchy). events.json maps the event's hash to the sounds it may play,
// "<bank>/<source id>" or "streamed/<source id>" (the source's own res:/audio/media or essential_media <id>.wem).
const objects = new Map();
// init.bnk's STMG game parameters: each RTPC id, its default, its ramp, and the built-in parameter it is bound to
// (eBindToBuiltInParam: 1 is Distance - the emitter's from the listener)
const stmg = (() => { const b = res.read("res:/audio/essential_media/init.bnk"); const c = readBank(b).chunks.STMG; return c ? b.subarray(c.offset, c.offset + c.size) : new Uint8Array(); })();
function boundToDistance(rtpc) {
  for (let p = 0; p + 21 <= stmg.length; p++) {
    if ((stmg[p] | (stmg[p + 1] << 8) | (stmg[p + 2] << 16) | (stmg[p + 3] << 24)) >>> 0 === rtpc) return stmg[p + 20] === 1;
  }
  return false;
}
function* bankObjects(bytes, hirc) {
  if (!hirc) return;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let q = hirc.offset + 4;
  const count = dv.getUint32(hirc.offset, true);
  for (let i = 0; i < count; i++) {
    const type = bytes[q], size = dv.getUint32(q + 1, true), id = dv.getUint32(q + 5, true);
    yield [id, { type, body: bytes.subarray(q + 5, q + 5 + size) }];
    q += 5 + size;
  }
}
for (const res0 of res.list("res:/audio/essential_media/", /\.bnk$/)) {
  const bytes = res.read(res0);
  for (const [id, object] of bankObjects(bytes, readBank(bytes).chunks.HIRC)) objects.set(id, object);
}
const sourceBank = new Map();
for (const bank of fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory())) {
  for (const f of fs.readdirSync(path.join(root, bank.name))) if (/\.(ogg|wav)$/.test(f)) sourceBank.set(Number(f.slice(0, -4)), `${bank.name}/${f}`);
}
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const u16 = (b, o) => b[o] | (b[o + 1] << 8);

// Flight announcements and installed dialogue refer to embedded English
// media through Play actions. Include only referenced voice objects.
const voiceBank = "res:/audio/english(us)/voice.bnk";
const flightVoices = [
  "WarpDriveActive", "CantCloakTargeted", "CantCloakTargeting", "DeniedTargetingCloaked",
  "DockingAccepted", "DockingRequestDenied", "CantDockAfterAggression", "CantDockWhileCloaked",
  "CantJumpAfterAggression", "CantJumpWhileCloaked",
  "AutoPilotEnabled", "AutoPilotDisabled", "AutoPilotDisabledNoPathSet", "AutoPilotDisabledUnreachable",
  "AutoPilotWaypointReached", "AutoPilotJumping", "AutoPilotApproaching", "AutoPilotApproachingStation",
  "AutoPilotWarpingTo", "AutoPilotWarpingToStation",
  "NoCharges", "NotEnoughPower", "NotEnoughPowerOutput",
];
const soundIDs = builtData("soundIDs");
const dialogueVoices = conversationVoices(builtData("conversations"), soundIDs);
if (res.has(voiceBank)) {
  const targets = new Set();
  const eventNames = [...flightVoices.map(name => `msg_${name}_play`), ...dialogueVoices];
  for (const name of eventNames) {
    const event = objects.get(fnv1(name));
    if (event?.type !== 4) continue;
    for (let i = 0; i < event.body[4]; i++) {
      const action = objects.get(u32(event.body, 5 + 4 * i));
      if (action?.type === 3 && u16(action.body, 4) === 0x0403) targets.add(u32(action.body, 6));
    }
  }
  const bank = res.read(voiceBank);
  const { chunks, sounds } = readBank(bank);
  const directory = path.join(root, "voice-en");
  for (const [id, object] of bankObjects(bank, chunks.HIRC)) {
    if (!targets.has(id) || object.type !== 2 || object.body[8] !== 0) continue;
    const source = u32(object.body, 9);
    const embedded = sounds.find((sound) => sound.id === source);
    if (!embedded) continue;
    try {
      let ext = existing(directory, source);
      if (!ext) {
        const decoded = convert(embedded.bytes);
        ext = decoded.ext;
        fs.mkdirSync(directory, { recursive: true });
        fs.writeFileSync(path.join(directory, `${source}.${ext}`), decoded.bytes);
      }
      sourceBank.set(source, `voice-en/${source}.${ext}`);
      objects.set(id, object);
    } catch (error) { fail(error); }
  }
}
/** A random / sequence container's playlist: the ids at its end, where they make a valid list of known objects. */
function playlist(body) {
  for (let n = 1; n <= 255; n++) {
    const at = body.length - 2 - n * 8;
    if (at < 4) break;
    if (u16(body, at) !== n) continue;
    const ids = [];
    for (let k = 0; k < n; k++) ids.push(u32(body, at + 2 + k * 8));
    if (ids.every((id) => objects.has(id))) return ids;
  }
  return [];
}
let streamedWritten = 0;
/** The sounds an object may play: a Sound's source, a container's children's. */
/**
 * A container's children (CAkParentNode's Children: a u32 count and the child ids), found as the first run in its
 * body of a count and that many ids that are all sounds or containers - the parameters before it vary in length by
 * version and are not parsed (a switch container's switch packages come after it).
 */
function childrenAt(body) {
  for (let p = 4; p + 8 <= body.length; p++) {
    const n = u32(body, p);
    if (n < 1 || n > 64 || p + 4 + 4 * n > body.length) continue;
    const ids = [];
    for (let k = 0; k < n; k++) ids.push(u32(body, p + 4 + 4 * k));
    if (ids.every((c) => [2, 5, 6, 9].includes(objects.get(c)?.type ?? -1))) return { at: p, ids };
  }
  return null;
}
const childrenOf = (body) => childrenAt(body)?.ids ?? [];
/**
 * A switch container's children for its default switch (CAkSwitchCntr: eGroupType u8, ulGroupID, ulDefaultSwitch,
 * bIsContinuousValidation u8 just before its Children; after them the switch packages - a count, then each switch
 * id, an item count and the items). The client's SetSwitch states are not read here: the default's, or nothing.
 */
function switchChildren(body) {
  const c = childrenAt(body);
  if (!c || c.at < 10) return [];
  const fallback = u32(body, c.at - 5);
  let q = c.at + 4 + 4 * c.ids.length;
  if (q + 4 > body.length) return [];
  const groups = u32(body, q); q += 4;
  for (let g = 0; g < groups && q + 8 <= body.length; g++) {
    const sw = u32(body, q), n = u32(body, q + 4); q += 8;
    const items = [];
    for (let k = 0; k < n && q + 4 <= body.length; k++, q += 4) items.push(u32(body, q));
    if (sw === fallback) return items;
  }
  return [];
}
/**
 * A layer container's crossfades (CAkLayerCntr after its Children: the layer count, then each layer - its id, its RTPC
 * curves (a u16 count; each RTPC id, type, accumulation, parameter, curve id, scaling, a u16 point count and
 * {from, to, interpolation} points), its crossfade RTPC id and type, and its associated children (each child id, a
 * u32 point count and its crossfade curve's points)). Kept where the crossfade's RTPC is bound to Distance: a child's
 * points by its id.
 */
function layerFades(body) {
  const c = childrenAt(body);
  if (!c) return new Map();
  const fades = new Map();
  try {
    let q = c.at + 4 + 4 * c.ids.length;
    const layers = u32(body, q); q += 4;
    for (let l = 0; l < layers; l++) {
      q += 4;
      const curves = u16(body, q); q += 2;
      for (let k = 0; k < curves; k++) { q += 7 + 5; const n = u16(body, q); q += 2 + 12 * n; }
      const rtpc = u32(body, q); q += 5;
      const assoc = u32(body, q); q += 4;
      for (let a = 0; a < assoc; a++) {
        const child = u32(body, q), n = u32(body, q + 4); q += 8;
        const pts = [];
        for (let k = 0; k < n; k++, q += 12) pts.push([f32(body, q), f32(body, q + 4), u32(body, q + 8)]);
        if (boundToDistance(rtpc)) fades.set(child, pts);
      }
    }
  } catch { return new Map(); }
  return fades;
}
/**
 * What an object plays, as layers that sound together, each {s: alternatives, d?: its distance crossfade}: a Sound its
 * source; a random / sequence container (5) one of its playlist's; a switch container (6) its default switch's
 * children; a layer container (9) every child's layers at once, each child's with its crossfade by distance (the
 * innermost kept where they nest).
 */
function layersOf(id, depth = 0) {
  const o = objects.get(id);
  if (!o || depth > 8) return [];
  if (o.type === 9) {
    const fades = layerFades(o.body);
    return childrenOf(o.body).flatMap((child) => layersOf(child, depth + 1).map((l) => (l.d || !fades.has(child) ? l : { ...l, d: fades.get(child) })));
  }
  if (o.type === 6) return switchChildren(o.body).flatMap((child) => layersOf(child, depth + 1));
  if (o.type === 5) {
    const kids = playlist(o.body);
    const alternatives = [...new Set(kids.flatMap((child) => layersOf(child, depth + 1).flatMap((l) => l.s)))];
    return alternatives.length ? [{ s: alternatives }] : [];
  }
  const sources = sourcesOf(id, depth);
  return sources.length ? [{ s: sources }] : [];
}
/**
 * An object's NodeBaseParams (a Sound's after its source data, a container's or actor-mixer's after its id): the FX
 * parameters (their length varies), the OverrideBusId, the DirectParentID, byBitVector, then the AkPropBundle (a
 * count, the ids ascending, each value). The DirectParentID is found as the first u32 past the start naming a container
 * or actor-mixer (types 5, 6, 7, 9) whose props then parse - 14,947 of 15,002 sounds, 3,780 of 3,927 parents; a top
 * of the hierarchy (DirectParentID 0) as the first 0 after a bus id (type 8) or 0 whose props parse. Bank version 150's
 * ids as the bank's own values show them: 0x00 the volume in dB, 0x54 the loop count (0 for ever); the others not
 * settled and not read.
 */
const f32 = (b, o) => new DataView(b.buffer, b.byteOffset + o, 4).getFloat32(0, true);
const soundProps = {};
function propsAt(body, p) {
  if (p + 6 > body.length) return null;
  const n = body[p + 5];
  const ids = Array.from(body.subarray(p + 6, p + 6 + n));
  const vals = p + 6 + n;
  if (vals + 4 * n > body.length || ids.some((id, k) => id > 0x7f || (k && id <= ids[k - 1]))) return null;
  const out = {};
  ids.forEach((id, k) => {
    if (id === 0x00) out.v = f32(body, vals + 4 * k);
    // 0x01: Pitch, in cents (bank 150 numbers its properties and its RTPC parameters alike: 0 Volume, 1 Pitch, 2 LPF,
    // 3 HPF, 4 BusVolume - an RTPC on parameter 1 is additive with values -4,064 .. 2,651 on 522 curves, on 2 and 3 a
    // Filter one at -100 .. 100)
    if (id === 0x01) out.p = f32(body, vals + 4 * k);
    if (id === 0x54) out.l = u32(body, vals + 4 * k);
    // 0x55: the attenuation's id (on 1,513 objects, each naming an attenuation - HIRC 14)
    if (id === 0x55) out.a = u32(body, vals + 4 * k);
  });
  return out;
}
const nodes = new Map();
// The music objects (segments 10, tracks 11, switch containers 12, playlists 13): their NodeBaseParams after their flags
// - a segment's or container's with no FX at a fixed place (the flags, the FX pair, the metadata pair, OverrideBusId at
// 9, DirectParentID at 13: all 1,569 such), else found near it; a track's after its sources, clips and automation, so
// searched through the whole body -, their parents music objects or actor-mixers (every track's found parent is the
// segment listing it, every segment's its container's: 1,325 and 2,484).
const MUSIC_TYPES = [10, 11, 12, 13];
function nodeOf(id) {
  if (nodes.has(id)) return nodes.get(id);
  const o = objects.get(id);
  let node = { parent: 0, bus: 0, props: {} };
  if (o && o.type !== 11 && MUSIC_TYPES.includes(o.type) && o.body[6] === 0) {
    const props = propsAt(o.body, 13);
    if (props) { node = { parent: u32(o.body, 13), bus: u32(o.body, 9), props }; nodes.set(id, node); return node; }
  }
  if (o) {
    const music = MUSIC_TYPES.includes(o.type);
    const start = o.type === 2 ? 18 : music ? 3 : 4;
    const end = o.type === 11 ? o.body.length - 6 : Math.min(o.body.length - 6, start + (music ? 40 : 80));
    const parents = music ? [7, 10, 12, 13] : [5, 6, 7, 9];
    let found = false;
    for (let p = start + 2; p < end && !found; p++) {
      const parent = u32(o.body, p);
      if (parent === id || !parents.includes(objects.get(parent)?.type ?? -1)) continue;
      const props = propsAt(o.body, p);
      if (props) { node = { parent, bus: u32(o.body, p - 4), props }; found = true; }
    }
    for (let p = start + 6; p < end && !found; p++) {
      if (u32(o.body, p) !== 0) continue;
      const bus = u32(o.body, p - 4);
      if (bus !== 0 && objects.get(bus)?.type !== 8) continue;
      const props = propsAt(o.body, p);
      if (props) { node = { parent: 0, bus, props }; found = true; }
    }
    if (node.bus && objects.get(node.bus)?.type !== 8) node.bus = 0;
  }
  nodes.set(id, node);
  return node;
}
/**
 * The buses (init.bnk, HIRC type 8: the id, the parent bus - 0 at the Master Audio Bus, then its device share-set -,
 * the AkPropBundle): a bus's volume its 0x04 (BusVolume: Music -3, UI -8 and its children +4 / +5, ... dB), summed up
 * its parents to the master. A bus at -96 (one: a mixing state's, raised at run time) is not applied.
 */
function busVolume(bus) {
  let v = 0;
  const seen = new Set();
  for (let at = bus; at && !seen.has(at) && objects.get(at)?.type === 8; ) {
    seen.add(at);
    const b = objects.get(at).body;
    const parent = u32(b, 4);
    const q = parent ? 8 : 12;
    const n = b[q];
    for (let k = 0; k < n; k++) {
      if (b[q + 1 + k] !== 0x04) continue;
      const own = f32(b, q + 1 + n + 4 * k);
      if (Number.isFinite(own) && own > -96) v += own;
    }
    at = parent;
  }
  return v;
}
/**
 * An object's volume as Wwise sums it - its own and each parent's (containers', actor-mixers', music objects') 0x00 in dB
 * - and its output bus's (the first OverrideBusId set on the way up: its 0x04 and its parents').
 */
function volumeOf(id) {
  let v = 0, bus = 0;
  const seen = new Set();
  for (let at = id; at && !seen.has(at) && seen.size < 24; at = nodeOf(at).parent) {
    seen.add(at);
    const node = nodeOf(at);
    const own = node.props.v;
    if (own !== undefined && Number.isFinite(own) && Math.abs(own) <= 200) v += own;
    if (!bus && node.bus) bus = node.bus;
  }
  return v + busVolume(bus);
}
/** An object's attenuation: its own or the nearest parent's (0x55). */
function attenuationOf(id) {
  const seen = new Set();
  for (let at = id; at && !seen.has(at) && seen.size < 24; at = nodeOf(at).parent) {
    seen.add(at);
    const a = nodeOf(at).props.a;
    if (a && objects.get(a)?.type === 14) return a;
  }
  return 0;
}
/**
 * An attenuation (HIRC 14): a byte, the cone flag (bit 0: the cone's 20 bytes follow), the 19 curve-to-use indices
 * (the first the volume's; 0xff none), the curve count, each curve (scaling u8, a u16 point count, {x f32, y f32,
 * interpolation u32} points), then a u16 RTPC count (none set) - all 899 parse to their end. The volume curve: by
 * distance in m; its scaling 2 (dB) on 897 - y from 0 to -1, -1 at its last point (max distance) on 890: read as the
 * gain 1 + y (Wwise keeps a dB curve's values linear); scaling 0 on 2 - y in dB (-96.3 at the end).
 */
const attenuations = {};
function attenuation(id) {
  if (id in attenuations) return;
  const b = objects.get(id)?.body;
  attenuations[id] = null;
  if (!b) return;
  try {
    let q = 6 + (b[5] & 1 ? 20 : 0);
    const volume = b[q];
    q += 19;
    const curves = [];
    for (let n = b[q++], k = 0; k < n; k++) {
      const scaling = b[q], size = u16(b, q + 1);
      q += 3;
      const pts = [];
      for (let j = 0; j < size; j++, q += 12) pts.push([Math.round(f32(b, q) * 10) / 10, Math.round(f32(b, q + 4) * 1e4) / 1e4, u32(b, q + 8)]);
      curves.push({ scaling, pts });
    }
    const c = curves[volume];
    if (volume !== 0xff && c) attenuations[id] = { s: c.scaling, p: c.pts };
  } catch { /* left out */ }
}
/**
 * The turret suppression (audioService.SetTurretSuppression: the global RTPC turret_muffler 0 when suppressed, 1 not):
 * the actor-mixers whose RTPCs name it (5, in turrets.bnk) bind it to their FX's bypass - a boolean step, 1 at 1 -, so
 * suppressed their FX runs: a Wwise Compressor (an FX object, HIRC 16, of plugin 0x006c0003; its parameters - a u32
 * size, then threshold dB, ratio, attack s, release s, output gain dB as f32s, process LFE and channel link bytes).
 * A sound under one of them is marked m.
 */
const mufflerRTPC = fnv1Early("turret_muffler");
function fnv1Early(name) {
  let h = 2166136261;
  for (const c of name.toLowerCase()) h = ((Math.imul(h, 16777619) >>> 0) ^ c.charCodeAt(0)) >>> 0;
  return h;
}
const muffled = new Set();
let muffler = null;
for (const [id, o] of objects) {
  if (o.type !== 7) continue;
  let named = false;
  for (let p = 0; p + 4 <= o.body.length && !named; p++) named = u32(o.body, p) === mufflerRTPC;
  if (!named) continue;
  muffled.add(id);
  for (let p = 4; p + 4 <= o.body.length && !muffler; p++) {
    const fx = objects.get(u32(o.body, p));
    if (fx?.type !== 16 || u32(fx.body, 4) !== 0x006c0003) continue;
    const b = fx.body, q = 12;
    muffler = { threshold: f32(b, q), ratio: f32(b, q + 4), attack: f32(b, q + 8), release: f32(b, q + 12), gain: f32(b, q + 16) };
  }
}
function isMuffled(id) {
  const seen = new Set();
  for (let at = id; at && !seen.has(at) && seen.size < 24; at = nodeOf(at).parent) {
    seen.add(at);
    if (muffled.has(at)) return true;
  }
  return false;
}
/** A sound's volume (volumeOf), its own loop count, its attenuation and whether the turret suppression reaches it. */
/** The game parameters (init.bnk STMG): each RTPC id to its default (the f32 after the id - radial_value 1). */
const rtpcDefaults = new Map();
for (let p = 0; p + 8 <= stmg.length; p++) {
  const id = u32(stmg, p);
  if (id > 1_000_000 && !rtpcDefaults.has(id)) { const d = f32(stmg, p + 4); if (Number.isFinite(d) && Math.abs(d) < 1e7) rtpcDefaults.set(id, d); }
}
/**
 * An object's pitch RTPCs (its node RTPC list: the game parameter id, rtpcType 0, rtpcAccum 2 additive, parameter 1
 * Pitch, the curve id, scaling 0, a u16 point count and {x f32, y f32, interpolation u32} points), each read at its game
 * parameter's default (linear between the points; a constant segment its first value). The client sets some of these
 * at run time; at the default the sound plays as authored.
 */
const pitchRtpcs = new Map();
function rtpcPitch(id) {
  const b = objects.get(id)?.body;
  if (!b) return 0;
  let cents = 0;
  for (let q = 4; q + 14 <= b.length; q++) {
    const rtpc = u32(b, q);
    if (!rtpcDefaults.has(rtpc) || b[q + 4] !== 0 || b[q + 5] !== 2 || b[q + 6] !== 1 || b[q + 11] !== 0) continue;
    const n = u16(b, q + 12);
    if (n < 2 || n > 32 || q + 14 + 12 * n > b.length) continue;
    const pts = [];
    for (let k = 0; k < n; k++) pts.push([f32(b, q + 14 + 12 * k), f32(b, q + 18 + 12 * k), u32(b, q + 22 + 12 * k)]);
    if (pts.some(([x, y, i]) => !Number.isFinite(x) || !Number.isFinite(y) || i > 9 || Math.abs(y) > 4800)) continue;
    const at = rtpcDefaults.get(rtpc);
    let y = at <= pts[0][0] ? pts[0][1] : pts[n - 1][1];
    for (let k = 0; k + 1 < n; k++) {
      const [x0, y0, i0] = pts[k], [x1, y1] = pts[k + 1];
      if (at >= x0 && at <= x1) { y = i0 === 9 || x1 === x0 ? y0 : y0 + (y1 - y0) * ((at - x0) / (x1 - x0)); break; }
    }
    cents += y;
    const seen = pitchRtpcs.get(rtpc) ?? { objects: 0, at, min: Infinity, max: -Infinity };
    seen.objects++; seen.min = Math.min(seen.min, y); seen.max = Math.max(seen.max, y);
    pitchRtpcs.set(rtpc, seen);
    q += 13 + 12 * n;
  }
  return cents;
}
/** An object's pitch in cents: its own and each parent's Pitch property, summed (Wwise adds them). */
function pitchOf(id) {
  let cents = 0;
  const seen = new Set();
  for (let at = id; at && !seen.has(at) && seen.size < 24; at = nodeOf(at).parent) {
    seen.add(at);
    const own = nodeOf(at).props.p;
    if (own !== undefined && Number.isFinite(own) && Math.abs(own) <= 4800) cents += own;
    // the pitch RTPCs are measured (printed below) but not applied: the client drives many at run time (338 objects at
    // -1,200 by one whose default is 0), so a default is no reading of what plays
    rtpcPitch(at);
  }
  return cents;
}
function propsOf(id) {
  const out = {};
  const p = Math.round(pitchOf(id));
  if (p !== 0) out.p = p;
  const v = Math.round(volumeOf(id) * 100) / 100;
  if (v !== 0) out.v = v;
  const l = nodeOf(id).props.l;
  if (l !== undefined) out.l = l;
  const a = attenuationOf(id);
  if (a) { attenuation(a); if (attenuations[a]) out.a = a; }
  if (isMuffled(id)) out.m = 1;
  return out;
}
function sourcesOf(id, depth = 0) {
  const o = objects.get(id);
  if (!o || depth > 8) return [];
  if (o.type === 5) return playlist(o.body).flatMap((child) => sourcesOf(child, depth + 1));
  if (o.type !== 2) return [];
  const files = soundSources(o);
  const props = propsOf(id);
  if (Object.keys(props).length) for (const f of files) soundProps[f] = props;
  return files;
}
function soundSources(o) {
  const file = sourceFile(o.body[8], u32(o.body, 9));
  return file ? [file] : [];
}
/** A source as a file: in its bank's data (stream type 0), else - prefetched or streamed - its own .wem converted. */
function sourceFile(stream, source) {
  if (stream === 0) return sourceBank.get(source) ?? null;
  // prefetched or streamed: the whole sound is its own file
  const dir = path.join(root, "streamed");
  let ext = existing(dir, source);
  if (!ext) {
    // (streamed files are under res:/audio/media, prefetched ones mostly under essential_media)
    const wem = localStream(source);
    if (!wem) return null;
    try {
      fs.mkdirSync(dir, { recursive: true });
      const c = convert(res.read(wem));
      fs.writeFileSync(path.join(dir, `${source}.${c.ext}`), c.bytes);
      ext = c.ext;
      streamedWritten++;
    } catch (e) { fail(e); return null; }
  }
  return `streamed/${source}.${ext}`;
}
/**
 * An event's layers: each Play action's (0x0403) target's, and a Play Event action's (0x2103: its target another
 * event) that event's; other actions (stop, pause, set ...) play nothing.
 */
function eventLayers(id, depth = 0) {
  const o = objects.get(id);
  if (!o || o.type !== 4 || depth > 4) return [];
  const layers = [];
  for (let k = 0; k < o.body[4]; k++) {
    const action = objects.get(u32(o.body, 5 + k * 4));
    if (!action || action.type !== 3) continue;
    const kind = u16(action.body, 4), target = u32(action.body, 6);
    if (kind === 0x0403) {
      // Bank 150 Play actions store TransitionTime (0x3A) in their property bundle.
      // The interpolation byte follows the property and ranged-modifier bundles.
      const body = action.body;
      const count = body[11];
      const keys = body.subarray(12, 12 + count);
      const transition = keys.indexOf(0x3a);
      const ranges = 12 + 5 * count;
      const shape = body[ranges + 1 + 9 * body[ranges]] & 0x0f;
      const duration = transition < 0 ? 0 : u32(body, 12 + count + 4 * transition);
      for (const layer of layersOf(target)) layers.push(duration > 0 ? { ...layer, f: [duration, shape] } : layer);
    }
    else if (kind === 0x2103) layers.push(...eventLayers(target, depth + 1));
  }
  return layers;
}
// events.json: an event's id to its layers - each its alternatives, or {s: alternatives, d: [[distance, gain,
// interpolation], ...], f: [fade-in milliseconds, interpolation]} for layers with authored transitions.
const events = {};
let layered = 0, faded = 0;
for (const [id, o] of objects) {
  if (o.type !== 4) continue;
  const layers = eventLayers(id).filter((l) => l.s.length);
  if (!layers.length) continue;
  events[id] = layers.map(({ s, d, f }) => {
    if (!d && !f) return s;
    return { s, d: d?.map(([x, y, i]) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000, i]), f };
  });
  if (layers.length > 1) layered++;
  if (layers.some((l) => l.d)) faded++;
}
console.log(`events whose layers fade by distance: ${faded}`);
const containers = layered;
fs.writeFileSync(path.join(root, "events.json"), JSON.stringify(events));
const availableVoices = [...dialogueVoices].filter(name => events[fnv1(name)]?.some(layer =>
  (layer.s ?? layer).some(file => file.startsWith("voice-en/"))));
console.log(`installed conversation voices: ${availableVoices.length} of ${dialogueVoices.size}`);
// soundProps.json: a sound file's volume (v, dB: its own and its parents' summed), loop count (l: 0 for ever) and
// attenuation (a); attenuations.json: each attenuation's volume curve by distance (s its scaling, p its points)
fs.writeFileSync(path.join(root, "soundProps.json"), JSON.stringify(soundProps));
console.log(`sounds with a pitch: ${Object.values(soundProps).filter((p) => p.p).length}; pitch RTPCs read at their defaults: ${JSON.stringify([...pitchRtpcs])}`);
for (const k of Object.keys(attenuations)) if (attenuations[k] === null) delete attenuations[k];
fs.writeFileSync(path.join(root, "attenuations.json"), JSON.stringify(attenuations));
// muffler.json: the turret suppression's compressor
if (muffler) fs.writeFileSync(path.join(root, "muffler.json"), JSON.stringify(muffler));
console.log(`turret suppression: ${muffled.size} actor-mixers, ${Object.values(soundProps).filter((p) => p.m).length} sounds; compressor ${JSON.stringify(muffler)}`);
console.log(`attenuations: ${Object.keys(attenuations).length}; sounds with one: ${Object.values(soundProps).filter((p) => p.a).length}`);
console.log(`sounds with their own volume or loop: ${Object.keys(soundProps).length}`);
console.log(`HIRC objects ${objects.size}; events with sounds: ${Object.keys(events).length} (${containers} with layers); streamed written ${streamedWritten}; failures`, Object.fromEntries(failures));

// The effects' sounds (fxSounds.json, by guid): each effect's graphic (the effects table's graphicID - effects.json
// beside this folder -, the SDE's graphicFile) read for its AudEventCurves - each key an event at its time, sent from
// its curve's observer - in the curve sets played as it starts (a set named for a stop or an end left out). Where it
// sounds: its emitter's or its event's name saying source / src or dest; else the effect's own place (its
// transformFlags: 2 POSITION_TARGET the target, else the ship).
const buildDir = path.dirname(root);
const effectsFile = path.join(buildDir, "effects.json");
const config = fs.existsSync(path.join(buildDir, "config.json")) ? JSON.parse(fs.readFileSync(path.join(buildDir, "config.json"), "utf8")) : {};
if (fs.existsSync(effectsFile) && config.sde) {
  const table = JSON.parse(fs.readFileSync(effectsFile, "utf8"));
  const fxSounds = {};
  for (const [guid, e] of Object.entries(table)) {
    const file = e.graphicID ? sdeGraphic(config.sde, e.graphicID)?.graphicFile : null;
    if (!file) continue;
    const black = String(file).replace(/\\/g, "/").toLowerCase().replace(/\.red$/, ".black");
    if (!res.has(black)) continue;
    const out = [];
    const walk = (node, setName) => {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) { for (const n of node) walk(n, setName); return; }
      const name = node.type === "TriCurveSet" ? String(node.name ?? "") : setName;
      if (node.type === "TriCurveSet" && /stop|end/i.test(name)) return;
      if (node.type === "AudEventCurve") {
        const emitter = String(node.sourceTriObserver?.observer?.name ?? "");
        for (const k of node.keys ?? []) {
          if (typeof k?.value !== "string" || !k.value) continue;
          const said = `${emitter} ${k.value}`;
          const at = /dest/i.test(said) ? "target" : /source|src/i.test(said) ? "source" : (e.transformFlags ?? []).includes(2) ? "target" : "source";
          out.push({ event: k.value, time: Number(k.time ?? 0), at });
        }
      }
      for (const [k, v] of Object.entries(node)) if (k !== "keys" && v && typeof v === "object") walk(v, name);
    };
    try { walk(readBlack(res.read(black), black), ""); } catch { continue; }
    const seen = new Set();
    const unique = out.filter((o) => { const key = `${o.event}|${o.at}|${o.time}`; if (seen.has(key)) return false; seen.add(key); return true; });
    if (unique.length) fxSounds[guid] = unique;
  }
  fs.writeFileSync(path.join(root, "fxSounds.json"), JSON.stringify(fxSounds));
  console.log(`effects with sounds: ${Object.keys(fxSounds).length} of ${Object.keys(table).length}`);
}

// The explosions' sounds (explosionSounds.json). A type's graphic names an explosion bucket (the client's graphicIDs
// table: explosionBucketID); the bucket lists explosions by race ("default" where the race has none), each with its
// chance and scales; each explosion (explosionIDs: its filePath) is a graphic whose AudEventCurves sound as it plays
// (SpaceObjectExplosionManager: the GlobalExplosionEmitter's and the child explosions' emitters, their attenuation
// scaled by the bucket's scales: each sound's k - l local, g global - and each option's ls / gs). Read with the client's
// own loaders (lib/clientTable.mjs).
function builtData(name) {
  try {
    return JSON.parse(clientTable(res, client, name));
  } catch (error) {
    console.warn(error.message);
    return null;
  }
}
const graphicIDs = builtData("graphicIDs");
const buckets = builtData("explosionBucketIDs");
const explosionIDs = builtData("explosionIDs");
const typeGraphicsFile = path.join(buildDir, "typeGraphics.json");
if (graphicIDs && buckets && explosionIDs && fs.existsSync(typeGraphicsFile)) {
  const soundsOfFile = new Map();
  const explosionSounds = (explosionID) => {
    const file = explosionIDs[explosionID]?.filePath;
    if (!file) return [];
    if (soundsOfFile.has(file)) return soundsOfFile.get(file);
    const black = String(file).toLowerCase().replace(/\.red$/, ".black");
    const out = [];
    if (res.has(black)) {
      // each sound tagged with the child it is under (SetExplosionAudioScaling: the localExplosion(s)' emitters scaled
      // by the bucket's localScale, the globalExplosion's by its globalScale)
      const walk = (node, kind) => {
        if (!node || typeof node !== "object") return;
        if (Array.isArray(node)) { for (const n of node) walk(n, kind); return; }
        if (node.type === "AudEventCurve") for (const k of node.keys ?? []) if (typeof k?.value === "string" && k.value) out.push({ event: k.value, time: Number(k.time ?? 0), ...(kind ? { k: kind } : {}) });
        for (const [k, v] of Object.entries(node)) {
          if (k === "keys" || !v || typeof v !== "object") continue;
          walk(v, k === "localExplosion" || k === "localExplosions" ? "l" : k === "globalExplosion" ? "g" : kind);
        }
      };
      try { walk(readBlack(res.read(black), black)); } catch { /* none */ }
    }
    const seen = new Set();
    const unique = out.filter((o) => { const key = `${o.event}|${o.time}|${o.k ?? ""}`; if (seen.has(key)) return false; seen.add(key); return true; });
    soundsOfFile.set(file, unique);
    return unique;
  };
  const outBuckets = {};
  for (const [bucketID, bucket] of Object.entries(buckets)) {
    const races = {};
    for (const [race, list] of Object.entries(bucket.racialExplosions ?? {})) {
      const options = (list ?? []).map((e) => ({ w: Number(e.chanceMultiplier ?? 1), ls: Math.round(Number(e.localScale ?? 1) * 1000) / 1000, gs: Math.round(Number(e.globalScale ?? 1) * 1000) / 1000, s: explosionSounds(e.explosionID) })).filter((o) => o.s.length);
      if (options.length) races[race] = options;
    }
    if (Object.keys(races).length) outBuckets[bucketID] = races;
  }
  const types = {};
  for (const [typeID, tg] of Object.entries(JSON.parse(fs.readFileSync(typeGraphicsFile, "utf8")))) {
    const bucket = graphicIDs[String(tg.graphicID)]?.explosionBucketID;
    if (bucket !== undefined && outBuckets[bucket]) types[typeID] = [bucket, tg.race ?? null];
  }
  fs.writeFileSync(path.join(root, "explosionSounds.json"), JSON.stringify({ types, buckets: outBuckets }));
  console.log(`explosion buckets with sounds: ${Object.keys(outBuckets).length} of ${Object.keys(buckets).length}; types: ${Object.keys(types).length}`);
}

// The types' ambient sounds (typeSounds.json: typeID -> its Wwise event): spaceobjaudio.GetSoundUrl - the type's
// soundID (the SDE's types) -> the client's soundIDs table (wwiseEvent), played at a ship as it is looked at
// (Ship.CheckAmbientAudio / SetupAmbientAudio).
if (soundIDs && config.sde) {
  const typeSounds = {};
  for (const line of fs.readFileSync(path.join(config.sde, "types.jsonl"), "utf8").split(/\r?\n/)) {
    if (!line.includes('"soundID"')) continue;
    const t = JSON.parse(line);
    const event = soundIDs[String(t.soundID)]?.wwiseEvent;
    if (event) typeSounds[t._key] = event;
  }
  fs.writeFileSync(path.join(root, "typeSounds.json"), JSON.stringify(typeSounds));
  console.log(`types with an ambient sound: ${Object.keys(typeSounds).length}`);
}

// The music (music.json). The client's music is its node graph 805 "Master Music Graph" (eveaudio/eveMusicService:
// DynamicMusicService.StartMusicNodeGraph; nodeGraphs.fsdbinary): by the view, the dungeon, the setting and the system
// it runs a subgraph whose Trigger Music actions send music trigger events (musicTriggers.fsdbinary: a trigger's name,
// a Wwise event) to the music player - a Play of an interactive music object, a Stop, or a Set State. The music objects:
// a music switch container (12) picks its child by a state group's state (its decision tree after its children: the
// tree depth, the group ids and types, the tree's size, its mode, then 12-byte nodes - the root's children index and
// count, each leaf the state id and the child; state 0 the default); a music playlist (13) plays its segments as its
// item tree says (at its end: a count and 30-byte items in pre-order - segment, id, child count, type 0 / 1 sequence,
// 2 / 3 random, loop (0 for ever), weight, avoid-repeat count); a segment (10) its tracks (11: their sources and the
// clips of each sub-track - sub-track, source, the clip's place, begin and end trims, the source's length) over its
// duration, the next segment's entry marker at its exit marker. Written: each trigger's actions by name, the objects by
// id, the sources converted as the sounds' are. Not read: the transition rules (fades, sync points), the stingers, a
// track's own type (a random sub-track picked where there are several), switch trees deeper than one group.
const f64 = (b, o) => new DataView(b.buffer, b.byteOffset + o, 8).getFloat64(0, true);
function fnv1(name) {
  let h = 2166136261;
  for (const c of name.toLowerCase()) h = ((Math.imul(h, 16777619) >>> 0) ^ c.charCodeAt(0)) >>> 0;
  return h;
}
const nodeGraphs = builtData("nodeGraphs");
const musicTriggers = builtData("musicTriggers");
if (nodeGraphs && musicTriggers) {
  const triggers = new Set();
  const graphsSeen = new Set();
  const walkGraph = (id) => {
    if (graphsSeen.has(id) || !nodeGraphs[id]) return;
    graphsSeen.add(id);
    for (const n of Object.values(nodeGraphs[id].nodes ?? {})) {
      const sub = n.nodeParameters?.node_graph_id?.value;
      if (sub) walkGraph(sub);
      const t = musicTriggers[n.atomParameters?.music_trigger_id?.value]?.trigger;
      if (t) triggers.add(t);
    }
  };
  walkGraph(805);
  const musicEvents = {}, musicNodes = {}, musicSegments = {};
  const kidsOf = (body, types) => {
    for (let p = 4; p + 8 <= body.length; p++) {
      const n = u32(body, p);
      if (n < 1 || n > 255 || p + 4 + 4 * n > body.length) continue;
      const ids = [];
      for (let k = 0; k < n; k++) ids.push(u32(body, p + 4 + 4 * k));
      if (ids.every((c) => types.includes(objects.get(c)?.type ?? -1))) return { at: p, ids };
    }
    return null;
  };
  function segment(id) {
    if (id in musicSegments) return musicSegments[id] !== null;
    const b = objects.get(id)?.body;
    musicSegments[id] = null;
    const c = b && kidsOf(b, [11]);
    if (!c) return false;
    let q = c.at + 4 + 4 * c.ids.length + 22 + 1;
    q += 4 + 24 * u32(b, q);
    if (q + 12 > b.length) return false;
    const d = f64(b, q); q += 8;
    const marks = [];
    const markCount = u32(b, q); q += 4;
    for (let k = 0; k < markCount; k++) {
      if (q + 13 > b.length) return false;
      marks.push(f64(b, q + 4));
      q += 13 + b[q + 12];
    }
    if (q > b.length) return false;
    const tracks = [];
    for (const tid of c.ids) {
      const t = objects.get(tid).body;
      const sources = new Map();
      const n = u32(t, 5);
      const clipsAt = 9 + 14 * n;
      if (clipsAt + 4 > t.length) continue;
      const clipCount = u32(t, clipsAt);
      if (clipsAt + 4 + 44 * clipCount > t.length) continue;
      for (let k = 0; k < n; k++) {
        const at = 9 + 14 * k;
        const file = sourceFile(t[at + 4], u32(t, at + 5));
        if (file) sources.set(u32(t, at + 5), file);
      }
      const subs = new Map();
      for (let k = 0, at = clipsAt + 4; k < clipCount; k++, at += 44) {
        const file = sources.get(u32(t, at + 4));
        if (!file) continue;
        const sub = u32(t, at);
        if (!subs.has(sub)) subs.set(sub, []);
        // [file, the clip's place, its begin trim, its end trim, the source's length (ms), its volume (dB: the track's,
        // its segment's, container's ... and its bus's summed)]
        subs.get(sub).push([file, f64(t, at + 12), f64(t, at + 20), f64(t, at + 28), f64(t, at + 36), volumeOf(tid)].map((v) => (typeof v === "number" ? Math.round(v * 10) / 10 : v)));
      }
      if (subs.size) tracks.push([...subs.values()]);
    }
    if (!tracks.length) return false;
    musicSegments[id] = { d: Math.round(d), e: Math.round(marks[0] ?? 0), x: Math.round(marks[marks.length - 1] ?? d), t: tracks };
    return true;
  }
  function musicNode(id, depth = 0) {
    if (id in musicNodes) return musicNodes[id] !== null;
    const o = objects.get(id);
    musicNodes[id] = null;
    if (!o || depth > 6) return false;
    const b = o.body;
    if (o.type === 10) { const ok = segment(id); if (ok) musicNodes[id] = { seg: id }; return ok; }
    if (o.type === 12) {
      for (let q = 4; q + 14 <= b.length; q++) {
        if (u32(b, q) !== 1) continue;
        const size = u32(b, q + 9);
        if (size % 12 || q + 14 + size !== b.length || size < 24) continue;
        const root = u32(b, q + 18), first = root & 0xffff, count = root >>> 16;
        if (first !== 1 || 1 + count !== size / 12) continue;
        const states = {};
        let fallback = 0;
        for (let k = 1; k <= count; k++) {
          const key = u32(b, q + 14 + 12 * k), child = u32(b, q + 18 + 12 * k);
          if (!child || !musicNode(child, depth + 1)) continue;
          if (key === 0) fallback = child; else states[key] = child;
        }
        musicNodes[id] = { g: u32(b, q + 4), d: fallback, s: states };
        return true;
      }
      return false;
    }
    if (o.type === 13) {
      for (let n = 1; n <= 1024; n++) {
        const at = b.length - 4 - 30 * n;
        if (at < 4) break;
        if (u32(b, at) !== n) continue;
        const items = [];
        for (let k = 0; k < n; k++) {
          const p = at + 4 + 30 * k;
          items.push({ seg: u32(b, p), kids: u32(b, p + 8), type: u32(b, p + 12), loop: new DataView(b.buffer, b.byteOffset + p + 16, 2).getInt16(0, true), w: u32(b, p + 22), avoid: u16(b, p + 26) });
        }
        // Other data at the end of a container can look like a playlist count.
        // A real pre-order tree fills each child slot exactly once; a false
        // match can otherwise loop billions of times on a bogus child count.
        let slots = 1;
        const isTree = items.every((it, i) => {
          if (!slots) return false;
          // The v150 bank uses 0xffffffff for a segment leaf and 0..3
          // for sequence/random groups.
          if (it.kids ? (it.seg !== 0 || it.type > 3)
            : (it.type !== 0xffffffff || objects.get(it.seg)?.type !== 10)) return false;
          slots += it.kids - 1;
          return slots <= n - i - 1;
        });
        if (!isTree || slots !== 0) continue;
        let k = 0;
        // the item tree from its pre-order: a leaf {s: segment, l: loop, w: weight}, a group {r: random, l, a: avoid
        // repeating the last a, w, c: children}
        const build = () => {
          const it = items[k++];
          if (!it) return null;
          if (!it.kids) return it.seg && segment(it.seg) ? { s: it.seg, l: it.loop, w: it.w } : null;
          const c = [];
          for (let j = 0; j < it.kids; j++) { const child = build(); if (child) c.push(child); }
          return c.length ? { r: it.type >= 2 ? 1 : 0, l: it.loop, a: it.avoid, w: it.w, c } : null;
        };
        const tree = build();
        if (!tree) return false;
        musicNodes[id] = { p: tree };
        return true;
      }
    }
    return false;
  }
  for (const name of triggers) {
    const ev = objects.get(fnv1(name));
    if (!ev || ev.type !== 4) continue;
    const ops = [];
    for (let k = 0; k < ev.body[4]; k++) {
      const action = objects.get(u32(ev.body, 5 + k * 4));
      if (!action || action.type !== 3) continue;
      const a = action.body, kind = u16(a, 4), target = u32(a, 6);
      // Play (0x0403) and Stop (0x0103) of a music object; Set State (0x1901): its group and state its last 8 bytes
      if (kind === 0x0403 && [10, 12, 13].includes(objects.get(target)?.type) && musicNode(target)) ops.push(["play", target]);
      else if (kind === 0x0103 && [10, 12, 13].includes(objects.get(target)?.type)) ops.push(["stop", target]);
      else if (kind === 0x1901) ops.push(["state", u32(a, a.length - 8), u32(a, a.length - 4)]);
    }
    if (ops.length) musicEvents[name] = ops;
  }
  for (const k of Object.keys(musicNodes)) if (musicNodes[k] === null) delete musicNodes[k];
  for (const k of Object.keys(musicSegments)) if (musicSegments[k] === null) delete musicSegments[k];
  fs.writeFileSync(path.join(root, "music.json"), JSON.stringify({ events: musicEvents, nodes: musicNodes, segments: musicSegments }));
  console.log(`music: ${triggers.size} triggers in the master graph, ${Object.keys(musicEvents).length} with music actions; ${Object.keys(musicNodes).length} music objects, ${Object.keys(musicSegments).length} segments`);
}
