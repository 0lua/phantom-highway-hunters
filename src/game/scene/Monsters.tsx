// Fase 3 — fantasma, espírito e possuído remodelados (antes: um cone com
// dois olhos para os três). Cada um com silhueta própria:
//  · fantasma: mortalha translúcida em farrapos, cabeça alongada, olhos e
//    boca ocos, braços longos alcançando, sem pernas — só névoa;
//  · espírito vingativo: curvado, casaco em tiras, correntes no peito e o
//    sino enferrujado na mão, olhos âmbar;
//  · possuído: corpo humano "errado" — cabeça torta em espasmos, olhos
//    totalmente negros, sorriso com dentes demais, veias escuras.
import { forwardRef, useImperativeHandle, useRef } from 'react';
import { Group, type MeshStandardMaterial } from 'three';
import { terrainHeight } from '../sim/content';
import type { Monster, Sim } from '../sim/engine';
import type { Palette } from './palette';
import { useGame } from '../store';
import { Werewolf, type CreatureRigHandle } from './Werewolf';
import { Vampire } from './Vampire';
import { Ball, Eye, Seg, Spikes, type Vec3 } from './rig';

export type MonstersHandle = { draw: (s: Sim) => void };

const Ghost = forwardRef<CreatureRigHandle, { palette: Palette }>(function Ghost({ palette: p }, ref) {
  const root = useRef<Group>(null); const body = useRef<Group>(null); const head = useRef<Group>(null);
  const arms = useRef<(Group | null)[]>([]); const shroud = useRef<MeshStandardMaterial>(null);
  useImperativeHandle(ref, () => ({ draw(m) {
    const r = root.current; if (!r) return;
    r.visible = m.health > 0 && m.visible;
    r.position.set(m.x, terrainHeight(m.x, m.z) + .55 + Math.sin(m.phase * 1.9) * .2, m.z);
    r.rotation.y = m.yaw;
    const attack = m.lunge > 0 ? Math.sin((1 - m.lunge / .42) * Math.PI) : 0;
    if (body.current) {
      body.current.rotation.x = .12 + attack * .45;
      body.current.rotation.z = Math.sin(m.phase * 1.6) * .09;
    }
    if (head.current) head.current.rotation.z = Math.sin(m.phase * .9) * .22;
    if (shroud.current) shroud.current.opacity = .42 + Math.sin(m.phase * 5.3) * .13;
    arms.current.forEach((arm, i) => {
      if (!arm) return;
      arm.rotation.x = -.55 - attack * 1.05 + Math.sin(m.phase * 2.1 + i * 2.4) * .14;
      arm.rotation.z = (i ? -1 : 1) * (.34 + attack * .2);
    });
  } }), []);
  const ghostMat = { color: p.ghost, rough: .4, emissive: p.ghost, ei: .55, opacity: .5 };
  const hem: { pos: Vec3; rot: Vec3; scale: Vec3 }[] = [];
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2;
    hem.push({
      pos: [Math.sin(a) * .52, .32 - (i % 3) * .12, Math.cos(a) * .52],
      rot: [Math.PI + Math.cos(a) * .35, 0, -Math.sin(a) * .35],
      scale: [.11, .55 + (i % 4) * .13, .05],
    });
  }
  return <group ref={root}><group ref={body}>
    {/* mortalha em camadas + barra em farrapos */}
    <mesh position={[0, 1.15, 0]} castShadow>
      <coneGeometry args={[.62, 2.1, 13, 1, true]} />
      <meshStandardMaterial ref={shroud} color={p.ghost} transparent opacity={.45} emissive={p.ghost} emissiveIntensity={.5} roughness={.4} side={2} depthWrite={false} />
    </mesh>
    <mesh position={[0, 1.3, 0]} scale={[.78, 1, .78]}>
      <coneGeometry args={[.62, 1.9, 11, 1, true]} />
      <meshStandardMaterial color={p.paper} transparent opacity={.3} emissive={p.ghost} emissiveIntensity={.8} side={2} depthWrite={false} />
    </mesh>
    <Spikes {...ghostMat} items={hem} />
    <Ball pos={[0, 1.55, .05]} scale={[.2, .3, .18]} color={p.paper} emissive={p.ghost} ei={1.6} opacity={.55} />
    {/* névoa arrastando */}
    {[0, 1, 2].map(i => <Ball key={i} pos={[Math.sin(i * 2.4) * .3, .16 - i * .05, -.25 - i * .3]}
      scale={[.34 - i * .07, .16, .4]} color={p.ghost} opacity={.28 - i * .06} emissive={p.ghost} ei={.4} />)}
    {/* cabeça alongada, olhos/boca ocos */}
    <group ref={head} position={[0, 2.32, .06]}>
      <Ball scale={[.21, .34, .23]} {...ghostMat} />
      <Ball pos={[0, -.3, .05]} scale={[.13, .18, .14]} {...ghostMat} />
      {[-1, 1].map(side => <Ball key={side} pos={[side * .085, .06, .2]} scale={[.045, .085, .03]} color={p.metal} rough={.3} />)}
      <Ball pos={[0, -.22, .17]} scale={[.055, .11, .03]} color={p.metal} rough={.3} />
      <Spikes color={p.ghost} opacity={.45} emissive={p.ghost} ei={.4} items={[-.14, -.07, 0, .07, .14].map(x => ({
        pos: [x, .3, -.08] as Vec3, rot: [2.9, 0, x * 2.4] as Vec3, scale: [.045, .5, .045] as Vec3,
      }))} />
    </group>
    {/* braços longos alcançando */}
    {[-1, 1].map((side, i) => <group key={side} ref={g => { arms.current[i] = g; }} position={[side * .4, 1.98, .05]}>
      <Seg len={.62} r1={.11} r2={.07} {...ghostMat} />
      <Seg len={.58} r1={.065} r2={.04} pos={[0, -.62, 0]} {...ghostMat} />
      <Ball pos={[0, -1.26, .02]} scale={[.07, .12, .07]} {...ghostMat} />
      <Spikes {...ghostMat} items={[-1.5, -.5, .5, 1.5].map(c => ({
        pos: [c * .04, -1.48, .05] as Vec3, rot: [Math.PI + .3, 0, c * .16] as Vec3, scale: [.02, .3, .02] as Vec3,
      }))} />
    </group>)}
  </group></group>;
});

const Spirit = forwardRef<CreatureRigHandle, { palette: Palette }>(function Spirit({ palette: p }, ref) {
  const root = useRef<Group>(null); const body = useRef<Group>(null); const head = useRef<Group>(null);
  const arms = useRef<(Group | null)[]>([]); const bell = useRef<Group>(null);
  useImperativeHandle(ref, () => ({ draw(m) {
    const r = root.current; if (!r) return;
    r.visible = m.health > 0 && m.visible;
    r.position.set(m.x, terrainHeight(m.x, m.z) + .3 + Math.sin(m.phase * 1.6) * .14, m.z);
    r.rotation.y = m.yaw;
    const attack = m.lunge > 0 ? Math.sin((1 - m.lunge / .42) * Math.PI) : 0;
    if (body.current) { body.current.rotation.x = .3 + attack * .4; body.current.rotation.z = Math.sin(m.phase * 1.4) * .07; }
    if (head.current) { head.current.rotation.x = -.25 + Math.sin(m.phase * 2) * .08; head.current.rotation.y = Math.sin(m.phase * 1.1) * .3; }
    if (bell.current) bell.current.rotation.z = Math.sin(m.phase * 3.2) * .45;
    arms.current.forEach((arm, i) => {
      if (!arm) return;
      arm.rotation.x = i === 0 ? -.85 - attack * .9 : -.3 + Math.sin(m.phase * 2.4) * .12;
      arm.rotation.z = (i ? -1 : 1) * .3;
    });
  } }), []);
  const coat = { color: p.cloth, rough: 1, opacity: .88, emissive: p.ghost, ei: .18 };
  return <group ref={root}><group ref={body}>
    {/* casaco em tiras sobre névoa */}
    <Ball pos={[0, 1.5, 0]} scale={[.4, .52, .3]} {...coat} shadow />
    <mesh position={[0, .78, 0]} scale={[1, 1, .78]}>
      <coneGeometry args={[.55, 1.25, 11, 1, true]} />
      <meshStandardMaterial color={p.cloth} transparent opacity={.75} emissive={p.ghost} emissiveIntensity={.25} side={2} depthWrite={false} />
    </mesh>
    <Spikes {...coat} items={[-.4, -.24, -.08, .08, .24, .4].map((x, i) => ({
      pos: [x, .42 - (i % 2) * .14, .3] as Vec3, rot: [Math.PI + .2, 0, x * .5] as Vec3, scale: [.09, .5, .04] as Vec3,
    }))} />
    {/* correntes cruzadas no peito */}
    {[-1, 1].map(side => <group key={side} position={[0, 1.62, .28]} rotation={[.15, 0, side * .62]}>
      {[0, 1, 2, 3, 4, 5].map(i => <mesh key={i} position={[0, -.36 + i * .15, 0]} rotation={[i % 2 ? Math.PI / 2 : 0, 0, 0]}>
        <torusGeometry args={[.055, .016, 5, 10]} /><meshStandardMaterial color={p.chrome} metalness={.85} roughness={.4} />
      </mesh>)}
    </group>)}
    {/* cabeça: olhos âmbar, boca aberta, cabelo selvagem */}
    <group ref={head} position={[0, 2.18, .1]}>
      <Ball scale={[.2, .26, .21]} color={p.ghost} opacity={.8} emissive={p.ghost} ei={.35} rough={.5} />
      {[-1, 1].map(side => <group key={side}>
        <Eye pos={[side * .08, .05, .19]} r={.035} color={p.amber} />
        <mesh position={[side * .085, .13, .18]} rotation={[0, 0, side * .5]}><boxGeometry args={[.09, .02, .02]} /><meshStandardMaterial color={p.metal} /></mesh>
      </group>)}
      <Ball pos={[0, -.16, .16]} scale={[.06, .1, .04]} color={p.metal} rough={.4} />
      <Spikes color={p.paper} opacity={.7} rough={1} items={[-.16, -.08, 0, .08, .16].map(x => ({
        pos: [x, .22, -.06] as Vec3, rot: [2.7, 0, x * 3] as Vec3, scale: [.05, .55, .05] as Vec3,
      }))} />
    </group>
    {/* braço esquerdo alcança; direito segura o sino */}
    {[-1, 1].map((side, i) => <group key={side} ref={g => { arms.current[i] = g; }} position={[side * .44, 1.86, .04]}>
      <Seg len={.55} r1={.13} r2={.09} {...coat} shadow />
      <Seg len={.52} r1={.085} r2={.055} pos={[0, -.55, 0]} color={p.ghost} opacity={.8} emissive={p.ghost} ei={.3} />
      <Ball pos={[0, -1.12, .02]} scale={[.07, .1, .07]} color={p.ghost} opacity={.85} emissive={p.ghost} ei={.35} />
      {i === 0
        ? <Spikes color={p.ghost} opacity={.8} emissive={p.ghost} ei={.3} items={[-1, 0, 1].map(c => ({
            pos: [c * .05, -1.32, .05] as Vec3, rot: [Math.PI + .3, 0, c * .2] as Vec3, scale: [.022, .26, .022] as Vec3,
          }))} />
        : <group ref={bell} position={[0, -1.18, .04]}>
            <mesh position={[0, -.05, 0]}><cylinderGeometry args={[.025, .025, .14, 7]} /><meshStandardMaterial color={p.wood} roughness={.9} /></mesh>
            <mesh position={[0, -.26, 0]}><coneGeometry args={[.17, .3, 11, 1, true]} /><meshStandardMaterial color={p.rust} metalness={.55} roughness={.6} side={2} /></mesh>
            <mesh position={[0, -.42, 0]}><sphereGeometry args={[.05, 8, 6]} /><meshStandardMaterial color={p.metal} metalness={.7} roughness={.4} /></mesh>
          </group>}
    </group>)}
  </group></group>;
});

const Demon = forwardRef<CreatureRigHandle, { palette: Palette }>(function Demon({ palette: p }, ref) {
  const root = useRef<Group>(null); const body = useRef<Group>(null); const head = useRef<Group>(null);
  const arms = useRef<(Group | null)[]>([]); const legs = useRef<(Group | null)[]>([]);
  useImperativeHandle(ref, () => ({ draw(m) {
    const r = root.current; if (!r) return;
    r.visible = m.health > 0 && m.visible;
    r.position.set(m.x, terrainHeight(m.x, m.z), m.z);
    r.rotation.y = m.yaw;
    const attack = m.lunge > 0 ? Math.sin((1 - m.lunge / .42) * Math.PI) : 0;
    const spasm = Math.sin(m.phase * 13.7) * Math.sin(m.phase * 3.9);
    const twitch = Math.sin(m.phase * 29) > .92 ? .16 : 0;
    if (body.current) {
      body.current.rotation.x = .24 + attack * .42 + spasm * .05;
      body.current.rotation.z = spasm * .11 + twitch;
      body.current.position.y = Math.abs(Math.sin(m.phase * 5.6)) * .05;
    }
    if (head.current) {
      head.current.rotation.z = .38 + spasm * .3 + twitch * 1.6;
      head.current.rotation.x = -.18 + Math.sin(m.phase * 7.3) * .1 - attack * .25;
      head.current.rotation.y = Math.sin(m.phase * 2.7) * .35;
    }
    arms.current.forEach((arm, i) => {
      if (!arm) return;
      arm.rotation.x = Math.sin(m.phase * 5.6 + i * Math.PI) * .45 - .3 - attack * 1.3;
      arm.rotation.z = (i ? -1 : 1) * (.38 + spasm * .12 + attack * .25);
    });
    legs.current.forEach((leg, i) => { if (leg) leg.rotation.x = Math.sin(m.phase * 5.6 + i * Math.PI) * .5; });
  } }), []);
  const skin = { color: p.dust, rough: .82 };
  const shirt = { color: p.shirt, rough: 1 };
  return <group ref={root}><group ref={body}>
    {/* tronco humano curvado, camisa rasgada */}
    <Ball pos={[0, 1.42, 0]} scale={[.32, .42, .22]} {...shirt} shadow />
    <Ball pos={[0, 1.3, .16]} scale={[.2, .3, .1]} {...skin} />
    <Spikes {...shirt} items={[-.24, -.1, .05, .2].map((x, i) => ({
      pos: [x, 1.02 - (i % 2) * .1, .14] as Vec3, rot: [Math.PI + .15, 0, x] as Vec3, scale: [.08, .34, .04] as Vec3,
    }))} />
    <Ball pos={[0, 1.02, 0]} scale={[.27, .17, .19]} color={p.denim} rough={1} shadow />
    {/* veias escuras no pescoço/peito */}
    {[-1, 1].map(side => <mesh key={side} position={[side * .09, 1.72, .16]} rotation={[.2, 0, side * .45]}>
      <boxGeometry args={[.018, .3, .012]} /><meshStandardMaterial color={p.metal} roughness={.6} />
    </mesh>)}
    {/* cabeça torta: olhos negros, sorriso largo */}
    <group ref={head} position={[0, 1.92, .06]}>
      <mesh position={[0, -.02, 0]}><cylinderGeometry args={[.06, .075, .16, 9]} /><meshStandardMaterial {...skin} /></mesh>
      <Ball pos={[0, .18, .01]} scale={[.125, .16, .135]} {...skin} shadow />
      <Ball pos={[0, .05, .06]} scale={[.095, .085, .09]} {...skin} />
      {[-1, 1].map(side => <group key={side}>
        <mesh position={[side * .052, .2, .125]}><sphereGeometry args={[.032, 9, 7]} /><meshStandardMaterial color={p.metal} roughness={.12} metalness={.3} /></mesh>
        <mesh position={[side * .1, .1, .1]} rotation={[0, side * .4, side * .7]}><boxGeometry args={[.014, .16, .01]} /><meshStandardMaterial color={p.metal} /></mesh>
        <Ball pos={[side * .13, .17, 0]} scale={[.028, .05, .04]} {...skin} />
      </group>)}
      <mesh position={[0, .13, .14]} rotation={[.5, 0, 0]}><coneGeometry args={[.026, .08, 7]} /><meshStandardMaterial {...skin} /></mesh>
      {/* sorriso com dentes demais */}
      <mesh position={[0, .045, .132]} rotation={[0, 0, .06]}><boxGeometry args={[.13, .045, .02]} /><meshStandardMaterial color={p.blood} roughness={.5} /></mesh>
      <Spikes color={p.bone} rough={.5} items={[-.05, -.025, 0, .025, .05].flatMap(x => [
        { pos: [x, .045, .145] as Vec3, rot: [Math.PI, 0, 0] as Vec3, scale: [.011, .035, .011] as Vec3 },
        { pos: [x + .012, .03, .145] as Vec3, rot: [0, 0, 0] as Vec3, scale: [.01, .028, .01] as Vec3 },
      ])} />
      {/* cabelo ralo e sujo */}
      <Ball pos={[0, .3, -.04]} scale={[.13, .09, .13]} color={p.hair} rough={1} />
      <Spikes color={p.hair} rough={1} items={[-.1, -.04, .03, .1].map(x => ({
        pos: [x, .34, .02] as Vec3, rot: [.4, 0, x * 3.4] as Vec3, scale: [.026, .16, .026] as Vec3,
      }))} />
    </group>
    {/* braços longos demais, dedos finos, rachaduras de enxofre */}
    {[-1, 1].map((side, i) => <group key={side} ref={g => { arms.current[i] = g; }} position={[side * .37, 1.72, 0]}>
      <Ball scale={[.12, .13, .13]} {...shirt} shadow />
      <Seg len={.44} r1={.095} r2={.07} {...skin} shadow />
      <Seg len={.46} r1={.065} r2={.045} pos={[0, -.44, 0]} {...skin} />
      <mesh position={[side * .05, -.62, .045]} rotation={[0, 0, side * .3]}><boxGeometry args={[.014, .2, .01]} /><meshStandardMaterial color={p.amber} emissive={p.amber} emissiveIntensity={1.6} /></mesh>
      <Ball pos={[0, -.97, .02]} scale={[.06, .1, .065]} {...skin} />
      <Spikes {...skin} items={[-1.5, -.5, .5, 1.5].map(c => ({
        pos: [c * .032, -1.16, .04] as Vec3, rot: [Math.PI + .4, 0, c * .18] as Vec3, scale: [.016, .24, .016] as Vec3,
      }))} />
    </group>)}
    {/* pernas cambaleantes, pés descalços */}
    {[-1, 1].map((side, i) => <group key={side} ref={g => { legs.current[i] = g; }} position={[side * .16, .96, 0]}>
      <Seg len={.48} r1={.12} r2={.09} color={p.denim} rough={1} shadow />
      <Seg len={.44} r1={.08} r2={.055} pos={[0, -.48, 0]} {...skin} />
      <Ball pos={[0, -.95, .07]} scale={[.07, .04, .15]} {...skin} />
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
    if (m.kind === 'fantasma') return <Ghost key={m.id} ref={setRef} palette={p} />;
    if (m.kind === 'espirito') return <Spirit key={m.id} ref={setRef} palette={p} />;
    return <Demon key={m.id} ref={setRef} palette={p} />;
  })}</>;
});
