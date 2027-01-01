/** carbonui.text.settings. The expanded five choices keep the observed
 * 14 px body and 12 px small labels at Medium. The extra sizes were added
 * after Small, Medium and Large, so the saved IDs are not in visual order. */
export const CLIENT_FONT_SIZES = [
  { id: 4, offset: -2, name: "Tiny",   label: "UI/SystemMenu/GeneralSettings/FontSizeExtraSmall" },
  { id: 1, offset: -1, name: "Small",  label: "UI/SystemMenu/GeneralSettings/FontSizeSmall" },
  { id: 2, offset:  0, name: "Medium", label: "UI/SystemMenu/GeneralSettings/FontSizeMedium" },
  { id: 3, offset:  1, name: "Large",  label: "UI/SystemMenu/GeneralSettings/FontSizeLarge" },
  { id: 5, offset:  2, name: "Huge",   label: "UI/SystemMenu/GeneralSettings/FontSizeExtraLarge" },
] as const;
export type ClientFontSize = typeof CLIENT_FONT_SIZES[number];

const key = "companion.public.ui.clientFontSize";
type StorageForFont = () => Pick<Storage, "getItem" | "setItem">;

export function clientFontSize(id: number): ClientFontSize {
  return CLIENT_FONT_SIZES.find(option => option.id === id) ?? CLIENT_FONT_SIZES[2];
}

export function readClientFontSize(storage: StorageForFont = () => localStorage): ClientFontSize {
  try { return clientFontSize(Number(storage().getItem(key))); }
  catch { return clientFontSize(2); }
}

export function saveClientFontSize(id: number, storage: StorageForFont = () => localStorage): ClientFontSize {
  const option = clientFontSize(id);
  try { storage().setItem(key, String(option.id)); } catch { /* Applies for this session. */ }
  return option;
}
