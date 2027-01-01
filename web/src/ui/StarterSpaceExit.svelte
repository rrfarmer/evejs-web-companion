<script module lang="ts">
  const labels = {
    header: "Notifications/SafeSpace/exitDialogHeader",
    body: "Notifications/SafeSpace/exitDialogBody",
    war: "Notifications/SafeSpace/exitDialogWarWarning",
    stay: "Notifications/SafeSpace/exitDialogButtonStay",
    jump: "Notifications/SafeSpace/exitDialogButtonJump",
  };
  export const EXIT_WORDS = Object.values(labels);
</script>

<script lang="ts">
  import { onMount, tick } from "svelte";
  import { clientTexture } from "./skillGroupIcons.ts";

  let { atWar, word, answer }: {
    atWar: boolean;
    word: (key: string, fallback: string) => string;
    answer: (jump: boolean) => void;
  } = $props();

  let modal: HTMLDialogElement;
  let stay: HTMLButtonElement;
  let choices = $state(false);
  const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let closing = $state(false);
  let finish: ReturnType<typeof setTimeout> | undefined;

  // safespace.client.exit_dialog. The pilot can decline during the opening,
  // but an accidental click through an invisible Jump button cannot move the ship.
  function choose(jump: boolean) {
    if (closing || (jump && !choices)) return;
    closing = true;
    finish = setTimeout(() => answer(jump), reduced ? 0 : 500);
  }

  onMount(() => {
    modal.showModal();
    const ready = setTimeout(async () => {
      choices = true;
      await tick();
      if (!closing && modal?.open) stay.focus({ preventScroll: true });
    }, reduced ? 0 : atWar ? 3100 : 2800);
    return () => {
      clearTimeout(ready);
      clearTimeout(finish);
      modal?.close();
    };
  });
</script>

<dialog bind:this={modal} class="client-dialog starter-exit" class:closing data-in-front="true" role="alertdialog"
  data-dialog="ConfirmLeaveStarterSpace" aria-labelledby="exit-heading" aria-describedby="exit-body"
  oncancel={event => { event.preventDefault(); choose(false); }}>
  <div class="art" aria-hidden="true">
    <img src={clientTexture("res:/UI/Texture/classes/StarterSpace/exit_dialog_circle.png")} alt="" />
    {#if !reduced}
      <video muted playsinline autoplay src="/client-res/video/dialogs/starterspace/exit_dialog_opening.webm"></video>
    {/if}
  </div>
  <div class="content">
    <h1 id="exit-heading">{word(labels.header, "Leaving Exordium")}</h1>
    <p id="exit-body">{word(labels.body, "Outside starter space, other pilots can attack your ship. You can return to Exordium later.")}</p>
    {#if atWar}<div class="war">{word(labels.war, "Your corporation is at war")}</div>{/if}
    <div class="choices" class:ready={choices}>
      <button type="button" bind:this={stay} disabled={!choices || closing} onclick={() => choose(false)}>{word(labels.stay, "Stay")}</button>
      <button type="button" class="jump" disabled={!choices || closing} onclick={() => choose(true)}>
        <img src={clientTexture("res:/ui/texture/eveicon/control_icons/jump_to_16px.png")} alt="" />
        {word(labels.jump, "Jump")}
      </button>
    </div>
  </div>
</dialog>

<style>
  .starter-exit { inset: 0; width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; padding: 0;
    border: 0; color: #edf6ff; background: transparent; font: inherit; isolation: isolate; overflow: auto; }
  .starter-exit::backdrop { background: #04121dd4; backdrop-filter: blur(18px); animation: reveal .6s both; }
  .art { position: fixed; inset: 0; overflow: hidden; pointer-events: none; display: grid; place-items: center; z-index: -1; }
  .art > * { position: absolute; width: min(750px, 125vmin); }
  .art img { opacity: .2; animation: circle-in 1.5s 1s both, rotate 87s linear infinite; }
  .art video { width: min(1400px, 235vmin); mix-blend-mode: screen; }
  .content { box-sizing: border-box; width: min(96%, 780px); padding: max(20px, calc(50dvh - 58px)) 12px 32px;
    margin: auto; text-align: center; text-shadow: 0 1px 5px #000; }
  h1 { margin: 0; min-height: 100px; display: grid; align-items: center; color: #70f0e3; text-wrap: balance;
    font-size: clamp(26px, 6vw, 64px); line-height: 1; text-shadow: 0 0 16px #35ffe480; animation: reveal .5s 1.8s both; }
  p { max-width: 450px; margin: 20px auto; font-size: 16px; line-height: 1.38; white-space: pre-line; text-wrap: pretty;
    animation: reveal .7s 2.4s both; }
  .war { padding: 6px 14px; margin: 10px auto; max-width: 228px; color: #ffbf6b; background: #462d18db;
    border-left: 2px solid currentColor; animation: reveal .7s 2.8s both; }
  .choices { display: flex; max-width: 350px; gap: 24px; margin: 20px auto 0; visibility: hidden; }
  .choices.ready { visibility: visible; animation: reveal .7s both; }
  .choices button { display: flex; align-items: center; justify-content: center; gap: 6px; flex: 1; height: 42px;
    background: #214052de; border: 1px solid #9fd7e980; color: white; font: inherit; font-size: 15px; cursor: pointer; }
  .choices button:first-child { clip-path: polygon(0 0, 100% 0, 100% 100%, 9px 100%, 0 calc(100% - 9px)); }
  .choices .jump { color: white; background: #105477; border-color: #58c7ea; }
  .choices button:hover { filter: brightness(1.45); }
  .choices button:focus-visible { outline: 2px solid #a1f7ff; outline-offset: -3px; }
  .starter-exit.closing { animation: reveal .3s reverse both; }
  .starter-exit.closing::backdrop { animation: conceal .5s both; }
  @keyframes reveal { from { opacity: 0; } to { opacity: 1; } }
  @keyframes conceal { to { opacity: 0; } }
  @keyframes circle-in { from { opacity: 0; } to { opacity: .2; } }
  @keyframes rotate { to { transform: rotate(1turn); } }
  @media (max-height: 685px), (max-width: 540px) {
    .content { padding-top: max(20px, calc(50dvh - 174px)); }
    h1 { min-height: auto; }
  }
  @media (prefers-reduced-motion: reduce) {
    .starter-exit, .starter-exit::backdrop, .starter-exit * { animation: none !important; }
  }
</style>
