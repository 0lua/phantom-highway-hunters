// Protagonista remodelado a partir da imagem de referência do dono
// (frente e costas): jovem de cabelo preto curto cacheado, óculos
// retangulares escuros, barba curta + bigode, jaqueta de couro
// marrom-escuro desgastada de gola larga levantada sobre camiseta preta,
// colar com pingente, bandoleira diagonal (ombro esquerdo -> quadril
// direito) com espingarda nas costas, cinto marrom com fivela, adaga no
// quadril direito, pochetes de couro no esquerdo, jeans azul escuro,
// botas marrons e tatuagem no dorso da mão direita.
//
// Convenção do modelo: frente = +Z, logo o lado direito anatômico é -X
// e o esquerdo é +X (a mão da arma, herdada da Fase 3, fica em +X).
// Proporções humanas naturais (~1,88 m, cabeça ~1/7 do corpo, braços
// terminando no meio da coxa). Geometria procedural leve: elipsoides,
// segmentos e caixas finas; cachos do cabelo num único InstancedMesh.
// A espingarda das costas some quando a de sal está equipada (ela passa
// para a mão, sem duplicar). Sem lanterna no ombro: o feixe é da cena e
// o modelo de referência não a tem.
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { Group, InstancedMesh, Object3D, type Mesh, type PointLight } from 'three';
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

// Cores locais do personagem (não mexem na palette do mundo).
const C = {
  skin: 0xc99773, hair: 0x17120f, beard: 0x241a12,
  // Jaqueta marrom bem escuro, quase preto (referência); o desgaste e as
  // costuras claras mantêm o relevo legível sobre o couro escuro.
  jacket: 0x211710, jacketDark: 0x17100b, jacketWorn: 0x38271a,
  stitch: 0x8f6f45, tee: 0x141416, strap: 0x33200f, belt: 0x4a3220,
  pouch: 0x6b4426, pouchDark: 0x54331d, denim: 0x1e3350, denimDark: 0x17273e,
  boot: 0x5a3d26, bootDark: 0x3d2917, wood: 0x6b4022, woodLight: 0x845631,
  gunMetal: 0x2b2d30, silver: 0xb9bec4, frame: 0x1c1c1e, tattoo: 0x23272c,
};

type BoxProps = { pos: Vec3; size: Vec3; rot?: Vec3; color: number; rough?: number; metal?: number; opacity?: number; shadow?: boolean };
function Box({ pos, size, rot = [0, 0, 0], color, rough = .85, metal = 0, opacity, shadow = false }: BoxProps) {
  return <mesh position={pos} rotation={rot} castShadow={shadow}>
    <boxGeometry args={size} />
    <meshStandardMaterial color={color} roughness={rough} metalness={metal}
      {...(opacity !== undefined ? { transparent: true, opacity, depthWrite: opacity > .6 } : {})} />
  </mesh>;
}
type CylProps = { pos: Vec3; r1: number; r2?: number; h: number; rot?: Vec3; color: number; rough?: number; metal?: number; seg?: number; scale?: Vec3; shadow?: boolean };
function Cyl({ pos, r1, r2, h, rot = [0, 0, 0], color, rough = .85, metal = 0, seg = 12, scale = [1, 1, 1], shadow = false }: CylProps) {
  return <mesh position={pos} rotation={rot} scale={scale} castShadow={shadow}>
    <cylinderGeometry args={[r1, r2 ?? r1, h, seg]} />
    <meshStandardMaterial color={color} roughness={rough} metalness={metal} />
  </mesh>;
}

// Cachos curtos: esferas instanciadas sobre o topo/laterais/nuca da cabeça
// (coordenadas locais do grupo da cabeça; frente = +Z, testa livre).
const CURLS: { pos: Vec3; scale: Vec3 }[] = (() => {
  const items: { pos: Vec3; scale: Vec3 }[] = [];
  let i = 0;
  for (let ring = 0; ring < 5; ring++) {
    const phi = .18 + ring * .34; // do topo para baixo
    const count = 5 + ring * 3;
    for (let k = 0; k < count; k++) {
      const theta = (k / count) * Math.PI * 2 + ring * .55;
      const front = Math.cos(theta); // 1 = frente
      if (front > .45 && phi > 1.05) continue; // linha da testa
      const r = .03 + ((Math.sin(i * 12.9898) * .5 + .5) * .014);
      items.push({
        pos: [Math.sin(phi) * Math.sin(theta) * .108, .235 + Math.cos(phi) * .1, -.02 + Math.sin(phi) * front * .112],
        scale: [r, r * .88, r],
      });
      i++;
    }
  }
  return items;
})();
function Curls() {
  const ref = useRef<InstancedMesh>(null);
  useEffect(() => {
    const mesh = ref.current; if (!mesh) return;
    const dummy = new Object3D();
    CURLS.forEach((item, idx) => {
      dummy.position.set(...item.pos); dummy.scale.set(...item.scale);
      dummy.rotation.set(0, 0, 0); dummy.updateMatrix();
      mesh.setMatrixAt(idx, dummy.matrix);
    });
    mesh.count = CURLS.length; mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, []);
  return <instancedMesh ref={ref} args={[undefined, undefined, CURLS.length]} castShadow>
    <sphereGeometry args={[1, 8, 6]} /><meshStandardMaterial color={C.hair} roughness={.92} />
  </instancedMesh>;
}

export const Player = forwardRef<PlayerHandle, { palette: Palette }>(function Player({ palette: p }, ref) {
  const body = useRef<Group>(null); const hips = useRef<Group>(null); const torso = useRef<Group>(null);
  const head = useRef<Group>(null);
  const lThigh = useRef<Group>(null); const rThigh = useRef<Group>(null);
  const lShin = useRef<Group>(null); const rShin = useRef<Group>(null);
  const lShoulder = useRef<Group>(null); const rShoulder = useRef<Group>(null);
  const lElbow = useRef<Group>(null); const rElbow = useRef<Group>(null);
  const rHand = useRef<Group>(null);
  const backGun = useRef<Group>(null);
  const weapons = useRef<Partial<Record<WeaponId, Group | null>>>({});
  const flashes = useRef<Partial<Record<WeaponId, Mesh | null>>>({});
  const flashLight = useRef<PointLight>(null); const slash = useRef<Mesh>(null);
  const anim = useRef({ last: 0, phase: 0, yaw: Math.PI, air: 0, pose: { ...POSES.sal, hand: [...POSES.sal.hand] as Vec3 } });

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
    // Espingarda nas costas só quando não é a arma equipada (sem duplicar).
    if (backGun.current) backGun.current.visible = s.weapon !== 'sal';

    const walking = s.player.moving && s.mode === 'playing';
    if (walking) anim.current.phase += dt * (s.player.running ? 11.5 : 8);
    const phase = anim.current.phase;
    const swing = walking ? Math.sin(phase) * (s.player.running ? .72 : .48) : 0;
    const idle = Math.sin(now * 1.7) * .02;
    // Pulo: pernas recolhidas em tesoura, misturado suavemente.
    anim.current.air = damp(anim.current.air, s.player.y > .03 ? 1 : 0, 10, dt);
    const air = anim.current.air;

    if (lThigh.current) lThigh.current.rotation.x = swing * (1 - air) - .55 * air;
    if (rThigh.current) rThigh.current.rotation.x = -swing * (1 - air) + .3 * air;
    if (lShin.current) lShin.current.rotation.x = (walking ? Math.max(0, Math.sin(phase - .7)) * .85 + .06 : .04) * (1 - air) + .95 * air;
    if (rShin.current) rShin.current.rotation.x = (walking ? Math.max(0, Math.sin(phase + Math.PI - .7)) * .85 + .06 : .04) * (1 - air) + .45 * air;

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
      hips.current.rotation.x = (s.player.running && walking ? .1 : .02) + air * .08;
    }
    if (torso.current) {
      torso.current.rotation.y = pose.twist + (walking ? Math.sin(phase) * .07 : 0);
      torso.current.rotation.x = (reloading ? .14 : 0) - recoil * .05
        + (walking ? (s.player.running ? .17 : .06) : 0) + air * .1;
      torso.current.position.y = 1.04 + Math.sin(now * 1.7) * .006; // respiração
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

  const jacket = { color: C.jacket, rough: .46 };
  const denim = { color: C.denim, rough: .94 };
  return <group ref={body} position={[5, 0, 20]} rotation={[0, Math.PI, 0]}>
    <group ref={hips}>
      {/* Quadril / jeans azul escuro */}
      <Ball pos={[0, .95, 0]} scale={[.2, .145, .145]} {...denim} shadow />
      {[-1, 1].map(side => <group key={side}>
        {/* bolsos traseiros com costura */}
        <Box pos={[side * .098, .925, -.128]} size={[.115, .125, .018]} rot={[.08, side * -.12, 0]} color={C.stitch} rough={1} />
        <Box pos={[side * .098, .925, -.136]} size={[.102, .112, .018]} rot={[.08, side * -.12, 0]} color={C.denimDark} rough={.95} />
        {/* bolsos dianteiros */}
        <Box pos={[side * .145, .975, .105]} size={[.09, .012, .012]} rot={[0, side * .5, side * .55]} color={C.stitch} rough={1} />
      </group>)}
      <Box pos={[0, .955, .148]} size={[.012, .11, .01]} color={C.stitch} rough={1} />
      {/* Cinto marrom com fivela metálica e passadores */}
      <Cyl pos={[0, 1.015, 0]} r1={.208} r2={.212} h={.075} scale={[1, 1, .76]} color={C.belt} rough={.6} />
      <Box pos={[0, 1.015, .16]} size={[.105, .065, .022]} color={C.silver} metal={.9} rough={.3} />
      <Box pos={[0, 1.015, .168]} size={[.07, .038, .012]} color={C.belt} rough={.6} />
      {[-.14, -.07, .07, .14].map(x => <Box key={x} pos={[x, 1.015, .145 - Math.abs(x) * .35]} size={[.022, .085, .014]} rot={[0, x * 2.2, 0]} color={C.belt} rough={.65} />)}

      {/* Adaga no quadril direito (-X): cabo ornamentado, lâmina para baixo */}
      <group position={[-.225, 1.0, .12]} rotation={[-.05, .15, .1]}>
        <Ball pos={[0, .095, 0]} scale={[.032, .032, .032]} color={C.gunMetal} rough={.4} metal={.7} />
        <Cyl pos={[0, .04, 0]} r1={.024} r2={.028} h={.09} color={0x2a2019} rough={.55} />
        {[.015, .04, .065].map(y => <mesh key={y} position={[0, y, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[.027, .006, 5, 12]} /><meshStandardMaterial color={C.silver} metalness={.85} roughness={.35} />
        </mesh>)}
        <Box pos={[0, -.015, 0]} size={[.13, .022, .035]} color={C.gunMetal} metal={.75} rough={.35} />
        <mesh position={[0, -.215, 0]} rotation={[Math.PI, 0, 0]} scale={[1, 1, .32]} castShadow>
          <coneGeometry args={[.038, .38, 8]} /><meshStandardMaterial color={C.silver} metalness={.95} roughness={.18} />
        </mesh>
        <Box pos={[0, -.19, .013]} size={[.008, .3, .004]} color={0x7e858d} metal={.9} rough={.3} />
      </group>

      {/* Pochetes de couro no cinto, lado esquerdo (+X) */}
      {[{ pos: [.185, .955, .115] as Vec3, rotY: .45 }, { pos: [.25, .95, .025] as Vec3, rotY: 1.05 }].map((bag, i) =>
        <group key={i} position={bag.pos} rotation={[0, bag.rotY, 0]}>
          <Box pos={[0, 0, 0]} size={[.105, .135, .055]} color={C.pouch} rough={.7} shadow />
          <Box pos={[0, .045, .006]} size={[.11, .055, .06]} color={C.pouchDark} rough={.7} />
          <Box pos={[0, .045, .038]} size={[.09, .008, .004]} color={C.stitch} rough={1} />
          <mesh position={[0, .01, .032]}><sphereGeometry args={[.012, 8, 6]} />
            <meshStandardMaterial color={C.silver} metalness={.9} roughness={.3} /></mesh>
        </group>)}

      {/* Pernas: jeans escuro justo, sem desbotado */}
      {[-1, 1].map(side => <group key={side} ref={side < 0 ? lThigh : rThigh} position={[side * .105, .92, 0]}>
        <Seg len={.44} r1={.105} r2={.082} {...denim} shadow />
        <Box pos={[side * .088, -.18, 0]} size={[.008, .32, .008]} color={C.stitch} rough={1} />
        <group ref={side < 0 ? lShin : rShin} position={[0, -.44, 0]}>
          <Seg len={.4} r1={.078} r2={.058} {...denim} shadow />
          {/* bota marrom de couro */}
          <Cyl pos={[0, -.4, 0]} r1={.068} r2={.062} h={.15} color={C.boot} rough={.55} />
          <Ball pos={[0, -.445, .05]} scale={[.062, .045, .125]} color={C.boot} rough={.5} shadow />
          <Ball pos={[0, -.45, .145]} scale={[.058, .04, .05]} color={C.bootDark} rough={.45} />
          <Box pos={[0, -.478, .045]} size={[.115, .024, .265]} color={C.bootDark} rough={.8} />
          <Box pos={[0, -.468, -.055]} size={[.1, .045, .07]} color={C.bootDark} rough={.8} />
          {[-.36, -.395, -.43].map(y => <Box key={y} pos={[0, y, .062]} size={[.055, .009, .01]} rot={[.35, 0, 0]} color={C.bootDark} rough={.9} />)}
        </group>
      </group>)}

      {/* Tronco (origem na cintura para inclinar/girar natural) */}
      <group ref={torso} position={[0, 1.04, 0]}>
        <Ball pos={[0, .3, 0]} scale={[.235, .29, .155]} {...jacket} shadow />
        <Cyl pos={[0, .16, 0]} r1={.225} r2={.24} h={.28} scale={[1, 1, .72]} color={C.jacket} rough={.48} shadow />
        <Cyl pos={[0, .06, 0]} r1={.242} r2={.248} h={.06} scale={[1, 1, .72]} color={C.jacketDark} rough={.5} />
        {/* desgaste: brilho gasto nos ombros/peito */}
        {[-1, 1].map(side => <Ball key={side} pos={[side * .17, .42, .09]} scale={[.09, .07, .07]} color={C.jacketWorn} rough={.6} opacity={.35} />)}
        {/* camiseta preta por baixo */}
        <Ball pos={[0, .29, .1]} scale={[.125, .27, .08]} color={C.tee} rough={.95} />
        <mesh position={[0, .505, .07]} rotation={[1.15, 0, 0]}>
          <torusGeometry args={[.062, .013, 6, 16]} /><meshStandardMaterial color={C.tee} roughness={.95} />
        </mesh>
        {/* zíper aberto + costuras das bordas */}
        {[-1, 1].map(side => <group key={side}>
          <Box pos={[side * .128, .27, .162]} size={[.015, .5, .012]} rot={[0, side * .18, side * -.05]} color={0x555a60} metal={.85} rough={.35} />
          <Box pos={[side * .152, .27, .155]} size={[.007, .5, .007]} rot={[0, side * .3, side * -.05]} color={C.stitch} rough={1} />
          {/* lapela larga */}
          <Box pos={[side * .15, .45, .125]} size={[.115, .3, .028]} rot={[.14, side * .42, side * -.4]} color={C.jacket} rough={.46} shadow />
          <Box pos={[side * .185, .45, .135]} size={[.007, .28, .007]} rot={[.14, side * .42, side * -.4]} color={C.stitch} rough={1} />
          {/* bolso inferior com tampa */}
          <Box pos={[side * .175, .1, .135]} size={[.12, .045, .03]} rot={[0, side * .35, 0]} color={C.jacketDark} rough={.5} />
          <Box pos={[side * .175, .075, .14]} size={[.11, .008, .008]} rot={[0, side * .35, 0]} color={C.stitch} rough={1} />
          {/* ombro */}
          <Ball pos={[side * .215, .45, 0]} scale={[.095, .1, .105]} {...jacket} shadow />
        </group>)}
        {/* bolso de zíper no peito esquerdo */}
        <Box pos={[.16, .38, .145]} size={[.1, .014, .012]} rot={[0, .35, -.35]} color={0x555a60} metal={.8} rough={.4} />
        {/* costuras das costas (vista principal do jogo) */}
        <Box pos={[0, .4, -.152]} size={[.34, .008, .008]} color={C.stitch} rough={1} />
        <Box pos={[0, .17, -.163]} size={[.008, .44, .008]} color={C.stitch} rough={1} />
        <Box pos={[0, .045, -.175]} size={[.36, .008, .008]} color={C.stitch} rough={1} />
        {[-1, 1].map(side => <Box key={side} pos={[side * .19, .22, -.125]} size={[.008, .36, .008]} rot={[0, side * .5, 0]} color={C.stitch} rough={1} />)}

        {/* Gola larga levantada */}
        <Box pos={[0, .58, -.1]} size={[.3, .2, .035]} rot={[-.28, 0, 0]} color={C.jacket} rough={.46} shadow />
        <Box pos={[0, .665, -.128]} size={[.29, .008, .008]} rot={[-.28, 0, 0]} color={C.stitch} rough={1} />
        {[-1, 1].map(side => <Box key={side} pos={[side * .15, .56, -.02]} size={[.035, .19, .2]} rot={[0, side * .28, side * -.16]} color={C.jacket} rough={.46} shadow />)}

        {/* Colar fino com pingente */}
        <mesh position={[0, .475, .1]} rotation={[.32, 0, Math.PI * .925]}>
          <torusGeometry args={[.072, .0035, 5, 24, Math.PI * 1.15]} />
          <meshStandardMaterial color={0x3a3d40} metalness={.8} roughness={.4} />
        </mesh>
        <mesh position={[0, .385, .188]} rotation={[.2, 0, 0]}>
          <octahedronGeometry args={[.02, 0]} />
          <meshStandardMaterial color={C.silver} metalness={.95} roughness={.2} emissive={C.silver} emissiveIntensity={.25} />
        </mesh>

        {/* Bandoleira diagonal: ombro esquerdo (+X) -> quadril direito (-X).
            Alça fina de couro marrom-escuro (6 cm) em 3 trechos que abraçam
            a curvatura do torso, em vez de uma tábua reta flutuando na frente
            do peito. Atrás, ela passa rente às costas e some embaixo da
            espingarda (só as bordas aparecem), sem virar uma segunda prancha
            paralela à arma. */}
        {([
          // frente: sobre a lapela, a camiseta e a barra da jaqueta
          { pos: [.109, .393, .17], rot: [-.1, .32, -.63] },
          { pos: [-.01, .23, .188], rot: [0, -.03, -.63] },
          { pos: [-.129, .067, .162], rot: [.06, -.38, -.63] },
          // costas: rente à jaqueta, sob a espingarda
          { pos: [.109, .393, -.148], rot: [.1, -.32, -.63] },
          { pos: [-.01, .23, -.175], rot: [0, .03, -.63] },
          { pos: [-.129, .067, -.16], rot: [-.06, .38, -.63] },
        ] as { pos: Vec3; rot: Vec3 }[]).map((seg, i) =>
          <group key={i} position={seg.pos} rotation={seg.rot}>
            <Box pos={[0, 0, 0]} size={[.062, .215, .012]} color={C.strap} rough={.75} shadow />
            {[-.024, .024].map(x => <Box key={x} pos={[x, 0, seg.pos[2] > 0 ? .007 : -.007]}
              size={[.005, .2, .003]} color={C.stitch} rough={1} />)}
          </group>)}
        {/* fivela discreta de latão escuro no trecho do peito */}
        <Box pos={[.074, .345, .186]} size={[.06, .042, .012]} rot={[0, .16, -.63]} color={0x7d5f33} metal={.65} rough={.45} />
        <Box pos={[.074, .345, .189]} size={[.042, .026, .012]} rot={[0, .16, -.63]} color={C.strap} rough={.75} />

        {/* Espingarda nas costas, centrada sobre a bandoleira e atrás do
            torso (z = -.215): só a coronha aparece acima do ombro esquerdo
            e o cano desce pelas costas até a lateral do quadril direito,
            sem atravessar a frente. Some quando a de sal está equipada. */}
        <group ref={backGun} position={[-.01, .23, -.215]} rotation={[-.04, 0, -.63]}>
          <Box pos={[0, .36, 0]} size={[.05, .22, .08]} rot={[0, 0, .06]} color={C.woodLight} rough={.65} shadow />
          <Box pos={[.007, .475, 0]} size={[.052, .03, .082]} rot={[0, 0, .06]} color={0x1e1a16} rough={.7} />
          <Box pos={[0, .235, .005]} size={[.042, .09, .06]} rot={[0, 0, -.18]} color={C.wood} rough={.7} />
          <Box pos={[0, .15, -.01]} size={[.04, .11, .055]} color={C.gunMetal} metal={.75} rough={.35} />
          <Cyl pos={[0, .02, -.012]} r1={.036} h={.17} scale={[1, 1, .85]} color={C.wood} rough={.75} />
          <Cyl pos={[0, -.24, -.038]} r1={.018} h={.46} color={C.gunMetal} metal={.85} rough={.28} />
          <Cyl pos={[0, -.22, -.006]} r1={.014} h={.4} color={0x3c3f43} metal={.8} rough={.35} />
          <Cyl pos={[0, -.455, -.038]} r1={.021} h={.03} color={0x1e1a16} rough={.7} />
        </group>

        {/* Cabeça */}
        <group ref={head} position={[0, .52, 0]}>
          <Cyl pos={[0, .03, 0]} r1={.05} r2={.058} h={.13} color={C.skin} rough={.75} />
          <Ball pos={[0, .17, .005]} scale={[.102, .128, .112]} color={C.skin} rough={.72} shadow />
          <Ball pos={[0, .09, .02]} scale={[.082, .075, .085]} color={C.skin} rough={.78} />
          {[-1, 1].map(side => <Ball key={side} pos={[side * .102, .165, 0]} scale={[.02, .035, .028]} color={C.skin} rough={.8} />)}
          <Ball pos={[0, .145, .112]} scale={[.021, .034, .028]} color={C.skin} rough={.75} />
          {/* Barba curta visível: casca rente ao maxilar/queixo, um pouco
              saliente em relação à pele da mandíbula (antes ficava escondida
              atrás dela), subindo pelas bochechas até as costeletas e
              recuando ao redor da boca, que fica descoberta. Bigode pequeno
              em duas metades sob o nariz, sem exagero cartunesco. */}
          <Ball pos={[0, .048, .028]} scale={[.087, .066, .084]} color={C.beard} rough={.95} />
          <Ball pos={[0, .032, .068]} scale={[.048, .042, .042]} color={C.beard} rough={.95} />
          {[-1, 1].map(side => <group key={side}>
            <Ball pos={[side * .055, .07, .045]} scale={[.038, .05, .052]} rot={[0, 0, side * -.2]} color={C.beard} rough={.95} />
            <Ball pos={[side * .017, .108, .1]} scale={[.017, .008, .015]} rot={[0, side * .25, side * -.18]} color={C.beard} rough={.95} />
            <Box pos={[side * .097, .14, .01]} size={[.02, .09, .045]} color={C.beard} rough={.95} />
          </group>)}
          <Box pos={[0, .092, .104]} size={[.04, .009, .01]} color={0x8a5a4a} rough={.8} />
          {/* olhos, sobrancelhas marcadas, óculos retangulares escuros */}
          {[-1, 1].map(side => <group key={side}>
            <mesh position={[side * .042, .185, .104]}><sphereGeometry args={[.013, 8, 6]} />
              <meshStandardMaterial color={0x241a12} roughness={.25} /></mesh>
            <Box pos={[side * .046, .228, .106]} size={[.058, .014, .014]} rot={[0, side * .15, side * -.1]} color={C.hair} rough={.9} />
            {/* armação menor, centrada no olho e rente ao rosto */}
            <group position={[side * .041, .188, .112]}>
              <Box pos={[0, .023, 0]} size={[.066, .006, .006]} color={C.frame} rough={.4} />
              <Box pos={[0, -.023, 0]} size={[.066, .006, .006]} color={C.frame} rough={.4} />
              <Box pos={[-.031, 0, 0]} size={[.006, .052, .006]} color={C.frame} rough={.4} />
              <Box pos={[.031, 0, 0]} size={[.006, .052, .006]} color={C.frame} rough={.4} />
              <Box pos={[0, 0, -.002]} size={[.058, .042, .002]} color={0xbfd4dd} rough={.1} opacity={.13} />
            </group>
            {/* haste fina da borda externa da armação até a orelha */}
            <Box pos={[side * .088, .2, .052]} size={[.005, .006, .125]} rot={[0, side * -.22, 0]} color={C.frame} rough={.4} />
          </group>)}
          <Box pos={[0, .198, .112]} size={[.02, .005, .006]} color={C.frame} rough={.4} />
          {/* cabelo preto curto cacheado: volume no topo, laterais curtas */}
          <Ball pos={[0, .238, -.025]} scale={[.108, .102, .115]} color={C.hair} rough={.92} shadow />
          {[-1, 1].map(side => <Ball key={side} pos={[side * .098, .205, -.012]} scale={[.03, .068, .09]} color={C.hair} rough={.95} />)}
          <Ball pos={[0, .165, -.085]} scale={[.09, .078, .05]} color={C.hair} rough={.95} />
          <Curls />
        </group>

        {/* Braços com cotovelo, punhos da jaqueta e mãos */}
        {[-1, 1].map(side => <group key={side} ref={side < 0 ? lShoulder : rShoulder} position={[side * .215, .45, 0]}>
          <Seg len={.3} r1={.088} r2={.072} {...jacket} shadow />
          <Box pos={[side * .078, -.15, 0]} size={[.007, .26, .007]} color={C.stitch} rough={1} />
          <group ref={side < 0 ? lElbow : rElbow} position={[0, -.3, 0]}>
            <Seg len={.27} r1={.068} r2={.055} {...jacket} shadow />
            <Ball pos={[0, -.02, -.055]} scale={[.055, .06, .03]} color={C.jacketWorn} rough={.6} opacity={.4} />
            <Cyl pos={[0, -.262, 0]} r1={.06} r2={.064} h={.06} color={C.jacketDark} rough={.5} />
            <Box pos={[side * .06, -.262, 0]} size={[.006, .05, .006]} color={0x555a60} metal={.8} rough={.4} />
            <group ref={g => { if (side > 0) rHand.current = g; }} position={[0, -.325, .01]}>
              <Ball scale={[.048, .062, .03]} color={C.skin} rough={.8} />
              <Spikes color={C.skin} rough={.85} items={[0, 1, 2, 3].map(i => ({
                pos: [(i - 1.5) * .024, -.055, .018] as Vec3, rot: [2.6, 0, 0] as Vec3, scale: [.013, .06, .013] as Vec3,
              }))} />
              <Spikes color={C.skin} rough={.85} items={[{
                pos: [-side * .045, -.02, .028] as Vec3, rot: [2.2, 0, side * .8] as Vec3, scale: [.014, .055, .014] as Vec3,
              }]} />
              {/* tatuagem no dorso da mão direita (-X) */}
              {side < 0 && <group position={[0, -.005, -.031]}>
                <Box pos={[0, 0, 0]} size={[.034, .007, .003]} rot={[0, 0, .5]} color={C.tattoo} rough={.9} />
                <Box pos={[0, 0, 0]} size={[.034, .007, .003]} rot={[0, 0, -.5]} color={C.tattoo} rough={.9} />
                <Box pos={[.012, .022, 0]} size={[.02, .006, .003]} rot={[0, 0, .9]} color={C.tattoo} rough={.9} />
              </group>}
              {side > 0 && <>
                <group ref={g => { weapons.current.sal = g; }}>
                  <mesh position={[0, .01, .02]}><boxGeometry args={[.075, .11, .3]} /><meshStandardMaterial color={p.metal} metalness={.7} roughness={.35} /></mesh>
                  {[-.032, .032].map(x => <mesh key={x} position={[x, .045, .48]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[.026, .03, .72, 9]} /><meshStandardMaterial color={p.chrome} metalness={.9} roughness={.22} /></mesh>)}
                  <mesh position={[0, -.015, .42]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[.045, .05, .3, 9]} /><meshStandardMaterial color={C.wood} roughness={.8} /></mesh>
                  <mesh position={[0, -.07, -.24]} rotation={[.32, 0, 0]}><boxGeometry args={[.07, .13, .42]} /><meshStandardMaterial color={C.woodLight} roughness={.75} /></mesh>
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
