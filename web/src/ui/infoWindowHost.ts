import type { TabID } from "./tabs.ts";
import type { WindowRect } from "./windowResize.ts";

export interface PreviewInfoWindow {
  readonly id: "PortraitWindow" | "previewCharacterWnd" | "previewWnd";
  readonly label: string;
  readonly minimized: boolean;
  minimize(): void;
  restore(): void;
  close(): void;
}

/** A live cockpit surface; info content itself remains mounted at App level. */
export interface InfoWindowHost {
  readonly element: HTMLElement;
  readonly mobile: boolean;
  readonly minimizeCombatReports?: boolean;
  setPreviewWindows?(windows: readonly PreviewInfoWindow[]): void;
  topZ(): number;
  reveal(): void;
  closeTab?(id: TabID): void;
  readWindowPlace?(id: string): WindowRect | null;
  saveWindowPlace?(id: string, rect: WindowRect): void;
  toggleShipSkinr?(): void;
  openParagonHub?(shipTypeID: number): void;
  openStoreForTypes?(typeIDs: readonly number[]): void;
}
