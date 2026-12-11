import { forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import { Group, MeshStandardMaterial, Object3D, SpotLight } from 'three';
import { terrainHeight } from '../sim/content';
import type { Sim } from '../sim/engine';
import type { Palette } from './palette';

export type VehicleHandle = { draw: (s: Sim) => void };

// Sedan/muscle clássico americano anos 60, procedural e leve (primitivas com
// materiais compartilhados) — inspiração genérica das referências do dono:
// carroceria preta brilhante longa e baixa, capô longo com vincos, grade
// cromada larga com faróis duplos redondos, para-choques cromados
// envolventes, friso lateral cromado baixo, rodas cromadas, teto rígido
// 4 portas com colunas finas e vidros grandes, traseira longa com lanternas
// retangulares vermelhas e escapamento. Sem emblemas nem placas.
//
// Substitui o .glb anterior (ToyCar): o modelo trazia um pano de fundo
// ("Fabric") que entrava no cálculo de tamanho — o carro renderizava com
// ~3 m, flutuando ~1,4 m acima do chão sobre uma folha gigante, com capô/
// para-choques procedurais flutuando ao redor e rodas que não giravam.
//
// Convenção: frente do carro = +z local; draw() aplica rotation.y = car.yaw,
// mesma direção do movimento na simulação (sin yaw, cos yaw).
// Dimensões: 5,5 m de comprimento × 2,02 m de largura × 1,53 m de altura,
// batendo com os círculos de colisão de resolveCarCollisions (engine.ts).

const WHEEL_R = .37;
const FRONT_AXLE = 1.78;
const REAR_AXLE = -1.72;

type Mats = ReturnType<typeof makeMaterials>;
function makeMaterials(p: Palette) {
  return {
    // Preto brilhante com reflexo do ambiente (Environment na cena).
    paint: new MeshStandardMaterial({ color: 0x0a0a0d, roughness: .24, metalness: .72, envMapIntensity: 1.35 }),
    paintDark: new MeshStandardMaterial({ color: 0x050506, roughness: .5, metalness: .4 }),
    chrome: new MeshStandardMaterial({ color: 0xe8ecef, roughness: .12, metalness: 1, envMapIntensity: 1.5 }),
    glass: new MeshStandardMaterial({ color: 0x141c22, roughness: .06, metalness: .9, envMapIntensity: 1.6 }),
    tire: new MeshStandardMaterial({ color: 0x0c0c0e, roughness: .92, metalness: 0 }),
    rim: new MeshStandardMaterial({ color: 0xdfe5ea, roughness: .16, metalness: 1, envMapIntensity: 1.5 }),
    grille: new MeshStandardMaterial({ color: 0x2a2e33, roughness: .35, metalness: .85 }),
    seam: new MeshStandardMaterial({ color: 0x000000, roughness: .8, metalness: 0 }),
    headlight: new MeshStandardMaterial({ color: p.paper, emissive: p.amber, emissiveIntensity: 0, roughness: .2, metalness: .1 }),
    taillight: new MeshStandardMaterial({ color: 0x5a0d10, emissive: 0xc0161d, emissiveIntensity: .25, roughness: .3, metalness: .2 }),
    amber: new MeshStandardMaterial({ color: 0x7a4a12, emissive: p.amber, emissiveIntensity: .35, roughness: .4 }),
  };
}

/** Caixa simples com material compartilhado. */
function Box({ m, size, pos, rot = [0, 0, 0] }: {
  m: MeshStandardMaterial; size: [number, number, number];
  pos: [number, number, number]; rot?: [number, number, number];
}) {
  return <mesh castShadow receiveShadow material={m} position={pos} rotation={rot}>
    <boxGeometry args={size} />
  </mesh>;
}

/** Roda cromada: pneu, aro espelhado com 5 vãos, cubo. Gira e esterça. */
function Wheel({ mats, side, spinRef }: {
  mats: Mats; side: 1 | -1;
  spinRef: (g: Group | null) => void;
}) {
  return <group ref={spinRef}>
    <mesh castShadow material={mats.tire} rotation={[0, 0, Math.PI / 2]}>
      <cylinderGeometry args={[WHEEL_R, WHEEL_R, .27, 24]} />
    </mesh>
    {/* banda lateral do pneu */}
    <mesh material={mats.tire} position={[side * .125, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
      <torusGeometry args={[.295, .045, 8, 24]} />
    </mesh>
    {/* aro cromado */}
    <mesh material={mats.rim} position={[side * .1, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
      <cylinderGeometry args={[.225, .225, .09, 20]} />
    </mesh>
    {[0, 1, 2, 3, 4].map(i => {
      const a = i / 5 * Math.PI * 2;
      return <mesh key={i} material={mats.seam}
        position={[side * .148, Math.sin(a) * .13, Math.cos(a) * .13]}
        rotation={[a, 0, 0]}>
        <boxGeometry args={[.012, .11, .075]} />
      </mesh>;
    })}
    <mesh material={mats.chrome} position={[side * .15, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
      <cylinderGeometry args={[.07, .085, .06, 14]} />
    </mesh>
  </group>;
}

export const Vehicle = forwardRef<VehicleHandle, { palette: Palette }>(function Vehicle({ palette: p }, ref) {
  const group = useRef<Group>(null);
  const body = useRef<Group>(null);
  const steerL = useRef<Group>(null); const steerR = useRef<Group>(null);
  const spin = useRef<(Group | null)[]>([null, null, null, null]);
  const beamL = useRef<SpotLight>(null); const beamR = useRef<SpotLight>(null);
  const mats = useMemo(() => makeMaterials(p), [p]);
  // Alvos dos faróis precisam estar na árvore da cena: antes usava-se
  // target-position sem anexar o alvo, e os faróis apontavam sempre para a
  // origem do mundo (0,0,0), não para a frente do carro.
  const beamTargets = useMemo<[Object3D, Object3D]>(() => [new Object3D(), new Object3D()], []);
  const anim = useRef({ time: 0, angle: 0, speed: 0, pitch: 0, roll: 0 });

  useImperativeHandle(ref, () => ({
    draw(s) {
      const g = group.current; if (!g) return;
      const fx = Math.sin(s.car.yaw); const fz = Math.cos(s.car.yaw);
      const rx = fz; const rz = -fx;
      const hC = terrainHeight(s.car.x, s.car.z);
      const hF = terrainHeight(s.car.x + fx * FRONT_AXLE, s.car.z + fz * FRONT_AXLE);
      const hR = terrainHeight(s.car.x + fx * REAR_AXLE, s.car.z + fz * REAR_AXLE);
      const hRight = terrainHeight(s.car.x + rx, s.car.z + rz);
      const hLeft = terrainHeight(s.car.x - rx, s.car.z - rz);
      g.position.set(s.car.x, hC + .02, s.car.z);
      g.rotation.order = 'YXZ';
      g.rotation.y = s.car.yaw;
      // Acompanha a inclinação do terreno (sem enterrar o para-choque).
      g.rotation.x = Math.atan2(hR - hF, FRONT_AXLE - REAR_AXLE) * .85;
      g.rotation.z = Math.atan2(hRight - hLeft, 2) * .85;

      // Rodas: giram com a velocidade e as dianteiras esterçam com a direção.
      const a = anim.current;
      const dt = Math.max(0, Math.min(.05, s.time - a.time));
      a.time = s.time;
      a.angle += s.car.speed * dt / WHEEL_R;
      for (const wheel of spin.current) if (wheel) wheel.rotation.x = a.angle;
      const steerAngle = -s.car.steer * .42;
      if (steerL.current) steerL.current.rotation.y = steerAngle;
      if (steerR.current) steerR.current.rotation.y = steerAngle;

      // Carroceria: mergulho ao frear, levantamento ao acelerar, rolagem na
      // curva e vibraçãozinha do motor ligado — tudo suavizado.
      const accel = dt > 0 ? (s.car.speed - a.speed) / dt : 0;
      a.speed = s.car.speed;
      const targetPitch = Math.max(-.045, Math.min(.035, -accel * .0035));
      const targetRoll = Math.max(-.05, Math.min(.05, -s.car.steer * s.car.speed * .0016));
      const k = 1 - Math.exp(-6 * Math.max(dt, .001));
      a.pitch += (targetPitch - a.pitch) * k;
      a.roll += (targetRoll - a.roll) * k;
      if (body.current) {
        body.current.rotation.x = a.pitch;
        body.current.rotation.z = a.roll;
        body.current.position.y = s.driving ? Math.sin(s.time * 31) * .004 : 0;
      }

      // Faróis acendem conforme escurece (e no menu, p/ a foto de abertura);
      // estacionado de dia ficam apagados. Lanternas acompanham.
      const daylight = Math.max(0, Math.sin((s.hour - 6) / 12 * Math.PI));
      const night = 1 - Math.min(1, daylight * 2.2);
      const on = s.driving || s.mode === 'menu' ? night : night * .25;
      const intensity = 300 * on;
      if (beamL.current) beamL.current.intensity = intensity;
      if (beamR.current) beamR.current.intensity = intensity;
      mats.headlight.emissiveIntensity = 3.2 * on;
      mats.taillight.emissiveIntensity = .25 + 1.6 * on;
      mats.amber.emissiveIntensity = .2 + .8 * on;
    },
  }), [mats]);

  const m = mats;
  return <group ref={group} position={[-4.8, 0, 15]} rotation={[0, Math.PI, 0]}>
    <group ref={body}>
      {/* ---- carroceria inferior longa e baixa ---- */}
      <Box m={m.paint} size={[2.02, .5, 5.34]} pos={[0, .62, -.04]} />
      {/* saia inferior / caixa de ar entre as rodas */}
      <Box m={m.paintDark} size={[1.9, .22, 2.5]} pos={[0, .36, .02]} />
      {/* ombros dos para-lamas dianteiros e traseiros */}
      <Box m={m.paint} size={[2.04, .3, 1.7]} pos={[0, .86, 1.82]} />
      <Box m={m.paint} size={[2.04, .32, 1.85]} pos={[0, .88, -1.78]} />
      {/* capô longo, levemente inclinado, com vinco central e laterais */}
      <Box m={m.paint} size={[1.84, .09, 2.15]} pos={[0, .99, 1.62]} rot={[.035, 0, 0]} />
      <Box m={m.paint} size={[.07, .045, 2.0]} pos={[0, 1.045, 1.6]} rot={[.035, 0, 0]} />
      {[-.58, .58].map(x => <Box key={x} m={m.paintDark} size={[.035, .02, 1.95]} pos={[x, 1.04, 1.6]} rot={[.035, 0, 0]} />)}
      {/* tampa do porta-malas longa */}
      <Box m={m.paint} size={[1.86, .09, 1.7]} pos={[0, 1.03, -1.86]} rot={[-.03, 0, 0]} />
      <Box m={m.chrome} size={[.5, .035, .06]} pos={[0, 1.06, -2.62]} />

      {/* ---- cabine teto rígido 4 portas: colunas finas, vidros grandes ---- */}
      <Box m={m.paint} size={[1.8, .1, 2.42]} pos={[0, 1.5, -.34]} />
      <Box m={m.paint} size={[1.66, .07, 2.2]} pos={[0, 1.565, -.34]} />
      {/* para-brisa e vidro traseiro inclinados, com moldura cromada */}
      <Box m={m.glass} size={[1.62, .62, .05]} pos={[0, 1.24, .86]} rot={[-.52, 0, 0]} />
      <Box m={m.chrome} size={[1.68, .045, .06]} pos={[0, 1.03, 1.02]} rot={[-.52, 0, 0]} />
      <Box m={m.glass} size={[1.58, .58, .05]} pos={[0, 1.25, -1.52]} rot={[.55, 0, 0]} />
      <Box m={m.chrome} size={[1.64, .045, .06]} pos={[0, 1.05, -1.66]} rot={[.55, 0, 0]} />
      {([-1, 1] as const).map(side => <group key={side}>
        {/* vidros laterais dianteiro/traseiro */}
        <Box m={m.glass} size={[.05, .44, 1.02]} pos={[side * .875, 1.26, .28]} />
        <Box m={m.glass} size={[.05, .44, .92]} pos={[side * .875, 1.26, -.82]} />
        {/* colunas A (inclinada), B (fina) e C (vela inclinada) */}
        <Box m={m.paint} size={[.07, .66, .09]} pos={[side * .86, 1.26, .82]} rot={[-.52, 0, 0]} />
        <Box m={m.paintDark} size={[.06, .48, .07]} pos={[side * .88, 1.26, -.26]} />
        <Box m={m.paint} size={[.09, .7, .34]} pos={[side * .85, 1.24, -1.42]} rot={[.5, 0, 0]} />
        {/* friso cromado da linha da cintura e moldura dos vidros */}
        <Box m={m.chrome} size={[.04, .045, 2.3]} pos={[side * .9, 1.03, -.3]} />
        <Box m={m.chrome} size={[.04, .04, 2.3]} pos={[side * .9, 1.485, -.3]} />
        {/* friso lateral cromado baixo (assinatura do modelo), interrompido nos arcos */}
        <Box m={m.chrome} size={[.035, .07, 2.55]} pos={[side * 1.025, .5, 0]} />
        <Box m={m.chrome} size={[.035, .07, .34]} pos={[side * 1.025, .5, 2.45]} />
        <Box m={m.chrome} size={[.035, .07, .4]} pos={[side * 1.025, .5, -2.42]} />
        {/* vinco do ombro da carroceria */}
        <Box m={m.paintDark} size={[.02, .028, 5.1]} pos={[side * 1.02, .92, -.02]} />
        <Box m={m.chrome} size={[.03, .05, 2.4]} pos={[side * 1.0, .3, .02]} />
        {/* vincos das portas + maçanetas */}
        {[.78, -.28, -1.32].map(z => <Box key={z} m={m.seam} size={[.015, .52, .025]} pos={[side * 1.015, .72, z]} />)}
        {[.55, -.5].map(z => <Box key={z} m={m.chrome} size={[.04, .035, .2]} pos={[side * 1.03, .94, z]} />)}
        {/* espelho retrovisor cromado */}
        <Box m={m.chrome} size={[.16, .03, .03]} pos={[side * 1.02, 1.12, .78]} />
        <Box m={m.chrome} size={[.05, .15, .2]} pos={[side * 1.12, 1.16, .78]} />
        {/* arcos das rodas com filete cromado */}
        {[FRONT_AXLE, REAR_AXLE].map(z => <mesh key={z} material={m.chrome}
          position={[side * 1.01, WHEEL_R + .02, z]} rotation={[0, Math.PI / 2, 0]}>
          <torusGeometry args={[.45, .032, 8, 20, Math.PI]} />
        </mesh>)}
        {/* fundo escuro da caixa de roda */}
        {[FRONT_AXLE, REAR_AXLE].map(z => <mesh key={z} material={m.seam}
          position={[side * .72, WHEEL_R, z]} rotation={[0, Math.PI / 2, 0]}>
          <circleGeometry args={[.46, 20, 0, Math.PI]} />
        </mesh>)}
      </group>)}

      {/* ---- frente: grade cromada larga, faróis duplos, para-choque ---- */}
      <Box m={m.paint} size={[2.0, .42, .16]} pos={[0, .74, 2.66]} />
      <Box m={m.grille} size={[1.34, .36, .07]} pos={[0, .72, 2.76]} />
      {[.58, .67, .76, .85].map(y => <Box key={y} m={m.chrome} size={[1.3, .032, .02]} pos={[0, y, 2.8]} />)}
      {[-.44, -.22, 0, .22, .44].map(x => <Box key={x} m={m.chrome} size={[.028, .34, .02]} pos={[x, .72, 2.8]} />)}
      <Box m={m.chrome} size={[1.4, .05, .06]} pos={[0, .93, 2.75]} />
      {([-1, 1] as const).map(side => <group key={side}>
        {[.68, .9].map(off => <group key={off}>
          <mesh castShadow material={m.chrome} position={[side * off, .76, 2.72]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[.125, .135, .1, 16]} />
          </mesh>
          <mesh material={m.headlight} position={[side * off, .76, 2.78]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[.105, .105, .03, 16]} />
          </mesh>
        </group>)}
        {/* seta âmbar sob os faróis */}
        <Box m={m.amber} size={[.3, .09, .05]} pos={[side * .79, .52, 2.74]} />
        {/* retorno lateral do para-choque dianteiro */}
        <Box m={m.chrome} size={[.14, .2, .55]} pos={[side * 1.0, .42, 2.55]} />
      </group>)}
      <Box m={m.chrome} size={[2.08, .22, .2]} pos={[0, .42, 2.82]} />
      {/* garras verticais do para-choque */}
      {[-.55, .55].map(x => <Box key={x} m={m.chrome} size={[.13, .34, .12]} pos={[x, .48, 2.88]} />)}

      {/* ---- traseira: lanternas retangulares, friso, para-choque ---- */}
      <Box m={m.paint} size={[2.0, .4, .16]} pos={[0, .78, -2.68]} />
      <Box m={m.chrome} size={[1.1, .12, .05]} pos={[0, .82, -2.77]} />
      {([-1, 1] as const).map(side => <group key={side}>
        <Box m={m.chrome} size={[.52, .2, .06]} pos={[side * .72, .82, -2.76]} />
        {[-.15, 0, .15].map(off => <Box key={off} m={m.taillight}
          size={[.13, .14, .04]} pos={[side * .72 + off, .82, -2.8]} />)}
        <Box m={m.chrome} size={[.14, .2, .55]} pos={[side * 1.0, .44, -2.55]} />
      </group>)}
      <Box m={m.chrome} size={[2.08, .22, .2]} pos={[0, .44, -2.82]} />
      {/* escapamento cromado */}
      <mesh material={m.grille} position={[.68, .24, -2.72]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[.045, .045, .4, 10]} />
      </mesh>
      <mesh material={m.chrome} position={[.68, .24, -2.94]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[.055, .06, .12, 10]} />
      </mesh>
      {/* antena fina no para-lama dianteiro */}
      <mesh material={m.chrome} position={[.92, 1.35, 2.3]}>
        <cylinderGeometry args={[.006, .01, .75, 6]} />
      </mesh>
    </group>

    {/* ---- rodas (dianteiras esterçam) ---- */}
    <group ref={steerL} position={[-.88, WHEEL_R, FRONT_AXLE]}>
      <Wheel mats={m} side={-1} spinRef={g => { spin.current[0] = g; }} />
    </group>
    <group ref={steerR} position={[.88, WHEEL_R, FRONT_AXLE]}>
      <Wheel mats={m} side={1} spinRef={g => { spin.current[1] = g; }} />
    </group>
    <group position={[-.88, WHEEL_R, REAR_AXLE]}>
      <Wheel mats={m} side={-1} spinRef={g => { spin.current[2] = g; }} />
    </group>
    <group position={[.88, WHEEL_R, REAR_AXLE]}>
      <Wheel mats={m} side={1} spinRef={g => { spin.current[3] = g; }} />
    </group>

    {/* ---- feixes dos faróis (alvos anexados ao carro) ---- */}
    <primitive object={beamTargets[0]} position={[-.85, -.4, 34]} />
    <primitive object={beamTargets[1]} position={[.85, -.4, 34]} />
    <spotLight ref={beamL} position={[-.79, .76, 2.8]} target={beamTargets[0]}
      color={p.amber} intensity={0} distance={75} angle={.34} penumbra={.6} decay={1.3} />
    <spotLight ref={beamR} position={[.79, .76, 2.8]} target={beamTargets[1]}
      color={p.amber} intensity={0} distance={75} angle={.34} penumbra={.6} decay={1.3} />
  </group>;
});
