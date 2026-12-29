import { AU, centerOf, type Vec3 } from "../bridge/probeFormations.ts";
import { PROBE_STATE, formationOf, scanOf } from "../bridge/scannerWrites.ts";
import type { ScannerOperationsSnapshot, ScannerProbeOperation } from "./scannerCenter.ts";

type Probe = ScannerProbeOperation;
export interface ProbeMove {
  readonly probeID: number;
  readonly destination: Vec3;
  readonly rangeStep?: number;
}

// probeScannerPalette uses the lower middle value even with an even number of probes.
function median(values: number[]): number {
  return values.sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)] ?? 0;
}

export function probeSize(probes: readonly Probe[]): { step: number; label: string } {
  const step = median(probes.map(p => p.rangeStep));
  const au = median(probes.map(p => p.scanRange)) / AU;
  return { step, label: au > 0 ? `${Number(au.toFixed(au < 1 ? 2 : 0))} AU` : "" };
}

function idle(p: Probe): boolean {
  return p.state === PROBE_STATE.IDLE;
}

/** Keep the current shape, including any custom offsets, when centering on the ship. */
export function centerOnShip(probes: readonly Probe[], ship: Vec3): ProbeMove[] {
  if (!probes.length || !probes.every(idle) || !ship.every(Number.isFinite)) return [];
  const center = centerOf(probes.map(p => p.destination));
  return probes.map(({ probeID, destination: [x, y, z] }) => ({
    probeID, destination: [ship[0] + (x - center[0]), ship[1] + (y - center[1]), ship[2] + (z - center[2])],
  }));
}

// A slider drag is a series of doublings or halvings. Each increment must be possible
// for the entire formation. Only submit the last valid positions to the local tracker.
export function resizeFormation(probes: readonly Probe[], requested: number): ProbeMove[] {
  if (!Number.isInteger(requested) || requested < 1 || requested > 8 || !probes.length) return [];
  const difference = requested - median(probes.map(p => p.rangeStep));
  const active = probes.filter(idle);
  if (!difference || !active.length || Math.abs(difference) > 7) return [];
  const center = centerOf(active.map(p => p.destination));
  const factor = difference > 0 ? 2 : 0.5;
  let moves: ProbeMove[] = [];
  for (let i = 1; i <= Math.abs(difference); i++) {
    const scale = factor ** i;
    const steps = new Map<number, number>();
    for (const probe of probes) {
      const target = probe.scanRange * (idle(probe) ? scale : factor);
      const index = probe.rangeSteps?.findIndex(r => Math.abs(r - target) <= Math.max(1, Math.abs(target) * 1e-6));
      if (!(target > 0) || index === undefined || index < 0 || index > 7) return moves;
      steps.set(probe.probeID, index + 1);
    }
    moves = active.map(({ probeID, destination: [x, y, z] }) => ({
      probeID,
      destination: [center[0] + (x - center[0]) * scale, center[1] + (y - center[1]) * scale, center[2] + (z - center[2]) * scale],
      rangeStep: steps.get(probeID)!,
    }));
  }
  return moves;
}

export function probeControls(read: ScannerOperationsSnapshot | null) {
  const probes = read?.probes ?? [];
  const launch = probes.length === 0;
  const formation = read ? formationOf(read) : null;
  const primary = launch ? formation : read && scanOf(read);
  const ready = read?.inSpace && !read.scanning && probes.length > 0 && probes.every(idle);
  return {
    ...probeSize(probes),
    launch,
    unavailable: primary === null ? "Scanner unavailable" : "refusal" in primary ? primary.refusal : null,
    canForm: formation !== null && !("refusal" in formation),
    canCenter: !!ready,
    canResize: !!ready && probes.every(p => p.rangeSteps?.length),
  };
}
