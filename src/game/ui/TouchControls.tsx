import { useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { ArrowBigUp, BookOpen, Circle, Crosshair, Flashlight, Hand, Pause, RefreshCw, Repeat2 } from 'lucide-react';
import { controls, resetTouchControls } from '../controls';
import { cameraOffsetDrag, joystickVector, lookDrag } from '../sim/input';
import { WEAPONS } from '../sim/content';
import { cycleWeapon, fire, interact, laySalt, nearbyInteraction, reloadWeapon } from '../sim/engine';
import { useGame } from '../store';
import { roadAudio } from '../audio/mixer';
import { Button } from '@/components/ui/button';

// Fase 1 — controles de toque completos.
// Aparecem sempre que houver toque (CSS: any-pointer: coarse), sem depender
// da trava de orientação. Joystick fixo no canto inferior esquerdo
// (empurrar até a borda = correr; dirigindo = acelerar/frear e virar),
// arrastar na metade direita gira a câmera (dirigindo, desloca a câmera ao
// redor do carro) e botões grandes para todas as ações do teclado.
// As zonas ignoram o mouse: num notebook com tela de toque, o mouse
// continua funcionando como no desktop.
export function TouchControls() {
  useGame(g => g.revision); const g = useGame.getState(); const s = g.sim;
  const stickId = useRef<number | null>(null); const lookId = useRef<number | null>(null);
  const lookLast = useRef({ x: 0, y: 0 });
  const stickBase = useRef<HTMLDivElement>(null); const stickKnob = useRef<HTMLDivElement>(null);
  const active = s.mode === 'playing' && s.result === null;
  useEffect(() => {
    if (!active) { stickId.current = null; lookId.current = null; resetTouchControls(); }
    return () => resetTouchControls();
  }, [active]);
  if (!active) return null;

  const stickCenter = () => {
    const rect = stickBase.current?.getBoundingClientRect();
    return rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, radius: rect.width / 2 } : { x: 0, y: 0, radius: 56 };
  };
  const moveStickTo = (clientX: number, clientY: number) => {
    const center = stickCenter();
    const dx = clientX - center.x; const dy = clientY - center.y;
    const vector = joystickVector(dx, dy, center.radius);
    controls.touchForward = vector.forward; controls.touchStrafe = vector.strafe; controls.touchRun = vector.run;
    const length = Math.hypot(dx, dy); const scale = length > center.radius ? center.radius / length : 1;
    if (stickKnob.current) stickKnob.current.style.transform = `translate(${dx * scale}px, ${dy * scale}px)`;
    if (stickBase.current) stickBase.current.classList.toggle('touch-stick-running', vector.run);
  };
  const resetStick = (e?: ReactPointerEvent<HTMLDivElement>) => {
    if (e && stickId.current !== e.pointerId) return;
    stickId.current = null; controls.touchForward = 0; controls.touchStrafe = 0; controls.touchRun = false;
    if (stickKnob.current) stickKnob.current.style.transform = 'translate(0px, 0px)';
    if (stickBase.current) stickBase.current.classList.remove('touch-stick-running', 'touch-stick-active');
  };
  const startStick = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' || stickId.current !== null) return;
    e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); stickId.current = e.pointerId;
    if (stickBase.current) stickBase.current.classList.add('touch-stick-active');
    moveStickTo(e.clientX, e.clientY);
  };
  const moveStick = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (stickId.current !== e.pointerId) return;
    e.preventDefault(); moveStickTo(e.clientX, e.clientY);
  };
  const startLook = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' || lookId.current !== null) return;
    e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); lookId.current = e.pointerId;
    lookLast.current = { x: e.clientX, y: e.clientY }; controls.lastLookAt = performance.now();
  };
  const moveLook = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (lookId.current !== e.pointerId) return;
    e.preventDefault();
    const dx = e.clientX - lookLast.current.x; const dy = e.clientY - lookLast.current.y;
    if (s.driving) {
      const offset = cameraOffsetDrag(controls.camYawOffset, controls.camPitchOffset, dx, dy);
      controls.camYawOffset = offset.yaw; controls.camPitchOffset = offset.pitch;
    } else {
      const look = lookDrag(controls.yaw, controls.pitch, dx, dy);
      controls.yaw = look.yaw; controls.pitch = look.pitch;
    }
    controls.lastLookAt = performance.now();
    lookLast.current = { x: e.clientX, y: e.clientY };
  };
  const endLook = (e: ReactPointerEvent<HTMLDivElement>) => { if (lookId.current === e.pointerId) lookId.current = null; };

  const press = (fn: () => void) => (e: ReactPointerEvent<HTMLButtonElement>) => {
    e.preventDefault(); e.stopPropagation(); fn();
  };
  const shoot = () => {
    roadAudio.start(); s.player.yaw = controls.yaw;
    if (fire(s, controls.yaw)) roadAudio.shot(s.weapon); g.refresh();
  };
  // Fase 3: cicla as 5 armas mesmo durante a recarga (cancela a recarga);
  // antes o botão ficava desabilitado e parecia não responder no celular.
  const swapWeapon = () => { cycleWeapon(s); roadAudio.tone(520, .06); g.refresh(); };
  const action = nearbyInteraction(s);
  const jumpHandlers = {
    onPointerDown: press(() => { controls.touchJump = true; }),
    onPointerUp: () => { controls.touchJump = false; },
    onPointerCancel: () => { controls.touchJump = false; },
    onPointerLeave: () => { controls.touchJump = false; },
    onContextMenu: (e: ReactPointerEvent<HTMLButtonElement>) => e.preventDefault(),
  };
  return <div className="touch-controls" aria-label="Controles de toque">
    <div className="touch-move-zone" aria-label="Área do joystick" onPointerDown={startStick} onPointerMove={moveStick} onPointerUp={resetStick} onPointerCancel={resetStick} onLostPointerCapture={resetStick} />
    <div className="touch-look-zone" aria-label="Área de mira" onPointerDown={startLook} onPointerMove={moveLook} onPointerUp={endLook} onPointerCancel={endLook} onLostPointerCapture={endLook} />
    <div ref={stickBase} className="touch-stick-base" aria-hidden="true">
      <div ref={stickKnob} className="touch-stick-knob" />
      <span className="touch-stick-label">{s.driving ? 'Dirigir' : 'Andar'}</span>
    </div>
    <div className="touch-cluster">
      <Button variant="gameGhost" className="touch-action-interact" aria-label={action ?? 'Ação'} disabled={!action}
        onPointerDown={press(() => { if (interact(s) === 'save') g.save(); g.refresh(); })}>
        <Hand /><span>{action ?? 'Ação'}</span>
      </Button>
      <div className="touch-action-buttons">
        <Button variant="gameGhost" aria-label="Diário de caça" onPointerDown={press(() => g.toggleJournal())}><BookOpen /><span>Diário</span></Button>
        <Button variant="gameGhost" aria-label="Pausar jogo" onPointerDown={press(() => g.pause())}><Pause /><span>Pausa</span></Button>
        <Button variant="gameGhost" aria-label={s.flashlight ? 'Desligar lanterna' : 'Ligar lanterna'} className={s.flashlight ? 'touch-toggle-on' : ''}
          onPointerDown={press(() => { s.flashlight = !s.flashlight; g.refresh(); })}><Flashlight /><span>Lanterna</span></Button>
        <Button variant="gameGhost" aria-label="Traçar círculo de sal" disabled={s.driving || s.saltCount <= 0}
          onPointerDown={press(() => { laySalt(s); g.refresh(); })}><Circle /><span>Sal</span><small>{s.saltCount} círculos</small></Button>
        <Button variant="gameGhost" aria-label="Pular" disabled={s.driving} {...jumpHandlers}><ArrowBigUp /><span>Pular</span></Button>
        <Button variant="gameGhost" aria-label="Recarregar arma" disabled={s.driving || WEAPONS[s.weapon].melee || s.reload > 0}
          onPointerDown={press(() => { reloadWeapon(s); g.refresh(); })}><RefreshCw /><span>Recarga</span></Button>
        <Button variant="gameGhost" aria-label="Trocar arma" disabled={s.driving}
          onPointerDown={press(swapWeapon)}><Repeat2 /><span>Arma</span><small>{WEAPONS[s.weapon].short}</small></Button>
        <Button variant="gameGhost" className="touch-fire" aria-label="Atirar" disabled={s.driving}
          onPointerDown={press(shoot)}><Crosshair /><span>Atirar</span></Button>
      </div>
    </div>
  </div>;
}
