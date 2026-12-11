import { forwardRef, useImperativeHandle, useRef } from 'react';
import { Group } from 'three';
import { terrainHeight } from '../sim/content';
import type { Monster, Sim } from '../sim/engine';
import type { Palette } from './palette';
import { useGame } from '../store';
import { Werewolf, type CreatureRigHandle } from './Werewolf';
import { Vampire } from './Vampire';
export type MonstersHandle = { draw: (s: Sim) => void };
const Apparition = forwardRef<CreatureRigHandle, { monster: Monster; palette: Palette }>(function Apparition({ monster, palette: p }, ref) {
  const root = useRef<Group>(null); const body = useRef<Group>(null); const arms = useRef<(Group | null)[]>([]); const legs = useRef<(Group | null)[]>([]);
  const ghost = monster.kind === 'fantasma' || monster.kind === 'espirito'; const col = ghost ? p.ghost : p.shirt;
  useImperativeHandle(ref, () => ({ draw(m) {
    const r = root.current; if (!r) return;
    r.visible = m.health > 0 && m.visible; r.position.set(m.x, terrainHeight(m.x, m.z) + (ghost ? .5 + Math.sin(m.phase * 2) * .22 : 0), m.z); r.rotation.y = m.yaw;
    const attack = m.lunge > 0 ? Math.sin((1 - m.lunge / .42) * Math.PI) : 0; const spasm = Math.sin(m.phase * 13) * Math.sin(m.phase * 3.7);
    if (body.current) { body.current.rotation.x = attack * .42; body.current.rotation.z = ghost ? Math.sin(m.phase * 1.8) * .1 : spasm * .1; }
    arms.current.forEach((arm, i) => { if (arm) arm.rotation.x = ghost ? -.25 - attack * 1.1 : spasm * .35 - attack * 1.25; });
    legs.current.forEach((leg, i) => { if (leg) leg.rotation.x = ghost ? 0 : Math.sin(m.phase * 7 + i * Math.PI) * .35; });
  } }), [ghost]);
  return <group ref={root}><group ref={body}>
    <mesh castShadow position={[0, 1.25, 0]}><coneGeometry args={[ghost ? .62 : .48, 1.9, ghost ? 7 : 5]} /><meshStandardMaterial color={col} transparent={ghost} opacity={ghost ? .55 : 1} emissive={ghost ? p.ghost : p.metal} emissiveIntensity={ghost ? .6 : 0} /></mesh>
    <mesh position={[0, 2.35, .1]} rotation={ghost ? [0, 0, 0] : [.12, 0, .12]}><icosahedronGeometry args={[.34, 0]} /><meshStandardMaterial color={col} transparent={ghost} opacity={.8} /></mesh>
    {[-1, 1].map((side, i) => <group key={side}>
      <group ref={g => { arms.current[i] = g; }} position={[side * .52, 1.92, .04]}>
        <mesh castShadow position={[0, -.46, .08]}><boxGeometry args={[.2, 1.05, .24]} /><meshStandardMaterial color={col} transparent={ghost} opacity={.7} /></mesh>
      </group>
      <mesh position={[side * .12, 2.4, .36]}><sphereGeometry args={[.055, 5, 4]} /><meshStandardMaterial color={ghost ? p.blood : p.metal} emissive={ghost ? p.blood : p.metal} emissiveIntensity={3} /></mesh>
      {!ghost && <group ref={g => { legs.current[i] = g; }} position={[side * .2, .75, 0]}><mesh position={[0, -.4, 0]}><boxGeometry args={[.26, .8, .3]} /><meshStandardMaterial color={p.metal} /></mesh></group>}
    </group>)}
  </group></group>;
});
export const Monsters = forwardRef<MonstersHandle, { palette: Palette }>(function Monsters({ palette: p }, ref) {
  const sim = useGame(g => g.sim); const rigs = useRef<Record<number, CreatureRigHandle | null>>({});
  useImperativeHandle(ref, () => ({ draw(s) { for (const m of s.monsters) rigs.current[m.id]?.draw(m); } }), []);
  return <>{sim.monsters.map(m => {
    const setRef = (rig: CreatureRigHandle | null) => { rigs.current[m.id] = rig; };
    if (m.kind === 'lobisomem') return <Werewolf key={m.id} ref={setRef} monster={m} palette={p} />;
    if (m.kind === 'vampiro') return <Vampire key={m.id} ref={setRef} palette={p} />;
    return <Apparition key={m.id} ref={setRef} monster={m} palette={p} />;
  })}</>;
});
