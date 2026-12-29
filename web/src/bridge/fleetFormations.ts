/** The formation indices and distance steps in evefleet.const, in metres. */
export const FORMATION_SKILL = 57317;
export const FORMATION_DISTANCE_SKILL = 57318;
export const FORMATION_SPACING = [1_000, 2_000, 3_000, 4_000, 5_000, 10_000] as const;
export const FORMATION_SIZE = [10_000, 20_000, 30_000, 40_000, 50_000, 100_000] as const;
export const FORMATION_LABELS = "UI/Fleet/FleetFormations/";
export const FLEET_FORMATIONS = ["Point", "Sphere", "Plane", "Wall", "Arrow", "Relative"].map((name, id) => ({
  name, id, usesSize: id >= 1 && id <= 4, usesSpacing: id >= 2 && id <= 4,
  short: FORMATION_LABELS + name, title: FORMATION_LABELS + name + "Formation",
  description: FORMATION_LABELS + name + "FormationDescription",
  icon: `res:/UI/Texture/classes/Fleet/FleetFormations/${name.toLowerCase()}Formation.png`,
}));

export interface FleetFormation {
  readonly formationType: number;
  readonly formationSpacing: number;
  readonly formationSize: number;
}
export const DEFAULT_FLEET_FORMATION: FleetFormation = Object.freeze({
  formationType: 0, formationSpacing: FORMATION_SPACING[0], formationSize: FORMATION_SIZE[0],
});

export interface FormationLevels { readonly shape: number; readonly distance: number }
export function formationLevels(skills: readonly { typeID: number; level: number }[] | null): FormationLevels {
  function level(id: number) {
    const value = skills?.find(s => s.typeID === id)?.level;
    return value && Number.isInteger(value) ? Math.max(0, Math.min(5, value)) : 0;
  }
  return { shape: level(FORMATION_SKILL), distance: level(FORMATION_DISTANCE_SKILL) };
}

/** evefleet.client.util clamps each choice independently. Hidden controls retain their values
 * because michelle sends all three integers even for Point, Sphere and Relative. */
export function allowedFormation(request: FleetFormation, levels: FormationLevels): FleetFormation {
  const shape = Number.isSafeInteger(request.formationType) ? Math.max(0, request.formationType) : 0;
  function distance(value: number, options: readonly number[]) {
    const index = options.indexOf(value);
    return index >= 0 && index <= levels.distance ? value : options[levels.distance]!;
  }
  return {
    formationType: Math.min(shape, levels.shape),
    formationSpacing: distance(request.formationSpacing, FORMATION_SPACING),
    formationSize: distance(request.formationSize, FORMATION_SIZE),
  };
}

export function formationInfo(selection: FleetFormation) {
  return FLEET_FORMATIONS[selection.formationType] ?? FLEET_FORMATIONS[0]!;
}
