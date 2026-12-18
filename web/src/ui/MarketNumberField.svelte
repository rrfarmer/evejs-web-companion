<script lang="ts">
  // carbonui's SingleLineEditInteger and SingleLineEditFloat as the market's windows have them: 32 high (24 in a menu),
  // the number grouped while it is not being typed, a pair of arrows at the right, and the arrow keys and the wheel step it.
  let { value = $bindable(), min = 0, max = null, decimals = 0, width = 95, label, compact = false, autofocus = false, disabled = false, onchange }: {
    value: number; min?: number; max?: number | null; decimals?: number; width?: number; label: string; compact?: boolean;
    autofocus?: boolean; disabled?: boolean; onchange?: (value: number) => void;
  } = $props();

  let field = $state<HTMLInputElement | null>(null);
  let typed = $state<string | null>(null);
  const shown = $derived(typed ?? value.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }));

  function within(next: number): number {
    const fixed = decimals === 0 ? Math.trunc(next) : Number(next.toFixed(decimals));
    return Math.max(min, max === null ? fixed : Math.min(max, fixed));
  }
  function set(next: number): void {
    const held = within(next);
    if (held === value) return;
    value = held;
    onchange?.(held);
  }
  function type(text: string): void {
    typed = text.replace(decimals === 0 ? /[^\d,\s-]/g : /[^\d.,\s-]/g, "");
    const read = Number(typed.replace(/[,\s]/g, ""));
    if (typed.trim() !== "" && Number.isFinite(read)) set(read);
  }
  function step(by: number): void {
    typed = null;
    set(value + by);
  }
  $effect(() => {
    if (autofocus) { field?.focus(); field?.select(); }
  });
</script>

<span class="number-field" class:compact style:width={`${width}px`}>
  <input bind:this={field} class="client-field" type="text" inputmode="decimal" aria-label={label} {disabled} value={shown}
    oninput={(event) => type(event.currentTarget.value)}
    onfocus={(event) => event.currentTarget.select()}
    onblur={() => (typed = null)}
    onwheel={(event) => { if (document.activeElement === field) { event.preventDefault(); step(event.deltaY < 0 ? 1 : -1); } }}
    onkeydown={(event) => {
      if (event.key === "ArrowUp" || event.key === "ArrowDown") { event.preventDefault(); step(event.key === "ArrowUp" ? 1 : -1); }
    }} />
  <span class="arrows" aria-hidden="true">
    <button type="button" tabindex="-1" {disabled} onclick={() => step(1)}></button>
    <button type="button" tabindex="-1" {disabled} onclick={() => step(-1)}></button>
  </span>
</span>

<style>
  .number-field { position: relative; display: inline-block; flex: none; }
  .number-field input.client-field { width: 100%; padding-right: 20px; }
  .number-field.compact input.client-field { height: 24px; font-size: 12px; padding: 0 16px 0 4px; }
  .arrows { position: absolute; right: 4px; top: 50%; transform: translateY(-50%); display: grid; gap: 2px; }
  .arrows button { display: block; width: 12px; height: 7px; min-width: 0; min-height: 0; padding: 0; border: 0; border-radius: 0; background: none; box-shadow: none; cursor: pointer; }
  .arrows button::before { content: ""; display: block; margin: 1px auto; width: 0; height: 0; border: 4px solid transparent; border-top: 0; border-bottom: 5px solid rgba(255, 255, 255, 0.6); }
  .arrows button:last-child::before { transform: rotate(180deg); }
  .arrows button:hover::before { border-bottom-color: #fff; }
</style>
