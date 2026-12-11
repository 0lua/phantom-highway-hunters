// Decisão pura de orientação/toque (Fase 1 — celular jogável).
// Sem React/Three: quem lê matchMedia e aplica o resultado é a UI
// (src/game/ui/Orientation.tsx) através da store.
//
// Regra escolhida: em aparelho de toque (any-pointer: coarse) o jogo é
// feito para a horizontal. Se o aparelho estiver em retrato durante a
// partida, o jogo PAUSA e mostra o aviso "gire o aparelho" — a simulação
// nunca roda escondida atrás do aviso. Ao voltar para a horizontal, se a
// pausa foi causada pela orientação, o jogo retoma sozinho. Pausa manual,
// diário aberto, tela de resultado e menu não são bloqueados (são telas
// que o jogador consegue usar em retrato).
export type OrientationMode = 'menu' | 'playing' | 'paused' | 'dead';
export type OrientationInput = {
  /** Aparelho com toque (any-pointer: coarse). */
  coarse: boolean;
  /** Tela em retrato (altura maior que a largura). */
  portrait: boolean;
  mode: OrientationMode;
  /** A pausa atual foi causada pela orientação (não pelo jogador). */
  autoPaused: boolean;
  /** Diário de caça aberto (usável em retrato). */
  journal: boolean;
  /** Tela de "caso encerrado" aberta (usável em retrato). */
  hasResult: boolean;
};
export type OrientationDecision = {
  /** Mostrar o aviso "gire o aparelho" por cima do jogo pausado. */
  blocked: boolean;
  action: 'pause' | 'resume' | 'none';
};
export function orientationDecision(input: OrientationInput): OrientationDecision {
  const { coarse, portrait, mode, autoPaused, journal, hasResult } = input;
  const inGame = mode === 'playing' || (mode === 'paused' && autoPaused);
  const blocked = coarse && portrait && inGame && !journal && !hasResult;
  if (blocked && mode === 'playing') return { blocked: true, action: 'pause' };
  if (!blocked && autoPaused && mode === 'paused' && !journal && !hasResult && !(coarse && portrait)) {
    return { blocked: false, action: 'resume' };
  }
  return { blocked, action: 'none' };
}
/** Os controles de toque aparecem sempre que houver toque, sem depender da trava de orientação. */
export function showTouchControls(coarse: boolean, mode: OrientationMode, hasResult: boolean) {
  return coarse && mode === 'playing' && !hasResult;
}
