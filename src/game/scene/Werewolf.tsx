// Fase 3 — lobisomem remodelado (prioridade visual do dono).
//
// Silhueta de fera bípede curvada: peito enorme, juba de espinhos, focinho
// longo com mandíbula que abre, presas, orelhas pontudas, braços longos com
// garras, pernas digitígradas e cauda articulada. As 4 variações mudam
// pelagem, olhos, escala E proporção (alfa mais massudo, pálido mais magro).
import { forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import { Color, Group } from 'three';
import { terrainHeight, WOLF_VARIANTS } from '../sim/content';
import type { Monster } from '../sim/engine';
import type { Palette } from './palette';
import { Ball, Eye, Seg, Spikes, type Vec3 } from './rig';

export type CreatureRigHandle = { draw: (m: Monster) => void };

const BULK: Record<string, number> = { cinzento: .95, marrom: 1.05, alfa: 1.2, palido: .8 };

export const Werewolf = forwardRef<CreatureRigHandle, { monster: Monster; palette: Palette }>(function Werewolf({ monster, palette: p }, ref) {
  const root = useRef<Group>(null); const body = useRef<Group>(null); const head = useRef<Group>(null);
  const jaw = useRef<Group>(null); const chest = useRef<Group>(null); const tail = useRef<Group>(null);
  const thighs = useRef<(Group | null)[]>([]); const shins = useRef<(Group | null)[]>([]);
  const shoulders = useRef<(Group | null)[]>([]); const elbows = useRef<(Group | null)[]>([]);
  const variant = WOLF_VARIANTS[monster.variant ?? 'cinzento'];
  const bulk = BULK[monster.variant ?? 'cinzento'] ?? 1;
  const furDark = useMemo(() => new Color(variant.fur).multiplyScalar(.55), [variant.fur]);
  const furLight = useMemo(() => new Color(variant.fur).lerp(new Color(0xcfc4ae), .38), [variant.fur]);

  useImperativeHandle(ref, () => ({ draw(m) {
    const r = root.current; if (!r) return;
    r.visible = m.health > 0 && m.visible;
    r.position.set(m.x, terrainHeight(m.x, m.z), m.z);
    r.rotation.y = m.yaw; r.scale.setScalar(variant.scale);
    const gait = Math.sin(m.phase * 7.6);
    const attack = m.lunge > 0 ? Math.sin((1 - m.lunge / .42) * Math.PI) : 0;
    if (body.current) {
      body.current.rotation.x = .2 + attack * .34 + Math.sin(m.phase * 3.8) * .03;
      body.current.rotation.z = gait * .045;
      body.current.position.y = Math.abs(Math.cos(m.phase * 7.6)) * .09;
    }
    if (chest.current) { const breath = 1 + Math.sin(m.phase * 2.6) * .035; chest.current.scale.set(breath, 1, breath); }
    if (head.current) {
      head.current.rotation.x = -.12 + Math.sin(m.phase * 3.8) * .06 - attack * .18;
      head.current.rotation.y = Math.sin(m.phase * 1.9) * .14;
    }
    if (jaw.current) jaw.current.rotation.x = .12 + Math.max(0, Math.sin(m.phase * 2.2)) * .16 + attack * .55;
    thighs.current.forEach((leg, i) => { if (leg) leg.rotation.x = gait * (i ? .62 : -.62) - attack * .2; });
    shins.current.forEach((leg, i) => { if (leg) leg.rotation.x = .35 + Math.max(0, -gait * (i ? 1 : -1)) * .7; });
    shoulders.current.forEach((arm, i) => {
      if (!arm) return;
      arm.rotation.x = -gait * (i ? .5 : -.5) - .32 - attack * 1.25;
      arm.rotation.z = (i ? -1 : 1) * (.22 + attack * .3);
    });
    elbows.current.forEach(arm => { if (arm) arm.rotation.x = -.42 - attack * .5; });
    if (tail.current) {
      tail.current.rotation.y = Math.sin(m.phase * 4.6) * .5;
      tail.current.rotation.x = -.7 + Math.sin(m.phase * 3.1) * .14;
    }
  } }), [variant.scale]);

  const fur = { color: variant.fur, rough: 1, flat: true };
  const dark = { color: furDark, rough: 1, flat: true };
  const mane: { pos: Vec3; rot: Vec3; scale: Vec3 }[] = [];
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    mane.push({
      pos: [Math.sin(t * Math.PI * 2) * .3 * bulk, 2.42 - t * .85, -.24 - Math.cos(t * Math.PI) * .1],
      rot: [-2.2 + t * .5, 0, Math.sin(t * Math.PI * 2) * .7],
      scale: [.11, .42 - t * .12, .11],
    });
  }
  for (let i = 0; i < 6; i++) mane.push({
    pos: [0, 2.05 - i * .2, -.34], rot: [-2.45, 0, (i % 2 ? .18 : -.18)], scale: [.1, .4, .1],
  });

  return <group ref={root}>
    <group ref={body}>
      {/* tronco: peito enorme, abdômen, quadril */}
      <group ref={chest}>
        <Ball pos={[0, 1.82, .02]} scale={[.5 * bulk, .52, .4]} {...fur} shadow />
        <Ball pos={[0, 1.78, .3]} scale={[.34 * bulk, .44, .18]} color={furLight} rough={1} flat />
      </group>
      <Ball pos={[0, 1.34, -.02]} scale={[.36 * bulk, .36, .3]} {...fur} shadow />
      <Ball pos={[0, 1.32, .2]} scale={[.24 * bulk, .3, .13]} color={furLight} rough={1} flat />
      <Ball pos={[0, 1.06, -.05]} scale={[.38 * bulk, .27, .3]} {...dark} shadow />
      {/* calça rasgada */}
      <mesh position={[0, 1.02, -.03]} scale={[1, 1, .8]}><cylinderGeometry args={[.4 * bulk, .36 * bulk, .34, 12]} /><meshStandardMaterial color={p.cloth} roughness={1} /></mesh>
      <Spikes color={p.cloth} rough={1} items={[-.3, -.18, -.06, .06, .18, .3].map(x => ({
        pos: [x * bulk, .82, .16] as Vec3, rot: [Math.PI, 0, x] as Vec3, scale: [.07, .2, .05] as Vec3,
      }))} />
      {/* trapézio + juba */}
      <Ball pos={[0, 2.24, -.12]} scale={[.44 * bulk, .3, .34]} {...fur} shadow />
      <Spikes {...dark} items={mane} />

      {/* cabeça */}
      <group ref={head} position={[0, 2.42, .14]}>
        <Ball scale={[.3 * bulk, .3, .32]} {...fur} shadow />
        <Ball pos={[0, .1, .16]} scale={[.27 * bulk, .16, .2]} {...dark} />
        {[-1, 1].map(side => <group key={side}>
          {/* orelha pontuda com interior */}
          <mesh position={[side * .2, .34, -.06]} rotation={[ -.15, 0, side * -.32]}>
            <coneGeometry args={[.13, .44, 7]} /><meshStandardMaterial {...fur} />
          </mesh>
          <mesh position={[side * .2, .32, -.015]} rotation={[-.15, 0, side * -.32]}>
            <coneGeometry args={[.07, .3, 6]} /><meshStandardMaterial color={p.rust} roughness={.9} />
          </mesh>
          {/* sobrancelha pesada + olho brilhante */}
          <Ball pos={[side * .15, .1, .27]} scale={[.11, .055, .07]} {...dark} />
          <Eye pos={[side * .145, .045, .3]} r={.042} color={variant.eyes} />
          {/* bochecha peluda */}
          <Spikes {...dark} items={[0, 1, 2].map(i => ({
            pos: [side * .3, -.05 - i * .1, .05] as Vec3,
            rot: [2.6, 0, side * .8] as Vec3, scale: [.06, .3, .06] as Vec3,
          }))} />
        </group>)}
        {/* focinho superior */}
        <Ball pos={[0, -.06, .4]} scale={[.19, .15, .3]} {...fur} shadow />
        <Ball pos={[0, -.02, .68]} scale={[.11, .085, .09]} color={p.metal} rough={.35} />
        {[-1, 1].map(side => <Ball key={side} pos={[side * .05, -.045, .75]} scale={[.028, .02, .02]} color={p.metal} rough={.5} />)}
        {/* presas superiores */}
        <Spikes color={p.bone} rough={.55} items={[
          { pos: [-.13, -.2, .6], rot: [Math.PI, 0, .12], scale: [.04, .24, .04] },
          { pos: [.13, -.2, .6], rot: [Math.PI, 0, -.12], scale: [.04, .24, .04] },
          ...[-.07, -.025, .025, .07].map(x => ({ pos: [x, -.19, .66] as Vec3, rot: [Math.PI, 0, 0] as Vec3, scale: [.02, .1, .02] as Vec3 })),
          ...[-.16, .16].map(x => ({ pos: [x, -.18, .42] as Vec3, rot: [Math.PI, 0, 0] as Vec3, scale: [.024, .13, .024] as Vec3 })),
        ]} />
        {/* mandíbula articulada */}
        <group ref={jaw} position={[0, -.17, .08]}>
          <Ball pos={[0, -.05, .3]} scale={[.15, .09, .3]} {...dark} />
          <Ball pos={[0, -.015, .38]} scale={[.09, .035, .2]} color={p.blood} rough={.45} />
          <Spikes color={p.bone} rough={.55} items={[
            { pos: [-.11, .03, .52], rot: [.15, 0, .1], scale: [.032, .17, .032] },
            { pos: [.11, .03, .52], rot: [.15, 0, -.1], scale: [.032, .17, .032] },
            ...[-.05, 0, .05].map(x => ({ pos: [x, .02, .56] as Vec3, rot: [0, 0, 0] as Vec3, scale: [.016, .07, .016] as Vec3 })),
          ]} />
        </group>
      </group>

      {/* cauda articulada */}
      <group ref={tail} position={[0, 1.12, -.3]}>
        <Ball pos={[0, -.22, -.08]} scale={[.15, .3, .15]} {...fur} shadow />
        <Ball pos={[0, -.58, -.14]} scale={[.12, .3, .12]} {...dark} />
        <mesh position={[0, -.95, -.16]} rotation={[Math.PI, 0, 0]}><coneGeometry args={[.11, .42, 8]} /><meshStandardMaterial {...dark} /></mesh>
      </group>

      {[-1, 1].map((side, i) => <group key={side}>
        {/* perna digitígrada */}
        <group ref={g => { thighs.current[i] = g; }} position={[side * .27 * bulk, 1.02, 0]}>
          <Seg len={.55} r1={.21 * bulk} r2={.14} {...fur} shadow />
          <group ref={g => { shins.current[i] = g; }} position={[0, -.55, 0]}>
            <Seg len={.48} r1={.13} r2={.09} {...dark} shadow />
            <Ball pos={[0, -.52, .14]} scale={[.13, .08, .3]} {...dark} shadow />
            <Spikes color={p.bone} rough={.5} items={[-1, 0, 1].map(c => ({
              pos: [c * .09, -.56, .46] as Vec3, rot: [Math.PI / 2 + .25, 0, c * .15] as Vec3, scale: [.032, .2, .032] as Vec3,
            }))} />
          </group>
        </group>
        {/* braço longo com garras */}
        <group ref={g => { shoulders.current[i] = g; }} position={[side * .52 * bulk, 2.02, .02]}>
          <Ball scale={[.21 * bulk, .24, .22]} {...fur} shadow />
          <Seg len={.56} r1={.17 * bulk} r2={.125} {...fur} shadow />
          <group ref={g => { elbows.current[i] = g; }} position={[0, -.56, 0]}>
            <Seg len={.54} r1={.125} r2={.09} {...dark} shadow />
            <Spikes {...dark} items={[0, 1, 2].map(t => ({
              pos: [side * .1, -.12 - t * .15, -.05] as Vec3, rot: [2.7, 0, side * .5] as Vec3, scale: [.05, .26, .05] as Vec3,
            }))} />
            <Ball pos={[0, -.6, .03]} scale={[.13, .16, .14]} {...dark} shadow />
            <Spikes color={p.bone} rough={.45} items={[-1.5, -.5, .5, 1.5].map(c => ({
              pos: [c * .062, -.78, .1] as Vec3, rot: [Math.PI + .5, 0, c * .14] as Vec3, scale: [.03, .3, .03] as Vec3,
            }))} />
          </group>
        </group>
      </group>)}
    </group>
  </group>;
});
