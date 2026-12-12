import { useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { ArrowBigUp, BookOpen, Camera, Circle, Crosshair, Flashlight, Hand, Lock, LockOpen, Octagon, Pause, RefreshCw, Repeat2, Volume2, VolumeX } from 'lucide-react';
import { controls, resetTouchControls } from '../controls';
import { cameraOffsetDrag, floatingStickOrigin, joystickVector, lookDrag, TouchPointerTracker, POINTER_CANCEL_GRACE_MS, STICK_RADIUS, STICK_ZONE_FRACTION, type PointerOutcome, type TouchRole } from '../sim/input';
import { WEAPONS } from '../sim/content';
import { cycleWeapon, fire, interact, laySalt, nearbyInteraction, reloadWeapon, toggleFlashlight } from '../sim/engine';
import { useGame } from '../store';
import { roadAudio } from '../audio/mixer';
import { Button } from '@/components/ui/button';

// Controles de toque estilo Free Fire (pedido do Paulo).
// Aparecem sempre que houver toque (CSS: any-pointer: coarse), sem depender
// da trava de orientação. Joystick FLUTUANTE: a base nasce onde o dedo toca
// na metade esquerda (empurrar pouco = andar devagar, até a borda = correr;
// dirigindo = acelerar/frear e virar) e volta para o canto ao soltar.
// Arrastar no resto da tela (metade direita) gira a câmera (dirigindo,
// desloca a câmera ao redor do carro). Botões redondos à direita: Atirar
// grande e fácil, Pular/Arma ao lado, Recarga acima, Ação quando há
// interação, Lanterna/Sal menores e Diário/Pausa no topo — sem roubar a
// área de mira nem poluir o HUD. As zonas ignoram o mouse: num notebook
// com tela de toque, o mouse continua funcionando como no desktop.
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
  useGame(g => g.revision);
  const aimLocked = useGame(g => g.aimLocked);
  const cameraMode = useGame(g => g.cameraMode);
  const muted = useGame(g => g.muted);
  const g = useGame.getState(); const s = g.sim;
  const tracker = useRef<TouchPointerTracker | null>(null);
  if (!tracker.current) tracker.current = new TouchPointerTracker();
  const expiryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pinch = useRef<{ pts: Map<number, { x: number; y: number }>; dist: number }>({ pts: new Map(), dist: 0 });
  const stickBase = useRef<HTMLDivElement>(null); const stickKnob = useRef<HTMLDivElement>(null);
  const active = s.mode === 'playing' && s.result === null;

  useEffect(() => {
    const pointers = tracker.current;
    if (!pointers) return;
    if (!active) {
      pointers.clear(); resetTouchControls();
      if (stickKnob.current) stickKnob.current.style.transform = 'translate(0px, 0px)';
      if (stickBase.current) { stickBase.current.style.left = ''; stickBase.current.style.top = ''; }
      stickBase.current?.classList.remove('touch-stick-running', 'touch-stick-active');
      return;
    }
    // Aplica o estado do tracker de forma idempotente: qualquer evento
    // (inclusive o toque no botão Arma/HUD) reaplica o vetor atual do
    // joystick em vez de zerá-lo. A base flutuante é posicionada direto no
    // DOM (sem render do React por movimento) onde o dedo nasceu.
    const apply = (outcome: PointerOutcome) => {
      if (outcome.stick && outcome.stickOrigin) {
        const origin = floatingStickOrigin(outcome.stickOrigin.x, outcome.stickOrigin.y, window.innerWidth, window.innerHeight, STICK_RADIUS);
        const dx = outcome.stick.x - origin.x; const dy = outcome.stick.y - origin.y;
        const vector = joystickVector(dx, dy, STICK_RADIUS);
        controls.touchForward = vector.forward; controls.touchStrafe = vector.strafe; controls.touchRun = vector.run;
        const length = Math.hypot(dx, dy); const scale = length > STICK_RADIUS ? STICK_RADIUS / length : 1;
        if (stickKnob.current) stickKnob.current.style.transform = `translate(${dx * scale}px, ${dy * scale}px)`;
        if (stickBase.current) { stickBase.current.style.left = `${origin.x}px`; stickBase.current.style.top = `${origin.y}px`; }
        stickBase.current?.classList.add('touch-stick-active');
        stickBase.current?.classList.toggle('touch-stick-running', vector.run);
      } else {
        controls.touchForward = 0; controls.touchStrafe = 0; controls.touchRun = false;
        if (stickKnob.current) stickKnob.current.style.transform = 'translate(0px, 0px)';
        // Sem dedo: limpa a posição flutuante e a base volta (com transição
        // do CSS) para o canto inferior esquerdo, onde fica de referência.
        if (stickBase.current) { stickBase.current.style.left = ''; stickBase.current.style.top = ''; }
        stickBase.current?.classList.remove('touch-stick-running', 'touch-stick-active');
      }
      controls.touchJump = outcome.jump;
      controls.lookHeld = outcome.look;
      if (outcome.lookDelta && pinch.current.pts.size < 2 && (outcome.lookDelta.dx !== 0 || outcome.lookDelta.dy !== 0)) {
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
    // (CSS: joystick = metade esquerda; mira = o resto da tela).
    const adoptRoleOf = (e: PointerEvent): 'stick' | 'look' | null => {
      const role = roleOf(e);
      if (role === 'stick' || role === 'look') return role;
      if (role === 'button' || role === 'jump') return null;
      return e.clientX < window.innerWidth * STICK_ZONE_FRACTION ? 'stick' : 'look';
    };
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      const role = roleOf(e);
      // Nas zonas, evita gesto do navegador/eventos de compatibilidade;
      // em botão quem trata é o próprio botão (press()).
      if (role === 'stick' || role === 'look') e.preventDefault();
      if (role === 'look') {
        pinch.current.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pinch.current.pts.size === 2) {
          const [a, b] = [...pinch.current.pts.values()];
          pinch.current.dist = Math.hypot((a?.x ?? 0) - (b?.x ?? 0), (a?.y ?? 0) - (b?.y ?? 0));
        }
      }
      apply(pointers.down(sample(e), role));
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      // Pinça (Roblox): dois dedos na metade da câmera aproximam/afastam.
      if (pinch.current.pts.has(e.pointerId)) {
        pinch.current.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pinch.current.pts.size === 2) {
          const [a, b] = [...pinch.current.pts.values()];
          const dist = Math.hypot((a?.x ?? 0) - (b?.x ?? 0), (a?.y ?? 0) - (b?.y ?? 0));
          if (pinch.current.dist > 0 && dist > 0) {
            controls.camZoom = Math.max(.55, Math.min(1.8, controls.camZoom * pinch.current.dist / dist));
          }
          pinch.current.dist = dist;
        }
      }
      apply(pointers.move(sample(e), adoptRoleOf(e)));
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      pinch.current.pts.delete(e.pointerId);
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
      <Button variant="gameGhost" className={`touch-btn touch-btn-camera ${cameraMode === 'first' ? 'touch-toggle-on' : ''}`} aria-label={cameraMode === 'first' ? 'Câmera em primeira pessoa; tocar para terceira pessoa' : 'Câmera em terceira pessoa; tocar para primeira pessoa'} aria-pressed={cameraMode === 'first'}
        onPointerDown={press(() => g.toggleCameraMode())}><Camera /><span>Câmera</span><small>{cameraMode === 'first' ? '1ª pessoa' : '3ª pessoa'}</small></Button>
      <Button variant="gameGhost" className="touch-btn touch-btn-journal" aria-label="Diário de caça" onPointerDown={press(() => g.toggleJournal())}><BookOpen /><span>Diário</span></Button>
      <Button variant="gameGhost" className="touch-btn touch-btn-pause" aria-label="Pausar jogo" onPointerDown={press(() => g.pause())}><Pause /><span>Pausa</span></Button>
      <Button variant="gameGhost" className="touch-btn touch-btn-mute" aria-label={muted ? 'Ativar som' : 'Silenciar som'} aria-pressed={muted}
        onPointerDown={press(() => { roadAudio.start(); g.mute(); })}>{muted ? <VolumeX /> : <Volume2 />}<span>{muted ? 'Mudo' : 'Som'}</span></Button>
      <Button variant="gameGhost" className="touch-action-interact" aria-label={action ?? 'Ação'} disabled={!action}
        onPointerDown={press(() => { roadAudio.start(); if (interact(s) === 'save') g.save(); g.refresh(); })}>
        <Hand /><span>{action ?? 'Ação'}</span>
      </Button>
      <Button variant="gameGhost" className={`touch-btn touch-btn-flashlight ${s.flashlight ? 'touch-toggle-on' : ''}`} aria-label={s.flashlight ? 'Desligar lanterna' : 'Ligar lanterna'} disabled={s.driving}
        onPointerDown={press(() => { toggleFlashlight(s); g.refresh(); })}><Flashlight /><span>Lanterna</span></Button>
      <Button variant="gameGhost" className="touch-btn touch-btn-salt" aria-label="Traçar círculo de sal" disabled={s.driving || s.saltCount <= 0}
        onPointerDown={press(() => { laySalt(s); g.refresh(); })}><Circle /><span>Sal</span><small>{s.saltCount} círculos</small></Button>
      <Button variant="gameGhost" className="touch-btn touch-btn-jump" aria-label={s.driving ? 'Freio de mão' : 'Pular'} data-touch-role="jump"
        onPointerDown={press(() => {})} onContextMenu={(e: ReactPointerEvent<HTMLButtonElement>) => e.preventDefault()}>{s.driving ? <Octagon /> : <ArrowBigUp />}<span>{s.driving ? 'Freio' : 'Pular'}</span></Button>
      <Button variant="gameGhost" className="touch-btn touch-btn-weapon" aria-label="Trocar arma" disabled={s.driving}
        onPointerDown={press(swapWeapon)}><Repeat2 /><span>Arma</span><small>{WEAPONS[s.weapon].short}</small></Button>
      <Button variant="gameGhost" className="touch-btn touch-btn-reload" aria-label="Recarregar arma" disabled={s.driving || WEAPONS[s.weapon].melee || s.reload > 0}
        onPointerDown={press(() => { reloadWeapon(s); g.refresh(); })}><RefreshCw /><span>Recarga</span></Button>
      <Button variant="gameGhost" className={`touch-btn touch-btn-lock ${aimLocked ? 'touch-toggle-on' : ''}`} aria-label={aimLocked ? 'Mira travada; tocar para destravar' : 'Travar mira'} aria-pressed={aimLocked} disabled={s.driving}
        onPointerDown={press(() => g.toggleAimLock())}>{aimLocked ? <Lock /> : <LockOpen />}<span>{aimLocked ? 'Travado' : 'Travar'}</span></Button>
      <Button variant="gameGhost" className="touch-btn touch-fire" aria-label="Atirar" disabled={s.driving}
        onPointerDown={press(shoot)} onPointerUp={releaseAim} onPointerCancel={releaseAim}
        onPointerLeave={releaseAim} onContextMenu={(e: ReactPointerEvent<HTMLButtonElement>) => e.preventDefault()}><Crosshair /><span>Atirar</span></Button>
    </div>
  </div>;
}
