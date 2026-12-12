// Estado de entrada por quadro (teclado/mouse/toque), fora do React para
// não gerar render a cada movimento. A cena lê daqui a cada frame.
//
// Modos (pedidos do Paulo): a fonte discreta é o store (useGame.cameraMode /
// useGame.aimLocked, p/ UI reagir); aqui fica o espelho por quadro que a
// cena/simulação leem sem assinar o React. Quem alterna é
// useGame.toggleCameraMode()/toggleAimLock(), que mantêm os dois em sincronia.
// - cameraMode 'third' | 'first': terceira/primeira pessoa (botão Câmera / V).
//   O viewmodel/posicionamento da primeira pessoa consome este estado.
// - aimLocked: modo travado/mira (botão Travar / tecla T; segurar o botão
//   direito do mouse trava temporariamente via aimHeld). Travado, o corpo
//   gira junto com a câmera e WASD/joystick vira strafe de shooter.
export type CameraMode = 'third' | 'first';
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
  /** Pinch zoom (Roblox): multiplicador da distância da câmera. */
  camZoom: 1,
  /** Último instante (performance.now) em que houve arraste de mira. */
  lastLookAt: 0,
  // Câmera GTA: dedo da mira ainda na tela (segurando sem mexer não pode
  // recentralizar/decaiar o offset por baixo do dedo).
  lookHeld: false,
  // Segurando Atirar (toque) ou botão do mouse: mira por cima do ombro.
  // No desktop, segurar o botão direito também trava a mira (temporário).
  aimHeld: false,
  /** Espelho de useGame.cameraMode (ver comentário no topo). */
  cameraMode: 'third' as CameraMode,
  /** Espelho de useGame.aimLocked: modo travado/mira ligado (toggle). */
  aimLocked: false,
};
// Não limpa cameraMode/aimLocked: são toggles de modo, não estado de dedo —
// soltar o toque/pausar não pode destravar a mira nem trocar a câmera.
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
