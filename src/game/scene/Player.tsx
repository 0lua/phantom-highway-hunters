// Fase 3 — Jack Mercer remodelado.
//
// Antes: caixas empilhadas e as 5 armas num grupo só com rotação invertida
// (apontavam para trás/cima, canos verticais) — o "bugado na mão" do dono.
// Agora: corpo com elipsoides/segmentos (jaqueta de couro marrom-escuro com
// gola levantada, jeans desbotado, botas), braços com cotovelo, e cada arma
// ancorada na mão direita com modelo, posição e pose próprios (espingarda
// com as duas mãos, pistola estendida, faca em guarda, estaca erguida,
// frasco pelo gargalo). Andar/correr/atirar/recarregar com interpolação.
import { forwardRef, useImperativeHandle, useRef } from 'react';
import { Group, type Mesh, type PointLight } from 'three';
import type { Palette } from './palette';
import { groundY, type Sim } from '../sim/engine';
import { WEAPONS, type WeaponId } from '../sim/content';
import { controls } from '../controls';
import { Ball, Seg, Spikes, damp, dampAngle, type Vec3 } from './rig';

export type PlayerHandle = { draw: (s: Sim) => void };

type Pose = { rSh: number; rShZ: number; rEl: number; lSh: number; lShZ: number; lEl: number; twist: number; hand: Vec3 };
const POSES: Record<WeaponId, Pose> = {
  // ombro/cotovelo em radianos (negativo = para a frente); hand = rotação da
  // mão que segura a arma (a arma é modelada apontando +Z a partir do punho)
  sal:    { rSh: -.62, rShZ: -.12, rEl: -.5,  lSh: -1.02, lShZ: .3,  lEl: -.28, twist: -.22, hand: [1.25, 0, 0] },
  ferro:  { rSh: -1.32, rShZ: -.06, rEl: -.14, lSh: -1.12, lShZ: .34, lEl: -.5,  twist: -.14, hand: [1.42, 0, 0] },
  prata:  { rSh: -.5,  rShZ: -.3,  rEl: -.95, lSh: -.38,  lShZ: .3,  lEl: -.8,  twist: -.18, hand: [.7, 0, -.3] },
  estaca: { rSh: -1.85, rShZ: -.35, rEl: -.75, lSh: -.72,  lShZ: .32, lEl: -.55, twist: -.1,  hand: [.35, 0, -.2] },
  agua:   { rSh: -1.05, rShZ: -.28, rEl: -1.05, lSh: -.42, lShZ: .3,  lEl: -.7,  twist: -.12, hand: [.9, 0, -.15] },
};

export const Player = forwardRef<PlayerHandle, { palette: Palette }>(function Player({ palette: p }, ref) {
  const body = useRef<Group>(null); const hips = useRef<Group>(null); const torso = useRef<Group>(null);
  const head = useRef<Group>(null);
  const lThigh = useRef<Group>(null); const rThigh = useRef<Group>(null);
  const lShin = useRef<Group>(null); const rShin = useRef<Group>(null);
  const lShoulder = useRef<Group>(null); const rShoulder = useRef<Group>(null);
  const lElbow = useRef<Group>(null); const rElbow = useRef<Group>(null);
  const rHand = useRef<Group>(null);
  const weapons = useRef<Partial<Record<WeaponId, Group | null>>>({});
  const flashes = useRef<Partial<Record<WeaponId, Mesh | null>>>({});
  const flashLight = useRef<PointLight>(null); const slash = useRef<Mesh>(null);
  const lampLens = useRef<Mesh>(null);
  const anim = useRef({ last: 0, phase: 0, yaw: Math.PI, pose: { ...POSES.sal, hand: [...POSES.sal.hand] as Vec3 } });

  useImperativeHandle(ref, () => ({ draw(s) {
    const b = body.current; if (!b) return;
    const now = performance.now() / 1000;
    const dt = Math.min(.05, Math.max(.001, now - (anim.current.last || now)));
    anim.current.last = now;
    b.visible = !s.driving;
    b.position.set(s.player.x, groundY(s), s.player.z);
    const aiming = s.action > 0 || s.shot > 0;
    anim.current.yaw = dampAngle(anim.current.yaw, aiming ? controls.yaw : s.player.yaw, 11, dt);
    b.rotation.y = anim.current.yaw;
    for (const w of Object.keys(weapons.current) as WeaponId[]) {
      const model = weapons.current[w]; if (model) model.visible = s.weapon === w;
    }
    if (lampLens.current) lampLens.current.visible = s.flashlight;

    const walking = s.player.moving && s.mode === 'playing';
    if (walking) anim.current.phase += dt * (s.player.running ? 11.5 : 8);
    const phase = anim.current.phase;
    const swing = walking ? Math.sin(phase) * (s.player.running ? .72 : .48) : 0;
    const idle = Math.sin(now * 1.7) * .02;

    if (lThigh.current) lThigh.current.rotation.x = swing;
    if (rThigh.current) rThigh.current.rotation.x = -swing;
    if (lShin.current) lShin.current.rotation.x = walking ? Math.max(0, Math.sin(phase - .7)) * .85 + .06 : .04;
    if (rShin.current) rShin.current.rotation.x = walking ? Math.max(0, Math.sin(phase + Math.PI - .7)) * .85 + .06 : .04;

    const target = POSES[s.weapon];
    const ready = aiming ? 1 : walking ? (s.player.running ? .62 : .8) : .92;
    const pose = anim.current.pose;
    pose.rSh = damp(pose.rSh, target.rSh * ready, 12, dt);
    pose.rShZ = damp(pose.rShZ, target.rShZ, 12, dt);
    pose.rEl = damp(pose.rEl, target.rEl, 12, dt);
    pose.lSh = damp(pose.lSh, target.lSh * ready, 12, dt);
    pose.lShZ = damp(pose.lShZ, target.lShZ, 12, dt);
    pose.lEl = damp(pose.lEl, target.lEl, 12, dt);
    pose.twist = damp(pose.twist, target.twist * ready, 10, dt);
    pose.hand = [damp(pose.hand[0], target.hand[0], 14, dt), damp(pose.hand[1], target.hand[1], 14, dt), damp(pose.hand[2], target.hand[2], 14, dt)];

    const progress = s.action > 0 && s.actionDuration > 0 ? 1 - s.action / s.actionDuration : 0;
    const strike = Math.sin(progress * Math.PI);
    const recoil = s.shot > 0 ? s.shot / .22 : 0;
    let rSh = pose.rSh + recoil * .16; let rEl = pose.rEl + recoil * .22; let rShZ = pose.rShZ;
    let lSh = pose.lSh; let lEl = pose.lEl;
    if (s.weapon === 'prata' && s.action > 0) { rSh -= strike * .7; rEl += strike * .5; rShZ -= strike * .55; }
    if (s.weapon === 'estaca' && s.action > 0) { rSh = -2.3 + progress * 1.75; rEl = -.9 + progress * .75; }
    if (s.weapon === 'agua' && s.action > 0) { rSh = -2.15 + progress * 1.7; rEl = -1.15 + progress * 1.05; }
    const reloadTotal = WEAPONS[s.weapon].reload;
    const reloading = s.reload > 0 && reloadTotal > 0;
    if (reloading) {
      const pump = Math.sin((1 - s.reload / reloadTotal) * Math.PI * 3);
      lSh = -1.05; lEl = -.95 + pump * .3; rEl = -.75; rSh = -.72;
    }
    if (walking && (s.weapon === 'prata' || s.weapon === 'estaca' || s.weapon === 'agua')) lSh += swing * .55;

    if (rShoulder.current) { rShoulder.current.rotation.x = rSh; rShoulder.current.rotation.z = rShZ; }
    if (rElbow.current) rElbow.current.rotation.x = rEl;
    if (lShoulder.current) { lShoulder.current.rotation.x = lSh + idle; lShoulder.current.rotation.z = pose.lShZ; }
    if (lElbow.current) lElbow.current.rotation.x = lEl;
    if (rHand.current) rHand.current.rotation.set(pose.hand[0] + (reloading ? .45 : 0), pose.hand[1], pose.hand[2]);

    if (hips.current) {
      hips.current.position.y = walking ? Math.abs(Math.sin(phase)) * (s.player.running ? .07 : .04) : Math.sin(now * 1.7) * .012;
      hips.current.rotation.z = walking ? Math.sin(phase) * .05 : 0;
      hips.current.rotation.x = s.player.running && walking ? .1 : .02;
    }
    if (torso.current) {
      torso.current.rotation.y = pose.twist + (walking ? Math.sin(phase) * .07 : 0);
      torso.current.rotation.x = (reloading ? .14 : 0) - recoil * .05;
    }
    if (head.current) {
      head.current.rotation.x = reloading ? .32 : aiming ? -.04 : Math.sin(now * .6) * .04;
      head.current.rotation.y = aiming ? -pose.twist * .8 : Math.sin(now * .43) * .12;
    }

    const gunFlash = s.shot > .12 && (s.weapon === 'sal' || s.weapon === 'ferro');
    for (const w of ['sal', 'ferro'] as WeaponId[]) {
      const flash = flashes.current[w];
      if (flash) { flash.visible = gunFlash && s.weapon === w; flash.rotation.z = now * 31; }
    }
    if (flashLight.current) flashLight.current.intensity = gunFlash ? 26 : 0;
    if (slash.current) {
      slash.current.visible = s.action > 0 && (s.weapon === 'prata' || s.weapon === 'estaca');
      slash.current.rotation.z = progress * Math.PI * 1.35;
    }
  } }), []);

  const jacket = { color: p.jacket, rough: .48 };
  const denim = { color: p.denim, rough: .95 };
  return <group ref={body} position={[5, 0, 20]} rotation={[0, Math.PI, 0]}>
    <group ref={hips}>
      <Ball pos={[0, .99, 0]} scale={[.27, .17, .185]} {...denim} shadow />
      <mesh position={[0, 1.1, 0]} scale={[1, 1, .72]}><cylinderGeometry args={[.285, .29, .09, 14]} /><meshStandardMaterial color={p.hair} roughness={.6} /></mesh>
      <mesh position={[0, 1.1, .205]}><boxGeometry args={[.11, .07, .025]} /><meshStandardMaterial color={p.chrome} metalness={.9} roughness={.25} /></mesh>
      <mesh position={[.3, .78, .02]} rotation={[0, 0, -.06]}><boxGeometry args={[.1, .3, .16]} /><meshStandardMaterial color={p.hair} roughness={.65} /></mesh>
      <Ball pos={[-.27, 1.04, .1]} scale={[.09, .11, .07]} color={p.wood} rough={1} />
      <mesh position={[-.2, 1.12, .17]} rotation={[.2, .3, 0]}><boxGeometry args={[.09, .13, .035]} /><meshStandardMaterial color={p.metal} roughness={.4} /></mesh>
      <mesh position={[-.2, 1.15, .195]} rotation={[.2, .3, 0]}><boxGeometry args={[.055, .05, .01]} /><meshStandardMaterial color={p.leaves} emissive={p.leaves} emissiveIntensity={1.4} /></mesh>

      {[-1, 1].map(side => <group key={side} ref={side < 0 ? lThigh : rThigh} position={[side * .155, .96, 0]}>
        <Seg len={.46} r1={.135} r2={.105} {...denim} shadow />
        <Ball pos={[0, -.2, .1]} scale={[.1, .2, .06]} color={p.paper} rough={1} opacity={.28} />
        <group ref={side < 0 ? lShin : rShin} position={[0, -.46, 0]}>
          <Seg len={.42} r1={.1} r2={.075} {...denim} shadow />
          <mesh position={[0, -.44, .015]}><cylinderGeometry args={[.085, .09, .12, 10]} /><meshStandardMaterial color={p.hair} roughness={.55} /></mesh>
          <Ball pos={[0, -.5, .07]} scale={[.085, .055, .17]} color={p.hair} rough={.5} shadow />
          <mesh position={[0, -.545, -.03]}><boxGeometry args={[.15, .05, .12]} /><meshStandardMaterial color={p.metal} roughness={.7} /></mesh>
        </group>
      </group>)}

      <group ref={torso}>
        <Ball pos={[0, 1.34, 0]} scale={[.305, .34, .2]} {...jacket} shadow />
        <mesh position={[0, 1.08, 0]} scale={[1, 1, .7]}><cylinderGeometry args={[.3, .335, .3, 14]} /><meshStandardMaterial {...jacket} /></mesh>
        <Ball pos={[0, 1.36, .145]} scale={[.14, .27, .085]} color={p.shirt} rough={.95} />
        <mesh position={[.145, 1.34, .185]} rotation={[0, 0, .1]}><boxGeometry args={[.022, .52, .02]} /><meshStandardMaterial color={p.chrome} metalness={.85} roughness={.3} /></mesh>
        {[-1, 1].map(side => <group key={side}>
          <mesh position={[side * .17, 1.52, .17]} rotation={[.15, side * .35, side * -.5]}><boxGeometry args={[.13, .3, .03]} /><meshStandardMaterial {...jacket} /></mesh>
          <mesh position={[side * .2, 1.16, .17]} rotation={[0, side * .25, 0]}><boxGeometry args={[.13, .1, .03]} /><meshStandardMaterial color={p.hair} roughness={.55} /></mesh>
          <Ball pos={[side * .33, 1.56, 0]} scale={[.14, .12, .15]} {...jacket} shadow />
        </group>)}
        <mesh position={[0, 1.68, -.13]} rotation={[-.35, 0, 0]}><boxGeometry args={[.34, .24, .05]} /><meshStandardMaterial {...jacket} /></mesh>
        {[-1, 1].map(side => <mesh key={side} position={[side * .17, 1.64, -.04]} rotation={[0, side * .7, side * .15]}><boxGeometry args={[.05, .22, .2]} /><meshStandardMaterial {...jacket} /></mesh>)}
        <group position={[-.3, 1.62, .13]} rotation={[Math.PI / 2, 0, 0]}>
          <mesh><cylinderGeometry args={[.035, .045, .13, 9]} /><meshStandardMaterial color={p.metal} metalness={.6} roughness={.35} /></mesh>
          <mesh ref={lampLens} position={[0, .07, 0]}><circleGeometry args={[.034, 10]} /><meshStandardMaterial color={p.amber} emissive={p.amber} emissiveIntensity={3} /></mesh>
        </group>

        <group ref={head} position={[0, 1.66, 0]}>
          <mesh position={[0, .02, 0]}><cylinderGeometry args={[.065, .075, .14, 9]} /><meshStandardMaterial color={p.skin} roughness={.75} /></mesh>
          <Ball pos={[0, .2, .01]} scale={[.125, .155, .135]} color={p.skin} rough={.72} shadow />
          <Ball pos={[0, .09, .055]} scale={[.095, .085, .095]} color={p.skin} rough={.78} />
          <Ball pos={[0, .075, .07]} scale={[.09, .07, .085]} color={p.hair} rough={1} opacity={.32} />
          <mesh position={[0, .16, .145]} rotation={[.5, 0, 0]}><coneGeometry args={[.028, .085, 7]} /><meshStandardMaterial color={p.skin} roughness={.75} /></mesh>
          {[-1, 1].map(side => <group key={side}>
            <Ball pos={[side * .128, .19, 0]} scale={[.028, .045, .04]} color={p.skin} rough={.8} />
            <mesh position={[side * .05, .215, .128]}><sphereGeometry args={[.016, 7, 6]} /><meshStandardMaterial color={p.metal} roughness={.25} /></mesh>
            <mesh position={[side * .052, .255, .125]} rotation={[0, 0, side * -.18]}><boxGeometry args={[.055, .014, .018]} /><meshStandardMaterial color={p.hair} roughness={.9} /></mesh>
          </group>)}
          <mesh position={[0, .095, .138]}><boxGeometry args={[.055, .012, .015]} /><meshStandardMaterial color={p.rust} roughness={.8} /></mesh>
          <Ball pos={[0, .27, -.035]} scale={[.135, .125, .14]} color={p.hair} rough={.85} shadow />
          <Ball pos={[0, .33, .045]} scale={[.125, .075, .11]} color={p.hair} rough={.85} />
          <Spikes color={p.hair} rough={.9} items={[-.09, -.045, 0, .045, .09].map((x, i) => ({
            pos: [x, .36, .1] as Vec3, rot: [.7 + (i % 2) * .25, 0, x * 2.2] as Vec3, scale: [.032, .11, .032] as Vec3,
          }))} />
          {[-1, 1].map(side => <Ball key={side} pos={[side * .12, .24, -.02]} scale={[.045, .11, .1]} color={p.hair} rough={.9} />)}
        </group>

        {[-1, 1].map(side => <group key={side} ref={side < 0 ? lShoulder : rShoulder} position={[side * .36, 1.54, 0]}>
          <Seg len={.34} r1={.105} r2={.085} {...jacket} shadow />
          <group ref={side < 0 ? lElbow : rElbow} position={[0, -.34, 0]}>
            <Seg len={.3} r1={.08} r2={.062} {...jacket} shadow />
            <mesh position={[0, -.29, 0]}><cylinderGeometry args={[.07, .075, .07, 10]} /><meshStandardMaterial color={p.hair} roughness={.55} /></mesh>
            <group ref={g => { if (side > 0) rHand.current = g; }} position={[0, -.36, .01]}>
              <Ball scale={[.062, .075, .07]} color={p.skin} rough={.8} />
              <Spikes color={p.skin} rough={.85} items={[0, 1, 2, 3].map(i => ({
                pos: [(i - 1.5) * .03, -.055, .045] as Vec3, rot: [2.5, 0, 0] as Vec3, scale: [.016, .075, .016] as Vec3,
              }))} />
              {side > 0 && <>
                <group ref={g => { weapons.current.sal = g; }}>
                  <mesh position={[0, .01, .02]}><boxGeometry args={[.075, .11, .3]} /><meshStandardMaterial color={p.metal} metalness={.7} roughness={.35} /></mesh>
                  {[-.032, .032].map(x => <mesh key={x} position={[x, .045, .48]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[.026, .03, .72, 9]} /><meshStandardMaterial color={p.chrome} metalness={.9} roughness={.22} /></mesh>)}
                  <mesh position={[0, -.015, .42]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[.045, .05, .3, 9]} /><meshStandardMaterial color={p.wood} roughness={.8} /></mesh>
                  <mesh position={[0, -.07, -.24]} rotation={[.32, 0, 0]}><boxGeometry args={[.07, .13, .42]} /><meshStandardMaterial color={p.wood} roughness={.75} /></mesh>
                  <mesh position={[0, -.085, .05]} rotation={[.5, 0, 0]}><boxGeometry args={[.045, .11, .06]} /><meshStandardMaterial color={p.hair} roughness={.7} /></mesh>
                  <mesh position={[0, .085, .82]}><sphereGeometry args={[.014, 6, 5]} /><meshStandardMaterial color={p.amber} emissive={p.amber} emissiveIntensity={1.2} /></mesh>
                  <mesh ref={m => { flashes.current.sal = m; }} visible={false} position={[0, .045, .95]}><icosahedronGeometry args={[.17, 0]} /><meshBasicMaterial color={p.amber} transparent opacity={.9} /></mesh>
                </group>
                <group ref={g => { weapons.current.ferro = g; }}>
                  <mesh position={[0, .035, .14]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[.028, .034, .34, 9]} /><meshStandardMaterial color={p.chrome} metalness={.92} roughness={.2} /></mesh>
                  <mesh position={[0, .01, -.02]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[.052, .052, .1, 10]} /><meshStandardMaterial color={p.metal} metalness={.8} roughness={.3} /></mesh>
                  <mesh position={[0, -.09, -.07]} rotation={[.42, 0, 0]}><boxGeometry args={[.055, .17, .075]} /><meshStandardMaterial color={p.wood} roughness={.7} /></mesh>
                  <mesh position={[0, .075, .29]}><boxGeometry args={[.012, .035, .02]} /><meshStandardMaterial color={p.metal} /></mesh>
                  <mesh ref={m => { flashes.current.ferro = m; }} visible={false} position={[0, .035, .42]}><icosahedronGeometry args={[.13, 0]} /><meshBasicMaterial color={p.amber} transparent opacity={.9} /></mesh>
                </group>
                <group ref={g => { weapons.current.prata = g; }}>
                  <mesh position={[0, .01, .3]} rotation={[Math.PI / 2, 0, 0]} scale={[.32, 1, 1]}><coneGeometry args={[.055, .52, 8]} /><meshStandardMaterial color={p.chrome} metalness={1} roughness={.08} emissive={p.chrome} emissiveIntensity={.3} /></mesh>
                  <mesh position={[0, 0, .03]}><boxGeometry args={[.16, .028, .035]} /><meshStandardMaterial color={p.amber} metalness={.85} roughness={.3} /></mesh>
                  <mesh position={[0, -.01, -.1]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[.032, .036, .2, 8]} /><meshStandardMaterial color={p.hair} roughness={.65} /></mesh>
                </group>
                <group ref={g => { weapons.current.estaca = g; }}>
                  <mesh position={[0, 0, .16]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[.028, .048, .5, 8]} /><meshStandardMaterial color={p.wood} roughness={.95} /></mesh>
                  <mesh position={[0, 0, .52]} rotation={[Math.PI / 2, 0, 0]}><coneGeometry args={[.028, .24, 8]} /><meshStandardMaterial color={p.dust} roughness={.95} /></mesh>
                  {[-.06, .02, .1].map(z => <mesh key={z} position={[0, 0, z]}><torusGeometry args={[.05, .011, 5, 10]} /><meshStandardMaterial color={p.paper} roughness={1} /></mesh>)}
                </group>
                <group ref={g => { weapons.current.agua = g; }}>
                  <Ball pos={[0, -.16, .02]} scale={[.085, .11, .085]} color={p.water} rough={.12} metal={.1} opacity={.78} />
                  <mesh position={[0, -.03, .02]}><cylinderGeometry args={[.032, .045, .09, 9]} /><meshStandardMaterial color={p.water} transparent opacity={.8} roughness={.15} /></mesh>
                  <mesh position={[0, .035, .02]}><cylinderGeometry args={[.03, .032, .045, 8]} /><meshStandardMaterial color={p.dust} roughness={.9} /></mesh>
                  <mesh position={[0, -.16, .1]}><boxGeometry args={[.09, .11, .012]} /><meshStandardMaterial color={p.paper} roughness={.9} /></mesh>
                  <mesh position={[0, -.16, .108]}><boxGeometry args={[.014, .06, .006]} /><meshStandardMaterial color={p.blood} /></mesh>
                  <mesh position={[0, -.15, .108]}><boxGeometry args={[.04, .014, .006]} /><meshStandardMaterial color={p.blood} /></mesh>
                </group>
              </>}
            </group>
          </group>
        </group>)}
      </group>
    </group>
    <mesh ref={slash} visible={false} position={[.3, 1.3, .8]} rotation={[0, .3, 0]}>
      <torusGeometry args={[.62, .02, 4, 22, Math.PI * 1.25]} />
      <meshBasicMaterial color={p.chrome} transparent opacity={.55} />
    </mesh>
    <pointLight ref={flashLight} position={[.4, 1.45, 1.1]} color={p.amber} intensity={0} distance={6} />
  </group>;
});
