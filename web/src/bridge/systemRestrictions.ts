// eveuniverse.solar_systems, idCheckers and the local 3724492 system
// content. Zarzakh alone disables probes and sets dscanRange to zero.
export const ZARZAKH = 30_100_000;

export function isAbyssalSystem(id: number | null): boolean {
  return id !== null && id >= 32_000_000 && id <= 32_999_999;
}

export function isVoidSystem(id: number | null): boolean {
  return id !== null && id >= 34_000_000 && id <= 34_999_999;
}

export function isEmptySystem(id: number | null): boolean {
  return isAbyssalSystem(id) || isVoidSystem(id) || (id !== null && id >= 36_000_000 && id <= 36_999_999);
}

export function probeScannerSuppressed(id: number | null): boolean {
  return id === ZARZAKH;
}

/** is_sensor_overlay_suppressed combines the system's probe restriction with empty space. */
export function sensorOverlaySuppressed(id: number | null): boolean {
  return probeScannerSuppressed(id) || isEmptySystem(id);
}

export function directionalScannerSuppressed(id: number | null): boolean {
  return isEmptySystem(id) || id === ZARZAKH;
}
