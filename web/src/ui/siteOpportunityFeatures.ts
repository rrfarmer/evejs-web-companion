import { MERCENARY_FEATURE } from "./mercenaryOpportunities.ts";

export const SITE_FEATURE_VISIBILITY = new Map<string, string | null>([
  ["feature_combat_anomalies", "VisibilityCombatAnomalies"],
  ["feature_ore_anomalies", "VisibilityOreAnomalies"],
  ["feature_ice_belts", "VisibilityIceBelts"],
  ["feature_homefront_operations", "VisibilityHomefrontOperations"],
  ["feature_cosmic_signatures", null],
  ["feature_escalation_dungeon", "VisibilityEscalations"],
  ["feature_factional_warfare", "VisibilityFactionalWarfare"],
  ["feature_pirate_insurgencies", "VisibilityPirateInsurgencies"],
  [MERCENARY_FEATURE, "VisibilityMercenaryDen"],
]);
