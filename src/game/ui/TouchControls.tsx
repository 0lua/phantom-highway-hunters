import { useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { ArrowBigUp, BookOpen, Circle, Crosshair, Flashlight, Hand, Octagon, Pause, RefreshCw, Repeat2 } from 'lucide-react';
import { controls, resetTouchControls } from '../controls';
import { cameraOffsetDrag, joystickVector, lookDrag, TouchPointerTracker, POINTER_CANCEL_GRACE_MS, type PointerOutcome, type TouchRole } from '../sim/input';
import { WEAPONS } from '../sim/content';
import { cycleWeapon, fire, interact, laySalt, nearbyInteraction, reloadWeapon, toggleFlashlight } from '../sim/engine';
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
//
// Correção (travamento ao trocar de arma): os ponteiros NÃO são mais
// rastreados por handlers no elemento de cada zona com um único pointerId.
// Segurar o joystick e tocar Arma/HUD com o outro dedo podia gerar
// pointercancel/perda de captura do dedo do joystick; o input zerava e
// nenhum move seguinte era aceito, então o personagem parava de andar com
// o dedo ainda na tela. Agora um TouchPointerTracker (sim/input.ts) ouve
// todos os ponteiros na janela: dedo de botão nunca rouba nem zera
// joystick/mira, cancelamento segura o vetor por uma graça e o próximo
// move com o dedo na tela re-adquire o papel, segundo dedo na zona assume
// se o principal soltar e move desconhecido dentro da zona é adotado.
export function TouchControls() {
  useGame(g => g.revision); const g = useGame.getState(); const s = g.sim;
  const tracker = useRef<TouchPointerTracker | null>(null);
  if (!tracker.current) tracker.current = new TouchPointerTracker();
  const expiryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stickBase = useRef<HTMLDivElement>(null); const stickKnob = useRef<HTMLDivElement>(null);
  const active = s.mode === 'playing' && s.result === null;

  useEffect(() => {
    const pointers = tracker.current;
    if (!pointers) return;
    if (!active) {
      pointers.clear(); resetTouchControls();
      if (stickKnob.current) stickKnob.current.style.transform = 'translate(0px, 0px)';
      stickBase.current?.classList.remove('touch-stick-running', 'touch-stick-active');
      return;
    }
    const stickCenter = () => {
      const rect = stickBase.current?.getBoundingClientRect();
      return rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, radius: rect.width / 2 } : { x: 0, y: 0, radius: 56 };
    };
    // Aplica o estado do tracker de forma idempotente: qualquer evento
    // (inclusive o toque no botão Arma/HUD) reaplica o vetor atual do
    // joystick em vez de zerá-lo.
    const apply = (outcome: PointerOutcome) => {
      if (outcome.stick) {
        const center = stickCenter();
        const dx = outcome.stick.x - center.x; const dy = outcome.stick.y - center.y;
        const vector = joystickVector(dx, dy, center.radius);
        controls.touchForward = vector.forward; controls.touchStrafe = vector.strafe; controls.touchRun = vector.run;
        const length = Math.hypot(dx, dy); const scale = length > center.radius ? center.radius / length : 1;
        if (stickKnob.current) stickKnob.current.style.transform = `translate(${dx * scale}px, ${dy * scale}px)`;
        stickBase.current?.classList.add('touch-stick-active');
        stickBase.current?.classList.toggle('touch-stick-running', vector.run);
      } else {
        controls.touchForward = 0; controls.touchStrafe = 0; controls.touchRun = false;
        if (stickKnob.current) stickKnob.current.style.transform = 'translate(0px, 0px)';
        stickBase.current?.classList.remove('touch-stick-running', 'touch-stick-active');
      }
      controls.touchJump = outcome.jump;
      controls.lookHeld = outcome.look;
      if (outcome.lookDelta && (outcome.lookDelta.dx !== 0 || outcome.lookDelta.dy !== 0)) {
        const { dx, dy } = outcome.lookDelta;
        if (useGame.getState().sim.driving) {
          const offset = cameraOffsetDrag(controls.camYawOffset, controls.camPitchOffset, dx, dy);
          controls.camYawOffset = offset.yaw; controls.camPitchOffset = offset.pitch;
        } else {
          const look = lookDrag(controls.yaw, controls.pitch, dx, dy);
          controls.yaw = look.yaw; controls.pitch = look.pitch;
        }
        controls.lastLookAt = performance.now();
      }
      if (expiryTimer.current) { clearTimeout(expiryTimer.current); expiryTimer.current = null; }
      if (outcome.orphaned) {
        expiryTimer.current = setTimeout(() => apply(pointers.poll(performance.now())), POINTER_CANCEL_GRACE_MS + 20);
      }
    };
    const sample = (e: PointerEvent) => ({ id: e.pointerId, x: e.clientX, y: e.clientY, buttons: e.buttons });
    // Papel pelo alvo do toque: zonas e botão Pular se identificam com
    // data-touch-role; botão de verdade é 'button' (nunca vira joystick
    // nem mira ao deslizar); o resto é 'other' adotável — overlay do HUD
    // ou faixa sem zona engolindo o down não pode matar o dedo para sempre.
    const roleOf = (e: PointerEvent): TouchRole => {
      const target = e.target instanceof Element ? e.target : null;
      const tagged = target?.closest('[data-touch-role]')?.getAttribute('data-touch-role');
      if (tagged === 'stick' || tagged === 'look' || tagged === 'jump') return tagged;
      if (target?.closest('button')) return 'button';
      return 'other';
    };
    // Zona sob o dedo para adotar move de ponteiro desconhecido (down
    // engolido por overlay/remontagem ou retomada com o dedo já na tela).
    // Sobre botão/HUD não adota; fora isso, vale a geometria das zonas
    // (CSS: joystick = esquerda 46% × baixo 74%; mira = direita 54%).
    const adoptRoleOf = (e: PointerEvent): 'stick' | 'look' | null => {
      const role = roleOf(e);
      if (role === 'stick' || role === 'look') return role;
      if (role === 'button' || role === 'jump') return null;
      const w = window.innerWidth; const h = window.innerHeight;
      if (e.clientX < w * .46 && e.clientY > h * .26) return 'stick';
      if (e.clientX >= w * .46 && e.clientY > 56) return 'look';
      return null;
    };
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      const role = roleOf(e);
      // Nas zonas, evita gesto do navegador/eventos de compatibilidade;
      // em botão quem trata é o próprio botão (press()).
      if (role === 'stick' || role === 'look') e.preventDefault();
      apply(pointers.down(sample(e), role));
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      apply(pointers.move(sample(e), adoptRoleOf(e)));
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      apply(pointers.up(sample(e)));
    };
    const onCancel = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      apply(pointers.cancel(e.pointerId, performance.now()));
    };
    // lostpointercapture também segue um pointerup normal (ponteiro já
    // removido = ignorado pelo tracker); sem up antes, é perda de captura
    // com o dedo possivelmente ainda na tela: mesmo tratamento do cancel.
    // Capture: precisa enxergar também os botões, cujo press() faz
    // stopPropagation antes de o evento borbulhar até a janela.
    // Página oculta (troca de app/chamada/aba suspensa): contato nenhum é
    // confiável — principais viram órfãos com graça; ao voltar, poll expira
    // o que passou da graça e mexer o dedo re-adquire o resto.
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') apply(pointers.orphanAll(performance.now()));
      else apply(pointers.poll(performance.now()));
    };
    window.addEventListener('pointerdown', onDown, { capture: true, passive: false });
    window.addEventListener('pointermove', onMove, { capture: true, passive: true });
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onCancel, true);
    window.addEventListener('lostpointercapture', onCancel, true);
    document.addEventListener('visibilitychange', onVisibility);
    // Batimento de segurança: reaplica o estado do tracker periodicamente.
    // Expira órfãos mesmo se o timer de expiração for perdido/estrangulado
    // e restaura o vetor se algo externo zerou o input com o dedo na tela.
    const heartbeat = setInterval(() => apply(pointers.poll(performance.now())), 400);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onCancel, true);
      window.removeEventListener('lostpointercapture', onCancel, true);
      document.removeEventListener('visibilitychange', onVisibility);
      clearInterval(heartbeat);
      if (expiryTimer.current) { clearTimeout(expiryTimer.current); expiryTimer.current = null; }
      pointers.clear(); resetTouchControls();
    };
  }, [active]);
  if (!active) return null;

  const press = (fn: () => void) => (e: ReactPointerEvent<HTMLButtonElement>) => {
    e.preventDefault(); e.stopPropagation(); fn();
  };
  // Atirar: toque dispara; segurar mantém a mira por cima do ombro
  // (câmera GTA aproxima enquanto o dedo fica no botão).
  const shoot = () => {
    controls.aimHeld = true;
    roadAudio.start(); s.player.yaw = controls.yaw;
    if (fire(s, controls.yaw)) roadAudio.shot(s.weapon); g.refresh();
  };
  const releaseAim = () => { controls.aimHeld = false; };
  // Fase 3: cicla as 5 armas mesmo durante a recarga (cancela a recarga);
  // antes o botão ficava desabilitado e parecia não responder no celular.
  const swapWeapon = () => { cycleWeapon(s); roadAudio.tone(520, .06); g.refresh(); };
  const action = nearbyInteraction(s);
  return <div className="touch-controls" aria-label="Controles de toque">
    <div className="touch-move-zone" data-touch-role="stick" aria-label="Área do joystick" />
    <div className="touch-look-zone" data-touch-role="look" aria-label="Área de mira" />
    <div ref={stickBase} className="touch-stick-base" aria-hidden="true">
      <div ref={stickKnob} className="touch-stick-knob" />
      <span className="touch-stick-label">{s.driving ? 'Dirigir' : 'Andar'}</span>
    </div>
    <div className="touch-cluster">
      <Button variant="gameGhost" className="touch-action-interact" aria-label={action ?? 'Ação'} disabled={!action}
        onPointerDown={press(() => { roadAudio.start(); if (interact(s) === 'save') g.save(); g.refresh(); })}>
        <Hand /><span>{action ?? 'Ação'}</span>
      </Button>
      <div className="touch-action-buttons">
        <Button variant="gameGhost" aria-label="Diário de caça" onPointerDown={press(() => g.toggleJournal())}><BookOpen /><span>Diário</span></Button>
        <Button variant="gameGhost" aria-label="Pausar jogo" onPointerDown={press(() => g.pause())}><Pause /><span>Pausa</span></Button>
        <Button variant="gameGhost" aria-label={s.flashlight ? 'Desligar lanterna' : 'Ligar lanterna'} className={s.flashlight ? 'touch-toggle-on' : ''} disabled={s.driving}
          onPointerDown={press(() => { toggleFlashlight(s); g.refresh(); })}><Flashlight /><span>Lanterna</span></Button>
        <Button variant="gameGhost" aria-label="Traçar círculo de sal" disabled={s.driving || s.saltCount <= 0}
          onPointerDown={press(() => { laySalt(s); g.refresh(); })}><Circle /><span>Sal</span><small>{s.saltCount} círculos</small></Button>
        <Button variant="gameGhost" aria-label={s.driving ? 'Freio de mão' : 'Pular'} data-touch-role="jump"
          onPointerDown={press(() => {})} onContextMenu={(e: ReactPointerEvent<HTMLButtonElement>) => e.preventDefault()}>{s.driving ? <Octagon /> : <ArrowBigUp />}<span>{s.driving ? 'Freio' : 'Pular'}</span></Button>
        <Button variant="gameGhost" aria-label="Recarregar arma" disabled={s.driving || WEAPONS[s.weapon].melee || s.reload > 0}
          onPointerDown={press(() => { reloadWeapon(s); g.refresh(); })}><RefreshCw /><span>Recarga</span></Button>
        <Button variant="gameGhost" aria-label="Trocar arma" disabled={s.driving}
          onPointerDown={press(swapWeapon)}><Repeat2 /><span>Arma</span><small>{WEAPONS[s.weapon].short}</small></Button>
        <Button variant="gameGhost" className="touch-fire" aria-label="Atirar" disabled={s.driving}
          onPointerDown={press(shoot)} onPointerUp={releaseAim} onPointerCancel={releaseAim}
          onPointerLeave={releaseAim} onContextMenu={(e: ReactPointerEvent<HTMLButtonElement>) => e.preventDefault()}><Crosshair /><span>Atirar</span></Button>
      </div>
    </div>
  </div>;
}
