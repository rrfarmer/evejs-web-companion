"use strict";

const { crc32 } = require("node:zlib");
const http = require("node:http");

// Reconstruct a known route from the version fields. No address in a reply
// is ever opened. The local ImageServer serves these alongside portraits.
const routes = {
  achievementDefinitions: "/elysian-eve/achievements/catalog.achv?v=",
  characterTitleDefinitions: "/elysian-eve/character-titles/latest.chti?lang=en&v=",
  mapTags: "/elysian-eve/map-tags/latest.maptags?v=",
};
const uint32 = value => Number.isInteger(value) && value >= 0 && value <= 0xffffffff;

function catalogueCheckpoint(answer, asset, versioned) {
  if (answer.statusCode !== 200) throw new Error(`The gateway refused the catalogue request (status ${answer.statusCode}).`);
  const checkpoint = answer.payload?.checkpoint;
  const version = checkpoint?.version;
  const parts = [version?.major ?? 0, version?.minor ?? 0, version?.patch ?? 0];
  if (!Object.hasOwn(routes, asset) || !version || !parts.every(uint32)) {
    throw new Error("The gateway did not supply a valid catalogue version.");
  }
  const name = parts.join(".");
  const path = versioned ? routes[asset] + name : undefined;
  if (versioned && checkpoint.url !== "https://localhost" + path) {
    throw new Error("The catalogue location does not match the local version.");
  }
  // CharacterTitleGateway publishes the protocol's unchecked Checksum (an
  // empty message). Achievement and map checkpoints always include a CRC.
  const crc = checkpoint.crc?.crc;
  const unchecked = versioned && asset === "characterTitleDefinitions" &&
    checkpoint.crc != null && (crc == null || crc === 0);
  if (!unchecked && !uint32(crc)) throw new Error("The gateway did not supply a valid catalogue CRC.");
  return {
    key: `${name}:${crc ?? ""}`,
    path,
    verify(bytes) {
      if (!unchecked && crc32(bytes) !== crc) throw new Error("The catalogue does not match the checkpoint CRC.");
    },
  };
}

function readLocalCatalogue(path) {
  return new Promise((resolve, reject) => {
    // No proxy, redirects, cookies or pilot credentials.
    const request = http.get({
      hostname: "127.0.0.1", port: 26001, path, agent: false, signal: AbortSignal.timeout(10_000),
    }, response => {
      response.on("error", reject);
      if (response.statusCode !== 200) {
        reject(new Error(`The local catalogue endpoint answered ${response.statusCode}.`));
        response.destroy();
        return;
      }
      const chunks = [];
      let size = 0;
      response.on("data", chunk => {
        size += chunk.length;
        if (size > 4 * 1024 * 1024) response.destroy(new Error("The catalogue exceeds 4 MiB."));
        else chunks.push(chunk);
      });
      response.on("end", () => resolve(Buffer.concat(chunks, size)));
    });
    request.on("error", reject);
  });
}

module.exports = { catalogueCheckpoint, readLocalCatalogue };
