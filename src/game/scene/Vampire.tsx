// Vampiro da estrada remodelado a partir da referência do dono
// (frente / costas / bustos, low-poly estilizado):
// alto e esguio, pele pálida azulada, rosto angular de maçãs marcadas,
// olhos vermelhos brilhantes, sobrancelhas escuras, orelhas pontudas,
// cabelo preto penteado para trás com entradas em V, gola alta vermelha
// larga atrás da cabeça, capa longa azul-preta com forro vermelho vivo e
// barra rasgada em pontas (costas com painel central vermelho xadrez),
// camisa branca de babado volumoso e mangas bufantes com punho, colete
// vermelho de botões pretos e barra em ponta, cinto marrom de fivela
// quadrada prateada, adaga no coldre do quadril, calça azulada xadrez
// sutil, botas pretas até o joelho e mãos pálidas longas com garras.
//
// Comportamento e interface inalterados: mesmo draw(m) (deslize inclinado,
// dash com capa abrindo, ataque de braços abertos, recuo da cabeça), mesma
// assinatura { palette } para o Monsters.tsx. As cores são locais (fiéis à
// referência em qualquer tema) e as peças repetidas (xadrez, botões, pontas
// da barra, dedos) vão em InstancedMesh para poupar draw calls no celular.
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { Group, InstancedMesh, Object3D } from 'three';
import { terrainHeight } from '../sim/content';
import type { Monster } from '../sim/engine';
import type { CreatureRigHandle } from './Werewolf';
import type { Palette } from './palette';
import { Ball, Eye, Seg, Spikes, type Vec3 } from './rig';

// Paleta local da referência.
const C = {
  skin: 0xdfe9f2, skinShade: 0xaec3d6,
  hair: 0x0a111e, hairSheen: 0x1d2c40,
  cape: 0x15222f, capeDark: 0x0c1520,
  lining: 0xb80f22, liningDark: 0x7c0a18, checkRed: 0xc81e2b,
  shirt: 0xf2efe6, shirtShade: 0xd3cfc0,
  vest: 0xa81220, vestDark: 0x7c0d18,
  belt: 0x5a3620, beltDark: 0x3f2515, silver: 0xc9d2dc,
  pants: 0x22384a, pantsCheck: 0x33536b,
  boot: 0x0b1017, black: 0x11161f, bone: 0xe8e2d2, eye: 0xff1626,
} as const;

type Item = { pos: Vec3; rot?: Vec3; scale: Vec3 };
/** Cópias instanciadas de uma caixa (xadrez, botões, babados) em 1 draw call. */
function Boxes({ items, color, rough = .8, metal = 0 }: { items: Item[]; color: number; rough?: number; metal?: number }) {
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

/** Caixa única facetada (low-poly). */
function Box({ pos, size, rot = [0, 0, 0], color, rough = .8, metal = 0, shadow = false }:
  { pos: Vec3; size: Vec3; rot?: Vec3; color: number; rough?: number; metal?: number; shadow?: boolean }) {
  return <mesh position={pos} rotation={rot} castShadow={shadow}>
    <boxGeometry args={size} />
    <meshStandardMaterial color={color} roughness={rough} metalness={metal} flatShading />
  </mesh>;
}

/** Cone achatado (ponta de gola/colete, orelha, bico da bota…). */
function Point({ pos, rot = [0, 0, 0], r, len, flat = .4, color, rough = .75 }:
  { pos: Vec3; rot?: Vec3; r: number; len: number; flat?: number; color: number; rough?: number }) {
  return <mesh position={pos} rotation={rot} scale={[1, 1, flat]}>
    <coneGeometry args={[r, len, 7]} />
    <meshStandardMaterial color={color} roughness={rough} flatShading side={2} />
  </mesh>;
}

export const Vampire = forwardRef<CreatureRigHandle, { palette: Palette }>(function Vampire(_props, ref) {
  const root = useRef<Group>(null); const body = useRef<Group>(null); const cape = useRef<Group>(null);
  const head = useRef<Group>(null); const arms = useRef<(Group | null)[]>([]); const elbows = useRef<(Group | null)[]>([]);
  const legs = useRef<(Group | null)[]>([]);
  // Animação/comportamento preservados: deslize inclinado, dash, ataque, recuo.
  useImperativeHandle(ref, () => ({ draw(m: Monster) {
    const r = root.current; if (!r) return;
    r.visible = m.health > 0 && m.visible;
    const dash = m.dashTime > 0 ? 1 : 0;
    r.position.set(m.x, terrainHeight(m.x, m.z) + .14 + Math.sin(m.phase * 2.6) * .07, m.z);
    r.rotation.y = m.yaw;
    const attack = m.lunge > 0 ? Math.sin((1 - m.lunge / .42) * Math.PI) : 0;
    if (body.current) {
      body.current.rotation.x = .14 + dash * .3 + attack * .32;
      body.current.rotation.z = Math.sin(m.phase * 1.8) * .04;
    }
    if (cape.current) {
      cape.current.rotation.x = -.1 - dash * .38 + Math.sin(m.phase * 3.4) * .06;
      const flare = 1 + dash * .25 + attack * .2;
      cape.current.scale.set(flare, 1, 1);
    }
    if (head.current) {
      head.current.rotation.z = Math.sin(m.phase * 1.3) * .09;
      head.current.rotation.x = -.08 - attack * .2;
    }
    arms.current.forEach((arm, i) => {
      if (!arm) return;
      arm.rotation.x = -.28 - dash * .5 - attack * 1.3 + Math.sin(m.phase * 2.2 + i * Math.PI) * .07;
      arm.rotation.z = (i ? -1 : 1) * (.3 + attack * .55 + dash * .25);
    });
    elbows.current.forEach(arm => { if (arm) arm.rotation.x = -.35 - attack * .3; });
    legs.current.forEach((leg, i) => {
      if (leg) leg.rotation.x = .22 + dash * .45 + Math.sin(m.phase * 2.6 + i * Math.PI) * .1;
    });
  } }), []);

  const skin = { color: C.skin, rough: .55, flat: true };
  // Xadrez sutil das costas da capa: quadrados claros alternados sobre o
  // painel vermelho central (só aparecem de costas, como na referência).
  const capeChecks: Item[] = [];
  for (let row = 0; row < 9; row++) for (let col = 0; col < 4; col++) {
    if ((row + col) % 2) continue;
    const y = -.28 - row * .19;
    capeChecks.push({ pos: [-.195 + col * .13, y, -.42 + (y + 1.02) * .05], scale: [.125, .185, .012] });
  }
  // Pontas rasgadas da barra da capa (frente vermelha, costas escura).
  const hemTeeth = (z: number): Item[] => [-.52, -.35, -.18, 0, .18, .35, .52].map((x, i) => ({
    pos: [x, -1.98 - (i % 2) * .05, z] as Vec3, rot: [Math.PI, 0, (i - 3) * .05] as Vec3,
    scale: [.085, .3 - (i % 3) * .05, .025] as Vec3,
  }));

  return <group ref={root}><group ref={body}>
    {/* ===== capa longa + gola alta ===== */}
    <group ref={cape} position={[0, 2.02, -.16]}>
      {/* manto das costas: cone achatado azul-preto com forro vermelho */}
      <mesh position={[0, -1.0, -.16]} rotation={[.06, 0, 0]} scale={[1.15, 1, .36]} castShadow>
        <cylinderGeometry args={[.34, .6, 2.0, 10, 1, true]} />
        <meshStandardMaterial color={C.cape} roughness={.82} flatShading side={2} />
      </mesh>
      <mesh position={[0, -.98, -.1]} rotation={[.06, 0, 0]} scale={[1.08, .98, .32]}>
        <cylinderGeometry args={[.32, .57, 1.96, 10, 1, true]} />
        <meshStandardMaterial color={C.lining} roughness={.78} flatShading side={2} />
      </mesh>
      {/* painel central vermelho xadrez das costas */}
      <Box pos={[0, -1.02, -.4]} size={[.54, 1.78, .03]} rot={[.05, 0, 0]} color={C.liningDark} rough={.82} />
      <Boxes items={capeChecks} color={C.checkRed} rough={.82} />
      {/* abas laterais longas emoldurando o corpo (escuro fora, vermelho dentro) */}
      {[-1, 1].map(side => <group key={side}>
        <Box pos={[side * .47, -1.02, -.02]} size={[.2, 1.92, .035]} rot={[0, side * -.18, side * .07]} color={C.cape} shadow />
        <Box pos={[side * .375, -1.0, .015]} size={[.13, 1.86, .03]} rot={[0, side * -.14, side * .06]} color={C.lining} />
      </group>)}
      {/* barra rasgada em pontas */}
      <Spikes color={C.capeDark} rough={.85} items={hemTeeth(-.3)} />
      <Spikes color={C.liningDark} rough={.85} items={hemTeeth(-.12)} />
      {/* gola alta larga atrás da cabeça: vermelho por dentro, escuro por fora */}
      <Box pos={[0, .2, -.3]} size={[.72, .58, .04]} rot={[-.14, 0, 0]} color={C.capeDark} />
      <Box pos={[0, .2, -.26]} size={[.66, .54, .04]} rot={[-.14, 0, 0]} color={C.lining} />
      {[-1, 1].map(side => <group key={side}>
        <Box pos={[side * .33, .16, -.14]} size={[.34, .52, .04]} rot={[-.1, side * -.62, side * -.18]} color={C.capeDark} />
        <Box pos={[side * .315, .16, -.11]} size={[.3, .48, .035]} rot={[-.1, side * -.62, side * -.18]} color={C.lining} />
        {/* ponta da gola ao lado do rosto */}
        <Point pos={[side * .27, .3, .02]} rot={[0, side * -.4, side * -.22]} r={.11} len={.42} flat={.3} color={C.lining} />
      </group>)}
    </group>

    {/* ===== tronco: casaco, colete vermelho, babado ===== */}
    <Ball pos={[0, 1.54, 0]} scale={[.3, .44, .2]} color={C.cape} rough={.72} flat shadow />
    <mesh position={[0, 1.06, -.03]} scale={[1, 1, .74]}>
      <cylinderGeometry args={[.27, .38, .62, 10, 1, true]} />
      <meshStandardMaterial color={C.capeDark} roughness={.8} flatShading side={2} />
    </mesh>
    {/* ombros marcados do casaco */}
    {[-1, 1].map(side => <group key={side}>
      <Ball pos={[side * .31, 1.88, 0]} scale={[.16, .11, .16]} color={C.cape} rough={.7} flat shadow />
      <Point pos={[side * .42, 1.9, 0]} rot={[0, 0, side * -1.35]} r={.09} len={.22} flat={.7} color={C.capeDark} />
      {/* lapela escura sobre o colete */}
      <Box pos={[side * .21, 1.68, .16]} size={[.13, .42, .035]} rot={[.08, side * .25, side * .22]} color={C.capeDark} />
    </group>)}
    {/* colete vermelho com barra em ponta e botões pretos */}
    <Ball pos={[0, 1.52, .13]} scale={[.19, .37, .11]} color={C.vest} rough={.68} flat />
    <Point pos={[0, 1.22, .2]} rot={[0, 0, Math.PI]} r={.15} len={.3} flat={.35} color={C.vestDark} />
    <Boxes color={C.black} rough={.45} items={[1.58, 1.44, 1.3].map(y => ({
      pos: [0, y, .245] as Vec3, scale: [.032, .032, .02] as Vec3,
    }))} />
    {/* babado volumoso da camisa no pescoço (jabot em camadas) */}
    <mesh position={[0, 1.94, .05]}><cylinderGeometry args={[.06, .075, .2, 9]} /><meshStandardMaterial color={C.skin} roughness={.55} flatShading /></mesh>
    {[0, 1, 2, 3].map(i => <Ball key={i}
      pos={[0, 1.98 - i * .09, .2 + (i % 2) * .015]}
      scale={[.17 - i * .012, .075, .09]}
      color={i % 2 ? C.shirtShade : C.shirt} rough={.9} flat />)}
    {[-1, 1].map(side => <Point key={side} pos={[side * .15, 1.78, .18]}
      rot={[.25, 0, side * .55 + Math.PI]} r={.07} len={.3} flat={.45} color={C.shirtShade} rough={.9} />)}

    {/* ===== cinto marrom, fivela prateada, adaga no quadril ===== */}
    <mesh position={[0, 1.2, 0]} scale={[1, 1, .78]}>
      <cylinderGeometry args={[.325, .325, .12, 12]} />
      <meshStandardMaterial color={C.belt} roughness={.75} flatShading />
    </mesh>
    <Box pos={[0, 1.2, .255]} size={[.15, .12, .03]} color={C.silver} rough={.3} metal={.85} />
    <Box pos={[0, 1.2, .265]} size={[.1, .075, .032]} color={C.beltDark} rough={.7} />
    <Box pos={[-.3, 1.14, .1]} size={[.11, .17, .07]} rot={[0, .5, .1]} color={C.belt} />
    {/* coldre com adaga inclinada no quadril esquerdo */}
    <group position={[.31, 1.16, .12]} rotation={[0, -.35, .48]}>
      <Box pos={[0, -.16, 0]} size={[.09, .34, .055]} color={C.beltDark} />
      <Point pos={[0, -.38, 0]} rot={[0, 0, Math.PI]} r={.045} len={.14} flat={.5} color={C.belt} />
      <Box pos={[0, .02, 0]} size={[.15, .035, .045]} color={C.silver} rough={.35} metal={.8} />
      <mesh position={[0, .1, 0]}><cylinderGeometry args={[.026, .03, .14, 8]} />
        <meshStandardMaterial color={C.black} roughness={.6} flatShading /></mesh>
      <Ball pos={[0, .19, 0]} scale={[.042, .042, .042]} color={C.silver} rough={.3} metal={.85} flat />
    </group>

    {/* ===== cabeça angular ===== */}
    <group ref={head} position={[0, 2.0, .02]}>
      <Ball pos={[0, .27, .01]} scale={[.12, .175, .13]} {...skin} shadow />
      {/* maçãs marcadas + mandíbula estreita + queixo pontudo */}
      {[-1, 1].map(side => <Box key={side} pos={[side * .095, .2, .07]} size={[.07, .1, .09]}
        rot={[.15, side * .35, side * -.2]} color={C.skin} rough={.55} />)}
      <Ball pos={[0, .09, .045]} scale={[.078, .1, .088]} {...skin} />
      <Point pos={[0, -.015, .07]} rot={[.35, 0, Math.PI]} r={.04} len={.09} flat={.7} color={C.skinShade} rough={.6} />
      {[-1, 1].map(side => <group key={side}>
        {/* orelha pontuda longa */}
        <mesh position={[side * .16, .31, -.01]} rotation={[0, 0, side * -1.15]} scale={[1, 1, .5]}>
          <coneGeometry args={[.04, .2, 7]} /><meshStandardMaterial color={C.skin} roughness={.55} flatShading />
        </mesh>
        {/* órbita escura, olho vermelho brilhante, sobrancelha marcada */}
        <Box pos={[side * .052, .3, .118]} size={[.062, .045, .03]} rot={[0, side * .2, side * .18]} color={0x2a0d12} rough={.7} />
        <Eye pos={[side * .05, .3, .132]} r={.023} color={C.eye} />
        <Box pos={[side * .055, .355, .122]} size={[.085, .02, .025]} rot={[0, side * .15, side * .38]} color={C.hair} rough={.9} />
      </group>)}
      {/* nariz longo e pontudo */}
      <mesh position={[0, .21, .14]} rotation={[.6, 0, 0]} scale={[1, 1, .8]}>
        <coneGeometry args={[.026, .11, 7]} /><meshStandardMaterial color={C.skin} roughness={.55} flatShading />
      </mesh>
      {/* boca fina com presas discretas */}
      <Box pos={[0, .125, .128]} size={[.075, .015, .018]} color={0x6e1420} rough={.5} />
      <Spikes color={C.bone} rough={.4} items={[-1, 1].map(side => ({
        pos: [side * .03, .095, .128] as Vec3, rot: [Math.PI, 0, 0] as Vec3, scale: [.011, .055, .011] as Vec3,
      }))} />
      {/* cabelo preto penteado para trás, entradas em V */}
      <Ball pos={[0, .43, -.035]} scale={[.132, .115, .14]} color={C.hair} rough={.5} flat shadow />
      <Ball pos={[0, .29, -.095]} scale={[.128, .19, .075]} color={C.hair} rough={.55} flat />
      {[-1, 1].map(side => <group key={side}>
        <Box pos={[side * .12, .27, -.03]} size={[.045, .26, .1]} rot={[0, 0, side * .08]} color={C.hair} rough={.55} />
        {/* cunha da entrada: recua nas têmporas, pico no centro */}
        <Box pos={[side * .075, .445, .085]} size={[.09, .05, .07]} rot={[.5, side * -.3, side * -.55]} color={C.hair} rough={.5} />
      </group>)}
      <Point pos={[0, .405, .105]} rot={[.35, 0, Math.PI]} r={.042} len={.13} flat={.45} color={C.hair} rough={.5} />
      {/* fios penteados para trás */}
      <Boxes color={C.hairSheen} rough={.45} items={[-.06, 0, .06].map(x => ({
        pos: [x, .515, -.04] as Vec3, rot: [.35, 0, x * 1.2] as Vec3, scale: [.018, .02, .2] as Vec3,
      }))} />
    </group>

    {/* ===== braços: mangas bufantes brancas, punho, mãos com garras ===== */}
    {[-1, 1].map((side, i) => <group key={side} ref={g => { arms.current[i] = g; }} position={[side * .36, 1.86, 0]}>
      {/* manga do casaco sobre o ombro */}
      <Ball pos={[side * .02, -.05, 0]} scale={[.13, .16, .14]} color={C.cape} rough={.72} flat shadow />
      <Seg len={.4} r1={.1} r2={.125} color={C.shirt} rough={.9} flat shadow />
      <Ball pos={[0, -.24, 0]} scale={[.135, .19, .135]} color={C.shirt} rough={.9} flat />
      <group ref={g => { elbows.current[i] = g; }} position={[0, -.42, 0]}>
        <Seg len={.36} r1={.12} r2={.07} color={C.shirt} rough={.9} flat shadow />
        <Ball pos={[0, -.15, 0]} scale={[.125, .17, .125]} color={C.shirtShade} rough={.92} flat />
        {/* punho com babado */}
        <mesh position={[0, -.38, 0]}><cylinderGeometry args={[.075, .095, .1, 10]} />
          <meshStandardMaterial color={C.shirt} roughness={.9} flatShading /></mesh>
        <Spikes color={C.shirtShade} rough={.92} items={[0, 1, 2, 3, 4, 5].map(k => {
          const a = k / 6 * Math.PI * 2;
          return { pos: [Math.cos(a) * .07, -.45, Math.sin(a) * .07] as Vec3,
            rot: [Math.PI + Math.sin(a) * .5, 0, -Math.cos(a) * .5] as Vec3, scale: [.028, .09, .028] as Vec3 };
        })} />
        {/* mão pálida longa, dedos finos e garras */}
        <Ball pos={[0, -.52, .01]} scale={[.055, .1, .06]} {...skin} />
        <Spikes color={C.skin} rough={.55} items={[-1.5, -.5, .5, 1.5].map(c => ({
          pos: [c * .027, -.66, .025] as Vec3, rot: [Math.PI + .3, 0, c * .14] as Vec3, scale: [.016, .17, .016] as Vec3,
        }))} />
        <Spikes color={C.bone} rough={.4} items={[-1.5, -.5, .5, 1.5].map(c => ({
          pos: [c * .032, -.76, .045] as Vec3, rot: [Math.PI + .45, 0, c * .18] as Vec3, scale: [.009, .07, .009] as Vec3,
        }))} />
      </group>
    </group>)}

    {/* ===== pernas: calça xadrez sutil + botas até o joelho ===== */}
    {[-1, 1].map((side, i) => <group key={side} ref={g => { legs.current[i] = g; }} position={[side * .15, .98, 0]}>
      <Seg len={.48} r1={.115} r2={.085} color={C.pants} rough={.85} flat shadow />
      {/* xadrez sutil da calça (frente da coxa) */}
      <Boxes color={C.pantsCheck} rough={.85} items={[0, 1, 2].flatMap(row => [-1, 0, 1].map(col => ({
        pos: [col * .055, -.12 - row * .13, .108 - Math.abs(col) * .016] as Vec3,
        rot: [0, col * .45, 0] as Vec3, scale: [.05, .11, .012] as Vec3,
      })))} />
      {/* bota alta preta com cano largo */}
      <mesh position={[0, -.52, 0]}><cylinderGeometry args={[.105, .088, .14, 10]} />
        <meshStandardMaterial color={C.boot} roughness={.55} flatShading /></mesh>
      <Seg len={.44} r1={.082} r2={.058} pos={[0, -.5, 0]} color={C.boot} rough={.5} flat shadow />
      <Ball pos={[0, -.95, .07]} scale={[.07, .05, .16]} color={C.boot} rough={.45} flat />
      <Point pos={[0, -.96, .24]} rot={[Math.PI / 2 + .15, 0, 0]} r={.055} len={.16} flat={.55} color={C.boot} rough={.45} />
    </group>)}
  </group></group>;
});
