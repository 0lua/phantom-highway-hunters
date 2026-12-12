// Fase 3 — objetos do mapa com vida: letreiros (neon que pisca), postes
// acesos que falham perto de fantasma, placas, cercas, carros abandonados,
// pedras, mato, árvores mortas, trilhas de terra e névoa baixa.
// Posições vêm de sim/world.ts (mesma fonte dos colisores) e repetidos vão
// em InstancedMesh para caber no celular.
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  AdditiveBlending, BufferGeometry, CanvasTexture, Color, DoubleSide, Float32BufferAttribute,
  InstancedMesh, Object3D, SRGBColorSpace, Vector3,
  type Group, type MeshBasicMaterial, type MeshStandardMaterial, type PointLight,
} from 'three';
import { terrainHeight } from '../sim/content';
import {
  ABANDONED_CARS, DEAD_TREES, FENCES, LAMPS, ROCKS, SIGNS, UTILITY_POLES, interiorAt, seeded,
} from '../sim/world';
import { useGame } from '../store';
import type { Palette } from './palette';
import { glowTexture, roughnessOf, type TextureSet } from './textures';
import { Ball } from './rig';

export function Label({ text, sub = '', palette: p, position, width = 8, height = 2.5, neon = false, flicker = false, rotationY = 0 }:
  { text: string; sub?: string; palette: Palette; position: [number, number, number]; width?: number; height?: number; neon?: boolean; flicker?: boolean; rotationY?: number }) {
  const texture = useMemo(() => {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 300; const ctx = c.getContext('2d');
    if (ctx) {
      ctx.fillStyle = `#${p.metal.getHexString()}`; ctx.fillRect(0, 0, 1024, 300);
      ctx.strokeStyle = `#${p.amber.getHexString()}`; ctx.lineWidth = 9; ctx.strokeRect(12, 12, 1000, 276);
      ctx.fillStyle = `#${p.amber.getHexString()}`; ctx.textAlign = 'center';
      ctx.font = 'bold 110px Georgia'; ctx.fillText(text, 512, sub ? 145 : 190, 950);
      if (sub) { ctx.font = '32px monospace'; ctx.fillText(sub, 512, 238, 930); }
    }
    const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t;
  }, [text, sub, p]);
  useEffect(() => () => texture.dispose(), [texture]);
  const material = useRef<MeshStandardMaterial>(null);
  const glow = useRef<MeshBasicMaterial>(null);
  useFrame(({ clock }) => {
    if (!flicker) return;
    const t = clock.elapsedTime;
    const drop = Math.sin(t * 23.7) * Math.sin(t * 5.1) > .93 || Math.sin(t * 2.3) > .995;
    if (material.current) material.current.emissiveIntensity = drop ? .3 : neon ? 2.4 : .5;
    if (glow.current) glow.current.opacity = drop ? .04 : .3;
  });
  return <group position={position} rotation={[0, rotationY, 0]}>
    {/* halo aditivo barato atrás do neon (sem bloom de verdade) */}
    {neon && <mesh position={[0, 0, -.06]} scale={[width * 1.35, height * 2.1, 1]}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial ref={glow} map={glowTexture()} color={p.amber} transparent opacity={.3}
        blending={AdditiveBlending} depthWrite={false} side={DoubleSide} />
    </mesh>}
    <mesh>
      <planeGeometry args={[width, height]} />
      <meshStandardMaterial ref={material} map={texture} emissiveMap={texture} emissive={p.paper}
        emissiveIntensity={neon ? 2.4 : .18} roughness={.7} envMapIntensity={.35} side={DoubleSide} />
    </mesh>
  </group>;
}

export function Box({ pos, size, color, map, emissive = false, rotation = 0, shadow = true, glow = 2.1, rough, metal = 0, env = .45 }:
  { pos: [number, number, number]; size: [number, number, number]; color: Color; map?: CanvasTexture; emissive?: boolean; rotation?: number; shadow?: boolean; glow?: number; rough?: number; metal?: number; env?: number }) {
  const roughnessMap = roughnessOf(map);
  return <mesh position={pos} rotation={[0, rotation, 0]} castShadow={shadow} receiveShadow>
    <boxGeometry args={size} />
    <meshStandardMaterial color={color} map={map ?? null}
      bumpMap={map ?? null} bumpScale={map ? .35 : 0}
      roughnessMap={roughnessMap ?? null}
      roughness={rough ?? (emissive ? .3 : roughnessMap ? .98 : .85)}
      metalness={metal} envMapIntensity={env}
      {...(emissive ? { emissive: color } : {})} emissiveIntensity={emissive ? glow : 0} />
  </mesh>;
}

/** Telhado de duas águas (prisma) com textura de telha. */
export function RoofPrism({ pos, w, h, d, color, map }: { pos: [number, number, number]; w: number; h: number; d: number; color: Color; map?: CanvasTexture }) {
  const geometry = useMemo(() => {
    const a = [-w / 2, 0, -d / 2], b = [w / 2, 0, -d / 2], c = [0, h, -d / 2];
    const e = [-w / 2, 0, d / 2], f = [w / 2, 0, d / 2], g = [0, h, d / 2];
    const tris = [a, c, g, a, g, e, b, f, g, b, g, c, e, g, f, b, c, a];
    const positions = new Float32Array(tris.flat());
    const uvs = new Float32Array(tris.flatMap(v => [(v[0] ?? 0) / 3, ((v[1] ?? 0) + (v[2] ?? 0)) / 3]));
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
    geo.computeVertexNormals();
    return geo;
  }, [w, h, d]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <mesh geometry={geometry} position={pos} castShadow receiveShadow>
    <meshStandardMaterial color={color} map={map ?? null} bumpMap={map ?? null} bumpScale={map ? .3 : 0}
      roughnessMap={roughnessOf(map) ?? null} roughness={.98} envMapIntensity={.35} side={DoubleSide} />
  </mesh>;
}

/** Trilha/estrada de terra que acompanha o terreno. */
export function DirtPath({ from, to, width, tex }: { from: [number, number]; to: [number, number]; width: number; tex: TextureSet }) {
  const geometry = useMemo(() => {
    const segments = 26;
    const dx = to[0] - from[0]; const dz = to[1] - from[1];
    const len = Math.hypot(dx, dz) || 1;
    const px = -dz / len * width / 2; const pz = dx / len * width / 2;
    const positions: number[] = []; const uvs: number[] = []; const indices: number[] = [];
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const x = from[0] + dx * t; const z = from[1] + dz * t;
      positions.push(x - px, terrainHeight(x - px, z - pz) + .05, z - pz, x + px, terrainHeight(x + px, z + pz) + .05, z + pz);
      uvs.push(0, t * len / 6, 1, t * len / 6);
      if (i < segments) { const a = i * 2; indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices); geo.computeVertexNormals();
    return geo;
  }, [from, to, width]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <mesh geometry={geometry} receiveShadow>
    <meshStandardMaterial map={tex.dirt} bumpMap={tex.dirt} bumpScale={.3}
      roughnessMap={roughnessOf(tex.dirt) ?? null} roughness={1} envMapIntensity={.3} />
  </mesh>;
}

type Instance = { pos: [number, number, number]; rot?: [number, number, number]; scale: [number, number, number] };
export function Instances({ items, shadow = false, children }: { items: Instance[]; shadow?: boolean; children: ReactNode }) {
  const ref = useRef<InstancedMesh>(null);
  useEffect(() => {
    const mesh = ref.current; if (!mesh) return;
    const dummy = new Object3D();
    items.forEach((item, i) => {
      dummy.position.set(...item.pos);
      dummy.rotation.set(...(item.rot ?? [0, 0, 0]));
      dummy.scale.set(...item.scale);
      dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.count = items.length; mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere();
  }, [items]);
  return <instancedMesh ref={ref} args={[undefined, undefined, Math.max(1, items.length)]} castShadow={shadow} receiveShadow>
    {children}
  </instancedMesh>;
}

/** Postes de luz: cabeças acesas (instanciadas) + 3 luzes reais perto do
 *  jogador, que piscam quando um fantasma/espírito está por perto. */
export function StreetLamps({ palette: p }: { palette: Palette }) {
  const lights = useRef<(PointLight | null)[]>([]);
  useFrame(({ clock }) => {
    const s = useGame.getState().sim;
    const daylight = Math.max(0, Math.sin((s.hour - 6) / 12 * Math.PI));
    const nearest = [...LAMPS].sort((a, b) =>
      Math.hypot(a.x - s.player.x, a.z - s.player.z) - Math.hypot(b.x - s.player.x, b.z - s.player.z)).slice(0, 3);
    nearest.forEach((lamp, i) => {
      const light = lights.current[i]; if (!light) return;
      light.position.set(lamp.x + lamp.side * 1.5, terrainHeight(lamp.x, lamp.z) + 5.7, lamp.z);
      const haunted = s.monsters.some(m => m.health > 0 && (m.kind === 'fantasma' || m.kind === 'espirito') &&
        Math.hypot(m.x - lamp.x, m.z - lamp.z) < 30);
      const flicker = haunted ? (Math.sin(clock.elapsedTime * 31 + i * 7) > .1 ? 1 : .12) : 1;
      light.intensity = (1 - daylight) * 85 * flicker;
    });
  });
  return <>
    <Instances items={LAMPS.map(l => ({ pos: [l.x, terrainHeight(l.x, l.z) + 2.9, l.z], scale: [1, 1, 1] }))} shadow>
      <cylinderGeometry args={[.09, .13, 5.8, 8]} /><meshStandardMaterial color={p.metal} roughness={.6} metalness={.5} />
    </Instances>
    <Instances items={LAMPS.map(l => ({ pos: [l.x + l.side * .75, terrainHeight(l.x, l.z) + 5.85, l.z], scale: [1, 1, 1] }))}>
      <boxGeometry args={[1.6, .09, .12]} /><meshStandardMaterial color={p.metal} roughness={.6} metalness={.5} />
    </Instances>
    <Instances items={LAMPS.map(l => ({ pos: [l.x + l.side * 1.5, terrainHeight(l.x, l.z) + 5.78, l.z], scale: [1, 1, 1] }))}>
      <boxGeometry args={[.55, .13, .3]} /><meshStandardMaterial color={p.amber} emissive={p.amber} emissiveIntensity={3.6} roughness={.3} />
    </Instances>
    <Instances items={LAMPS.map(l => ({ pos: [l.x + l.side * 1.5, terrainHeight(l.x, l.z) + 5.7, l.z], scale: [1.6, 1.05, 1.6] }))}>
      <sphereGeometry args={[1, 10, 8]} />
      <meshBasicMaterial color={p.amber} transparent opacity={.1} blending={AdditiveBlending} depthWrite={false} />
    </Instances>
    {/* poça de luz no asfalto sob cada poste (1 draw call p/ todos) */}
    <Instances items={LAMPS.map(l => ({
      pos: [l.x + l.side * 1.5, terrainHeight(l.x, l.z) + .06, l.z],
      rot: [-Math.PI / 2, 0, 0] as [number, number, number], scale: [5.2, 5.2, 1] as [number, number, number],
    }))}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial color={p.amber} map={glowTexture()} transparent opacity={.16} blending={AdditiveBlending} depthWrite={false} />
    </Instances>
    {[0, 1, 2].map(i => <pointLight key={i} ref={l => { lights.current[i] = l; }} color={p.amber} intensity={0} distance={30} decay={1.8} />)}
  </>;
}

export function UtilityPoles({ palette: p }: { palette: Palette }) {
  return <>
    <Instances items={UTILITY_POLES.map(pole => ({ pos: [pole.x, terrainHeight(pole.x, pole.z) + 5, pole.z], scale: [1, 1, 1] }))} shadow>
      <cylinderGeometry args={[.13, .17, 10, 7]} /><meshStandardMaterial color={p.wood} roughness={1} />
    </Instances>
    <Instances items={UTILITY_POLES.map(pole => ({ pos: [pole.x, terrainHeight(pole.x, pole.z) + 9.2, pole.z], scale: [1, 1, 1] }))}>
      <boxGeometry args={[2.4, .14, .14]} /><meshStandardMaterial color={p.wood} roughness={1} />
    </Instances>
    {[-1, 0, 1].map(off => <mesh key={off} position={[-12 + off, 9.35, 0]}>
      <boxGeometry args={[.03, .03, 800]} /><meshStandardMaterial color={p.metal} roughness={.7} />
    </mesh>)}
  </>;
}

export function RoadSigns({ palette: p }: { palette: Palette }) {
  return <>{SIGNS.map(sign => <group key={sign.text + sign.z} position={[sign.x, terrainHeight(sign.x, sign.z), sign.z]}>
    <mesh position={[0, 1.5, 0]} castShadow><cylinderGeometry args={[.06, .08, 3, 7]} /><meshStandardMaterial color={p.metal} metalness={.6} roughness={.5} /></mesh>
    <Box pos={[0, 3.1, -.06]} size={[2.7, 1.35, .08]} color={p.wood} rotation={sign.x > 0 ? -.45 : .45} />
    <Label text={sign.text} sub={sign.sub} palette={p} position={[0, 3.1, 0]} width={2.6} height={1.3}
      rotationY={sign.x > 0 ? -.45 : .45} />
  </group>)}</>;
}

export function Fences({ palette: p }: { palette: Palette }) {
  const { posts, rails } = useMemo(() => {
    const posts: Instance[] = []; const rails: Instance[] = [];
    for (const fence of FENCES) {
      const len = Math.hypot(fence.x2 - fence.x1, fence.z2 - fence.z1);
      const steps = Math.max(1, Math.round(len / 2.4));
      const yaw = Math.atan2(fence.x2 - fence.x1, fence.z2 - fence.z1);
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const x = fence.x1 + (fence.x2 - fence.x1) * t;
        const z = fence.z1 + (fence.z2 - fence.z1) * t;
        const tilt = fence.broken && i % 3 === 1 ? .22 : (seeded(x + z) - .5) * .06;
        posts.push({ pos: [x, terrainHeight(x, z) + .62, z], rot: [tilt, yaw, tilt * .6], scale: [1, 1, 1] });
        if (i < steps) {
          const mx = fence.x1 + (fence.x2 - fence.x1) * (t + .5 / steps);
          const mz = fence.z1 + (fence.z2 - fence.z1) * (t + .5 / steps);
          for (const h of [.95, .55]) {
            const sag = fence.broken && i % 3 === 1 ? -.22 : 0;
            rails.push({
              pos: [mx, terrainHeight(mx, mz) + h + sag, mz],
              rot: [0, yaw, sag * .5], scale: [1, 1, len / steps],
            });
          }
        }
      }
    }
    return { posts, rails };
  }, []);
  return <>
    <Instances items={posts} shadow>
      <boxGeometry args={[.14, 1.3, .14]} /><meshStandardMaterial color={p.wood} roughness={1} />
    </Instances>
    <Instances items={rails}>
      <boxGeometry args={[.05, .11, 1]} /><meshStandardMaterial color={p.dust} roughness={1} />
    </Instances>
  </>;
}

export function AbandonedCars({ palette: p }: { palette: Palette }) {
  const tints = [p.rust, p.blood, p.cloth, p.leaves, p.dust, p.metal];
  return <>{ABANDONED_CARS.map(car => <group key={car.x + '-' + car.z}
    position={[car.x, terrainHeight(car.x, car.z) + .12, car.z]} rotation={[0, car.yaw, .035]}>
    <Ball pos={[0, .62, 0]} scale={[1.02, .42, 2.35]} color={tints[car.tint] ?? p.rust} rough={.72} metal={.35} shadow />
    <Ball pos={[0, 1.08, -.25]} scale={[.88, .42, 1.15]} color={tints[car.tint] ?? p.rust} rough={.7} metal={.3} shadow />
    <Ball pos={[0, 1.12, -.25]} scale={[.8, .34, 1.02]} color={p.glass} rough={.25} metal={.4} />
    <Ball pos={[.5, .78, 1.5]} scale={[.55, .2, .7]} color={p.rust} rough={1} opacity={.75} />
    <Ball pos={[-.6, .5, -1.6]} scale={[.45, .28, .6]} color={p.rust} rough={1} opacity={.7} />
    {car.hoodOpen && <mesh position={[0, .95, 1.85]} rotation={[-.85, 0, 0]} castShadow>
      <boxGeometry args={[1.5, .07, 1.15]} /><meshStandardMaterial color={tints[car.tint] ?? p.rust} roughness={.8} metalness={.3} />
    </mesh>}
    {([[-.92, 1.45], [.92, 1.45], [-.92, -1.45], [.92, -1.45]] as [number, number][]).map(([x, z], i) =>
      <mesh key={i} position={[x, .36, z]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[.37, .37, .26, 12]} /><meshStandardMaterial color={p.metal} roughness={.95} />
      </mesh>)}
    {[-.62, .62].map(x => <mesh key={x} position={[x, .72, 2.32]} rotation={[Math.PI / 2, 0, 0]}>
      <cylinderGeometry args={[.13, .13, .05, 10]} /><meshStandardMaterial color={p.paper} roughness={.4} />
    </mesh>)}
  </group>)}</>;
}

export function DeadTrees({ palette: p }: { palette: Palette }) {
  return <>{DEAD_TREES.map(tree => <group key={tree.x + '-' + tree.z}
    position={[tree.x, terrainHeight(tree.x, tree.z), tree.z]} scale={tree.scale}>
    <mesh position={[0, 1.9, 0]} rotation={[.06, 0, .1]} castShadow>
      <cylinderGeometry args={[.16, .42, 3.9, 8]} /><meshStandardMaterial color={p.hair} roughness={1} flatShading />
    </mesh>
    {[0, 1, 2, 3, 4].map(i => {
      const a = i / 5 * Math.PI * 2 + tree.x;
      return <group key={i} position={[0, 3.1 + (i % 3) * .45, 0]} rotation={[Math.cos(a) * .85, 0, Math.sin(a) * .85]}>
        <mesh position={[0, 1.05, 0]} castShadow>
          <cylinderGeometry args={[.035, .11, 2.2, 6]} /><meshStandardMaterial color={p.hair} roughness={1} flatShading />
        </mesh>
        <mesh position={[.32, 1.9, 0]} rotation={[0, 0, -.7]}>
          <cylinderGeometry args={[.015, .045, 1.1, 5]} /><meshStandardMaterial color={p.hair} roughness={1} flatShading />
        </mesh>
      </group>;
    })}
    {[0, 1, 2].map(i => <mesh key={i} position={[Math.sin(i * 2.2) * .4, .12, Math.cos(i * 2.2) * .4]}
      rotation={[Math.cos(i * 2.2) * 1.1, 0, Math.sin(i * 2.2) * 1.1]}>
      <cylinderGeometry args={[.05, .13, .9, 6]} /><meshStandardMaterial color={p.hair} roughness={1} />
    </mesh>)}
  </group>)}</>;
}

export function GroundDetail({ palette: p }: { palette: Palette }) {
  const grass = useMemo<Instance[]>(() => Array.from({ length: 620 }, (_, i) => {
    const side = seeded(i + 21) > .5 ? 1 : -1;
    const x = side * (6.5 + seeded(i + 33) * 46);
    const z = (seeded(i + 47) - .5) * 720;
    const s = .5 + seeded(i + 59) * .9;
    return { pos: [x, terrainHeight(x, z) + .32 * s, z] as [number, number, number], rot: [(seeded(i) - .5) * .5, seeded(i + 3) * 3, (seeded(i + 6) - .5) * .5] as [number, number, number], scale: [s, s, s] as [number, number, number] };
  }).filter(g => !interiorAt(g.pos[0], g.pos[2])), []);
  const bushes = useMemo<Instance[]>(() => Array.from({ length: 130 }, (_, i) => {
    const x = (seeded(i + 211) - .5) * 560;
    const z = (seeded(i + 223) - .5) * 680;
    const s = .6 + seeded(i + 227) * 1.3;
    return { pos: [x, terrainHeight(x, z) + .4 * s, z] as [number, number, number], rot: [0, seeded(i) * 3, 0] as [number, number, number], scale: [s, s * .62, s] as [number, number, number] };
  }).filter(b => Math.abs(b.pos[0]) > 9 && Math.abs((b.pos[2] ?? 0) - 270) > 9 && !interiorAt(b.pos[0], b.pos[2] ?? 0)), []);
  return <>
    <Instances items={ROCKS.map(r => ({
      pos: [r.x, terrainHeight(r.x, r.z) + r.r * .35, r.z],
      rot: [seeded(r.x) * .6, r.rot, seeded(r.z) * .6], scale: [r.r, r.r * .72, r.r * .9],
    }))} shadow>
      <dodecahedronGeometry args={[1, 0]} /><meshStandardMaterial color={p.stone} roughness={1} flatShading />
    </Instances>
    <Instances items={grass}>
      <coneGeometry args={[.34, .75, 6]} /><meshStandardMaterial color={p.leaves} roughness={1} flatShading />
    </Instances>
    <Instances items={bushes} shadow>
      <icosahedronGeometry args={[1, 1]} /><meshStandardMaterial color={p.pine} roughness={1} flatShading />
    </Instances>
  </>;
}

/** Névoa baixa deslizando nos pontos baixos da estrada. */
export function Mist({ palette: p }: { palette: Palette }) {
  const group = useRef<Group>(null);
  const spots = useMemo(() => Array.from({ length: 16 }, (_, i) => ({
    x: (seeded(i + 311) - .5) * 90, z: -320 + i * 42 + seeded(i + 313) * 20,
    scale: 16 + seeded(i + 317) * 22, speed: .14 + seeded(i + 319) * .2,
  })), []);
  useFrame(({ clock }) => {
    const g = group.current; if (!g) return;
    g.children.forEach((child, i) => {
      const spot = spots[i]; if (!spot) return;
      child.position.x = spot.x + Math.sin(clock.elapsedTime * spot.speed + i * 2.1) * 6;
      child.rotation.z = clock.elapsedTime * .012 * (i % 2 ? 1 : -1);
    });
  });
  return <group ref={group}>{spots.map((spot, i) =>
    <mesh key={i} position={[spot.x, terrainHeight(spot.x, spot.z) + 1.1, spot.z]} rotation={[-Math.PI / 2, 0, 0]}>
      <circleGeometry args={[spot.scale, 20]} />
      {/* gradiente radial = borda macia, sem o círculo duro de antes */}
      <meshBasicMaterial color={p.ghost} map={glowTexture()} transparent opacity={.17} depthWrite={false} />
    </mesh>)}</group>;
}

/** Luz quente fixa de um lugar (diner, motel, posto…).
 *
 *  Antes cada lugar tinha seu pointLight próprio: 7 luzes pontuais extras
 *  compiladas em TODOS os shaders da cena, mesmo a 300m de distância — o
 *  custo por fragmento no celular era pago sempre. Agora os lugares só se
 *  registram aqui e um pool de 3 luzes reais (PlaceLightPool) assume as 3
 *  mais perto do jogador, com fade por distância. Número de luzes no
 *  shader fica constante (sem recompilação) e bem menor. */
type PlaceLightSpec = {
  anchor: Object3D; color: Color; intensity: number; distance: number; decay: number;
};
const placeLights = new Set<PlaceLightSpec>();

export function PlaceLight({ position, color, intensity, distance = 28, decay = 2 }:
  { position: [number, number, number]; color: Color; intensity: number; distance?: number; decay?: number }) {
  const anchor = useRef<Object3D>(null);
  useEffect(() => {
    if (!anchor.current) return;
    const spec: PlaceLightSpec = { anchor: anchor.current, color, intensity, distance, decay };
    placeLights.add(spec);
    return () => { placeLights.delete(spec); };
  }, [color, intensity, distance, decay]);
  return <object3D ref={anchor} position={position} />;
}

const POOL_SIZE = 3;
export function PlaceLightPool() {
  const lights = useRef<(PointLight | null)[]>([]);
  const worldPos = useMemo(() => new Vector3(), []);
  useFrame(() => {
    const s = useGame.getState().sim;
    const daylight = Math.max(0, Math.sin((s.hour - 6) / 12 * Math.PI));
    const ranked = [...placeLights].map(spec => {
      spec.anchor.getWorldPosition(worldPos);
      return { spec, x: worldPos.x, y: worldPos.y, z: worldPos.z,
        dist: Math.hypot(worldPos.x - s.player.x, worldPos.z - s.player.z) };
    }).sort((a, b) => a.dist - b.dist);
    for (let i = 0; i < POOL_SIZE; i++) {
      const light = lights.current[i]; if (!light) continue;
      const entry = ranked[i];
      if (!entry) { light.intensity = 0; continue; }
      const { spec } = entry;
      light.position.set(entry.x, entry.y, entry.z);
      light.color.copy(spec.color);
      light.distance = spec.distance;
      light.decay = spec.decay;
      // fade suave: apaga antes de sair do pool, sem "pop" na troca
      const fade = Math.min(1, Math.max(0, (spec.distance * 2.4 - entry.dist) / (spec.distance * 1.1)));
      light.intensity = spec.intensity * fade * (1 - daylight * .75);
    }
  });
  return <>{Array.from({ length: POOL_SIZE }, (_, i) =>
    <pointLight key={i} ref={l => { lights.current[i] = l; }} intensity={0} distance={28} decay={2} />)}</>;
}
