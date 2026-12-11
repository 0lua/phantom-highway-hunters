import { forwardRef, useImperativeHandle, useRef } from 'react';
import { Group, type Mesh, type PointLight } from 'three';
import type { Palette } from './palette';
import { groundY, type Sim } from '../sim/engine';
import type { WeaponId } from '../sim/content';
export type PlayerHandle = { draw: (s: Sim) => void };
export const Player = forwardRef<PlayerHandle, { palette: Palette }>(function Player({ palette: p }, ref) {
  const body = useRef<Group>(null); const leftLeg = useRef<Group>(null); const rightLeg = useRef<Group>(null); const leftArm = useRef<Group>(null); const rightArm = useRef<Group>(null);
  const weapons = useRef<Partial<Record<WeaponId, Group | null>>>({}); const salFlash = useRef<Mesh>(null); const ferroFlash = useRef<Mesh>(null); const flashLight = useRef<PointLight>(null); const slash = useRef<Mesh>(null);
  useImperativeHandle(ref, () => ({ draw(s) {
    const b = body.current; if (!b) return;
    b.visible = !s.driving; b.position.set(s.player.x, groundY(s), s.player.z); b.rotation.y = s.player.yaw;
    for (const w of Object.keys(weapons.current) as WeaponId[]) { const model = weapons.current[w]; if (model) model.visible = s.weapon === w; }
    const walking = s.player.moving && s.mode === 'playing'; const swing = walking ? Math.sin(s.time * (s.player.running ? 13 : 9)) * (s.player.running ? .65 : .4) : Math.sin(s.time * 2) * .025;
    if (leftLeg.current) leftLeg.current.rotation.x = swing;
    if (rightLeg.current) rightLeg.current.rotation.x = -swing;
    const progress = s.action > 0 && s.actionDuration > 0 ? 1 - s.action / s.actionDuration : 0; const strike = Math.sin(progress * Math.PI); const recoil = s.shot > 0 ? s.shot / .22 : 0;
    let rightPose = -.55 + swing * .4; let leftPose = -swing * .65 - .35;
    if (s.weapon === 'sal') { rightPose = -1.2 + recoil * .3; leftPose = -1.12 + recoil * .18; }
    if (s.weapon === 'ferro') rightPose = -1.28 + recoil * .25;
    if (s.weapon === 'prata' && s.action > 0) rightPose = -1.25 + strike * .85;
    if (s.weapon === 'estaca' && s.action > 0) rightPose = -2.25 + progress * 2.75;
    if (s.weapon === 'agua' && s.action > 0) rightPose = -1.8 + progress * 2;
    if (rightArm.current) { rightArm.current.rotation.x = rightPose; rightArm.current.rotation.z = s.weapon === 'prata' ? -strike * .65 : 0; }
    if (leftArm.current) { leftArm.current.rotation.x = leftPose; leftArm.current.rotation.z = s.weapon === 'sal' ? -.28 : 0; }
    const gunFlash = s.shot > .12 && (s.weapon === 'sal' || s.weapon === 'ferro');
    if (salFlash.current) salFlash.current.visible = gunFlash && s.weapon === 'sal';
    if (ferroFlash.current) ferroFlash.current.visible = gunFlash && s.weapon === 'ferro';
    if (flashLight.current) flashLight.current.intensity = gunFlash ? 22 : 0;
    if (slash.current) { slash.current.visible = s.action > 0 && (s.weapon === 'prata' || s.weapon === 'estaca'); slash.current.rotation.z = progress * Math.PI * 1.3; }
  } }), []);
  return <group ref={body} position={[5, 0, 20]} rotation={[0, Math.PI, 0]}>
    <mesh castShadow position={[0, 1.5, 0]}><boxGeometry args={[.8, .85, .4]} /><meshStandardMaterial color={p.jacket} roughness={.52} /></mesh>
    <mesh position={[0, 1.53, .225]}><boxGeometry args={[.29, .66, .035]} /><meshStandardMaterial color={p.shirt} /></mesh>
    <mesh position={[0, 1.5, .25]}><boxGeometry args={[.018, .75, .025]} /><meshStandardMaterial color={p.chrome} /></mesh>
    {[-1, 1].map(side => <group key={side}>
      <mesh castShadow position={[side * .25, 1.98, .05]} rotation={[0, 0, side * -.25]}><boxGeometry args={[.25, .25, .12]} /><meshStandardMaterial color={p.jacket} /></mesh>
      <mesh position={[side * .32, 1.82, .218]}><boxGeometry args={[.02, .4, .015]} /><meshStandardMaterial color={p.wood} /></mesh>
      <mesh position={[side * .45, 1.83, 0]}><boxGeometry args={[.22, .15, .44]} /><meshStandardMaterial color={p.jacket} roughness={.4} /></mesh>
      <group ref={side === -1 ? leftLeg : rightLeg} position={[side * .22, 1.1, 0]}>
        <mesh castShadow position={[0, -.44, 0]}><boxGeometry args={[.33, .87, .35]} /><meshStandardMaterial color={p.denim} roughness={1} /></mesh>
        <mesh position={[side * .15, -.4, .18]}><boxGeometry args={[.015, .76, .014]} /><meshStandardMaterial color={p.shirt} /></mesh>
        <mesh castShadow position={[0, -.96, .095]}><boxGeometry args={[.36, .22, .54]} /><meshStandardMaterial color={p.metal} roughness={.4} /></mesh>
      </group>
    </group>)}
    <group ref={leftArm} position={[-.49, 1.8, 0]}>
      <mesh castShadow position={[0, -.32, 0]}><boxGeometry args={[.28, .67, .3]} /><meshStandardMaterial color={p.jacket} roughness={.5} /></mesh>
      <mesh position={[0, -.73, 0]}><boxGeometry args={[.2, .18, .2]} /><meshStandardMaterial color={p.skin} /></mesh>
    </group>
    <group ref={rightArm} position={[.49, 1.8, 0]}>
      <mesh castShadow position={[0, -.32, 0]}><boxGeometry args={[.28, .67, .3]} /><meshStandardMaterial color={p.jacket} roughness={.5} /></mesh>
      <mesh position={[0, -.73, 0]}><boxGeometry args={[.2, .18, .2]} /><meshStandardMaterial color={p.skin} /></mesh>
      <group position={[0, -.77, .15]} rotation={[-.9, 0, 0]}>
        <group ref={g => { weapons.current.sal = g; }}>
          <mesh castShadow position={[0, 0, .42]}><boxGeometry args={[.18, .16, 1.35]} /><meshStandardMaterial color={p.metal} metalness={.75} roughness={.3} /></mesh>
          {[-.055, .055].map(x => <mesh key={x} position={[x, .08, .56]}><cylinderGeometry args={[.035, .035, 1.05, 7]} /><meshStandardMaterial color={p.chrome} metalness={.9} roughness={.22} /></mesh>)}
          <mesh position={[0, -.1, -.25]} rotation={[.25, 0, 0]}><boxGeometry args={[.2, .26, .65]} /><meshStandardMaterial color={p.wood} /></mesh>
          <mesh ref={salFlash} visible={false} position={[0, 0, 1.18]}><sphereGeometry args={[.3, 5, 4]} /><meshBasicMaterial color={p.amber} /></mesh>
        </group>
        <group ref={g => { weapons.current.ferro = g; }}>
          <mesh castShadow position={[0, 0, .23]}><boxGeometry args={[.13, .13, .7]} /><meshStandardMaterial color={p.metal} metalness={.75} roughness={.3} /></mesh>
          <mesh position={[0, -.1, -.08]}><boxGeometry args={[.17, .25, .28]} /><meshStandardMaterial color={p.wood} /></mesh>
          <mesh ref={ferroFlash} visible={false} position={[0, 0, .65]}><sphereGeometry args={[.25, 5, 4]} /><meshBasicMaterial color={p.amber} /></mesh>
        </group>
        <group ref={g => { weapons.current.prata = g; }}>
          <mesh position={[0, 0, .38]}><boxGeometry args={[.055, .035, .72]} /><meshStandardMaterial color={p.chrome} metalness={1} roughness={.08} emissive={p.chrome} emissiveIntensity={.22} /></mesh>
          <mesh position={[0, 0, -.05]}><boxGeometry args={[.24, .08, .09]} /><meshStandardMaterial color={p.chrome} metalness={.9} /></mesh>
          <mesh position={[0, 0, -.23]}><boxGeometry args={[.1, .09, .3]} /><meshStandardMaterial color={p.wood} /></mesh>
        </group>
        <group ref={g => { weapons.current.estaca = g; }}>
          <mesh castShadow position={[0, 0, .22]}><cylinderGeometry args={[.065, .085, .75, 7]} /><meshStandardMaterial color={p.wood} roughness={.9} /></mesh>
          <mesh position={[0, 0, .73]} rotation={[Math.PI / 2, 0, 0]}><coneGeometry args={[.065, .32, 7]} /><meshStandardMaterial color={p.wood} roughness={.9} /></mesh>
          {[0, 1, 2].map(i => <mesh key={i} position={[0, 0, -.05 + i * .1]}><torusGeometry args={[.087, .012, 4, 8]} /><meshStandardMaterial color={p.paper} /></mesh>)}
        </group>
        <group ref={g => { weapons.current.agua = g; }}>
          <mesh position={[0, 0, .18]}><cylinderGeometry args={[.13, .17, .42, 8]} /><meshStandardMaterial color={p.water} transparent opacity={.72} roughness={.15} metalness={.1} /></mesh>
          <mesh position={[0, 0, -.08]}><cylinderGeometry args={[.07, .09, .16, 8]} /><meshStandardMaterial color={p.chrome} /></mesh>
          <mesh position={[0, -.14, .18]}><boxGeometry args={[.22, .03, .16]} /><meshStandardMaterial color={p.paper} /></mesh>
        </group>
      </group>
    </group>
    <mesh ref={slash} visible={false} position={[.35, 1.25, .85]} rotation={[0, .3, 0]}><torusGeometry args={[.7, .025, 4, 20, Math.PI * 1.25]} /><meshBasicMaterial color={p.chrome} transparent opacity={.65} /></mesh>
    <pointLight ref={flashLight} position={[.45, 1.35, 1.2]} color={p.amber} intensity={0} distance={5} />
    <mesh position={[0, 2.13, 0]}><cylinderGeometry args={[.13, .15, .22, 6]} /><meshStandardMaterial color={p.skin} /></mesh>
    <mesh castShadow position={[0, 2.36, .025]}><boxGeometry args={[.42, .47, .4]} /><meshStandardMaterial color={p.skin} /></mesh>
    <mesh castShadow position={[0, 2.59, -.03]}><boxGeometry args={[.46, .16, .43]} /><meshStandardMaterial color={p.metal} /></mesh>
    <mesh position={[0, 2.34, .244]}><boxGeometry args={[.07, .11, .08]} /><meshStandardMaterial color={p.skin} /></mesh>
    {[-.11, .11].map(x => <mesh key={x} position={[x, 2.4, .23]}><boxGeometry args={[.065, .035, .02]} /><meshStandardMaterial color={p.metal} /></mesh>)}
  </group>;
});
