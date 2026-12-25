// Orthographic camera conventions.
//
// World axes: +x east (right), +y south (front), +z up.
// Camera yaw 0 sits at +y (south) looking north, with +x on the right.
// Yaw grows toward the +x/east side. Elevation 0 is the horizon, 90 is top-down.

export type Vec3 = [number, number, number];

export type CameraPreset = "front" | "back" | "left" | "right" | "top" | "iso";

export interface CameraSpec {
  preset?: CameraPreset;
  yaw?: number;
  elevation?: number;
  target?: Vec3;
  scale?: number;
}

export const CAMERA_PRESETS: Record<CameraPreset, { yaw: number; elevation: number }> = {
  front: { yaw: 0, elevation: 0 },
  back: { yaw: 180, elevation: 0 },
  right: { yaw: 90, elevation: 0 },
  left: { yaw: 270, elevation: 0 },
  top: { yaw: 0, elevation: 90 },
  iso: { yaw: 45, elevation: 35.264389682754654 },
};

export const CAMERA_PRESET_NAMES = Object.keys(CAMERA_PRESETS) as CameraPreset[];

export interface CameraBasis {
  yaw: number;
  elevation: number;
  /** Unit vector from the camera toward the scene. */
  forward: Vec3;
  /** Unit screen-right vector. */
  right: Vec3;
  /** Unit screen-up vector. */
  up: Vec3;
}

export type CameraInput = CameraPreset | CameraSpec | undefined;

export function resolveCamera(input: CameraInput): { yaw: number; elevation: number; spec: CameraSpec } {
  if (input === undefined) {
    const p = CAMERA_PRESETS.iso;
    return { yaw: p.yaw, elevation: p.elevation, spec: {} };
  }
  if (typeof input === "string") {
    const p = CAMERA_PRESETS[input];
    if (!p) throw new Error(`unknown camera preset "${input}" — use ${CAMERA_PRESET_NAMES.join(", ")}`);
    return { yaw: p.yaw, elevation: p.elevation, spec: { preset: input } };
  }
  const spec = input;
  const base = spec.preset ? CAMERA_PRESETS[spec.preset] : undefined;
  if (spec.preset && !base) {
    throw new Error(`unknown camera preset "${spec.preset}" — use ${CAMERA_PRESET_NAMES.join(", ")}`);
  }
  const yawRaw = spec.yaw ?? base?.yaw ?? CAMERA_PRESETS.iso.yaw;
  const elevRaw = spec.elevation ?? base?.elevation ?? (spec.yaw !== undefined ? 0 : CAMERA_PRESETS.iso.elevation);
  if (!Number.isFinite(yawRaw)) throw new Error("camera yaw must be a finite number");
  if (!Number.isFinite(elevRaw)) throw new Error("camera elevation must be a finite number");
  if (elevRaw < 0 || elevRaw > 90) throw new Error("camera elevation must be between 0 and 90 degrees");
  const yaw = ((yawRaw % 360) + 360) % 360;
  return { yaw, elevation: elevRaw, spec };
}

export function cameraBasis(yawDeg: number, elevationDeg: number): CameraBasis {
  const yaw = (yawDeg * Math.PI) / 180;
  const elev = (elevationDeg * Math.PI) / 180;
  const sy = Math.sin(yaw);
  const cy = Math.cos(yaw);
  const se = Math.sin(elev);
  const ce = Math.cos(elev);
  // Direction from target toward the camera.
  const toCam: Vec3 = [sy * ce, cy * ce, se];
  const forward: Vec3 = [-toCam[0], -toCam[1], -toCam[2]];
  const right: Vec3 = [cy, -sy, 0];
  // up = forward × right
  const up: Vec3 = [
    forward[1] * right[2] - forward[2] * right[1],
    forward[2] * right[0] - forward[0] * right[2],
    forward[0] * right[1] - forward[1] * right[0],
  ];
  return { yaw: yawDeg, elevation: elevationDeg, forward, right, up };
}
