// Lobisomem remodelado pela referência do dono (frente/perfil/costas + paleta).
//
// Bípede alto, ereto e musculoso, low-poly estilizado: pelagem cinza escura
// azulada espetada em camadas (juba ao redor de cabeça/pescoço, ombros,
// braços e costas), cabeça de lobo de focinho alongado, nariz preto,
// mandíbula com presas, orelhas pontudas, olhos vermelhos brilhantes,
// peito/abdômen bege definidos sem pelo na frente, braços longos com mãos
// de garras curvas, cinto marrom de fivela quadrada prateada, tanga/saia de
// couro marrom rasgada em pontas, pernas digitígradas (coxa peluda, canela
// longa fina escura, pé de lobo com dedos/garras) e cauda grossa espetada.
//
// As 4 variações mantêm identidade sem tocar em vida/velocidade (content.ts):
// cinzento = referência; marrom = pelagem marrom; alfa = maior, mais
// massudo e de juba maior; pálido = pelagem clara e mais magro.
// Comportamento, bote/recuo e fraqueza à prata vivem na simulação — aqui só
// a pose (andar/correr/bote) sobre os mesmos refs de antes.
import { forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import { Color, Group } from 'three';
import { terrainHeight, WOLF_VARIANTS } from '../sim/content';
import type { Monster } from '../sim/engine';
import type { Palette } from './palette';
import { Ball, Eye, Seg, Spikes, type Vec3 } from './rig';

export type CreatureRigHandle = { draw: (m: Monster) => void };

const BULK: Record<string, number> = { cinzento: .95, marrom: 1.05, alfa: 1.22, palido: .82 };
// Juba: alfa imponente, pálido mais rala.
const MANE: Record<string, number> = { cinzento: 1, marrom: 1.05, alfa: 1.38, palido: .85 };
// Olhos vermelhos brilhantes da referência, com tom por variação.
const EYES: Record<string, number> = { cinzento: 0xff1e1e, marrom: 0xff2c14, alfa: 0xff0000, palido: 0xff4545 };
// Bege do peito/abdômen, tingido por variação (alfa mais sombrio, pálido claro).
const CHEST: Record<string, number> = { cinzento: 0xd9c8ab, marrom: 0xd3b894, alfa: 0xa99a84, palido: 0xe8e0d0 };
// Couro da referência: cinto escuro, tanga marrom avermelhada, painel central quase preto.
const BELT = 0x4a2418, LEATHER = 0x7c3a20, LEATHER_DARK = 0x54281a, LOIN = 0x1c1719, NOSE = 0x0d0d10;

export const Werewolf = forwardRef<CreatureRigHandle, { monster: Monster; palette: Palette }>(function Werewolf({ monster, palette: p }, ref) {
  const root = useRef<Group>(null); const body = useRef<Group>(null); const head = useRef<Group>(null);
  const jaw = useRef<Group>(null); const chest = useRef<Group>(null); const tail = useRef<Group>(null);
  const thighs = useRef<(Group | null)[]>([]); const shins = useRef<(Group | null)[]>([]);
  const shoulders = useRef<(Group | null)[]>([]); const elbows = useRef<(Group | null)[]>([]);
  const id = monster.variant ?? 'cinzento';
  const variant = WOLF_VARIANTS[id];
  const bulk = BULK[id] ?? 1, maneScale = MANE[id] ?? 1;
  const furDark = useMemo(() => new Color(variant.fur).multiplyScalar(.52), [variant.fur]);
  const furLight = useMemo(() => new Color(variant.fur).lerp(new Color(0xb9c0c9), .34), [variant.fur]);
  const chestDark = useMemo(() => new Color(CHEST[id] ?? 0xd9c8ab).multiplyScalar(.78), [id]);

  useImperativeHandle(ref, () => ({ draw(m) {
    const r = root.current; if (!r) return;
    r.visible = m.health > 0 && m.visible;
    r.position.set(m.x, terrainHeight(m.x, m.z), m.z);
    r.rotation.y = m.yaw; r.scale.setScalar(variant.scale);
    const gait = Math.sin(m.phase * 7.6);
    const attack = m.lunge > 0 ? Math.sin((1 - m.lunge / .42) * Math.PI) : 0;
    if (body.current) {
      // Ereto como na referência; só inclina de verdade no bote.
      body.current.rotation.x = .07 + attack * .4 + Math.sin(m.phase * 3.8) * .025;
      body.current.rotation.z = gait * .04;
      body.current.position.y = Math.abs(Math.cos(m.phase * 7.6)) * .09;
    }
    if (chest.current) { const breath = 1 + Math.sin(m.phase * 2.6) * .03; chest.current.scale.set(breath, 1, breath); }
    if (head.current) {
      head.current.rotation.x = -.03 + Math.sin(m.phase * 3.8) * .05 - attack * .16;
      head.current.rotation.y = Math.sin(m.phase * 1.9) * .13;
    }
    if (jaw.current) jaw.current.rotation.x = .1 + Math.max(0, Math.sin(m.phase * 2.2)) * .15 + attack * .55;
    thighs.current.forEach((leg, i) => { if (leg) leg.rotation.x = gait * (i ? .62 : -.62) - attack * .2; });
    shins.current.forEach((leg, i) => { if (leg) leg.rotation.x = .38 + Math.max(0, -gait * (i ? 1 : -1)) * .7; });
    shoulders.current.forEach((arm, i) => {
      if (!arm) return;
      arm.rotation.x = -gait * (i ? .48 : -.48) - .1 - attack * 1.3;
      arm.rotation.z = (i ? -1 : 1) * (.16 + attack * .3);
    });
    elbows.current.forEach(arm => { if (arm) arm.rotation.x = -.28 - attack * .5; });
    if (tail.current) {
      tail.current.rotation.y = Math.sin(m.phase * 4.6) * .45;
      tail.current.rotation.x = -.42 + Math.sin(m.phase * 3.1) * .13 + attack * .2;
    }
  } }), [variant.scale]);

  const fur = { color: variant.fur, rough: 1, flat: true };
  const dark = { color: furDark, rough: 1, flat: true };
  const light = { color: furLight, rough: 1, flat: true };
  const skin = { color: CHEST[id] ?? 0xd9c8ab, rough: .85, flat: true };

  // Juba em camadas ao redor de pescoço/ombros + espinhos das costas,
  // num único InstancedMesh (leve no celular).
  const mane: { pos: Vec3; rot: Vec3; scale: Vec3 }[] = [];
  for (let layer = 0; layer < 3; layer++) {
    const n = 11 - layer, y = 2.3 - layer * .17, rad = (.34 + layer * .07) * bulk;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      if (Math.cos(a) > .82 && layer === 0) continue; // garganta livre p/ o peito bege
      mane.push({
        pos: [Math.sin(a) * rad, y, Math.cos(a) * rad * .82 - .04],
        rot: [Math.PI - Math.cos(a) * .55, 0, -Math.sin(a) * .7],
        scale: [.085, (.34 + layer * .05) * maneScale, .085],
      });
    }
  }
  for (let i = 0; i < 7; i++) mane.push({ // fileira da espinha até o cinto
    pos: [(i % 2 ? .07 : -.07) * bulk, 2.12 - i * .13, -.36 + i * .012],
    rot: [-2.5, 0, (i % 2 ? .22 : -.22)], scale: [.08, .36 * maneScale, .08],
  });
  for (const side of [-1, 1]) for (let i = 0; i < 4; i++) mane.push({ // ombreiras espetadas
    pos: [side * (.42 + i * .05) * bulk, 2.16 - i * .09, -.1 + (i % 2) * .12],
    rot: [Math.PI + .25, 0, -side * .8], scale: [.075, .32 * maneScale, .075],
  });

  // Pontas rasgadas da tanga ao redor das coxas (frente mais longa).
  const skirt: { pos: Vec3; rot: Vec3; scale: Vec3 }[] = [];
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2, front = Math.max(0, Math.cos(a));
    skirt.push({
      pos: [Math.sin(a) * .42 * bulk, 1.06, Math.cos(a) * .34],
      rot: [Math.PI - Math.cos(a) * .18, 0, -Math.sin(a) * .18],
      scale: [.11, .34 + front * .16 + (i % 3) * .05, .045],
    });
  }

  return <group ref={root}>
    <group ref={body}>
      {/* tronco peludo (costas/laterais) */}
      <group ref={chest}>
        <Ball pos={[0, 1.86, -.03]} scale={[.47 * bulk, .42, .34]} {...fur} shadow />
        {/* peitorais bege definidos, sem pelo na frente */}
        {[-1, 1].map(side => <Ball key={side} pos={[side * .2 * bulk, 1.92, .24]} scale={[.21 * bulk, .2, .13]} {...skin} shadow />)}
        <Ball pos={[0, 1.76, .26]} scale={[.3 * bulk, .14, .11]} {...skin} />
      </group>
      <Ball pos={[0, 1.5, -.04]} scale={[.37 * bulk, .3, .28]} {...fur} shadow />
      {/* abdômen bege: 3 fileiras de gomos com sombra entre elas */}
      {[0, 1, 2].map(row => [-1, 1].map(side =>
        <Ball key={`${row}${side}`} pos={[side * .11 * bulk, 1.62 - row * .13, .22 - row * .015]}
          scale={[.105 * bulk, .062, .075]} color={row === 2 ? chestDark : skin.color} rough={.85} flat />))}
      <Ball pos={[0, 1.16, -.05]} scale={[.38 * bulk, .24, .29]} {...dark} shadow />
      {/* trapézio + juba/costas espetadas */}
      <Ball pos={[0, 2.2, -.1]} scale={[.42 * bulk, .26, .3]} {...fur} shadow />
      <Spikes {...dark} items={mane} />
      <Spikes {...light} items={mane.filter((_, i) => i % 3 === 0).map(s => ({
        pos: [s.pos[0] * 1.02, s.pos[1] + .05, s.pos[2] - .03] as Vec3, rot: s.rot,
        scale: [s.scale[0] * .7, s.scale[1] * .72, s.scale[2] * .7] as Vec3,
      }))} />

      {/* cinto marrom + fivela quadrada prateada */}
      <mesh position={[0, 1.3, -.02]} scale={[1, 1, .82]} castShadow>
        <cylinderGeometry args={[.41 * bulk, .42 * bulk, .13, 14]} />
        <meshStandardMaterial color={BELT} roughness={.8} flatShading />
      </mesh>
      <mesh position={[0, 1.3, .325]}><boxGeometry args={[.17, .13, .035]} />
        <meshStandardMaterial color={0xc9ccd4} roughness={.3} metalness={.85} /></mesh>
      <mesh position={[0, 1.3, .345]}><boxGeometry args={[.11, .075, .02]} />
        <meshStandardMaterial color={BELT} roughness={.8} /></mesh>

      {/* tanga/saia de couro rasgada em pontas + painel central escuro */}
      <mesh position={[0, 1.13, -.02]} scale={[1, 1, .82]} castShadow>
        <cylinderGeometry args={[.42 * bulk, .47 * bulk, .26, 14, 1, true]} />
        <meshStandardMaterial color={LEATHER} roughness={.95} flatShading side={2} />
      </mesh>
      <Spikes color={LEATHER} rough={.95} flat items={skirt} />
      <Spikes color={LEATHER_DARK} rough={.95} flat items={skirt.filter((_, i) => i % 2).map(s => ({
        pos: [s.pos[0] * .96, s.pos[1] - .04, s.pos[2] * .96] as Vec3, rot: s.rot,
        scale: [s.scale[0] * .8, s.scale[1] * .85, s.scale[2]] as Vec3,
      }))} />
      <mesh position={[0, .82, .24]} rotation={[Math.PI - .1, 0, 0]} scale={[1, 1, .28]}>
        <coneGeometry args={[.17 * bulk, .72, 8]} />
        <meshStandardMaterial color={LOIN} roughness={1} flatShading />
      </mesh>

      {/* cabeça de lobo */}
      <group ref={head} position={[0, 2.44, .1]}>
        <Ball scale={[.27 * bulk, .28, .3]} {...fur} shadow />
        <Ball pos={[0, .12, .1]} scale={[.24 * bulk, .15, .22]} {...dark} />
        {/* juba da cabeça: camadas espetadas para trás/lados */}
        <Spikes {...dark} items={[
          ...[0, 1, 2, 3, 4, 5, 6, 7].map(i => {
            const a = (i / 8) * Math.PI * 2;
            return {
              pos: [Math.sin(a) * .27 * bulk, .08 - Math.abs(Math.sin(a)) * .16, -.12 - Math.abs(Math.cos(a)) * .08] as Vec3,
              rot: [Math.PI + .4, 0, -Math.sin(a) * .85] as Vec3,
              scale: [.075, .36 * maneScale, .075] as Vec3,
            };
          }),
          ...[-1, 1].flatMap(side => [0, 1, 2].map(i => ({
            pos: [side * .29 * bulk, -.08 - i * .11, .02] as Vec3,
            rot: [Math.PI + .2, 0, -side * .7] as Vec3, scale: [.065, .32 * maneScale, .065] as Vec3,
          }))),
          { pos: [0, -.34, .12] as Vec3, rot: [Math.PI, 0, 0] as Vec3, scale: [.07, .26, .07] as Vec3 }, // barba do queixo
        ]} />
        {[-1, 1].map(side => <group key={side}>
          {/* orelha pontuda alta com interior escuro */}
          <mesh position={[side * .18, .38, -.07]} rotation={[-.12, 0, side * -.24]} castShadow>
            <coneGeometry args={[.115, .46, 7]} />
            <meshStandardMaterial color={variant.fur} roughness={1} flatShading />
          </mesh>
          <mesh position={[side * .18, .35, -.025]} rotation={[-.12, 0, side * -.24]}>
            <coneGeometry args={[.06, .3, 6]} />
            <meshStandardMaterial color={furDark} roughness={1} flatShading />
          </mesh>
          {/* sobrancelha pesada + olho vermelho brilhante */}
          <Ball pos={[side * .135, .09, .25]} scale={[.1, .05, .06]} {...dark} />
          <Eye pos={[side * .13, .035, .275]} r={id === 'alfa' ? .05 : .043} color={EYES[id] ?? 0xff1e1e} />
        </group>)}
        {/* focinho alongado afunilando + nariz preto */}
        <Ball pos={[0, -.05, .34]} scale={[.17, .14, .26]} {...fur} shadow />
        <Ball pos={[0, -.07, .56]} scale={[.115, .1, .18]} {...light} />
        <Ball pos={[0, -.03, .73]} scale={[.095, .075, .075]} color={NOSE} rough={.35} />
        {[-1, 1].map(side => <Ball key={side} pos={[side * .042, -.055, .79]} scale={[.026, .018, .018]} color={NOSE} rough={.5} />)}
        {/* presas superiores */}
        <Spikes color={p.bone} rough={.55} items={[
          { pos: [-.11, -.19, .62], rot: [Math.PI, 0, .1], scale: [.036, .22, .036] },
          { pos: [.11, -.19, .62], rot: [Math.PI, 0, -.1], scale: [.036, .22, .036] },
          ...[-.06, -.02, .02, .06].map(x => ({ pos: [x, -.18, .68] as Vec3, rot: [Math.PI, 0, 0] as Vec3, scale: [.018, .09, .018] as Vec3 })),
          ...[-.14, .14].map(x => ({ pos: [x, -.17, .44] as Vec3, rot: [Math.PI, 0, 0] as Vec3, scale: [.022, .12, .022] as Vec3 })),
        ]} />
        {/* mandíbula articulada com presas inferiores */}
        <group ref={jaw} position={[0, -.16, .06]}>
          <Ball pos={[0, -.04, .3]} scale={[.13, .08, .3]} {...dark} />
          <Ball pos={[0, -.01, .4]} scale={[.08, .03, .18]} color={p.blood} rough={.45} />
          <Spikes color={p.bone} rough={.55} items={[
            { pos: [-.095, .03, .55], rot: [.14, 0, .09], scale: [.03, .16, .03] },
            { pos: [.095, .03, .55], rot: [.14, 0, -.09], scale: [.03, .16, .03] },
            ...[-.045, 0, .045].map(x => ({ pos: [x, .02, .6] as Vec3, rot: [0, 0, 0] as Vec3, scale: [.015, .065, .015] as Vec3 })),
          ]} />
        </group>
      </group>

      {/* cauda grossa espetada descendo atrás */}
      <group ref={tail} position={[0, 1.14, -.3]}>
        <Ball pos={[0, -.18, -.06]} scale={[.17, .26, .17]} {...fur} shadow />
        <Ball pos={[0, -.48, -.1]} scale={[.15, .27, .15]} {...fur} shadow />
        <Ball pos={[0, -.76, -.12]} scale={[.115, .24, .115]} {...dark} />
        <mesh position={[0, -1.02, -.13]} rotation={[Math.PI, 0, 0]} castShadow>
          <coneGeometry args={[.1, .4, 8]} />
          <meshStandardMaterial color={furDark} roughness={1} flatShading />
        </mesh>
        <Spikes {...dark} items={[0, 1, 2, 3, 4, 5].map(i => ({
          pos: [(i % 2 ? .1 : -.1), -.16 - i * .16, -.14] as Vec3,
          rot: [Math.PI + .35, 0, (i % 2 ? -.55 : .55)] as Vec3,
          scale: [.06, .3 * maneScale, .06] as Vec3,
        }))} />
        <Spikes {...light} items={[0, 1, 2].map(i => ({
          pos: [0, -.3 - i * .28, -.2] as Vec3, rot: [Math.PI + .3, 0, 0] as Vec3,
          scale: [.055, .26 * maneScale, .055] as Vec3,
        }))} />
      </group>

      {[-1, 1].map((side, i) => <group key={side}>
        {/* perna digitígrada: coxa peluda, canela longa fina escura, pé de lobo */}
        <group ref={g => { thighs.current[i] = g; }} position={[side * .26 * bulk, 1.14, 0]}>
          <Seg len={.58} r1={.21 * bulk} r2={.125} {...fur} shadow />
          <Ball pos={[side * .05, -.24, .1]} scale={[.15 * bulk, .26, .13]} {...light} />
          <Spikes {...dark} items={[0, 1, 2].map(t => ({
            pos: [side * .15, -.14 - t * .17, -.08] as Vec3, rot: [Math.PI + .3, 0, -side * .55] as Vec3,
            scale: [.055, .28, .055] as Vec3,
          }))} />
          <group ref={g => { shins.current[i] = g; }} position={[0, -.58, 0]}>
            <Seg len={.5} r1={.105} r2={.065} {...dark} shadow />
            <Ball pos={[0, -.5, .02]} scale={[.085, .09, .1]} {...dark} />
            {/* pé alongado com dedos e garras */}
            <Ball pos={[0, -.55, .17]} scale={[.11, .07, .24]} {...dark} shadow />
            {[-1, 0, 1].map(c =>
              <Ball key={c} pos={[c * .075, -.57, .38]} scale={[.045, .04, .09]} {...dark} />)}
            <Spikes color={NOSE} rough={.45} items={[-1, 0, 1].map(c => ({
              pos: [c * .075, -.58, .5] as Vec3, rot: [Math.PI / 2 + .3, 0, -c * .12] as Vec3,
              scale: [.028, .16, .028] as Vec3,
            }))} />
          </group>
        </group>
        {/* braço longo musculoso, mão com garras curvas */}
        <group ref={g => { shoulders.current[i] = g; }} position={[side * .52 * bulk, 2.04, .01]}>
          <Ball scale={[.2 * bulk, .23, .21]} {...fur} shadow />
          <Seg len={.58} r1={.165 * bulk} r2={.115} {...fur} shadow />
          <Ball pos={[side * .04, -.26, .05]} scale={[.14 * bulk, .24, .14]} {...fur} />
          <Spikes {...dark} items={[0, 1, 2].map(t => ({
            pos: [side * .14, -.12 - t * .18, -.06] as Vec3, rot: [Math.PI + .3, 0, -side * .6] as Vec3,
            scale: [.055, .3 * maneScale, .055] as Vec3,
          }))} />
          <group ref={g => { elbows.current[i] = g; }} position={[0, -.58, 0]}>
            <Seg len={.56} r1={.125 * bulk} r2={.08} {...fur} shadow />
            <Ball pos={[0, -.2, -.03]} scale={[.12 * bulk, .2, .12]} {...dark} />
            <Spikes {...dark} items={[0, 1, 2, 3].map(t => ({
              pos: [side * .1, -.1 - t * .13, -.07] as Vec3, rot: [Math.PI + .3, 0, -side * .55] as Vec3,
              scale: [.05, .28 * maneScale, .05] as Vec3,
            }))} />
            {/* mão: palma, dedos escuros e garras curvas */}
            <Ball pos={[0, -.62, .03]} scale={[.115, .15, .13]} {...dark} shadow />
            <Spikes {...dark} items={[-1.5, -.5, .5, 1.5].map(c => ({
              pos: [c * .055, -.8, .05] as Vec3, rot: [Math.PI - .25, 0, -c * .13] as Vec3,
              scale: [.034, .24, .034] as Vec3,
            }))} />
            <Spikes color={NOSE} rough={.4} items={[-1.5, -.5, .5, 1.5].map(c => ({
              pos: [c * .062, -.93, .12] as Vec3, rot: [Math.PI - .8, 0, -c * .16] as Vec3,
              scale: [.026, .24, .026] as Vec3,
            }))} />
          </group>
        </group>
      </group>)}
    </group>
  </group>;
});
