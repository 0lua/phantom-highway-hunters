import { forwardRef, useImperativeHandle, useRef } from 'react';
import { Group } from 'three';
import { terrainHeight } from '../sim/content';
import type { Monster } from '../sim/engine';
import type { CreatureRigHandle } from './Werewolf';
import type { Palette } from './palette';
export const Vampire = forwardRef<CreatureRigHandle, { palette: Palette }>(function Vampire({ palette: p }, ref) {
  const root = useRef<Group>(null); const body = useRef<Group>(null); const cape = useRef<Group>(null); const arms = useRef<(Group | null)[]>([]);
  useImperativeHandle(ref, () => ({ draw(m) {
    const r = root.current; if (!r) return;
    r.visible = m.health > 0 && m.visible; r.position.set(m.x, terrainHeight(m.x, m.z) + .12 + Math.sin(m.phase * 3) * .06, m.z); r.rotation.y = m.yaw;
    const attack = m.lunge > 0 ? Math.sin((1 - m.lunge / .42) * Math.PI) : 0;
    if (body.current) { body.current.rotation.x = .1 + (m.dashTime > 0 ? .25 : 0) + attack * .3; body.current.rotation.z = Math.sin(m.phase * 2) * .035; }
    if (cape.current) cape.current.rotation.x = -.08 + Math.sin(m.phase * 4) * .07 - (m.dashTime > 0 ? .25 : 0);
    arms.current.forEach((arm, i) => { if (arm) { arm.rotation.x = -.2 - attack * 1.25; arm.rotation.z = (i ? -1 : 1) * (.13 + attack * .2); } });
  } }), []);
  return <group ref={root}><group ref={body}>
    <group ref={cape} position={[0, 1.42, -.27]}>
      <mesh castShadow position={[0, -.2, -.12]} rotation={[.06, 0, 0]}><coneGeometry args={[.78, 2.15, 5]} /><meshStandardMaterial color={p.blood} roughness={.82} side={2} /></mesh>
    </group>
    <mesh castShadow position={[0, 1.36, 0]}><boxGeometry args={[.72, 1.45, .42]} /><meshStandardMaterial color={p.metal} roughness={.55} /></mesh>
    <mesh position={[0, 1.65, .23]}><boxGeometry args={[.16, .72, .035]} /><meshStandardMaterial color={p.blood} /></mesh>
    <mesh castShadow position={[0, .58, 0]}><boxGeometry args={[.64, .5, .38]} /><meshStandardMaterial color={p.metal} /></mesh>
    {[-1, 1].map((side, i) => <group key={side}>
      <mesh position={[side * .3, 2.03, .02]} rotation={[0, 0, side * -.38]}><boxGeometry args={[.15, .58, .38]} /><meshStandardMaterial color={p.metal} /></mesh>
      <group ref={g => { arms.current[i] = g; }} position={[side * .48, 1.84, 0]}>
        <mesh castShadow position={[0, -.43, 0]}><boxGeometry args={[.24, .9, .27]} /><meshStandardMaterial color={p.metal} /></mesh>
        <mesh position={[0, -.94, .02]}><boxGeometry args={[.18, .2, .2]} /><meshStandardMaterial color={p.paper} /></mesh>
      </group>
      <mesh position={[side * .12, 2.44, .32]}><sphereGeometry args={[.047, 6, 4]} /><meshStandardMaterial color={p.blood} emissive={p.blood} emissiveIntensity={5} /></mesh>
      <mesh position={[side * .1, 2.2, .35]} rotation={[Math.PI, 0, 0]}><coneGeometry args={[.032, .16, 5]} /><meshStandardMaterial color={p.paper} /></mesh>
    </group>)}
    <mesh position={[0, 2.05, 0]}><cylinderGeometry args={[.11, .13, .22, 7]} /><meshStandardMaterial color={p.paper} /></mesh>
    <mesh castShadow position={[0, 2.35, .04]}><boxGeometry args={[.44, .56, .4]} /><meshStandardMaterial color={p.paper} roughness={.72} /></mesh>
    <mesh castShadow position={[0, 2.65, -.01]}><boxGeometry args={[.47, .18, .42]} /><meshStandardMaterial color={p.metal} roughness={.8} /></mesh>
    <mesh position={[0, 2.54, -.18]} rotation={[-.18, 0, 0]}><boxGeometry args={[.44, .24, .16]} /><meshStandardMaterial color={p.metal} /></mesh>
    <mesh position={[0, 2.29, .27]}><boxGeometry args={[.09, .13, .09]} /><meshStandardMaterial color={p.paper} /></mesh>
  </group></group>;
});
