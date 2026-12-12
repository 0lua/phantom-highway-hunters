// Moradores em cena: modelos procedurais (npcModels.ts) com animação
// completa — andar com balanço de braços/pernas, idle com respiração e
// micro-movimentos, gestos com as mãos (acenar, apontar, cruzar os
// braços, mão no bolso, explicar falando), cabeça virando para o jogador
// e acenando ao falar, e reação de medo a monstro perto (recua na sim,
// encolhe e levanta as mãos aqui). Posição/rotina vêm de sim/npcs.ts.
//
// Cada morador tem ator registrado em glb/models.ts: com GLB registrado o
// GlbActor assume (andar/idle/cabeça; gestos finos são do procedural) e o
// procedural cobre carregamento/erro, igual ao policial/parceira.
// Sem luzes extras; longe do jogador o morador nem é desenhado.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import type { Group, Material, Mesh } from 'three';
import { useGame } from '../store';
import { terrainHeight } from '../sim/content';
import type { Npc, NpcId } from '../sim/npcs';
import { damp, dampAngle } from './rig';
import { buildNpc, type NpcRig } from './npcModels';
import { GlbActor, type GlbActorHandle } from './glb/GlbActor';
import { GlbBoundary } from './glb/GlbBoundary';
import { hasGlbModel, type ActorId } from './glb/models';

type Gesture = 'acenar' | 'apontar' | 'cruzar' | 'bolso' | 'explicar' | 'nenhum';

/** Personalidade gestual: o que cada um faz falando e parado. */
const GESTURES: Record<NpcId, { talk: Gesture[]; idle: Gesture[] }> = {
  lia: { talk: ['explicar', 'apontar', 'acenar'], idle: ['bolso', 'cruzar'] },
  nina: { talk: ['explicar', 'acenar'], idle: ['cruzar', 'explicar'] },
  theo: { talk: ['explicar', 'bolso', 'acenar'], idle: ['bolso', 'acenar'] },
  bento: { talk: ['apontar', 'cruzar', 'explicar'], idle: ['cruzar'] },
  otavio: { talk: ['apontar', 'explicar', 'cruzar'], idle: ['cruzar', 'bolso'] },
  rui: { talk: ['apontar', 'cruzar', 'acenar'], idle: ['cruzar', 'bolso'] },
  davi: { talk: ['acenar', 'apontar', 'explicar'], idle: ['bolso', 'acenar'] },
  marina: { talk: ['acenar', 'explicar', 'apontar'], idle: ['bolso', 'explicar'] },
  enzo: { talk: ['bolso', 'explicar', 'acenar'], idle: ['bolso'] },
  andre: { talk: ['cruzar', 'apontar', 'explicar'], idle: ['cruzar', 'bolso'] },
  horacio: { talk: ['apontar', 'acenar', 'explicar'], idle: ['bolso', 'cruzar'] },
  vera: { talk: ['apontar', 'cruzar', 'explicar'], idle: ['cruzar', 'bolso'] },
  tomas: { talk: ['acenar', 'apontar', 'explicar'], idle: ['acenar', 'bolso'] },
};

type Anim = {
  phase: number; amp: number;
  gesture: Gesture; gestureT: number; gestureDur: number;
  nextGestureAt: number; talkIndex: number; greetedAt: number;
  pose: Record<string, number>;
};

const JOINTS = [
  'hipsY', 'hipsX', 'hipsRotZ', 'hipsRotY', 'torsoX', 'torsoY', 'headX', 'headY', 'headZ',
  'lShX', 'lShZ', 'lElX', 'lElZ', 'rShX', 'rShZ', 'rElX', 'rElZ',
  'lThX', 'rThX', 'lSnX', 'rSnX',
] as const;

function newAnim(seed: number): Anim {
  return {
    phase: seed, amp: 0, gesture: 'nenhum', gestureT: 0, gestureDur: 0,
    nextGestureAt: 4 + seed * 2, talkIndex: 0, greetedAt: -99,
    pose: Object.fromEntries(JOINTS.map(j => [j, 0])),
  };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Pose-alvo do quadro: base (andar/idle/sentado/medo) + gesto por cima. */
function targetPose(npc: Npc, a: Anim, t: number, time: number, playerNear: boolean) {
  const p: Record<string, number> = Object.fromEntries(JOINTS.map(j => [j, 0]));
  const seated = npc.def.mode === 'sentado';
  const talking = time < npc.talkUntil;
  const swing = Math.sin(a.phase) * a.amp;
  const breathe = Math.sin(t * 1.55 + npc.phase);

  // --- base
  if (seated) {
    p['hipsY'] = (npc.def.seatY ?? .5) + .1;
    p['lThX'] = -1.42; p['rThX'] = -1.38;
    p['lSnX'] = 1.4; p['rSnX'] = 1.36;
    p['torsoX'] = .07 + breathe * .012;
    // Mãos descansando na mesa/colo.
    p['lShX'] = -.42; p['rShX'] = -.42;
    p['lShZ'] = .14; p['rShZ'] = -.14;
    p['lElX'] = -.72; p['rElX'] = -.72;
  } else {
    p['hipsY'] = .9 + Math.abs(Math.cos(a.phase)) * .03 * a.amp + breathe * .004 * (1 - a.amp);
    p['hipsX'] = swing * .02 + Math.sin(t * .5 + npc.phase) * .012 * (1 - a.amp);
    p['hipsRotZ'] = swing * .05 + Math.sin(t * .62 + npc.phase) * .016 * (1 - a.amp);
    p['hipsRotY'] = swing * .08;
    p['torsoY'] = -swing * .1;
    p['torsoX'] = a.amp * .07 + breathe * .008 * (1 - a.amp);
    p['lThX'] = swing * .55; p['rThX'] = -swing * .55;
    p['lSnX'] = Math.max(0, -Math.cos(a.phase)) * .68 * a.amp + .03;
    p['rSnX'] = Math.max(0, Math.cos(a.phase)) * .68 * a.amp + .03;
    // Braços balançam contralateral às pernas, afastados do corpo.
    p['lShX'] = -swing * .5; p['rShX'] = swing * .5;
    p['lShZ'] = .13 + breathe * .012 * (1 - a.amp);
    p['rShZ'] = -.13 - breathe * .012 * (1 - a.amp);
    p['lElX'] = -.18 - a.amp * .3 - Math.max(0, swing) * .25;
    p['rElX'] = -.18 - a.amp * .3 - Math.max(0, -swing) * .25;
  }
  // Cabeça: olha p/ onde a sim manda (jogador/ameaça) + micro-movimento.
  p['headY'] = npc.headYaw + Math.sin(t * .45 + npc.phase) * .05 * (1 - a.amp);
  p['headX'] = Math.sin(a.phase * 2) * .03 * a.amp + breathe * .01;
  p['headZ'] = Math.sin(t * .55 + npc.phase) * .025 * (1 - a.amp);
  if (talking) {
    // Acenos de cabeça falando + tronco vivo.
    p['headX'] += Math.sin(t * 4.6 + npc.phase) * .055;
    p['headZ'] += Math.sin(t * 2.3 + npc.phase) * .04;
    p['torsoX'] += .03 + Math.sin(t * 2.3) * .015;
  }
  if (npc.scared) {
    // Medo: encolhe, recua o tronco, mãos levantadas em defesa.
    p['torsoX'] -= .13; p['headX'] -= .06;
    p['lShX'] = -.75; p['rShX'] = -.7;
    p['lShZ'] = .38; p['rShZ'] = -.38;
    p['lElX'] = -1.25; p['rElX'] = -1.15;
    if (!seated) p['hipsY'] -= .035;
    return p;
  }

  // --- gesto (peso suave de entrada/saída)
  if (a.gesture !== 'nenhum' && a.gestureDur > 0) {
    const u = Math.min(1, a.gestureT / a.gestureDur);
    const w = Math.sin(u * Math.PI) ** .7;
    const g: Partial<Record<string, number>> = {};
    const osc = Math.sin(t * 7 + npc.phase);
    switch (a.gesture) {
      case 'acenar': // braço direito erguido, mão balançando
        g['rShZ'] = -2.45; g['rShX'] = -.15;
        g['rElZ'] = -.35 + osc * .45; g['rElX'] = -.25;
        g['headZ'] = -.08; g['torsoY'] = -.06;
        break;
      case 'apontar': // aponta p/ o lugar da história (rumo da pausa)
        g['rShX'] = -1.38; g['rShZ'] = -.08; g['rElX'] = -.06;
        g['lShX'] = .12; g['torsoY'] = -.22;
        g['headY'] = Math.max(-.7, Math.min(.7,
          Math.atan2(Math.sin(npc.def.pauseYaw - npc.yaw), Math.cos(npc.def.pauseYaw - npc.yaw))));
        break;
      case 'cruzar': // braços cruzados no peito
        g['lShX'] = -.5; g['rShX'] = -.46;
        g['lShZ'] = -.28; g['rShZ'] = .28;
        g['lElX'] = -1.42; g['rElX'] = -1.52;
        g['lElZ'] = -.88; g['rElZ'] = .88;
        g['torsoX'] = -.02; g['headX'] = .04;
        break;
      case 'bolso': // mão(ões) no bolso — Enzo usa o canguru c/ as duas
        if (npc.def.id === 'enzo') {
          g['lShX'] = -.3; g['rShX'] = -.3;
          g['lShZ'] = -.18; g['rShZ'] = .18;
          g['lElX'] = -1.05; g['rElX'] = -1.05;
        } else {
          g['rShX'] = -.16; g['rShZ'] = .1; g['rElX'] = -.62;
          g['lShX'] = -.3; g['lElX'] = -.5;
        }
        g['torsoX'] = .05; g['headZ'] = .05;
        break;
      case 'explicar': { // mãos falando junto: sobem, abrem, alternam
        const e = Math.sin(t * 3.4 + npc.phase);
        const e2 = Math.sin(t * 3.4 + npc.phase + Math.PI);
        g['lShX'] = -.55 + e * .18; g['rShX'] = -.55 + e2 * .18;
        g['lShZ'] = .3 + Math.abs(e) * .12; g['rShZ'] = -.3 - Math.abs(e2) * .12;
        g['lElX'] = -1 + e2 * .3; g['rElX'] = -1 + e * .3;
        g['torsoY'] = e * .07;
        break;
      }
      default: break;
    }
    for (const [joint, value] of Object.entries(g)) {
      if (value !== undefined) p[joint] = lerp(p[joint] ?? 0, value, w);
    }
  }
  void playerNear;
  return p;
}

function applyPose(rig: NpcRig, p: Record<string, number>, scale: number) {
  rig.hips.position.set((p['hipsX'] ?? 0), (p['hipsY'] ?? .9), 0);
  rig.hips.rotation.set(0, p['hipsRotY'] ?? 0, p['hipsRotZ'] ?? 0);
  rig.torso.rotation.set(p['torsoX'] ?? 0, p['torsoY'] ?? 0, 0);
  rig.head.rotation.set(p['headX'] ?? 0, p['headY'] ?? 0, p['headZ'] ?? 0);
  rig.lShoulder.rotation.set(p['lShX'] ?? 0, 0, p['lShZ'] ?? 0);
  rig.rShoulder.rotation.set(p['rShX'] ?? 0, 0, p['rShZ'] ?? 0);
  rig.lElbow.rotation.set(p['lElX'] ?? 0, 0, p['lElZ'] ?? 0);
  rig.rElbow.rotation.set(p['rElX'] ?? 0, 0, p['rElZ'] ?? 0);
  rig.lThigh.rotation.x = p['lThX'] ?? 0;
  rig.rThigh.rotation.x = p['rThX'] ?? 0;
  rig.lShin.rotation.x = p['lSnX'] ?? 0;
  rig.rShin.rotation.x = p['rSnX'] ?? 0;
  void scale;
}

function disposeRig(rig: NpcRig) {
  rig.root.traverse(obj => {
    const mesh = obj as Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const material = mesh.material as Material | Material[] | undefined;
    if (Array.isArray(material)) material.forEach(mt => mt.dispose());
    else material?.dispose();
  });
}

function NpcProcedural({ index }: { index: number }) {
  const def = useGame.getState().sim.npcs[index]!.def;
  const rig = useMemo(() => buildNpc(def.id, def.height), [def]);
  const anim = useRef(newAnim(index * 1.37));
  useEffect(() => () => disposeRig(rig), [rig]);

  useFrame(({ clock }, rawDelta) => {
    const s = useGame.getState().sim;
    const npc = s.npcs[index]!;
    const dt = Math.min(rawDelta, .05);
    const t = clock.elapsedTime;
    const a = anim.current;

    // Longe demais: nem desenha (névoa cobre o aparecimento).
    const playerD = Math.hypot(s.player.x - npc.x, s.player.z - npc.z);
    rig.root.visible = playerD < 95;
    if (!rig.root.visible) return;

    const floorY = npc.def.floorY ?? terrainHeight(npc.x, npc.z);
    rig.root.position.set(npc.x, floorY, npc.z);
    rig.root.rotation.y = npc.yaw;

    a.amp = damp(a.amp, npc.moving ? Math.min(1, npc.speed / .9) : 0, 7, dt);
    if (npc.moving) a.phase += dt * (4.6 + npc.speed * 1.6);
    else a.phase += dt * .6;

    // Direção de gestos: falando cicla os gestos de conversa; parado,
    // gesto ocasional; jogador chegando perto ganha um aceno de saudação.
    const talking = s.time < npc.talkUntil;
    a.gestureT += dt;
    if (a.gesture !== 'nenhum' && a.gestureT >= a.gestureDur) {
      a.gesture = 'nenhum'; a.gestureT = 0;
      a.nextGestureAt = t + (talking ? .25 : 5 + ((index * 2.3 + t) % 5));
    }
    if (a.gesture === 'nenhum' && !npc.moving && !npc.scared && s.mode === 'playing') {
      const greet = !s.driving && playerD < 4.2 && playerD > 1.6
        && t - a.greetedAt > 25 && !talking;
      if (greet) {
        a.gesture = 'acenar'; a.gestureDur = 1.9; a.gestureT = 0; a.greetedAt = t;
      } else if (talking && t >= a.nextGestureAt) {
        const list = GESTURES[npc.def.id].talk;
        a.gesture = list[a.talkIndex++ % list.length]!;
        a.gestureDur = 1.7; a.gestureT = 0;
      } else if (!talking && t >= a.nextGestureAt && npc.pause > 0) {
        const list = GESTURES[npc.def.id].idle;
        a.gesture = list[Math.floor(t / 7 + index) % list.length]!;
        a.gestureDur = 2.8; a.gestureT = 0;
      }
    }

    const target = targetPose(npc, a, t, s.time, playerD < 4.2);
    // Suaviza cada junta (gestos naturais, sem tranco nem deformação).
    for (const joint of JOINTS) {
      const rate = joint === 'hipsY' ? 9 : 8;
      a.pose[joint] = damp(a.pose[joint] ?? 0, target[joint] ?? 0, rate, dt);
    }
    a.pose['headY'] = dampAngle(a.pose['headY'] ?? 0, target['headY'] ?? 0, 7, dt);
    applyPose(rig, a.pose, npc.def.height / 1.82);
    // Respiração no peito.
    const breathe = 1 + Math.sin(t * 1.55 + npc.phase) * .013 * (1 - a.amp * .6);
    rig.chest.scale.set(breathe, 1, breathe);
  });

  return <primitive object={rig.root} />;
}

function NpcActor({ index }: { index: number }) {
  const def = useGame.getState().sim.npcs[index]!.def;
  const actor = def.actor as ActorId;
  const glb = useRef<GlbActorHandle>(null);
  const root = useRef<Group>(null);
  const anim = useRef(newAnim(index * 1.37));

  useFrame(({ clock }, rawDelta) => {
    if (!glb.current || !root.current) return; // procedural se dirige sozinha
    const s = useGame.getState().sim;
    const npc = s.npcs[index]!;
    const dt = Math.min(rawDelta, .05);
    const t = clock.elapsedTime;
    const a = anim.current;
    const playerD = Math.hypot(s.player.x - npc.x, s.player.z - npc.z);
    root.current.visible = playerD < 95;
    if (!root.current.visible) return;
    a.amp = damp(a.amp, npc.moving ? Math.min(1, npc.speed / .9) : 0, 7, dt);
    if (npc.moving) a.phase += dt * (4.6 + npc.speed * 1.6);
    const floorY = npc.def.floorY ?? terrainHeight(npc.x, npc.z);
    root.current.position.set(npc.x, floorY, npc.z);
    root.current.rotation.y = npc.yaw;
    const talking = s.time < npc.talkUntil;
    glb.current.pose({
      phase: a.phase, amp: a.amp * .85, soft: .95, legSoft: 1,
      armSwing: 1.1, armSpread: .14, time: t,
      lean: (npc.moving ? .05 : 0) + (talking ? .04 : 0) - (npc.scared ? .12 : 0),
      twist: npc.headYaw * .2 + (talking ? Math.sin(t * 2.3) * .05 : 0),
      bob: Math.sin(t * 1.55 + npc.phase) * .004,
      headYaw: npc.headYaw,
      headTilt: talking ? Math.sin(t * 4.6) * .05 : 0,
    });
  });

  if (!hasGlbModel(actor)) return <NpcProcedural index={index} />;
  return <group ref={root}>
    <GlbBoundary label={def.name} fallback={<NpcProcedural index={index} />}>
      <GlbActor ref={glb} actor={actor} />
    </GlbBoundary>
  </group>;
}

/** Todos os moradores (a lista vem da sim; ordem estável). */
export function Npcs() {
  const count = useGame.getState().sim.npcs.length;
  return <>{Array.from({ length: count }, (_, i) => <NpcActor key={i} index={i} />)}</>;
}
