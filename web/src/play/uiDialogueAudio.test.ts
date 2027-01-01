import { test } from "node:test";
import assert from "node:assert/strict";
import { playUiEvent, wwiseId } from "./uiAudio.ts";

test("only completed voice media advances dialogue, including a cue mixed with a separate effect", async () => {
  const original = globalThis.AudioContext, oldFetch = globalThis.fetch;
  const events = {
    [wwiseId("voc_mix_play")]: [["voice-en/1.ogg"], ["effects/2.ogg"]],
    [wwiseId("voc_incomplete_play")]: [["voice-en/missing.ogg"], ["effects/2.ogg"]],
    [wwiseId("voc_partial_play")]: [["effects/2.ogg"]],
  };
  class Source extends EventTarget {
    playbackRate = { value: 0 };
    onended?: () => void;
    connect(next: unknown) { return next; }
    start() { live.add(this); }
    stop() {
      live.delete(this);
      this.onended?.();
      this.dispatchEvent(new Event("ended"));
    }
  }
  const live = new Set<Source>();
  class Audio {
    state = "running";
    createBufferSource() { return new Source(); }
    createGain() { return { gain: { value: 0 }, connect() {} }; }
    async decodeAudioData() { return {}; }
  }
  const tick = () => new Promise<void>(resolve => setImmediate(resolve));
  const finish = () => { for (const clip of live) clip.stop(); };
  let advanced = 0;
  const options = { voice: true, onVoiceEnded() { advanced++; } };
  try {
    globalThis.AudioContext = Audio as unknown as typeof AudioContext;
    globalThis.fetch = async path => {
      if (typeof path !== "string" || !path.startsWith("/client-assets/audio/")) throw Error("expected local media");
      if (path.endsWith("/missing.ogg")) throw Error("missing");
      return new Response(JSON.stringify(path.endsWith("/events.json") ? events : {}));
    };
    const mixed = playUiEvent("voc_mix_play", undefined, options);
    await tick();
    assert.equal(live.size, 2);
    [...live][0]!.stop();
    await tick();
    assert.equal(advanced, 0);
    finish();
    await mixed;
    assert.equal(advanced, 1);
    for (const name of ["voc_incomplete_play", "voc_partial_play"]) {
      const incomplete = playUiEvent(name, undefined, options);
      await tick();
      assert.equal(live.size, 1);
      finish();
      await incomplete;
      assert.equal(advanced, 1, "an effect alone cannot end a spoken line");
    }
    const cancel = new AbortController();
    const interrupted = playUiEvent("voc_mix_play", cancel.signal, options);
    await tick();
    assert.equal(live.size, 2);
    cancel.abort();
    assert.equal(live.size, 0);
    await interrupted;
    assert.equal(advanced, 1);
  } finally {
    finish();
    globalThis.AudioContext = original;
    globalThis.fetch = oldFetch;
  }
});
