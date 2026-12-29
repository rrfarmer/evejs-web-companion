import { allowedFormation, DEFAULT_FLEET_FORMATION, formationLevels, type FleetFormation } from "../bridge/fleetFormations.ts";
import type { ClientStore } from "../store/clientStore.ts";
import { createSignal, type ReadableSignal } from "../store/signals.ts";

const keys = {
  formationType: "setFleetFormation",
  formationSpacing: "setFleetFormationSpacing",
  formationSize: "setFleetFormationSize",
} as const;
const fields = Object.keys(keys) as (keyof FleetFormation)[];
const equal = (a: FleetFormation, b: FleetFormation) => fields.every(k => a[k] === b[k]);

/** settings.char.ui belongs to a pilot, including across leaving and rejoining a fleet. */
export function fleetFormationSettings(
  store: Pick<ClientStore, "station" | "skills">,
  read: (key: string) => string | null, write: (key: string, value: string) => void,
) {
  const selected = createSignal(DEFAULT_FLEET_FORMATION, equal);
  let pilot: number | null = null;
  let saved = DEFAULT_FLEET_FORMATION;

  function save(next: FleetFormation) {
    for (const field of fields) if (next[field] !== saved[field]) write(keys[field], String(next[field]));
    saved = next;
    selected.set(next);
  }
  function refresh() {
    const id = store.station.get().online?.characterID ?? null;
    if (pilot !== id) {
      pilot = id;
      const readNumber = (field: keyof FleetFormation) => Number(read(keys[field]) ?? DEFAULT_FLEET_FORMATION[field]);
      saved = pilot === null ? DEFAULT_FLEET_FORMATION : {
        formationType: readNumber("formationType"),
        formationSpacing: readNumber("formationSpacing"),
        formationSize: readNumber("formationSize"),
      };
    }
    const skills = store.skills.get().skills;
    // A missing skill snapshot during a session transition must not overwrite the saved values.
    if (pilot === null || skills === null) selected.set(DEFAULT_FLEET_FORMATION);
    else save(allowedFormation(saved, formationLevels(skills)));
    return selected.get();
  }

  const fleetFormation: ReadableSignal<FleetFormation> = {
    get: refresh,
    subscribe(listener) {
      const station = store.station.subscribe(refresh);
      const skills = store.skills.subscribe(refresh);
      const value = selected.subscribe(listener);
      return () => { value(); skills(); station(); };
    },
  };
  function keepFleetFormation(change: Partial<FleetFormation>) {
    const before = refresh();
    const skills = store.skills.get().skills;
    if (pilot === null || !skills) return;
    const next = { ...before, ...change };
    if (equal(next, allowedFormation(next, formationLevels(skills)))) save(next);
  }
  function needsFormationSkills() {
    refresh();
    return pilot !== null && store.skills.get().skills === null && !equal(saved, DEFAULT_FLEET_FORMATION);
  }
  return { fleetFormation, keepFleetFormation, needsFormationSkills };
}
