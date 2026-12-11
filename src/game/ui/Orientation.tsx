import { useEffect, useRef } from 'react';
import { Expand, RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useGame } from '../store';

// Fase 1 — horizontal no celular.
// Ao iniciar/continuar/renascer (sempre a partir do toque do jogador),
// pedimos tela cheia + trava na horizontal. Nem todo navegador permite
// (ex.: iPhone/Safari não trava a orientação): nesse caso quem protege o
// jogador é o guardião abaixo — em retrato o jogo pausa com o aviso
// "gire o aparelho" e retoma sozinho ao voltar para a horizontal.
// A simulação nunca roda escondida atrás do aviso.
export async function requestLandscape(): Promise<boolean> {
  let fullscreen = Boolean(document.fullscreenElement);
  try {
    if (!fullscreen) { await document.documentElement.requestFullscreen(); fullscreen = true; }
  } catch { /* Sem tela cheia: o aviso em retrato é a alternativa. */ }
  try {
    const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    if (orientation.lock) await orientation.lock('landscape');
  } catch { /* Nem todo navegador permite bloquear a orientação. */ }
  return fullscreen && window.innerWidth >= window.innerHeight;
}

function isCoarse() { return window.matchMedia('(any-pointer: coarse)').matches; }
function isPortrait() { return window.innerHeight > window.innerWidth; }

/** Vigia orientação e tela cheia; pausa/retoma conforme a decisão pura. */
function useOrientationGuard() {
  const revision = useGame(g => g.revision);
  const wasFullscreen = useRef(false);
  useEffect(() => {
    const evaluate = () => {
      const g = useGame.getState();
      g.applyOrientation(isCoarse(), isPortrait());
      // Auto-cura: estado preso (colisor, NaN, tela inconsistente) nunca
      // pode bloquear o movimento para sempre.
      g.recover();
    };
    evaluate();
    const coarseQuery = window.matchMedia('(any-pointer: coarse)');
    const portraitQuery = window.matchMedia('(orientation: portrait)');
    const onFullscreenChange = () => {
      const fullscreen = Boolean(document.fullscreenElement);
      const exited = wasFullscreen.current && !fullscreen;
      wasFullscreen.current = fullscreen;
      evaluate();
      // Sair da tela cheia no meio da caçada (celular) pausa o jogo;
      // o botão "Voltar à caçada" pede a horizontal de novo no toque.
      const g = useGame.getState();
      if (exited && isCoarse() && g.sim.mode === 'playing' && g.sim.result === null && !g.journal) g.pause();
    };
    const onVisibility = () => { if (document.visibilityState === 'visible') evaluate(); };
    coarseQuery.addEventListener('change', evaluate);
    portraitQuery.addEventListener('change', evaluate);
    window.addEventListener('resize', evaluate);
    window.addEventListener('orientationchange', evaluate);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('visibilitychange', onVisibility);
    // Rede de segurança: mesmo se um evento de rotação/retorno se perder
    // (ou o rAF travar), orientação e auto-cura reavaliam a cada segundo —
    // pausa de orientação sempre retoma quando a causa some.
    const watchdog = setInterval(evaluate, 1000);
    return () => {
      coarseQuery.removeEventListener('change', evaluate);
      portraitQuery.removeEventListener('change', evaluate);
      window.removeEventListener('resize', evaluate);
      window.removeEventListener('orientationchange', evaluate);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('visibilitychange', onVisibility);
      clearInterval(watchdog);
    };
  }, []);
  // Reavalia quando o estado do jogo muda (iniciar, fechar diário, resultado…).
  useEffect(() => {
    const g = useGame.getState();
    g.applyOrientation(isCoarse(), isPortrait());
    g.recover();
  }, [revision]);
}

export function OrientationNotice() {
  useOrientationGuard();
  const blocked = useGame(g => g.orientationBlocked);
  const mode = useGame(g => g.sim.mode);
  if (blocked) {
    return <div className="orientation-notice" role="alert">
      <RotateCw aria-hidden="true" />
      <span className="eyebrow">ESTRADA SOBRENATURAL</span>
      <h2>Gire o aparelho para jogar</h2>
      <p>A caçada foi feita para a tela na horizontal. O jogo está pausado e continua de onde parou assim que você girar.</p>
      <Button variant="gamePrimary" onClick={() => void requestLandscape()}><Expand />Tentar tela cheia</Button>
    </div>;
  }
  // No menu em retrato, só um aviso discreto: o menu continua usável e o
  // toque em "Novo Jogo"/"Continuar" pede a horizontal.
  if (mode === 'menu') {
    return <div className="portrait-hint" role="note"><RotateCw aria-hidden="true" /><span>Para jogar, gire o aparelho para a horizontal.</span></div>;
  }
  return null;
}
