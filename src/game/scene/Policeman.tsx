// Policial NPC da Delegacia de Ashwood, a partir da referência do dono
// (4 vistas): homem forte e corpulento, barba com cavanhaque pontudo e
// bigode, cabelo castanho nas laterais/nuca, quepe azul claro com aba
// preta sombreando os olhos, casaco azul acinzentado longo até a coxa com
// gola alta e botões duplos (3 fileiras), cinto largo escuro com fivela
// retangular clara grande, bandoleira diagonal com cartucheira no quadril,
// luvas grandes marrom-pretas de cano largo até o antebraço, calça escura
// azul-cinza e botas altas pretas até o joelho com espora no calcanhar.
// Visual genérico: nenhum logo/insígnia/emblema — no braço só um círculo
// amarelo liso, sem símbolo dentro.
//
// Convenção do modelo: frente = +Z (lado esquerdo anatômico = +X, onde vão
// o círculo do braço e o ombro da bandoleira; a cartucheira fica no
// quadril direito, -X). Posição/patrulha vêm da simulação
// (sim/policeman.ts); aqui só desenho + animação (andar, respiração,
// balanço parado). Geometria procedural leve, flatShading nas peças grandes.
import { useRef, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import type { Group } from 'three';
import { useGame } from '../store';
import { terrainHeight } from '../sim/content';
import { Ball, Seg, damp, type Vec3 } from './rig';

const C = {
  skin: 0xc98e66, hair: 0x4a3220, beard: 0x3d2a18,
  coat: 0x54748c, coatDark: 0x425e72, cap: 0x6f93ad, brim: 0x17181a,
  button: 0x23272c, belt: 0x2a2d30, buckle: 0xb9b49a, strap: 0x2e2620,
  glove: 0x2b2119, pants: 0x2e3a44, boot: 0x241a13, bootDark: 0x171008, spur: 0x8a8578,
  patch: 0xd9b84a, eye: 0x1a120c,
};

type BoxProps = { pos: Vec3; size: Vec3; rot?: Vec3; color: number; rough?: number; metal?: number; flat?: boolean; shadow?: boolean };
function Box({ pos, size, rot = [0, 0, 0], color, rough = .88, metal = 0, flat = false, shadow = false }: BoxProps) {
  return <mesh position={pos} rotation={rot} castShadow={shadow}>
    <boxGeometry args={size} />
    <meshStandardMaterial color={color} roughness={rough} metalness={metal} flatShading={flat} />
  </mesh>;
}
type CylProps = { pos: Vec3; r1: number; r2?: number; h: number; rot?: Vec3; color: number; rough?: number; metal?: number; seg?: number; scale?: Vec3; flat?: boolean; shadow?: boolean };
function Cyl({ pos, r1, r2, h, rot = [0, 0, 0], color, rough = .88, metal = 0, seg = 12, scale = [1, 1, 1], flat = false, shadow = false }: CylProps) {
  return <mesh position={pos} rotation={rot} scale={scale} castShadow={shadow}>
    <cylinderGeometry args={[r1, r2 ?? r1, h, seg]} />
    <meshStandardMaterial color={color} roughness={rough} metalness={metal} flatShading={flat} />
  </mesh>;
}

/** Luva grande de cano largo (gauntlet) + mão com dedos, pendurada do cotovelo. */
function Glove({ side }: { side: 1 | -1 }) {
  return <group>
    {/* antebraço do casaco até o cano da luva */}
    <Seg len={.18} r1={.088} r2={.08} color={C.coat} flat shadow />
    {/* cano largo afunilando para o pulso */}
    <Cyl pos={[0, -.3, 0]} r1={.145} r2={.102} h={.3} seg={11} color={C.glove} rough={.72} flat shadow />
    <Cyl pos={[0, -.16, 0]} r1={.15} r2={.142} h={.045} seg={11} color={C.bootDark} rough={.8} flat />
    {/* mão grande */}
    <Ball pos={[0, -.52, .005]} scale={[.082, .125, .05]} color={C.glove} rough={.72} flat shadow />
    {[-.04, -.013, .013, .04].map((x, i) =>
      <Box key={x} pos={[x, -.665 - (i === 1 || i === 2 ? .012 : 0), .012]} size={[.032, .098, .036]}
        rot={[.14, 0, x * 1.6]} color={C.glove} rough={.72} flat />)}
    <Box pos={[side * -.085, -.55, .03]} size={[.03, .1, .036]} rot={[.2, 0, side * .55]} color={C.glove} rough={.72} flat />
  </group>;
}

/** Perna: coxa de calça, bota alta até o joelho, pé e espora. Origem no quadril. */
function Leg({ thighRef, shinRef }: { thighRef: RefObject<Group | null>; shinRef: RefObject<Group | null> }) {
  return <group ref={thighRef}>
    <Seg len={.47} r1={.108} r2={.088} color={C.pants} flat shadow />
    <group ref={shinRef} position={[0, -.47, 0]}>
      {/* cano da bota até o joelho, com borda virada */}
      <Cyl pos={[0, -.24, 0]} r1={.1} r2={.082} h={.48} seg={11} color={C.boot} rough={.58} flat shadow />
      <Cyl pos={[0, -.015, 0]} r1={.112} r2={.104} h={.07} seg={11} color={C.bootDark} rough={.65} flat />
      {/* pé, sola, salto e espora pequena no calcanhar */}
      <Ball pos={[0, -.475, .045]} scale={[.074, .048, .135]} color={C.boot} rough={.55} flat shadow />
      <Ball pos={[0, -.485, .155]} scale={[.066, .04, .055]} color={C.bootDark} rough={.5} flat />
      <Box pos={[0, -.515, .04]} size={[.128, .028, .3]} color={C.bootDark} rough={.85} flat />
      <Box pos={[0, -.5, -.085]} size={[.105, .06, .075]} color={C.bootDark} rough={.85} flat />
      <mesh position={[0, -.465, -.155]} rotation={[-Math.PI / 2.25, 0, 0]} scale={[1, 1, .55]}>
        <coneGeometry args={[.016, .085, 7]} />
        <meshStandardMaterial color={C.spur} roughness={.4} metalness={.7} flatShading />
      </mesh>
      <Ball pos={[0, -.45, -.115]} scale={[.018, .018, .018]} color={C.spur} rough={.4} metal={.7} />
    </group>
  </group>;
}

export function Policeman() {
  const root = useRef<Group>(null);
  const hips = useRef<Group>(null);
  const torso = useRef<Group>(null);
  const chest = useRef<Group>(null);
  const head = useRef<Group>(null);
  const lThigh = useRef<Group>(null); const rThigh = useRef<Group>(null);
  const lShin = useRef<Group>(null); const rShin = useRef<Group>(null);
  const lShoulder = useRef<Group>(null); const rShoulder = useRef<Group>(null);
  const lElbow = useRef<Group>(null); const rElbow = useRef<Group>(null);
  const anim = useRef({ walkPhase: 0, walkAmp: 0 });

  useFrame(({ clock }, rawDelta) => {
    const npc = useGame.getState().sim.policeman;
    const dt = Math.min(rawDelta, .05);
    const t = clock.elapsedTime;
    const a = anim.current;
    a.walkAmp = damp(a.walkAmp, npc.moving ? 1 : 0, 7, dt);
    if (npc.moving) a.walkPhase += dt * 5.4;
    const swing = Math.sin(a.walkPhase) * a.walkAmp;
    const breathe = Math.sin(t * 1.55);
    if (root.current) {
      root.current.position.set(npc.x, terrainHeight(npc.x, npc.z), npc.z);
      root.current.rotation.y = npc.yaw;
    }
    if (hips.current) {
      // balanço do passo + respiração/peso parado
      hips.current.position.y = .99 + Math.abs(Math.cos(a.walkPhase)) * .028 * a.walkAmp + breathe * .004;
      hips.current.rotation.z = swing * .045 + Math.sin(t * .8) * .008 * (1 - a.walkAmp);
      hips.current.rotation.y = swing * .07;
    }
    if (torso.current) {
      torso.current.rotation.y = -swing * .09;
      torso.current.rotation.x = .045 * a.walkAmp + breathe * .006;
    }
    if (chest.current) {
      const s = 1 + breathe * .014 * (1 - a.walkAmp * .6);
      chest.current.scale.set(s, 1, s);
    }
    if (head.current) {
      head.current.rotation.y = Math.sin(t * .45) * .07 * (1 - a.walkAmp);
      head.current.rotation.x = .05 + Math.sin(a.walkPhase * 2) * .02 * a.walkAmp;
    }
    // pernas: passo alternado, joelho dobra na volta
    if (lThigh.current) lThigh.current.rotation.x = swing * .52;
    if (rThigh.current) rThigh.current.rotation.x = -swing * .52;
    if (lShin.current) lShin.current.rotation.x = Math.max(0, -Math.cos(a.walkPhase)) * .62 * a.walkAmp + .03;
    if (rShin.current) rShin.current.rotation.x = Math.max(0, Math.cos(a.walkPhase)) * .62 * a.walkAmp + .03;
    // braços pesados balançando ao contrário das pernas; parados, pendem
    // afastados do corpo corpulento, com respiração
    if (lShoulder.current) {
      lShoulder.current.rotation.x = -swing * .34;
      lShoulder.current.rotation.z = .16 + breathe * .012;
    }
    if (rShoulder.current) {
      rShoulder.current.rotation.x = swing * .34;
      rShoulder.current.rotation.z = -.16 - breathe * .012;
    }
    if (lElbow.current) lElbow.current.rotation.x = -.16 - Math.max(0, swing) * .18;
    if (rElbow.current) rElbow.current.rotation.x = -.16 - Math.max(0, -swing) * .18;
  });

  return <group ref={root} scale={.97}>
    <group ref={hips} position={[0, .99, 0]}>
      {/* saia do casaco até a coxa */}
      <Cyl pos={[0, -.07, 0]} r1={.3} r2={.365} h={.44} seg={14} scale={[1, 1, .78]} color={C.coat} flat shadow />
      <Cyl pos={[0, -.285, 0]} r1={.362} r2={.372} h={.035} seg={14} scale={[1, 1, .78]} color={C.coatDark} flat />
      {/* fenda traseira da saia (vista de costas) */}
      <Box pos={[0, -.2, -.278]} size={[.035, .2, .02]} color={C.coatDark} flat />
      <group position={[.135, -.01, 0]}><Leg thighRef={lThigh} shinRef={lShin} /></group>
      <group position={[-.135, -.01, 0]}><Leg thighRef={rThigh} shinRef={rShin} /></group>

      <group ref={torso} position={[0, .09, 0]}>
        <group ref={chest}>
          <Ball pos={[0, .3, 0]} scale={[.3, .29, .2]} color={C.coat} flat shadow />
          <Ball pos={[0, .08, .015]} scale={[.29, .25, .21]} color={C.coat} flat shadow />
          <Cyl pos={[0, .14, 0]} r1={.295} r2={.315} h={.48} seg={14} scale={[1, 1, .76]} color={C.coat} flat shadow />
          {/* ombros largos */}
          <Ball pos={[.285, .425, 0]} scale={[.12, .105, .12]} color={C.coat} flat shadow />
          <Ball pos={[-.285, .425, 0]} scale={[.12, .105, .12]} color={C.coat} flat shadow />
          {/* gola alta */}
          <Cyl pos={[0, .535, 0]} r1={.138} r2={.162} h={.14} seg={12} scale={[1, 1, .88]} color={C.coatDark} flat shadow />
          <Cyl pos={[0, .6, .01]} r1={.075} r2={.085} h={.14} seg={10} color={C.skin} rough={.7} />
          {/* botões duplos, 3 fileiras */}
          {[.44, .32, .2].map(y => [-1, 1].map(side =>
            <Cyl key={`${y}-${side}`} pos={[side * .088, y, .212 - Math.abs(y - .32) * .06]}
              r1={.029} h={.022} rot={[Math.PI / 2, 0, 0]} seg={10} color={C.button} rough={.5} flat />))}
          {/* bandoleira diagonal: ombro esquerdo (+X) -> quadril direito (-X) */}
          <Box pos={[-.02, .24, .218]} size={[.06, .72, .026]} rot={[0, 0, -.84]} color={C.strap} rough={.75} flat shadow />
          <Box pos={[-.02, .24, -.218]} size={[.06, .72, .026]} rot={[0, 0, -.84]} color={C.strap} rough={.75} flat />
        </group>

        {/* cinto largo com fivela retangular clara grande */}
        <Cyl pos={[0, .02, 0]} r1={.325} r2={.33} h={.135} seg={14} scale={[1, 1, .79]} color={C.belt} rough={.65} flat shadow />
        <Box pos={[0, .02, .258]} size={[.175, .115, .032]} color={C.buckle} rough={.38} metal={.65} flat />
        <Box pos={[0, .02, .27]} size={[.115, .065, .014]} color={C.belt} rough={.65} flat />

        {/* cartucheira no quadril direito, pendurada da bandoleira */}
        <group position={[-.365, -.06, .055]} rotation={[0, 0, .07]}>
          <Box pos={[0, 0, 0]} size={[.17, .26, .21]} color={C.strap} rough={.75} flat shadow />
          <Box pos={[0, .1, 0]} size={[.185, .1, .225]} color={C.glove} rough={.72} flat />
          <Box pos={[-.092, .02, 0]} size={[.018, .07, .07]} color={C.buckle} rough={.4} metal={.6} flat />
          <Cyl pos={[0, .175, 0]} r1={.062} h={.05} seg={10} color={C.belt} rough={.6} flat />
        </group>

        {/* braços: manga do casaco + luva de cano largo */}
        <group ref={lShoulder} position={[.335, .42, 0]}>
          <Seg len={.34} r1={.108} r2={.092} color={C.coat} flat shadow />
          {/* círculo amarelo liso no braço esquerdo (sem símbolo) */}
          <Cyl pos={[.104, -.13, 0]} r1={.076} h={.018} rot={[0, 0, Math.PI / 2]} seg={14} color={C.patch} rough={.8} flat />
          <group ref={lElbow} position={[0, -.34, 0]}><Glove side={1} /></group>
        </group>
        <group ref={rShoulder} position={[-.335, .42, 0]}>
          <Seg len={.34} r1={.108} r2={.092} color={C.coat} flat shadow />
          <group ref={rElbow} position={[0, -.34, 0]}><Glove side={-1} /></group>
        </group>

        {/* cabeça: barba/cavanhaque pontudo, bigode, cabelo lateral, quepe */}
        <group ref={head} position={[0, .6, 0]}>
          <Ball pos={[0, .12, 0]} scale={[.116, .136, .121]} color={C.skin} rough={.68} shadow />
          <Ball pos={[0, .025, .018]} scale={[.096, .092, .1]} color={C.skin} rough={.68} />
          <Ball pos={[0, .088, .117]} scale={[.03, .046, .036]} color={C.skin} rough={.68} />
          <Ball pos={[.116, .1, 0]} scale={[.026, .042, .032]} color={C.skin} rough={.68} />
          <Ball pos={[-.116, .1, 0]} scale={[.026, .042, .032]} color={C.skin} rough={.68} />
          {/* olhos na sombra da aba */}
          <Box pos={[0, .152, .104]} size={[.165, .04, .03]} color={C.beard} flat />
          <Ball pos={[.046, .132, .11]} scale={[.014, .014, .014]} color={C.eye} rough={.35} />
          <Ball pos={[-.046, .132, .11]} scale={[.014, .014, .014]} color={C.eye} rough={.35} />
          {/* bigode e cavanhaque pontudo */}
          <Ball pos={[.042, .048, .112]} scale={[.056, .02, .026]} rot={[0, 0, -.32]} color={C.beard} flat />
          <Ball pos={[-.042, .048, .112]} scale={[.056, .02, .026]} rot={[0, 0, .32]} color={C.beard} flat />
          <Ball pos={[0, -.005, .095]} scale={[.072, .072, .052]} color={C.beard} flat />
          <mesh position={[0, -.1, .125]} rotation={[Math.PI - .28, 0, 0]} scale={[1, 1, .62]} castShadow>
            <coneGeometry args={[.054, .23, 9]} />
            <meshStandardMaterial color={C.beard} roughness={.92} flatShading />
          </mesh>
          {/* cabelo castanho nas laterais e na nuca, costeletas até a barba */}
          <Ball pos={[.104, .155, -.022]} scale={[.04, .102, .09]} color={C.hair} flat />
          <Ball pos={[-.104, .155, -.022]} scale={[.04, .102, .09]} color={C.hair} flat />
          <Ball pos={[0, .145, -.088]} scale={[.106, .125, .052]} color={C.hair} flat />
          <Ball pos={[.098, .045, .045]} scale={[.03, .075, .04]} color={C.beard} flat />
          <Ball pos={[-.098, .045, .045]} scale={[.03, .075, .04]} color={C.beard} flat />
          {/* quepe azul claro com aba preta */}
          <Ball pos={[0, .238, -.006]} scale={[.126, .076, .131]} color={C.cap} flat shadow />
          <Cyl pos={[0, .198, -.002]} r1={.121} r2={.124} h={.052} seg={14} scale={[1, 1, 1.04]} color={C.cap} flat />
          <Ball pos={[0, .188, .118]} scale={[.106, .017, .088]} rot={[.1, 0, 0]} color={C.brim} rough={.45} flat shadow />
        </group>
      </group>
    </group>
  </group>;
}
