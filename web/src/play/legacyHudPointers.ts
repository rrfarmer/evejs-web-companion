import { FITTING_POINTERS, type UiPointerTarget } from "./uiPointer.ts";

// Pointer links contain the exact, case-sensitive control name from uniqueNameConst.
export const HUD_POINTERS = {
  center: "unique_UI_hudCenter",
  health: "unique_UI_shipHealth",
  readout: "unique_UI_hudReadout",
  capacitor: "unique_UI_CapacitorContainer",
  stop: "unique_UI_StopButton",
  fullSpeed: "unique_UI_setFullspeed",
  safety: "unique_UI_SafetyButton",
  settings: "unique_UI_hudSettingsMenu",
  buttons: "unique_UI_hudButtons",
  cargo: "unique_UI_inFlightCargoBtn",
  autopilot: "unique_UI_inFlightAutopilotBtn",
  scanner: "unique_UI_inFlightScannerBtn",
  tacticalOverlay: "unique_UI_inFlightTacticalBtn",
  orbit: "unique_UI_cameraButtonOrbit",
  pov: "unique_UI_cameraButtonPOV",
  tactical: "unique_UI_cameraButtonTactical",
  sensorSetting: "unique_UI_sensorOverlaySetting",
  sensorOverlay: "unique_UI_sensorOverlay",
  slots: "unique_UI_slotsContainer",
  group: "unique_UI_groupWeapons",
  fighters: "unique_UI_fighterToggle",
  release: "unique_UI_releaseControl",
} as const;

export const HUD_TARGETS: readonly UiPointerTarget[] = [
  { name: HUD_POINTERS.center, label: "Ship HUD - Center Dial" },
  { name: HUD_POINTERS.health, label: "Ship HUD - Ship Health" },
  { name: HUD_POINTERS.readout, label: "Ship HUD - Health Readout" },
  { name: HUD_POINTERS.capacitor, label: "Ship HUD - Capacitor" },
  { name: HUD_POINTERS.stop, label: "Ship HUD - Stop Ship" },
  { name: HUD_POINTERS.fullSpeed, label: "Ship HUD - Full Speed" },
  { name: HUD_POINTERS.safety, label: "Ship HUD - Safety" },
  { name: HUD_POINTERS.settings, label: "Ship HUD - HUD Options" },
  { name: HUD_POINTERS.buttons, label: "Ship HUD - Utility Buttons" },
  { name: HUD_POINTERS.cargo, label: "Ship HUD - Holds and Bays" },
  { name: HUD_POINTERS.autopilot, label: "Ship HUD - Autopilot" },
  { name: HUD_POINTERS.scanner, label: "Ship HUD - Scanner" },
  { name: HUD_POINTERS.tacticalOverlay, label: "Ship HUD - Tactical Overlay" },
  { name: HUD_POINTERS.orbit, label: "Ship HUD - Orbit Camera" },
  { name: HUD_POINTERS.pov, label: "Ship HUD - First Person Camera" },
  { name: HUD_POINTERS.tactical, label: "Ship HUD - Tactical Camera" },
  { name: HUD_POINTERS.sensorSetting, label: "Ship HUD - Display Sensor Overlay", parent: HUD_POINTERS.settings },
  { name: HUD_POINTERS.sensorOverlay, label: "Ship HUD - Sensor Overlay", parent: HUD_POINTERS.sensorSetting },
  { name: HUD_POINTERS.slots, label: "Ship HUD - Module Slots" },
  { name: HUD_POINTERS.group, label: "Ship HUD - Group Weapons", parent: FITTING_POINTERS.equipment },
  { name: HUD_POINTERS.fighters, label: "Ship HUD - Toggle Fighter Controls" },
  { name: HUD_POINTERS.release, label: "Ship HUD - Release Control" },
];

// Both the standalone windows and the scanner palettes in the solar system
// map use the same names. When closed, each points back to the HUD scanner.
export const SCANNER_POINTERS = {
  directional: "unique_UI_DscanWnd",
  probe: "unique_UI_probeScanner",
  primary: "unique_UI_probeScannerRefresh",
} as const;

export const SCANNER_TARGETS: readonly UiPointerTarget[] = [
  { name: SCANNER_POINTERS.directional, label: "Directional Scanner", parent: HUD_POINTERS.scanner },
  { name: SCANNER_POINTERS.probe, label: "Probe Scanner", parent: HUD_POINTERS.scanner },
  { name: SCANNER_POINTERS.primary, label: "Probe Scanner - Launch or Analyze", parent: HUD_POINTERS.scanner },
];
