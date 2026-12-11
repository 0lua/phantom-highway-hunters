export function joystickVector(dx: number, dy: number, radius = 56) {
  const rawX = dx / Math.max(1, radius);
  const rawY = dy / Math.max(1, radius);
  const length = Math.hypot(rawX, rawY);
  const scale = length > 1 ? 1 / length : 1;
  const strafe = rawX * scale;
  const forward = -rawY * scale;
  return { forward, strafe, run: length > .88 };
}
export function mergeMoveInput(keyForward: number, keyStrafe: number, touchForward: number, touchStrafe: number) {
  const forward = Math.max(-1, Math.min(1, keyForward + touchForward));
  const strafe = Math.max(-1, Math.min(1, keyStrafe + touchStrafe));
  const length = Math.hypot(forward, strafe);
  return length > 1 ? { forward: forward / length, strafe: strafe / length } : { forward, strafe };
}
// --- Fase 1: olhar ao redor (a pé e dirigindo) ---
// Sensibilidade do arraste de mira no toque (radianos por pixel arrastado).
export const TOUCH_LOOK_SENSITIVITY = { yaw: .0075, pitch: .005 };
export const PITCH_LIMITS = { min: -.25, max: .7 };
// Dirigindo, o arraste não gira o carro: ele desloca a câmera ao redor do
// carro (offset de yaw/pitch), limitado para não perder a estrada de vista.
export const CAMERA_OFFSET_LIMITS = { yaw: 2.4, pitchMin: -.35, pitchMax: .6 };
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
/** A pé: arrastar gira o olhar do personagem. */
export function lookDrag(yaw: number, pitch: number, dx: number, dy: number) {
  return {
    yaw: yaw - dx * TOUCH_LOOK_SENSITIVITY.yaw,
    pitch: clamp(pitch + dy * TOUCH_LOOK_SENSITIVITY.pitch, PITCH_LIMITS.min, PITCH_LIMITS.max),
  };
}
/** Dirigindo: arrastar desloca a câmera ao redor do carro, com limites. */
export function cameraOffsetDrag(offsetYaw: number, offsetPitch: number, dx: number, dy: number) {
  return {
    yaw: clamp(offsetYaw - dx * TOUCH_LOOK_SENSITIVITY.yaw, -CAMERA_OFFSET_LIMITS.yaw, CAMERA_OFFSET_LIMITS.yaw),
    pitch: clamp(offsetPitch + dy * TOUCH_LOOK_SENSITIVITY.pitch, CAMERA_OFFSET_LIMITS.pitchMin, CAMERA_OFFSET_LIMITS.pitchMax),
  };
}
/** Ao soltar o arraste, o offset da câmera volta suavemente para trás do carro. */
export function decayCameraOffset(offsetYaw: number, offsetPitch: number, dt: number, rate = 1.6) {
  const k = Math.exp(-rate * Math.max(0, dt));
  const yaw = offsetYaw * k; const pitch = offsetPitch * k;
  return { yaw: Math.abs(yaw) < .001 ? 0 : yaw, pitch: Math.abs(pitch) < .001 ? 0 : pitch };
}
