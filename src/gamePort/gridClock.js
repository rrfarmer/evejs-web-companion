"use strict";

// EveSharper.Protocol.BlueNetClockFrame. These short bit streams share the
// game connection with machoNet messages but are neither marshal nor zlib.
const PROXY_NODE = 0xffaan;
const MESSAGE = new Map([[0x7f113e57, "attach"], [0x28e2f776, "update"], [0xe3129dd4 | 0, "detach"]]);
const EPOCH = 116444736000000000n;
const milliseconds = ticks => Number(ticks - EPOCH) / 10000;

function reader(bytes) {
  let bit = 0;
  function read(count) {
    if (bit + count > bytes.length * 8) throw new Error("Truncated grid clock.");
    let value = 0n;
    for (let i = 0; i < count; ++i, ++bit) {
      if (bytes[bit >> 3] & (1 << (bit & 7))) value |= 1n << BigInt(i);
    }
    return value;
  }
  function signed() {
    const negative = read(1);
    const width = Number(read(3));
    const magnitude = read(width === 7 ? 64 : width * 5);
    return negative ? -magnitude : magnitude;
  }
  function finish() {
    const rest = bytes.length * 8 - bit;
    if (rest >= 8 || read(rest)) throw new Error("Unexpected grid clock padding.");
  }
  return { read, signed, finish };
}

function decodeGridClock(payload, clientID) {
  const size = payload.readUInt32LE(0);
  if (size > 32 || 4 + size >= payload.length) throw new Error("Invalid grid clock header.");
  const route = reader(payload.subarray(4, 4 + size));
  const master = route.signed();
  const node = route.signed();
  const recipient = route.signed();
  const sign = route.read(1) ? -1 : 1;
  if (node !== PROXY_NODE || recipient !== BigInt(clientID) || route.read(3) !== 7n) {
    throw new Error("Unexpected grid clock route.");
  }
  const kind = MESSAGE.get(sign * Number(route.read(32)));
  if (!kind || route.read(13) !== 0n) throw new Error("Unsupported grid clock message.");
  route.finish();
  const body = reader(payload.subarray(4 + size));
  if (kind === "detach") {
    if (body.read(8)) throw new Error("Invalid grid clock detach.");
    body.finish();
    return { kind, master };
  }
  const simTime = milliseconds(body.signed());
  const bits = Buffer.alloc(8);
  bits.writeBigUInt64LE(body.read(64));
  const factor = bits.readDoubleLE();
  if (!Number.isFinite(factor) || factor <= 0 || factor > 1) throw new Error("Invalid grid clock rate.");
  const realTime = milliseconds(body.signed());
  body.finish();
  return { kind, master, simTime, factor, realTime };
}

module.exports = { decodeGridClock };
