export const CAMERA_SLIDERS = [
  { key: "cameraSensitivity", label: "CameraSensitivity", fallback: "Camera Sensitivity", limit: 5,
    low: "Slow", high: "Fast", hint: "Adjust how far the camera turns when you drag." },
  { key: "cameraInertia", label: "CameraInertia", fallback: "Camera Inertia", limit: 3,
    low: "Smooth", high: "Stiff", hint: "Adjust how quickly the view responds to input." },
] as const;

/** The negative half of each slider is reciprocal, with normal response at zero. */
export function cameraMultiplier(value: number) {
  return value < 0 ? 1 / (1 - value) : 1 + value;
}

type CameraControls = Record<typeof CAMERA_SLIDERS[number]["key"], number>;

export function normalizeCameraSliders(settings: CameraControls) {
  for (const { key, limit } of CAMERA_SLIDERS) {
    const value = settings[key];
    settings[key] = Number.isFinite(value) ? Math.max(-limit, Math.min(value, limit)) : 0;
  }
}
