// Fase 3 — vampiro da estrada remodelado.
// Alto, magro e pálido: rosto alongado, cabelo penteado com pico de viúva,
// olhos vermelhos, presas, gola alta e capa com forro vinho que abre no
// avanço. Desliza inclinado (pernas arrastando) e ataca de braços abertos.
import { forwardRef, useImperativeHandle, useRef } from 'react';
import { Group } from 'three';
import { terrainHeight } from '../sim/content';
import type { Monster } from '../sim/engine';
import type { CreatureRigHandle } from './Werewolf';
import type { Palette } from './palette';
import { Ball, Eye, Seg, Spikes, type Vec3 } from './rig';

export const Vampire = forwardRef<CreatureRigHandle, { palette: Palette }>(function Vampire({ palette: p }, ref) {
  const root = useRef<Group>(null); const body = useRef<Group>(null); const cape = useRef<Group>(null);
  const head = useRef<Group>(null); const arms = useRef<(Group | null)[]>([]); const elbows = useRef<(Group | null)[]>([]);
  const legs = useRef<(Group | null)[]>([]);
  useImperativeHandle(ref, () => ({ draw(m) {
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

  const coat = { color: p.metal, rough: .62 };
  const skin = { color: p.paper, rough: .58 };
  return <group ref={root}><group ref={body}>
    {/* capa com forro vinho + gola alta */}
    <group ref={cape} position={[0, 1.98, -.2]}>
      <mesh position={[0, -.85, -.22]} rotation={[.1, 0, 0]} scale={[1.25, 1, .42]} castShadow>
        <coneGeometry args={[.72, 2.05, 12, 1, true]} />
        <meshStandardMaterial color={p.metal} roughness={.8} side={2} />
      </mesh>
      <mesh position={[0, -.82, -.17]} rotation={[.1, 0, 0]} scale={[1.16, .97, .4]}>
        <coneGeometry args={[.7, 2, 12, 1, true]} />
        <meshStandardMaterial color={p.blood} roughness={.75} side={2} />
      </mesh>
      {[-1, 1].map(side => <mesh key={side} position={[side * .24, .18, -.1]} rotation={[-.25, side * .5, side * -.55]}>
        <boxGeometry args={[.34, .55, .04]} /><meshStandardMaterial color={p.blood} roughness={.7} side={2} />
      </mesh>)}
    </group>
    {/* tronco magro: casaco longo, colete, lenço */}
    <Ball pos={[0, 1.52, 0]} scale={[.29, .42, .19]} {...coat} shadow />
    <mesh position={[0, 1.02, -.02]} scale={[1, 1, .72]}><cylinderGeometry args={[.27, .4, .72, 12, 1, true]} /><meshStandardMaterial {...coat} side={2} /></mesh>
    <Ball pos={[0, 1.56, .13]} scale={[.15, .34, .09]} color={p.blood} rough={.65} />
    <mesh position={[0, 1.82, .17]} rotation={[.3, 0, 0]}><boxGeometry args={[.09, .2, .04]} /><meshStandardMaterial color={p.paper} roughness={.85} /></mesh>
    <mesh position={[0, 1.9, .15]}><sphereGeometry args={[.045, 8, 6]} /><meshStandardMaterial color={p.blood} emissive={p.blood} emissiveIntensity={.7} roughness={.3} /></mesh>
    {[-1, 1].map(side => <Ball key={side} pos={[side * .31, 1.86, 0]} scale={[.12, .1, .13]} {...coat} shadow />)}

    {/* cabeça alongada */}
    <group ref={head} position={[0, 1.98, .02]}>
      <mesh position={[0, .03, 0]}><cylinderGeometry args={[.055, .07, .18, 9]} /><meshStandardMaterial {...skin} /></mesh>
      <Ball pos={[0, .26, .01]} scale={[.115, .17, .125]} {...skin} shadow />
      <Ball pos={[0, .1, .05]} scale={[.085, .1, .09]} {...skin} />
      {[-1, 1].map(side => <group key={side}>
        <Ball pos={[side * .095, .2, .07]} scale={[.045, .07, .06]} {...skin} />
        <mesh position={[side * .125, .27, -.01]} rotation={[0, 0, side * -.5]}><coneGeometry args={[.032, .13, 6]} /><meshStandardMaterial {...skin} /></mesh>
        <Eye pos={[side * .048, .3, .125]} r={.021} color={p.blood} />
        <mesh position={[side * .05, .345, .118]} rotation={[0, 0, side * .35]}><boxGeometry args={[.06, .013, .016]} /><meshStandardMaterial color={p.metal} roughness={.9} /></mesh>
      </group>)}
      <mesh position={[0, .21, .135]} rotation={[.55, 0, 0]}><coneGeometry args={[.024, .09, 7]} /><meshStandardMaterial {...skin} /></mesh>
      {/* boca com presas */}
      <mesh position={[0, .125, .128]}><boxGeometry args={[.07, .016, .018]} /><meshStandardMaterial color={p.blood} roughness={.5} /></mesh>
      <Spikes color={p.bone} rough={.4} items={[-1, 1].map(side => ({
        pos: [side * .032, .085, .128] as Vec3, rot: [Math.PI, 0, 0] as Vec3, scale: [.013, .075, .013] as Vec3,
      }))} />
      {/* cabelo penteado para trás com pico de viúva */}
      <Ball pos={[0, .4, -.035]} scale={[.125, .11, .13]} color={p.metal} rough={.5} shadow />
      <mesh position={[0, .38, .085]} rotation={[.9, 0, 0]}><coneGeometry args={[.045, .14, 6]} /><meshStandardMaterial color={p.metal} roughness={.5} /></mesh>
      {[-1, 1].map(side => <Ball key={side} pos={[side * .115, .3, -.05]} scale={[.04, .14, .09]} color={p.metal} rough={.55} />)}
    </group>

    {/* braços longos, mãos pálidas com unhas-garra */}
    {[-1, 1].map((side, i) => <group key={side} ref={g => { arms.current[i] = g; }} position={[side * .34, 1.84, 0]}>
      <Seg len={.42} r1={.085} r2={.065} {...coat} shadow />
      <group ref={g => { elbows.current[i] = g; }} position={[0, -.42, 0]}>
        <Seg len={.4} r1={.06} r2={.045} {...coat} shadow />
        <Ball pos={[0, -.46, .01]} scale={[.055, .09, .06]} {...skin} />
        <Spikes color={p.bone} rough={.4} items={[-1.5, -.5, .5, 1.5].map(c => ({
          pos: [c * .028, -.6, .03] as Vec3, rot: [Math.PI + .35, 0, c * .12] as Vec3, scale: [.013, .15, .013] as Vec3,
        }))} />
      </group>
    </group>)}

    {/* pernas finas arrastando + botas */}
    {[-1, 1].map((side, i) => <group key={side} ref={g => { legs.current[i] = g; }} position={[side * .14, .95, 0]}>
      <Seg len={.5} r1={.095} r2={.07} {...coat} shadow />
      <Seg len={.44} r1={.065} r2={.05} pos={[0, -.5, 0]} {...coat} />
      <Ball pos={[0, -.97, .06]} scale={[.065, .045, .15]} color={p.metal} rough={.45} />
    </group>)}
  </group></group>;
});
