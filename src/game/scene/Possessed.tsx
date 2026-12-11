// Demônio possuído remodelado a partir da referência do dono (frente/costas,
// low-poly facetado): homem enorme e muito musculoso — ombros/braços/trapézio
// gigantes, pescoço curto e grosso, cabeça relativamente pequena — pele clara,
// cabelo preto bem curto (topo achatado, laterais raspadas), sobrancelhas
// grossas franzidas, olhos TOTALMENTE NEGROS de possuído com fumacinha
// vermelha subindo dos olhos, nariz largo, dentes cerrados à mostra,
// mandíbula quadrada, orelhas aparentes, regata vermelha de gola em U, cinto
// preto largo de fivela prateada retangular grande, calça marrom escura larga
// com vinco/dobras e botas pretas de combate altas com cadarços e sola grossa.
// Costas: regata vermelha, trapézio/nuca, fumaça vista de trás, cinto, calça
// e botas.
//
// Comportamento/interface inalterados: mesmo draw(m) do antigo Demon
// (cambaleio em espasmos, cabeça torta, passos pesados, ataque de braços),
// mesma assinatura { palette } para o Monsters.tsx. Círculo de sal e fraqueza
// à água benta são lógica da simulação (engine/bestiário) e não mudam aqui.
// Cores locais fiéis à referência; peças repetidas (dentes, cadarços, dedos,
// cravos da sola, facetas) em InstancedMesh; tudo flatShading p/ celular.
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { AdditiveBlending, Group, InstancedMesh, Mesh, MeshBasicMaterial, Object3D } from 'three';
import { terrainHeight } from '../sim/content';
import type { Monster } from '../sim/engine';
import type { CreatureRigHandle } from './Werewolf';
import type { Palette } from './palette';
import type { Vec3 } from './rig';

// Paleta local da referência.
const C = {
  skin: 0xf0d7c8, skinShade: 0xd8b096, skinDeep: 0xbf8f72,
  hair: 0x17120f, brow: 0x0d0a08, eye: 0x030303, socket: 0x200707,
  tank: 0xb01e1e, tankDark: 0x7c1113, tankLight: 0xc93a2a,
  belt: 0x1d1713, beltDark: 0x120e0b, silver: 0xbcc9d8,
  pants: 0x54331f, pantsDark: 0x38220f, pantsLight: 0x6b4429,
  boot: 0x1a1511, bootDark: 0x0f0c09, lace: 0x55432e,
  teeth: 0xe9e0ca, mouth: 0x3d0d0d, smoke: 0xff2c18,
} as const;

type Item = { pos: Vec3; rot?: Vec3; scale: Vec3 };
/** Cópias instanciadas de uma caixa em 1 draw call. */
function Boxes({ items, color, rough = .85, metal = 0 }: { items: Item[]; color: number; rough?: number; metal?: number }) {
  const ref = useRef<InstancedMesh>(null);
  useEffect(() => {
    const mesh = ref.current; if (!mesh) return;
    const dummy = new Object3D();
    items.forEach((item, i) => {
      dummy.position.set(...item.pos);
      dummy.rotation.set(...(item.rot ?? [0, 0, 0]));
      dummy.scale.set(...item.scale);
      dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.count = items.length; mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [items]);
  return <instancedMesh ref={ref} args={[undefined, undefined, Math.max(1, items.length)]}>
    <boxGeometry args={[1, 1, 1]} />
    <meshStandardMaterial color={color} roughness={rough} metalness={metal} flatShading />
  </instancedMesh>;
}

/** Caixa única facetada. */
function Box({ pos, size, rot = [0, 0, 0], color, rough = .85, metal = 0, shadow = false }:
  { pos: Vec3; size: Vec3; rot?: Vec3; color: number; rough?: number; metal?: number; shadow?: boolean }) {
  return <mesh position={pos} rotation={rot} castShadow={shadow}>
    <boxGeometry args={size} />
    <meshStandardMaterial color={color} roughness={rough} metalness={metal} flatShading />
  </mesh>;
}

/** Elipsoide low-poly (esfera de poucos segmentos, facetada). */
function BallF({ pos = [0, 0, 0], scale, rot = [0, 0, 0], color, rough = .8, shadow = false }:
  { pos?: Vec3; scale: Vec3; rot?: Vec3; color: number; rough?: number; shadow?: boolean }) {
  return <mesh position={pos} rotation={rot} scale={scale} castShadow={shadow}>
    <sphereGeometry args={[1, 8, 6]} />
    <meshStandardMaterial color={color} roughness={rough} flatShading />
  </mesh>;
}

/** Segmento de membro facetado: nasce na junta e desce -Y afunilando. */
function SegF({ len, r1, r2, pos = [0, 0, 0], color, rough = .8, shadow = false, flatZ = 1 }:
  { len: number; r1: number; r2: number; pos?: Vec3; color: number; rough?: number; shadow?: boolean; flatZ?: number }) {
  return <group position={pos}>
    <mesh position={[0, -len / 2, 0]} scale={[1, 1, flatZ]} castShadow={shadow}>
      <cylinderGeometry args={[r2, r1, len, 8]} />
      <meshStandardMaterial color={color} roughness={rough} flatShading />
    </mesh>
    <mesh scale={[r1, r1 * .9, r1 * flatZ]} castShadow={shadow}>
      <sphereGeometry args={[1, 8, 6]} />
      <meshStandardMaterial color={color} roughness={rough} flatShading />
    </mesh>
  </group>;
}

const SIDES = [-1, 1] as const;
const WISPS = 6; // fios de fumaça por olho

export const Possessed = forwardRef<CreatureRigHandle, { palette: Palette }>(function Possessed(_props, ref) {
  const root = useRef<Group>(null); const body = useRef<Group>(null); const head = useRef<Group>(null);
  const arms = useRef<(Group | null)[]>([]); const elbows = useRef<(Group | null)[]>([]);
  const legs = useRef<(Group | null)[]>([]);
  const smoke = useRef<(Mesh | null)[]>([]);
  const glow = useRef<{ intensity: number } | null>(null);

  useImperativeHandle(ref, () => ({ draw(m: Monster) {
    const r = root.current; if (!r) return;
    r.visible = m.health > 0 && m.visible;
    r.position.set(m.x, terrainHeight(m.x, m.z), m.z);
    r.rotation.y = m.yaw;
    const attack = m.lunge > 0 ? Math.sin((1 - m.lunge / .42) * Math.PI) : 0;
    // Contorção de possuído: espasmo contínuo + tranco ocasional.
    const spasm = Math.sin(m.phase * 13.7) * Math.sin(m.phase * 3.9);
    const twitch = Math.sin(m.phase * 23.3) > .93 ? .14 : 0;
    const step = m.phase * 4.6; // passos pesados e lentos
    if (body.current) {
      body.current.rotation.x = .1 + attack * .38 + spasm * .04;
      body.current.rotation.z = Math.sin(step) * .055 + spasm * .07 + twitch;
      body.current.position.y = Math.abs(Math.sin(step)) * .045;
    }
    if (head.current) {
      // Cabeça inclinada de forma errada, sacudindo em espasmos.
      head.current.rotation.z = .2 + spasm * .26 + twitch * 1.7;
      head.current.rotation.x = -.14 + Math.sin(m.phase * 7.3) * .09 - attack * .3;
      head.current.rotation.y = Math.sin(m.phase * 2.7) * .32;
    }
    arms.current.forEach((arm, i) => {
      if (!arm) return;
      const side = i === 0 ? -1 : 1;
      arm.rotation.x = Math.sin(step + i * Math.PI) * .34 - .08 - attack * 1.85;
      arm.rotation.z = side * (.17 + spasm * .06 + attack * .3);
    });
    elbows.current.forEach((elbow, i) => {
      if (elbow) elbow.rotation.x = -.18 - attack * .45 + Math.sin(step + i * Math.PI) * .1;
    });
    legs.current.forEach((leg, i) => {
      if (leg) leg.rotation.x = Math.sin(step + i * Math.PI) * .4;
    });
    // Fumacinha vermelha: fios sobem dos olhos, curvam para fora/trás
    // (visíveis também de costas) e dissipam.
    smoke.current.forEach((wisp, i) => {
      if (!wisp) return;
      const side = i < WISPS ? -1 : 1;
      const t = (m.phase * .5 + (i % WISPS) / WISPS) % 1;
      wisp.position.set(
        side * (.065 + t * .17) + Math.sin(m.phase * 3.1 + i * 1.7) * .035 * t,
        .2 + t * .52,
        .14 - t * .16,
      );
      const s = .018 + t * .075;
      wisp.scale.set(s, s * (2.6 - t), s);
      wisp.rotation.z = side * t * .85;
      (wisp.material as MeshBasicMaterial).opacity = (1 - t) * .5;
    });
    if (glow.current) glow.current.intensity = .5 + Math.sin(m.phase * 9.1) * .18 + attack * .5;
  } }), []);

  // Dentes cerrados: duas fileiras instanciadas.
  const teeth: Item[] = [-2.5, -1.5, -.5, .5, 1.5, 2.5].flatMap(c => [
    { pos: [c * .019, .012, .118] as Vec3, scale: [.016, .02, .012] as Vec3 },
    { pos: [c * .019 + .008, -.02, .116] as Vec3, scale: [.015, .017, .012] as Vec3 },
  ]);
  // Facetas da regata (frente e costas) — manchas low-poly claras/escuras.
  const tankFacets = (z: number, flip: number): Item[] => [
    { pos: [-.2, 1.7, z], rot: [0, flip * -.35, .4], scale: [.13, .2, .012] },
    { pos: [.22, 1.52, z * .94], rot: [0, flip * .4, -.3], scale: [.12, .18, .012] },
    { pos: [.02, 1.4, z * 1.02], rot: [0, 0, .15], scale: [.16, .12, .012] },
  ];
  // Cadarços cruzados + cravos da sola (por bota, instanciados).
  const laces: Item[] = [0, 1, 2, 3].flatMap(i => [
    { pos: [0, -.7 - i * .075, .132] as Vec3, rot: [.15, 0, .55] as Vec3, scale: [.13, .018, .014] as Vec3 },
    { pos: [0, -.7 - i * .075, .138] as Vec3, rot: [.15, 0, -.55] as Vec3, scale: [.13, .018, .014] as Vec3 },
  ]);
  const tread: Item[] = [-.14, -.05, .05, .14].flatMap(z => [-.055, .055].map(x => ({
    pos: [x, -1.032, .06 + z] as Vec3, scale: [.07, .03, .06] as Vec3,
  })));
  // Dedos grossos da mão grande (+ polegar).
  const fingers = (side: number): Item[] => [-1.5, -.5, .5, 1.5].map(c => ({
    pos: [c * .042, -.7, .015] as Vec3, rot: [.25, 0, c * .07] as Vec3, scale: [.034, .17, .038] as Vec3,
  })).concat([{ pos: [side * -.1, -.58, .05] as Vec3, rot: [.3, 0, side * .7] as Vec3, scale: [.036, .13, .04] as Vec3 }]);

  return <group ref={root}><group ref={body}>
    {/* ===== tronco: regata vermelha de gola em U ===== */}
    <mesh position={[0, 1.58, 0]} scale={[1, 1, .64]} castShadow>
      <cylinderGeometry args={[.47, .345, .8, 9]} />
      <meshStandardMaterial color={C.tank} roughness={.82} flatShading />
    </mesh>
    {/* peitorais sob a regata + barra inferior */}
    {SIDES.map(side => <BallF key={side} pos={[side * .21, 1.76, .2]} scale={[.21, .14, .09]} color={C.tank} rough={.82} />)}
    <mesh position={[0, 1.2, 0]} scale={[1, 1, .66]}>
      <cylinderGeometry args={[.355, .365, .09, 9]} />
      <meshStandardMaterial color={C.tankDark} roughness={.85} flatShading />
    </mesh>
    <Boxes items={tankFacets(.278, 1)} color={0xa82222} rough={.85} />
    <Boxes items={tankFacets(-.278, -1)} color={0xa82222} rough={.85} />
    {/* alças sobre os ombros */}
    {SIDES.map(side => <Box key={side} pos={[side * .345, 1.95, 0]} size={[.15, .19, .34]}
      rot={[.06, 0, side * -.1]} color={C.tank} rough={.82} shadow />)}
    {/* gola em U: peito/pescoço de pele dentro do decote + borda da gola */}
    <BallF pos={[0, 1.88, .07]} scale={[.3, .17, .15]} color={C.skin} rough={.65} />
    <mesh position={[0, 1.95, .235]} rotation={[.45, 0, Math.PI]} scale={[1, .62, .5]}>
      <torusGeometry args={[.24, .032, 6, 12, Math.PI]} />
      <meshStandardMaterial color={C.tankDark} roughness={.85} flatShading />
    </mesh>
    <Box pos={[0, 1.9, -.235]} size={[.52, .3, .07]} rot={[-.08, 0, 0]} color={C.tank} rough={.82} shadow />
    {/* trapézio gigante + nuca (costas) e pescoço curto e grosso */}
    <BallF pos={[0, 1.94, -.14]} scale={[.44, .19, .24]} color={C.skin} rough={.65} shadow />
    {SIDES.map(side => <Box key={side} pos={[side * .3, 1.97, -.05]} size={[.34, .13, .24]}
      rot={[0, side * .15, side * -.42]} color={C.skinShade} rough={.68} />)}
    <mesh position={[0, 2.02, .02]} castShadow>
      <cylinderGeometry args={[.125, .155, .2, 8]} />
      <meshStandardMaterial color={C.skin} roughness={.65} flatShading />
    </mesh>

    {/* ===== cinto preto largo, fivela prateada retangular grande ===== */}
    <mesh position={[0, 1.13, 0]} scale={[1, 1, .7]} castShadow>
      <cylinderGeometry args={[.365, .375, .14, 10]} />
      <meshStandardMaterial color={C.belt} roughness={.7} flatShading />
    </mesh>
    <Box pos={[0, 1.13, .265]} size={[.21, .15, .04]} color={C.silver} rough={.28} metal={.9} />
    <Box pos={[0, 1.13, .275]} size={[.135, .085, .042]} color={C.beltDark} rough={.7} />
    <Box pos={[0, 1.13, .285]} size={[.02, .07, .02]} color={C.silver} rough={.3} metal={.9} />
    {SIDES.map(side => <Box key={side} pos={[side * .3, 1.13, .16]} size={[.05, .16, .05]}
      rot={[0, side * .7, 0]} color={C.beltDark} rough={.75} />)}

    {/* ===== quadril da calça marrom larga ===== */}
    <BallF pos={[0, 1.0, 0]} scale={[.35, .21, .25]} color={C.pants} rough={.92} shadow />
    <Boxes color={C.pantsDark} rough={.92} items={SIDES.map(side => ({
      pos: [side * .17, 1.02, .225] as Vec3, rot: [.1, side * .3, side * .5] as Vec3, scale: [.16, .025, .015] as Vec3,
    }))} />

    {/* ===== cabeça relativamente pequena, expressão de raiva ===== */}
    <group ref={head} position={[0, 2.08, .03]}>
      <BallF pos={[0, .17, 0]} scale={[.145, .165, .15]} color={C.skin} rough={.62} shadow />
      {/* mandíbula quadrada + queixo */}
      <Box pos={[0, .02, .025]} size={[.205, .14, .175]} color={C.skin} rough={.62} shadow />
      <Box pos={[0, -.045, .055]} size={[.13, .055, .1]} color={C.skinShade} rough={.65} />
      {SIDES.map(side => <group key={side}>
        <BallF pos={[side * .105, .1, .07]} scale={[.052, .068, .062]} color={C.skin} rough={.62} />
        {/* orelha aparente */}
        <BallF pos={[side * .152, .16, -.01]} scale={[.032, .06, .05]} color={C.skin} rough={.62} />
        <BallF pos={[side * .168, .16, -.005]} scale={[.014, .032, .026]} color={C.skinDeep} rough={.7} />
        {/* sobrancelha grossa franzida (V de raiva) sobre a crista */}
        <Box pos={[side * .064, .252, .138]} size={[.09, .028, .03]} rot={[.15, side * .12, side * .42]} color={C.brow} rough={.95} />
        {/* olho TOTALMENTE NEGRO, fundo na órbita escura */}
        <Box pos={[side * .062, .2, .128]} size={[.08, .052, .025]} rot={[0, side * .18, side * .3]} color={C.socket} rough={.6} />
        <mesh position={[side * .06, .198, .145]}>
          <sphereGeometry args={[.03, 9, 7]} />
          <meshStandardMaterial color={C.eye} roughness={.12} metalness={.25} />
        </mesh>
        {/* sulco de raiva do nariz ao canto da boca */}
        <Box pos={[side * .082, .055, .118]} size={[.016, .11, .014]} rot={[0, side * .2, side * -.35]} color={C.skinDeep} rough={.7} />
      </group>)}
      {/* crista da sobrancelha + nariz largo */}
      <Box pos={[0, .238, .12]} size={[.23, .05, .06]} rot={[.25, 0, 0]} color={C.skinShade} rough={.65} />
      <Box pos={[0, .135, .148]} size={[.082, .11, .065]} rot={[.3, 0, 0]} color={C.skin} rough={.62} />
      {SIDES.map(side => <group key={side}>
        <BallF pos={[side * .042, .082, .152]} scale={[.033, .028, .03]} color={C.skinShade} rough={.65} />
        <BallF pos={[side * .026, .068, .168]} scale={[.013, .009, .01]} color={C.socket} rough={.8} />
      </group>)}
      {/* boca: dentes cerrados à mostra entre lábios tensos */}
      <Box pos={[0, -.004, .112]} size={[.13, .046, .025]} color={C.mouth} rough={.55} />
      <Boxes items={teeth} color={C.teeth} rough={.4} />
      <Box pos={[0, .032, .116]} size={[.14, .018, .02]} rot={[0, 0, .03]} color={C.skinDeep} rough={.7} />
      <Box pos={[0, -.042, .112]} size={[.12, .016, .018]} color={C.skinDeep} rough={.7} />
      {/* cabelo preto bem curto: topo achatado, laterais raspadas */}
      <BallF pos={[0, .295, -.045]} scale={[.152, .105, .155]} color={C.hair} rough={.9} shadow />
      <mesh position={[0, .375, -.03]} rotation={[0, Math.PI / 4, 0]} scale={[1, 1, .88]} castShadow>
        <cylinderGeometry args={[.145, .17, .085, 4]} />
        <meshStandardMaterial color={C.hair} roughness={.9} flatShading />
      </mesh>
      {SIDES.map(side => <Box key={side} pos={[side * .14, .235, -.035]} size={[.028, .15, .17]}
        color={C.hair} rough={.92} />)}
      <Box pos={[0, .27, -.145]} size={[.22, .15, .035]} color={C.hair} rough={.92} />
      {/* fumacinha vermelha subindo dos olhos + brilho fraco no rosto */}
      {SIDES.flatMap((side, s) => Array.from({ length: WISPS }, (_, i) => (
        <mesh key={`${side}-${i}`} ref={mesh => { smoke.current[s * WISPS + i] = mesh; }}
          position={[side * .065, .24 + i * .07, .13]}>
          <sphereGeometry args={[1, 7, 5]} />
          <meshBasicMaterial color={C.smoke} transparent opacity={.3} depthWrite={false} blending={AdditiveBlending} />
        </mesh>
      )))}
      <pointLight ref={glow as never} position={[0, .22, .34]} color={C.smoke} intensity={.5} distance={1.7} decay={2} />
    </group>

    {/* ===== braços enormes caídos, mãos grandes de dedos grossos ===== */}
    {SIDES.map((side, i) => <group key={side} ref={g => { arms.current[i] = g; }} position={[side * .52, 1.9, 0]}>
      <BallF pos={[side * .03, -.04, 0]} scale={[.21, .21, .21]} color={C.skin} rough={.62} shadow />
      <SegF len={.48} r1={.185} r2={.145} color={C.skin} rough={.62} shadow />
      <BallF pos={[side * .02, -.2, .03]} scale={[.175, .22, .175]} color={C.skin} rough={.62} shadow />
      <group ref={g => { elbows.current[i] = g; }} position={[0, -.48, 0]}>
        <SegF len={.44} r1={.15} r2={.105} color={C.skin} rough={.62} shadow />
        <BallF pos={[0, -.16, .02]} scale={[.145, .19, .145]} color={C.skin} rough={.62} />
        {/* mão grande + dedos grossos */}
        <BallF pos={[0, -.54, .01]} scale={[.095, .13, .095]} color={C.skin} rough={.62} shadow />
        <Boxes items={fingers(side)} color={C.skin} rough={.62} />
      </group>
    </group>)}

    {/* ===== pernas: calça larga com vinco/dobras + botas de combate ===== */}
    {SIDES.map((side, i) => <group key={side} ref={g => { legs.current[i] = g; }} position={[side * .19, 1.04, 0]}>
      <SegF len={.46} r1={.195} r2={.155} color={C.pants} rough={.92} shadow flatZ={.88} />
      <BallF pos={[0, -.22, .02]} scale={[.185, .26, .165]} color={C.pantsLight} rough={.92} />
      <SegF len={.26} r1={.15} r2={.12} pos={[0, -.46, 0]} color={C.pants} rough={.92} shadow flatZ={.88} />
      {/* vinco frontal + dobras no joelho e na barra embolada */}
      <Boxes color={C.pantsDark} rough={.95} items={[
        { pos: [0, -.24, .165], scale: [.018, .42, .014] },
        { pos: [0, -.58, .125], scale: [.016, .22, .012] },
        { pos: [0, -.47, .135], rot: [0, 0, .12], scale: [.2, .022, .014] },
        { pos: [0, -.66, .115], rot: [0, 0, -.1], scale: [.19, .026, .014] },
      ]} />
      <mesh position={[0, -.7, 0]} scale={[1, 1, .88]}>
        <cylinderGeometry args={[.135, .125, .09, 9]} />
        <meshStandardMaterial color={C.pantsDark} roughness={.95} flatShading />
      </mesh>
      {/* bota alta de combate: cano, cadarços, biqueira, sola grossa */}
      <mesh position={[0, -.86, 0]} scale={[1, 1, .92]} castShadow>
        <cylinderGeometry args={[.125, .105, .34, 9]} />
        <meshStandardMaterial color={C.boot} roughness={.6} flatShading />
      </mesh>
      <mesh position={[0, -.71, 0]} scale={[1, 1, .92]}>
        <cylinderGeometry args={[.132, .128, .06, 9]} />
        <meshStandardMaterial color={C.bootDark} roughness={.65} flatShading />
      </mesh>
      <Boxes items={laces} color={C.lace} rough={.9} />
      <Box pos={[0, -.955, .07]} size={[.2, .13, .36]} color={C.boot} rough={.55} shadow />
      <BallF pos={[0, -.965, .22]} scale={[.088, .062, .09]} color={C.bootDark} rough={.5} />
      <Box pos={[0, -1.012, .06]} size={[.22, .055, .4]} color={C.bootDark} rough={.8} />
      <Boxes items={tread} color={C.bootDark} rough={.85} />
    </group>)}
  </group></group>;
});
