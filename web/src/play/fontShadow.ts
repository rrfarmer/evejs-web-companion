/** carbonui.text.settings.font_shadow_enabled_setting. A denied storage
 * write still takes effect for the current pilot during this session. */
export function fontShadowPreferences(storage: () => Pick<Storage, "getItem" | "setItem"> = () => localStorage) {
  const transient = new Map<number, boolean>();
  const key = (pilot: number) => `companion.char.${pilot}.global_font_shadow_enabled`;
  return {
    read(pilot: number | null) {
      if (!pilot) return true;
      const active = transient.get(pilot);
      if (active !== undefined) return active;
      try { return storage().getItem(key(pilot)) !== "0"; } catch { return true; }
    },
    set(pilot: number | null, enabled: boolean) {
      if (!pilot) return;
      try {
        storage().setItem(key(pilot), enabled ? "1" : "0");
        transient.delete(pilot);
      } catch { transient.set(pilot, enabled); }
    },
  };
}
