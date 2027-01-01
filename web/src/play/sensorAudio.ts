import { playUiEvent, stopUiSound } from "./uiAudio.ts";

/** These two Wwise events loop under their own names, outside the usual
 * _play / _stop naming convention. Cancel a pending decode as well as
 * stopping the layers which have already reached Web Audio. */
export function sensorAudio(play = playUiEvent, stop = stopUiSound) {
  let sweep: AbortController | null = null;
  let hover: { id: string; controller: AbortController } | null = null;
  function stopSweep() {
    if (!sweep) return;
    sweep.abort();
    sweep = null;
    stop("ui_scanner_start");
  }
  return {
    cue(name: string) {
      if (name === "ui_scanner_start") {
        stopSweep();
        sweep = new AbortController();
        void play(name, sweep.signal);
      } else if (name === "ui_scanner_stop") {
        stopSweep();
        void play(name, undefined, { playStopCue: true });
      } else void play(name);
    },
    retire(id: string) {
      if (hover?.id === id) this.pointAt(null);
    },
    pointAt(site: { id: string; sound: string } | null) {
      if (site?.id === hover?.id) return;
      if (hover) {
        hover.controller.abort();
        hover = null;
        stop("ui_scanner_mouseover");
        if (!site) void play("ui_scanner_mouseover_stop");
      }
      if (site) {
        const abort = new AbortController();
        hover = { id: site.id, controller: abort };
        void play(site.sound, abort.signal);
        void play("ui_scanner_state_difficulty_easy", abort.signal);
        void play("ui_scanner_mouseover", abort.signal);
      }
    },
  };
}
