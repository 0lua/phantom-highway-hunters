import { forwardRef, useImperativeHandle, useRef } from 'react';
import { Group } from 'three';
import { terrainHeight, WOLF_VARIANTS } from '../sim/content';
import type { Monster } from '../sim/engine';
import type { Palette } from './palette';
export type CreatureRigHandle = { draw: (m: Monster) => void };
export const Werewolf = forwardRef<CreatureRigHandle, { monster: Monster; palette: Palette }>(function Werewolf({ monster, palette: p }, ref) {
  const root = useRef<Group>(null); const body = useRef<Group>(null); const tail = useRef<Group>(null);
  const thighs = useRef<(Group | null)[]>([]); const shins = useRef<(Group | null)[]>([]); const shoulders = useRef<(Group | null)[]>([]); const elbows = useRef<(Group | null)[]>([]);
  const variant = WOLF_VARIANTS[monster.variant ?? 'cinzento'];
  useImperativeHandle(ref, () => ({ draw(m) {
    const r = root.current; if (!r) return;
    r.visible = m.health > 0 && m.visible; r.position.set(m.x, terrainHeight(m.x, m.z), m.z); r.rotation.y = m.yaw; r.scale.setScalar(variant.scale);
    const walk = Math.sin(m.phase * 8); const attack = m.lunge > 0 ? Math.sin((1 - m.lunge / .42) * Math.PI) : 0;
    if (body.current) { body.current.rotation.x = .16 + attack * .36; body.current.rotation.z = walk * .025; }
    thighs.current.forEach((leg, i) => { if (leg) leg.rotation.x = walk * (i ? .55 : -.55) - attack * .25; });
    shins.current.forEach((leg, i) => { if (leg) leg.rotation.x = Math.max(0, -walk * (i ? 1 : -1)) * .55; });
    shoulders.current.forEach((arm, i) => { if (arm) { arm.rotation.x = -walk * (i ? .45 : -.45) - .25 - attack * 1.1; arm.rotation.z = i ? -.18 : .18; } });
    elbows.current.forEach(arm => { if (arm) arm.rotation.x = -.3 - attack * .55; });
    if (tail.current) { tail.current.rotation.y = Math.sin(m.phase * 5) * .45; tail.current.rotation.x = -.85 + Math.sin(m.phase * 3) * .1; }
  } }), [variant.scale]);
  return <group ref={root}>
    <group ref={body}>
      <mesh castShadow position={[0, 1.55, 0]} rotation={[.08, 0, 0]}><boxGeometry args={[.92, 1.15, .58]} /><meshStandardMaterial color={variant.fur} roughness={.95} /></mesh>
      <mesh position={[0, 1.72, .315]}><boxGeometry args={[.58, .64, .06]} /><meshStandardMaterial color={p.dust} roughness={1} /></mesh>
      <mesh position={[0, 1.26, .32]}><boxGeometry args={[.46, .35, .055]} /><meshStandardMaterial color={p.dust} roughness={1} /></mesh>
      <mesh castShadow position={[0, .96, 0]}><boxGeometry args={[.7, .42, .48]} /><meshStandardMaterial color={variant.fur} /></mesh>
      {[0, 1, 2, 3, 4].map(i => <mesh key={i} position={[0, 1.25 + i * .24, -.38]} rotation={[-Math.PI / 2, 0, 0]}><coneGeometry args={[.13, .48, 4]} /><meshStandardMaterial color={variant.fur} /></mesh>)}
      <mesh castShadow position={[0, 2.42, .16]} rotation={[.12, 0, 0]}><boxGeometry args={[.62, .62, .55]} /><meshStandardMaterial color={variant.fur} /></mesh>
      <mesh position={[0, 2.3, .53]}><boxGeometry args={[.4, .27, .52]} /><meshStandardMaterial color={variant.fur} /></mesh>
      <mesh position={[0, 2.32, .82]}><boxGeometry args={[.28, .16, .12]} /><meshStandardMaterial color={p.metal} /></mesh>
      {[-1, 1].map(side => <group key={side}>
        <mesh position={[side * .23, 2.84, .04]} rotation={[0, 0, side * -.18]}><coneGeometry args={[.17, .48, 4]} /><meshStandardMaterial color={variant.fur} /></mesh>
        <mesh position={[side * .16, 2.5, .46]}><sphereGeometry args={[.055, 6, 4]} /><meshStandardMaterial color={variant.eyes} emissive={variant.eyes} emissiveIntensity={3} /></mesh>
        <mesh position={[side * .12, 2.17, .7]} rotation={[Math.PI, 0, 0]}><coneGeometry args={[.045, .2, 5]} /><meshStandardMaterial color={p.paper} /></mesh>
      </group>)}
      <mesh position={[0, .89, .02]}><boxGeometry args={[.86, .16, .58]} /><meshStandardMaterial color={p.jacket} roughness={1} /></mesh>
      {[-1, 0, 1].map(i => <mesh key={i} position={[i * .22, .58 - Math.abs(i) * .05, .25]} rotation={[0, 0, i * .12]}><boxGeometry args={[.25, .58 - Math.abs(i) * .12, .08]} /><meshStandardMaterial color={p.wood} roughness={1} /></mesh>)}
      <group ref={tail} position={[0, 1.04, -.27]} rotation={[-.85, 0, 0]}>
        <mesh castShadow position={[0, -.55, 0]}><coneGeometry args={[.22, 1.25, 7]} /><meshStandardMaterial color={variant.fur} /></mesh>
      </group>
      {[-1, 1].map((side, i) => <group key={side}>
        <group ref={g => { thighs.current[i] = g; }} position={[side * .28, 1.02, 0]}>
          <mesh castShadow position={[0, -.32, 0]}><boxGeometry args={[.36, .68, .4]} /><meshStandardMaterial color={variant.fur} /></mesh>
          <group ref={g => { shins.current[i] = g; }} position={[0, -.62, 0]}>
            <mesh castShadow position={[0, -.3, .03]}><boxGeometry args={[.27, .62, .3]} /><meshStandardMaterial color={variant.fur} /></mesh>
            <mesh position={[0, -.62, .18]}><boxGeometry args={[.34, .18, .58]} /><meshStandardMaterial color={variant.fur} /></mesh>
            {[-1, 0, 1].map(c => <mesh key={c} position={[c * .11, -.67, .51]} rotation={[Math.PI / 2, 0, 0]}><coneGeometry args={[.035, .22, 4]} /><meshStandardMaterial color={p.paper} /></mesh>)}
          </group>
        </group>
        <group ref={g => { shoulders.current[i] = g; }} position={[side * .61, 2.02, 0]}>
          <mesh castShadow position={[0, -.34, 0]}><boxGeometry args={[.35, .72, .4]} /><meshStandardMaterial color={variant.fur} /></mesh>
          <group ref={g => { elbows.current[i] = g; }} position={[0, -.66, 0]}>
            <mesh castShadow position={[0, -.32, .02]}><boxGeometry args={[.29, .66, .32]} /><meshStandardMaterial color={variant.fur} /></mesh>
            {[0, 1, 2].map(w => <mesh key={w} position={[0, -.18 - w * .14, .02]}><boxGeometry args={[.34, .07, .36]} /><meshStandardMaterial color={p.jacket} roughness={1} /></mesh>)}
            {[-1, 0, 1].map(c => <mesh key={c} position={[c * .09, -.72, .13]} rotation={[Math.PI, 0, 0]}><coneGeometry args={[.035, .3, 4]} /><meshStandardMaterial color={p.paper} /></mesh>)}
          </group>
        </group>
      </group>)}
    </group>
  </group>;
});
