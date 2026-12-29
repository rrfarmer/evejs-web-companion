"use strict";

const { inflateSync } = require("node:zlib");

// EveSharper's password login carries a grant for this login's public gateway.
// Read only the data preamble of that hook. Never execute received code.
const WORLD_GATEWAY = "http://127.0.0.1:26003";

function loginData(program, hook) {
  if (!Buffer.isBuffer(program) || program.length < 6 || program.length > 4 * 1024 * 1024 ||
      program[0] !== 0x74 || program.readUInt32LE(1) !== program.length - 5) return "";
  const decode = (expression, module) => {
    const tag = "'), '<evesharper-" + module + ">', 'exec')";
    const end = expression.indexOf(tag);
    if (end < 0) return "";
    const prefix = "b64decode('";
    const start = expression.lastIndexOf(prefix, end);
    if (start < 0) return "";
    const encoded = expression.slice(start + prefix.length, end);
    return /^[A-Za-z0-9+/]+={0,2}$/.test(encoded) ? Buffer.from(encoded, "base64").toString("utf8") : "";
  };
  const guard = decode(program.toString("latin1", 5), hook + "_guard");
  return decode(guard, hook);
}

// Login/ClientFlags.cs supplies the SDK value in percentage points. Only read a
// numeric literal from the flag dictionary, leaving any other data on the server.
// ClientMessages.cs prepends an ID-to-template table to the login hook.
// Keep only bounded data from that line and leave all installed IDs alone.
function loginMessages(program) {
  const first = loginData(program, "client_messages").split(/\r?\n/, 1)[0];
  const packed = /^_evesharper_messages = '([A-Za-z0-9+/]+={0,2})'$/.exec(first)?.[1];
  if (!packed || packed.length > 512 * 1024 || packed.length % 4 !== 0) return new Map();
  try {
    const bytes = inflateSync(Buffer.from(packed, "base64"), { maxOutputLength: 1024 * 1024 });
    const texts = JSON.parse(bytes.toString("utf8"));
    if (!texts || typeof texts !== "object" || Array.isArray(texts)) return new Map();
    const messages = new Map();
    for (const [key, value] of Object.entries(texts)) {
      if (!/^\d{10}$/.test(key) || Number(key) < 2_000_000_000 || Number(key) > 0xffffffff || typeof value !== "string") continue;
      messages.set(Number(key), value);
    }
    return messages;
  } catch {
    return new Map();
  }
}

function salesTaxBase(program) {
  const line = loginData(program, "client_flags").split(/\r?\n/, 1)[0];
  if (!line.startsWith("_evesharper_flag_values = {") || !line.endsWith("}")) return null;
  const match = /(?:\{|, )'market-transaction-tax': (\d{1,2}(?:\.\d{1,6})?)(?=,|\})/.exec(line);
  return match && Number(match[1]) <= 50 ? Number(match[1]) / 100 : null;
}

function loginGrant(program, session) {
  const source = loginData(program, "gateway_ticket");
  const preamble = source.split(/\r?\n/, 5);
  const field = (line, name) => preamble[line]?.startsWith("_evesharper_gateway_" + name + " = ")
    ? preamble[line].split(" = ")[1] : null;
  const token = /^'([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)'$/.exec(field(0, "ticket"))?.[1];
  const seconds = Number(field(4, "renew_seconds"));
  if (!token || Number(field(1, "account")) !== session.userID || Number(field(2, "login")) !== session.clientID ||
      field(3, "port") !== "26003" || !validDelay(seconds)) return null;
  return { token, seconds };
}

function validDelay(seconds) {
  return Number.isSafeInteger(seconds) && seconds > 0 && seconds <= 2147483;
}

// A grant lives only in memory, on the authenticated Macho connection. A
// reconnect replaces all of that account's HTTP/2 streams, including notices.
function worldGateway(url, reset) {
  if (url !== WORLD_GATEWAY) throw new Error("World credentials require the local gateway.");
  const active = new Map();
  function bind(session, program) {
    const grant = loginGrant(program, session);
    const id = session.userID;
    const previous = active.get(id);
    if (previous) previous.stop();
    if (!grant || session.closed) return;
    const binding = { token: grant.token, salesTaxBase: salesTaxBase(program), stop };
    const messages = loginMessages(program);
    let timer;
    function stop() {
      clearTimeout(timer);
      messages.clear();
      if (active.get(id) !== binding) return;
      active.delete(id);
      reset(id);
    }
    function schedule(seconds) {
      timer = setTimeout(renew, seconds * 1000);
      timer.unref?.();
    }
    async function renew() {
      if (active.get(id) !== binding || session.closed) return;
      try {
        const result = await session.call("evesharperGatewayTicket", "RenewTicket", []);
        if (active.get(id) !== binding || session.closed) return;
        const token = Buffer.isBuffer(result?.[0]) ? result[0].toString("ascii") : result?.[0];
        const seconds = Number(result?.[1]);
        if (typeof token !== "string" || !/^[A-Za-z0-9_.-]+$/.test(token) || !validDelay(seconds)) return stop();
        binding.token = token;
        reset(id);
        schedule(seconds);
      } catch {
        if (active.get(id) === binding && !session.closed) schedule(300);
      }
    }
    active.set(id, binding);
    session.onClose(stop);
    schedule(grant.seconds);
    return { messages };
  }
  function headers(id) {
    const binding = active.get(id);
    if (!binding) throw new Error("The local gateway needs an active world login.");
    return { authorization: binding.token };
  }
  return { bind, headers, salesTaxBase: id => active.get(id)?.salesTaxBase ?? null,
    close: () => { for (const binding of active.values()) binding.stop(); } };
}

module.exports = { WORLD_GATEWAY, worldGateway };
