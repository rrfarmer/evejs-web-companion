"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { Readable } = require("node:stream");
const { crc32 } = require("node:zlib");
const { catalogueCheckpoint, readLocalCatalogue } = require("../src/gamePort/catalogueCheckpoint");

const bytes = Buffer.from("local data");
const checksum = crc32(bytes);
const version = { major: 1, patch: 44 };
const path = "/elysian-eve/achievements/catalog.achv?v=1.0.44";
const map = "/elysian-eve/map-tags/latest.maptags?v=1.0.44";
const titles = "/elysian-eve/character-titles/latest.chti?lang=en&v=1.0.44";
const reply = (route, crc = { crc: checksum }) => ({
  statusCode: 200, payload: { checkpoint: { version, crc, url: "https://localhost" + route } },
});

test("match each versioned catalogue to its own route and reject changed bytes", () => {
  for (const [asset, route] of [["achievementDefinitions", path], ["mapTags", map], ["characterTitleDefinitions", titles]]) {
    const result = catalogueCheckpoint(reply(route), asset, true);
    assert.equal(result.path, route);
    result.verify(bytes);
    assert.throws(() => result.verify(Buffer.from([1])), /CRC/);
  }
  assert.throws(() => catalogueCheckpoint(reply(map), "achievementDefinitions", true), /location/);
  assert.throws(() => catalogueCheckpoint(reply(path, {}), "achievementDefinitions", true), /CRC/);
  assert.throws(() => catalogueCheckpoint(reply(map, {}), "mapTags", true), /CRC/);
  assert.throws(() => catalogueCheckpoint(reply(titles, null), "characterTitleDefinitions", true), /CRC/);
  catalogueCheckpoint(reply(titles, {}), "characterTitleDefinitions", true).verify(bytes);
  assert.equal(catalogueCheckpoint(reply(path), "achievementDefinitions", false).path, undefined);
});

test("a bad status, wrong authority, or stray path never becomes a request", () => {
  assert.throws(() => catalogueCheckpoint({ statusCode: 403 }, "mapTags", true), /403/);
  for (const url of ["https://example.invalid" + path, "https://localhost:7777" + path, "https://localhost" + path + "&x=1",
      "https://localhost/other/.." + path, "https://localhost" + path + "0"]) {
    const answer = reply(path);
    answer.payload.checkpoint.url = url;
    assert.throws(() => catalogueCheckpoint(answer, "achievementDefinitions", true), /location/);
  }
  const answer = reply(path);
  answer.payload.checkpoint.version = { major: "1" };
  assert.throws(() => catalogueCheckpoint(answer, "achievementDefinitions", true), /version/);
});

test("catalogue reads stay on the loopback asset port and reject redirects and oversized replies", async t => {
  let status = 200, chunks = [bytes];
  const get = t.mock.method(http, "get", (options, handle) => {
    assert.equal(options.hostname, "127.0.0.1");
    assert.equal(options.port, 26001);
    assert.equal(options.path, path);
    assert.equal(options.agent, false);
    const response = Object.assign(Readable.from(chunks), { statusCode: status, headers: { location: "https://example.invalid/" } });
    handle(response);
    return response;
  });
  assert.deepEqual(await readLocalCatalogue(path), bytes);
  status = 302;
  await assert.rejects(readLocalCatalogue(path), /302/);
  status = 200;
  chunks = [Buffer.alloc(4 * 1024 * 1024), bytes];
  await assert.rejects(readLocalCatalogue(path), /4 MiB/);
  assert.equal(get.mock.callCount(), 3);
});
