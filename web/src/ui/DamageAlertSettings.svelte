<script lang="ts">
  // The HUD options' Damage Alert Settings (shipUI.ShowNotifySettingsWindow: notifySettingsWindow.NotifySettingsWindow),
  // a row for each of the shield, armour, hull, capacitor and cargo hold (ConstructLayout, its list of names from the
  // compiled module: the decompiled text prints their places): whether it alerts, a checkbox showing the notification's
  // defaultStatus where never set, and its threshold, a slider from 0 to 1 whose hint is its percentage
  // (GetSliderHint). What they change is store/notifySettings.ts, which the HUD's alerts go by (shipAlert.ts).
  import type { ClientStore } from "../store/clientStore.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import {
    HEALTH_NOTIFICATIONS,
    healthNotificationSettings,
    setHealthNotificationEnabled,
    setHealthNotificationThreshold,
  } from "../store/notifySettings.ts";

  // ThreeJS supplies its own window frame. The standalone rack owns its close button.
  let { store, onClose, onPreview }: {
    store: ClientStore;
    onClose?: () => void;
    onPreview?: (soundEvent: string) => void;
  } = $props();

  // svelte-ignore state_referenced_locally
  const words = store.words;
  const kept = healthNotificationSettings;
  const said = (label: string, own: string): string => $words.templates[label] || own;
  /** UI/Common/Formatting/Percentage of a share. */
  function percentage(share: number): string {
    const template = $words.templates["UI/Common/Formatting/Percentage"];
    return typeof template === "string" && template !== ""
      ? plainText(formatTemplate(template, { percentage: Math.round(share * 100) }, { nameOf: (_kind, id) => String(id) }))
      : `${Math.round(share * 100)}%`;
  }
  const OWN: Readonly<Record<string, string>> = {
    shield: "Alert below this much shield",
    armour: "Alert below this much armor",
    hull: "Alert below this much hull",
    capacitor: "Alert below this much capacitor",
    cargoHold: "Alert below this much free cargo room",
  };
</script>

<div class={onClose ? "damage-alerts" : "flight-alerts"} role={onClose ? "dialog" : "group"} aria-label={said("UI/Inflight/NotifySettingsWindow/DamageAlertSettings", "Ship health alerts")}>
  {#if onClose}
    <div class="damage-alerts-head">
      <span>{said("UI/Inflight/NotifySettingsWindow/DamageAlertSettings", "Ship health alerts")}</span>
      <button type="button" class="damage-alerts-close" aria-label="Close" onclick={onClose}>✕</button>
    </div>
  {/if}
  {#each HEALTH_NOTIFICATIONS as notification (notification.name)}
    {@const setting = $kept[notification.name]}
    {@const threshold = setting.threshold ?? notification.defaultThreshold}
    {@const hint = percentage(threshold)}
    <div class="damage-alerts-row">
      <label class="damage-alerts-check">
        <input type="checkbox" checked={setting.enabled ?? notification.defaultStatus}
          onchange={(event) => {
            const enabled = event.currentTarget.checked;
            setHealthNotificationEnabled(notification.name, enabled);
            if (enabled) onPreview?.(notification.soundEvent);
          }} />
        {said(notification.label, OWN[notification.name] ?? notification.name)}
      </label>
      <input type="range" min="0" max="1" step="0.01" value={threshold} title={hint} aria-valuetext={hint}
        aria-label={said(notification.label, OWN[notification.name] ?? notification.name)}
        oninput={(event) => setHealthNotificationThreshold(notification.name, Number(event.currentTarget.value))} />
      {#if !onClose}<span class="threshold" aria-hidden="true">{hint}</span>{/if}
    </div>
  {/each}
</div>

<style>
  .flight-alerts {
    container-type: inline-size;
    font-size: 12px;
    color: var(--color-text-bright, #e0e5e7);
    accent-color: var(--theme-focus, #58a7bf);
  }
  .flight-alerts .damage-alerts-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(80px, 40%) 38px;
    align-items: center;
    gap: 6px;
    min-height: 26px;
  }
  .flight-alerts .damage-alerts-check {
    display: flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
    line-height: 1.15;
  }
  .flight-alerts input { cursor: pointer; margin: 0; min-height: 0; }
  .flight-alerts input[type="range"] { width: 100%; min-width: 0; height: 22px; padding: 0; }
  .flight-alerts .threshold { text-align: right; font-variant-numeric: tabular-nums; }
  @container (width < 335px) {
    .flight-alerts .damage-alerts-row { grid-template-columns: minmax(0, 1fr) 38px; gap: 2px 6px; }
    .flight-alerts .damage-alerts-check { grid-column: 1 / -1; }
  }
</style>
