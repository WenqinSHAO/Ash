// Orthographic camera conventions.
//
// World axes: +x east (right), +y south (front), +z up.
// Camera yaw 0 sits at +y (south) looking north, with +x on the right.
// Yaw grows toward the +x/east side. Elevation ranges from -90 (below) through 0 (level) to 90 (top).

export type Vec3 = [number, number, number];

export type CameraPreset = "front" | "back" | "left" | "right" | "top" | "bottom" | "iso";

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
  bottom: { yaw: 0, elevation: -90 },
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
  if (elevRaw < -90 || elevRaw > 90) throw new Error("camera elevation must be between -90 and 90 degrees");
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

// --- perspective / walkthrough camera --------------------------------------

// Studio and its pick rays must share the same clipping plane.
export const STUDIO_FAR_M = 300;
export const ILLUSTRATED_FAR_M = 1600;

export const DEFAULT_PERSPECTIVE_FOV = 70;

export interface PerspectiveCameraSpec {
  /** Eye position in world coordinate units (metres / metersPerUnit). */
  eye: Vec3;
  /** Same yaw convention as the orthographic camera: 0 looks north (-y), grows toward east. */
  yaw: number;
  /** Look up/down in degrees: 0 horizon, positive looks up. */
  pitch?: number;
  /** Vertical field of view in degrees (default 70). */
  fov?: number;
  near?: number;
  far?: number;
}

export interface ResolvedPerspectiveCamera {
  eye: Vec3;
  yaw: number;
  pitch: number;
  fov: number;
  near: number;
  far: number;
}

export function resolvePerspectiveCamera(input: PerspectiveCameraSpec): ResolvedPerspectiveCamera {
  if (!input || !Array.isArray(input.eye) || input.eye.length !== 3 || !input.eye.every((n) => typeof n === "number" && Number.isFinite(n))) {
    throw new Error("perspective eye must be [x, y, z] finite numbers");
  }
  if (!Number.isFinite(input.yaw)) throw new Error("perspective yaw must be a finite number");
  const pitch = input.pitch ?? 0;
  if (!Number.isFinite(pitch)) throw new Error("perspective pitch must be a finite number");
  if (pitch < -90 || pitch > 90) throw new Error("perspective pitch must be between -90 and 90 degrees");
  const fov = input.fov ?? DEFAULT_PERSPECTIVE_FOV;
  if (!Number.isFinite(fov) || fov < 10 || fov > 150) throw new Error("perspective fov must be between 10 and 150 degrees");
  const near = input.near ?? 0.001;
  const far = input.far ?? 1e12;
  if (!Number.isFinite(near) || near < 0) throw new Error("perspective near must be >= 0");
  if (!Number.isFinite(far) || far <= near) throw new Error("perspective far must be > near");
  return {
    eye: [input.eye[0], input.eye[1], input.eye[2]],
    yaw: ((input.yaw % 360) + 360) % 360,
    pitch,
    fov,
    near,
    far,
  };
}

export interface PerspectiveBasis {
  /** Unit view direction. */
  forward: Vec3;
  /** Unit screen-right vector (horizontal). */
  right: Vec3;
  /** Unit screen-up vector. */
  up: Vec3;
}

export function perspectiveBasis(yawDeg: number, pitchDeg: number): PerspectiveBasis {
  const yaw = (yawDeg * Math.PI) / 180;
  const pitch = (pitchDeg * Math.PI) / 180;
  const sy = Math.sin(yaw), cy = Math.cos(yaw);
  const sp = Math.sin(pitch), cp = Math.cos(pitch);
  const forward: Vec3 = [-sy * cp, -cy * cp, sp];
  const right: Vec3 = [cy, -sy, 0];
  // up = forward × right
  const up: Vec3 = [
    forward[1] * right[2] - forward[2] * right[1],
    forward[2] * right[0] - forward[0] * right[2],
    forward[0] * right[1] - forward[1] * right[0],
  ];
  return { forward, right, up };
}

/**
 * Ray direction through a pixel centre. Pixel coordinates use the image
 * convention (px right, py down); `ndcX`/`ndcY` are in [-1, 1] with +y up.
 */
export function perspectiveRayDirection(
  basis: PerspectiveBasis,
  fovDeg: number,
  aspect: number,
  ndcX: number,
  ndcY: number,
): Vec3 {
  const t = Math.tan(((fovDeg * Math.PI) / 180) / 2);
  const x = ndcX * t * aspect;
  const y = ndcY * t;
  const dx = basis.forward[0] + basis.right[0] * x + basis.up[0] * y;
  const dy = basis.forward[1] + basis.right[1] * x + basis.up[1] * y;
  const dz = basis.forward[2] + basis.right[2] * x + basis.up[2] * y;
  const len = Math.hypot(dx, dy, dz) || 1;
  return [dx / len, dy / len, dz / len];
}

// Diagonal 35 mm equivalence preserves the framing convention across crops
// and portrait rotation. The renderer always consumes a vertical angle.
const frameDiagonal = Math.hypot(36,24);
export function verticalFov(focalMm:number,aspect:number) {
  if(!Number.isFinite(focalMm) || focalMm<=0 || !Number.isFinite(aspect) || aspect<=0)
    throw Error("Provide a positive 35 mm equivalent focal length and aspect ratio.");
  return Math.atan(frameDiagonal/(2*focalMm*Math.hypot(1,aspect)))*360/Math.PI;
}

export function equivalentLens(fov:number,aspect:number) {
  if(!Number.isFinite(fov) || !(fov>0 && fov<180) || !Number.isFinite(aspect) || aspect<=0)
    throw Error("Provide a vertical field of view and positive aspect ratio.");
  return frameDiagonal/(2*Math.tan(fov*Math.PI/360)*Math.hypot(1,aspect));
}
