"use strict";

// Probe Scanner palette, build 3724492. The client reads launch bonuses from
// the first deployed probe after its charge disappears from the fitting.
// Everything here is for display. RequestScans still uses the original KeyVal.
const SKILLS = [3412, 25739, 25810, 25811];
const IMPLANTS = new Set([27186, 27187, 27188, 27190, 27191, 27192, 27193, 27194, 27195,
  28808, 28809, 28810, 28811, 28812, 28813, 33971, 33972, 33973, 33974, 33975, 33976]);
const VIRTUE_SET = 1284;
const ratio = percent => 1 + percent / 100;
const product = values => values.reduce((a, b) => a * b, 1);
const combined = percents => (product(percents.map(ratio)) - 1) * 100;

function probePerformance({ typeID, bonuses, launcher, effectiveLevel, implantTypes, boosterTypes, typeAttribute, typeEffects }) {
  if (!bonuses) return null;
  const attr = (type, id) => {
    const value = typeAttribute(type, id);
    return Number.isFinite(value) ? value : 0;
  };
  const trained = SKILLS.map(id => [id, effectiveLevel(id)]);
  if (trained.some(([, level]) => !Number.isFinite(level))) return null;
  const implants = implantTypes.filter(id => IMPLANTS.has(id));
  const set = implants.map(id => attr(id, VIRTUE_SET)).filter(Boolean);
  const boosters = boosterTypes.flatMap(id => typeEffects(id)
    .filter(effect => effect.effectCategoryID === 0 && !effect.fittingUsageChanceAttributeID)
    .flatMap(effect => (effect.modifierInfo ?? []).map(row => [id, row.modifyingAttributeID])));

  function fromPilot(ids) {
    const skills = combined(trained.map(([type, level]) =>
      level * ids.reduce((sum, id) => sum + attr(type, id), 0)));
    const implant = combined(implants.flatMap(type => ids.map(id => attr(type, id))));
    const booster = combined(boosters.filter(([, id]) => ids.includes(id)).map(([type, id]) => attr(type, id)));
    return { skills, implants: implant * (set.length > 1 ? product(set) : 1), boosters: booster };
  }

  function launched(id, ids, factors) {
    const base = attr(typeID, id);
    if (base <= 0 || !factors) return null;
    const pilot = fromPilot(ids);
    const total = base * product([...Object.values(pilot), factors.modules, factors.ship].map(ratio));
    return { base, ...pilot, modules: factors.modules, ship: factors.ship, total };
  }

  function duration() {
    if (!launcher) return null;
    const base = attr(launcher.typeID, 73);
    const total = launcher.duration;
    if (base <= 0 || !Number.isFinite(total) || total <= 0) return null;
    const pilot = fromPilot([66]);
    // The launcher envelope gives the final cycle. Keep the remaining
    // fitting contribution together and preserve the authoritative duration.
    const fitting = (total / base / product(Object.values(pilot).map(ratio)) - 1) * 100;
    return Number.isFinite(fitting) ? { base, ...pilot, modules: fitting, ship: null, total } : null;
  }

  return {
    strength: launched(1371, [846, 1907], bonuses.strength),
    deviation: launched(1372, [1156, 1905], bonuses.deviation),
    duration: duration(),
  };
}

module.exports = { probePerformance };
