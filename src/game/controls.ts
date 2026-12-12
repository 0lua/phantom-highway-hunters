// Estado de entrada por quadro (teclado/mouse/toque), fora do React para
// não gerar render a cada movimento. A cena lê daqui a cada frame.
export const controls = {
  keys: new Set<string>(),
  yaw: Math.PI,
  pitch: .12,
  touchForward: 0,
  touchStrafe: 0,
  touchRun: false,
  touchJump: false,
  // Fase 1: dirigindo, o arraste de mira desloca a câmera ao redor do
  // carro (offset), sem girar o carro. Ao soltar, volta suavemente a 0.
  camYawOffset: 0,
  camPitchOffset: 0,
  /** Último instante (performance.now) em que houve arraste de mira. */
  lastLookAt: 0,
  // Câmera GTA: dedo da mira ainda na tela (segurando sem mexer não pode
  // recentralizar/decaiar o offset por baixo do dedo).
  lookHeld: false,
  // Segurando Atirar (toque) ou botão do mouse: mira por cima do ombro.
  aimHeld: false,
};
export function resetTouchControls() {
  controls.touchForward = 0;
  controls.touchStrafe = 0;
  controls.touchRun = false;
  controls.touchJump = false;
  controls.lookHeld = false;
  controls.aimHeld = false;
}
export function resetCameraOffset() {
  controls.camYawOffset = 0;
  controls.camPitchOffset = 0;
}
