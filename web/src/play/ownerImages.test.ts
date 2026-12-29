import assert from "node:assert/strict";
import test from "node:test";
import { allianceLogoUrl, flightImageServer, portraitPublished, portraitUrl, remoteImageUrl } from "../ui/ownerImages.ts";

test("the local flight profile accepts only EveSharper's configured loopback image origin", () => {
  const local = "http://127.0.0.1:26001";
  assert.equal(flightImageServer(local), local + "/");
  assert.equal(portraitUrl(flightImageServer(local), 140000001, 97), local + "/Character/140000001_128.jpg");
  for (const source of [null, "", "  ", "/images", "https://example.invalid", "https://127.0.0.1:26001",
    "http://127.0.0.1:26500", "http://127.0.0.1:26001.example.invalid", "http://user@127.0.0.1:26001",
    "http://127.0.0.1:26001@outside.invalid", "blob:http://127.0.0.1:26001/image", local + "?q=x", local + "#part"]) {
    assert.equal(flightImageServer(source), null);
  }
});

test("flight portraits, corporation logos and alliance logos reject an empty or external host before creating an image", t => {
  const prior = Object.getOwnPropertyDescriptor(globalThis, "location");
  t.after(() => {
    if (prior) Object.defineProperty(globalThis, "location", prior);
    else Reflect.deleteProperty(globalThis, "location");
  });
  Object.defineProperty(globalThis, "location", { value: { pathname: "/fly" }, configurable: true });
  assert.equal(portraitUrl("", 140000001, 32), null);
  assert.equal(remoteImageUrl("https://example.invalid", "Corporation", 98000001, 64, ".png"), null);
  assert.equal(allianceLogoUrl("http://127.0.0.1:26001", 99000001), "http://127.0.0.1:26001/Alliance/99000001_128.png");
  const base = "http://127.0.0.1:26001";
  const other = portraitUrl(base, 140000002, 32);
  portraitPublished(140000001);
  const url = portraitUrl(base, 140000001, 32)!;
  assert.match(url, /^http:\/\/127\.0\.0\.1:26001\/Character\/140000001_32\.jpg\?v=\d+$/);
  assert.equal(portraitUrl(base, 140000001, 256), url.replace("32.jpg", "256.jpg"));
  assert.equal(portraitUrl(base, 140000002, 32), other);
  assert.equal(portraitUrl("https://example.invalid", 140000001, 32), null);
  portraitPublished(140000001);
  assert.notEqual(portraitUrl(base, 140000001, 32), url);
});
