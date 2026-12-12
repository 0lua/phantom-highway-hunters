// Parceira caçadora em cena: modelo esculpido de partnerModel.ts
// (geometria suave, xadrez procedural, cabelo longo ondulado — ver a
// referência do dono, frente e costas). Posição/acompanhamento vêm da
// simulação (sim/partner.ts); aqui só animação: andar/correr/parada com
// balanço de cabelo e respiração. Dirigindo, ela vai no banco do carona
// atrás de vidro opaco: some como o Mercer e reaparece ao descer.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import type { Group, Material, Mesh } from 'three';
import { useGame } from '../store';
import { terrainHeight } from '../sim/content';
import { damp } from './rig';
import { gaitAmp, gaitPhaseRate } from './glb/skin';
import { buildPartner } from './partnerModel';
import { GlbActor, type GlbActorHandle } from './glb/GlbActor';
import { GlbBoundary } from './glb/GlbBoundary';
import { hasGlbModel } from './glb/models';

function PartnerProcedural() {
  const rig = useMemo(buildPartner, []);
  const anim = useRef({ phase: 0, amp: 0 });
  useEffect(() => () => {
    rig.root.traverse(obj => {
      const mesh = obj as Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const material = mesh.material as Material | Material[] | undefined;
      if (Array.isArray(material)) material.forEach(m => m.dispose());
      else if (material) {
        const map = (material as Material & { map?: { dispose: () => void } }).map;
        if (map) map.dispose();
        material.dispose();
      }
    });
  }, [rig]);

  useFrame(({ clock }, rawDelta) => {
    const npc = useGame.getState().sim.partner;
    const dt = Math.min(rawDelta, .05);
    const t = clock.elapsedTime;
    const a = anim.current;
    rig.root.visible = !npc.riding;
    rig.root.position.set(npc.x, terrainHeight(npc.x, npc.z), npc.z);
    rig.root.rotation.y = npc.yaw;

    const targetAmp = npc.moving ? gaitAmp(npc.speed) : 0;
    a.amp = damp(a.amp, targetAmp, 7, dt);
    if (npc.moving) a.phase += dt * gaitPhaseRate(npc.speed, 1.68, Math.max(a.amp, .3));
    const swing = Math.sin(a.phase) * a.amp;
    const breathe = Math.sin(t * 1.6);

    rig.hips.position.y = .94 + Math.abs(Math.cos(a.phase)) * .04 * a.amp + breathe * .004 * (1 - a.amp);
    rig.hips.position.x = swing * .018 + Math.sin(t * .45) * .01 * (1 - a.amp);
    rig.hips.rotation.z = swing * .05 + Math.sin(t * .7) * .014 * (1 - a.amp);
    rig.hips.rotation.y = swing * .08;
    // Gesto da dupla: tronco vira/inclina p/ o foco; cabeça encara (sim).
    rig.torso.rotation.y = -swing * .1 + npc.headYaw * .22;
    rig.torso.rotation.x = (npc.moving ? Math.min(.17, .03 + npc.speed * .011) : 0)
      + npc.alert * .09 + breathe * .006;
    rig.head.rotation.y = npc.headYaw + Math.sin(t * .5) * .04 * (1 - a.amp);
    rig.head.rotation.x = Math.sin(a.phase * 2) * .025 * a.amp + breathe * .008;
    rig.head.rotation.z = Math.sin(t * .62) * .03 * (1 - a.amp);
    // Cabelo longo balança com o passo e atrasa ao correr.
    rig.hairBack.rotation.x = .04 + npc.speed * .013 + Math.sin(a.phase * 2) * .04 * a.amp + breathe * .008;
    rig.hairBack.rotation.z = Math.sin(a.phase) * .07 * a.amp + Math.sin(t * .9) * .012 * (1 - a.amp);
    rig.locks.rotation.x = npc.speed * .01 + Math.sin(a.phase * 2 + .6) * .045 * a.amp;
    rig.locks.rotation.z = -Math.sin(a.phase) * .05 * a.amp;

    rig.thighL.rotation.x = swing * .52;
    rig.thighR.rotation.x = -swing * .52;
    rig.shinL.rotation.x = Math.pow(Math.max(0, Math.sin(a.phase - .3)), 1.6) * .62 * a.amp + .03;
    rig.shinR.rotation.x = Math.pow(Math.max(0, Math.sin(a.phase + Math.PI - .3)), 1.6) * .62 * a.amp + .03;
    const runBend = npc.running ? .55 : .22;
    // Monstro perto e parada: braço direito aponta p/ o foco (só o rig
    // procedural articula assim; no GLB quem aponta é a inclinação).
    const point = Math.max(0, npc.alert - .55) / .45 * (1 - a.amp);
    // Braços afastados do corpo e balançando contralateral às pernas.
    rig.shoulderL.rotation.x = -swing * .72;
    rig.shoulderL.rotation.z = .17 + breathe * .014 * (1 - a.amp);
    rig.shoulderR.rotation.x = swing * .72 * (1 - point) - .88 * point;
    rig.shoulderR.rotation.z = -.17 - breathe * .014 * (1 - a.amp);
    rig.elbowL.rotation.x = -.16 - runBend * a.amp - Math.max(0, swing) * .22;
    rig.elbowR.rotation.x = (-.16 - runBend * a.amp - Math.max(0, -swing) * .22) * (1 - point) - .12 * point;
  });

  return <primitive object={rig.root} />;
}


/**
 * Parceira com GLB opcional (glb/models.ts): sem modelo registrado é a
 * procedural acima; com modelo, o mesmo useFrame dirige a pose GLB
 * (andar/correr/parada; some no banco do carona igual) e a procedural
 * cobre carregamento/erro. Balanço de cabelo não existe no GLB genérico.
 */
export function Partner() {
  const glb = useRef<GlbActorHandle>(null);
  const root = useRef<Group>(null);
  const anim = useRef({ phase: 0, amp: 0 });

  useFrame(({ clock }, rawDelta) => {
    if (!glb.current || !root.current) return; // procedural se dirige sozinha
    const npc = useGame.getState().sim.partner;
    const dt = Math.min(rawDelta, .05);
    const t = clock.elapsedTime;
    const a = anim.current;
    root.current.visible = !npc.riding;
    const targetAmp = npc.moving ? gaitAmp(npc.speed) : 0;
    a.amp = damp(a.amp, targetAmp, 7, dt);
    // Cadência casada com a velocidade real dela (1,7 andar / até ~5
    // alcançando): passada sem deslizar, igual ao caçador.
    if (npc.moving) a.phase += dt * gaitPhaseRate(npc.speed, 1.68, Math.max(a.amp, .3));
    // Pernas reconstruídas articulam de verdade (legSoft 1: passada
    // normal, alternando sem cruzar) — NÃO mexer: foram refeitas e
    // aprovadas. Braços agora balançam afastados (armSpread/armSwing +
    // pesos novos em skin.ts); amplitudes moderadas p/ não deformar.
    root.current.position.set(npc.x, terrainHeight(npc.x, npc.z), npc.z);
    root.current.rotation.set(0, npc.yaw, 0);
    glb.current.pose({
      phase: a.phase, amp: a.amp, soft: .95, legSoft: 1,
      armSwing: 1.25, armSpread: .16, time: t,
      // Inclinação de alerta/apontar + cabeça no foco (Mercer/monstro/fala),
      // calculados na simulação; braços seguem suaves nos bolsos.
      lean: (npc.moving ? Math.min(.1, .02 + npc.speed * .008) : 0) + npc.alert * .07,
      twist: npc.headYaw * .18,
      bob: Math.sin(t * 1.55) * .004 * (1 - a.amp),
      headYaw: npc.headYaw + Math.sin(t * .5) * .04 * (1 - a.amp),
      headTilt: npc.alert * .05,
    });
  });

  if (!hasGlbModel('parceira')) return <PartnerProcedural />;
  // Fallback FORA do grupo posicionado: a procedural se posiciona sozinha
  // em coordenadas de mundo; dentro do grupo ela somaria o deslocamento
  // duas vezes (figurinha deslocada nos prints). E o Suspense garante
  // que só um dos dois modelos aparece por vez — sem resíduo do antigo.
  return <GlbBoundary label="parceira" fallback={<PartnerProcedural />}>
    <group ref={root}>
      <GlbActor ref={glb} actor="parceira" />
    </group>
  </GlbBoundary>;
}
