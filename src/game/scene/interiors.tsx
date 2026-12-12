// Interiores exploráveis — desenho.
//
// A física e a planta vivem em sim/world.ts (INTERIORS): aqui só se desenha.
// `Shell` levanta as paredes com o vão da porta (verga, batente e folha
// aberta), piso e teto; `Furniture` desenha TODOS os móveis de todos os
// interiores com InstancedMesh agrupado por forma/cor (poucas draw calls,
// custo de celular); `InteriorLight` é uma única luz que segue o jogador
// quando ele entra num lugar, com o clima de cada interior.
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import type { CanvasTexture, Color, PointLight } from 'three';
import { terrainHeight } from '../sim/content';
import {
  FURN_SIZE, INTERIORS, WALL_T, interiorAt, interiorToWorld, wallSegments,
  type DoorSpec, type FurnKind, type InteriorSpec,
} from '../sim/world';
import { useGame } from '../store';
import type { Palette } from './palette';
import { Box, Instances } from './props';
import { Ball } from './rig';

export function WindowUnit({ pos, lit, palette: p, rotationY = 0, boarded = false, scale = 1 }:
  { pos: [number, number, number]; lit: boolean; palette: Palette; rotationY?: number; boarded?: boolean; scale?: number }) {
  return <group position={pos} rotation={[0, rotationY, 0]} scale={scale}>
    <Box pos={[0, 0, 0]} size={[1.06, 1.36, .1]} color={p.paper} shadow={false} />
    {/* acesa: emissivo forte o bastante p/ o glow do FilmPass pegar;
        apagada: vidro liso que devolve o luar/poste */}
    <Box pos={[0, 0, .04]} size={[.88, 1.18, .08]} color={lit ? p.amber : p.glass} emissive={lit}
      glow={1.5} rough={lit ? .35 : .14} metal={lit ? 0 : .25} env={lit ? .3 : 1.1} shadow={false} />
    <Box pos={[0, 0, .09]} size={[.06, 1.18, .04]} color={p.paper} shadow={false} />
    <Box pos={[0, 0, .09]} size={[.88, .06, .04]} color={p.paper} shadow={false} />
    {boarded && <>
      <Box pos={[0, .25, .14]} size={[1.25, .22, .05]} color={p.wood} rotation={.18} shadow={false} />
      <Box pos={[0, -.3, .14]} size={[1.25, .22, .05]} color={p.wood} rotation={-.12} shadow={false} />
    </>}
  </group>;
}

// Quadro de cada parede: u = ao longo da parede, n = para fora, c = distância
// do centro até a face externa.
const SIDE_FRAME: Record<DoorSpec['side'], { u: [number, number]; n: [number, number] }> = {
  front: { u: [1, 0], n: [0, 1] }, back: { u: [1, 0], n: [0, -1] },
  left: { u: [0, 1], n: [-1, 0] }, right: { u: [0, 1], n: [1, 0] },
};

function DoorLeaf({ spec, door, palette: p, color, flatOutside }:
  { spec: InteriorSpec; door: DoorSpec; palette: Palette; color: Color; flatOutside?: boolean }) {
  const { u, n } = SIDE_FRAME[door.side];
  const c = door.side === 'front' || door.side === 'back' ? spec.hd : spec.hw;
  const doorH = door.height ?? 2.6;
  const rotY = door.side === 'front' || door.side === 'back' ? 0 : Math.PI / 2;
  const at = (offset: number, dist: number): [number, number] =>
    [u[0] * offset + n[0] * dist, u[1] * offset + n[1] * dist];
  const leaves = door.double
    ? [{ hinge: door.offset - door.width / 2, dirSign: 1 }, { hinge: door.offset + door.width / 2, dirSign: -1 }]
    : [{ hinge: door.offset - door.width / 2, dirSign: 1 }];
  const leafW = door.double ? door.width / 2 - .06 : door.width - .12;
  return <>
    {/* batente + soleira */}
    {[-1, 1].map(side => {
      const [x, z] = at(door.offset + side * (door.width / 2 + .07), c - WALL_T / 2);
      return <Box key={side} pos={[x, doorH / 2, z]} size={[.15, doorH + .1, WALL_T + .1]}
        color={p.paper} rotation={rotY} shadow={false} />;
    })}
    {(() => {
      const [x, z] = at(door.offset, c - WALL_T / 2);
      return <Box pos={[x, doorH + .08, z]} size={[door.width + .3, .17, WALL_T + .1]}
        color={p.paper} rotation={rotY} shadow={false} />;
    })()}
    {(() => {
      const [x, z] = at(door.offset, c + .32);
      return <Box pos={[x, .07, z]} size={[door.width + .35, .14, .72]}
        color={p.stone} rotation={rotY} shadow={false} />;
    })()}
    {/* folha(s) aberta(s): encostada por fora (celeiro) ou escancarada p/ dentro */}
    {leaves.map(({ hinge, dirSign }, i) => {
      if (flatOutside) {
        const [x, z] = at(hinge + dirSign * (leafW / 2 + .12), c + .09);
        return <group key={i}>
          <Box pos={[x, doorH / 2, z]} size={[leafW, doorH, .1]} color={color} rotation={rotY} />
          <Box pos={[x, doorH / 2, z]} size={[leafW * .92, .22, .14]} color={p.paper} rotation={rotY} shadow={false} />
        </group>;
      }
      const angle = 1.18;
      const dir: [number, number] = [
        u[0] * Math.cos(angle) * dirSign - n[0] * Math.sin(angle),
        u[1] * Math.cos(angle) * dirSign - n[1] * Math.sin(angle),
      ];
      const [hx, hz] = at(hinge, c - WALL_T / 2);
      const cx = hx + dir[0] * leafW / 2; const cz = hz + dir[1] * leafW / 2;
      const leafRot = Math.atan2(-dir[1], dir[0]);
      const knobX = hx + dir[0] * (leafW - .14); const knobZ = hz + dir[1] * (leafW - .14);
      return <group key={i}>
        <Box pos={[cx, doorH / 2, cz]} size={[leafW, doorH - .05, .07]} color={color} rotation={leafRot} />
        <Box pos={[cx, doorH * .72, cz]} size={[leafW * .72, doorH * .34, .1]} color={p.glass} rotation={leafRot} shadow={false} />
        <mesh position={[knobX, 1.05, knobZ]}>
          <sphereGeometry args={[.055, 8, 6]} />
          <meshStandardMaterial color={p.amber} metalness={.8} roughness={.3} />
        </mesh>
      </group>;
    })}
  </>;
}

/** Casca oca do prédio no quadro local: paredes com vão, piso, teto. */
export function Shell({ spec, palette: p, height, wall, wallMap, ceilY, ceil, floor, floorMap, door, flatDoors = false }:
  {
    spec: InteriorSpec; palette: Palette; height: number;
    wall: Color; wallMap?: CanvasTexture; ceilY?: number; ceil?: Color;
    floor: Color; floorMap?: CanvasTexture; door: Color; flatDoors?: boolean;
  }) {
  return <>
    <Box pos={[0, .09, 0]} size={[spec.hw * 2, .18, spec.hd * 2]} color={floor} {...(floorMap ? { map: floorMap } : {})} shadow={false} />
    {wallSegments(spec).map((seg, i) =>
      <Box key={i} pos={[seg.x, height / 2, seg.z]} size={[seg.hw * 2, height, seg.hd * 2]} color={wall} {...(wallMap ? { map: wallMap } : {})} />)}
    {/* vergas sobre os vãos */}
    {spec.doors.map((d, i) => {
      const doorH = d.height ?? 2.6;
      if (height <= doorH + .05) return null;
      const { u, n } = SIDE_FRAME[d.side];
      const c = (d.side === 'front' || d.side === 'back' ? spec.hd : spec.hw) - WALL_T / 2;
      const x = u[0] * d.offset + n[0] * c; const z = u[1] * d.offset + n[1] * c;
      const rotY = d.side === 'front' || d.side === 'back' ? 0 : Math.PI / 2;
      return <Box key={i} pos={[x, (height + doorH) / 2, z]} size={[d.width, height - doorH, WALL_T]}
        color={wall} {...(wallMap ? { map: wallMap } : {})} rotation={rotY} />;
    })}
    {(spec.partitions ?? []).map((part, i) => {
      const lenX = Math.abs(part.x2 - part.x1); const lenZ = Math.abs(part.z2 - part.z1);
      const h = ceilY ?? height;
      return <Box key={i} pos={[(part.x1 + part.x2) / 2, h / 2, (part.z1 + part.z2) / 2]}
        size={[lenX || .24, h, lenZ || .24]} color={wall} {...(wallMap ? { map: wallMap } : {})} />;
    })}
    {ceilY !== undefined && <Box pos={[0, ceilY + .09, 0]} size={[spec.hw * 2 - .4, .18, spec.hd * 2 - .4]}
      color={ceil ?? p.paper} shadow={false} />}
    {spec.doors.map((d, i) =>
      <DoorLeaf key={i} spec={spec} door={d} palette={p} color={door} flatOutside={flatDoors} />)}
  </>;
}

// ------------------------------------------------------------ móveis
type Role = keyof Palette;
type Part = {
  shape: 'box' | 'cyl' | 'sphere';
  dx: number; dy: number; dz: number; sx: number; sy: number; sz: number;
  color: Role; emissive?: boolean; rz?: number;
};
const b = (dx: number, dy: number, dz: number, sx: number, sy: number, sz: number, color: Role, extra?: Partial<Part>): Part =>
  ({ shape: 'box', dx, dy, dz, sx, sy, sz, color, ...extra });
const cyl = (dx: number, dy: number, dz: number, sx: number, sy: number, sz: number, color: Role, extra?: Partial<Part>): Part =>
  ({ shape: 'cyl', dx, dy, dz, sx, sy, sz, color, ...extra });
const sph = (dx: number, dy: number, dz: number, sx: number, sy: number, sz: number, color: Role, extra?: Partial<Part>): Part =>
  ({ shape: 'sphere', dx, dy, dz, sx, sy, sz, color, ...extra });

/** Peças de cada móvel no seu quadro (frente = +z, dy a partir do piso). */
function partsFor(kind: FurnKind, w: number, d: number): Part[] {
  switch (kind) {
    case 'mesa': return [
      b(0, .74, 0, w, .08, d, 'wood'),
      ...[-1, 1].flatMap(sx => [-1, 1].map(sz => b(sx * (w / 2 - .09), .36, sz * (d / 2 - .09), .09, .72, .09, 'wood'))),
      b(0, .8, 0, w * .5, .03, d * .55, 'cloth'),
    ];
    case 'mesa-redonda': return [
      cyl(0, .74, 0, w, .08, d, 'wood'), cyl(0, .37, 0, .16, .74, .16, 'metal'),
      cyl(0, .04, 0, .62, .07, .62, 'metal'), sph(0, .84, 0, .16, .2, .16, 'amber', { emissive: true }),
    ];
    case 'cadeira': return [
      b(0, .46, 0, .52, .07, .5, 'wood'), b(0, .82, -.24, .52, .72, .06, 'wood'),
      ...[-1, 1].flatMap(sx => [-1, 1].map(sz => b(sx * .21, .22, sz * .2, .06, .44, .06, 'wood'))),
    ];
    case 'banqueta': return [
      cyl(0, .78, 0, .52, .1, .52, 'blood'), cyl(0, .39, 0, .09, .78, .09, 'chrome'),
      cyl(0, .05, 0, .46, .06, .46, 'chrome'),
    ];
    case 'banco': return [
      b(0, .47, 0, w, .09, d, 'wood'), b(0, .92, -d / 2 + .05, w, .85, .09, 'wood'),
      b(-w / 2 + .07, .3, 0, .12, .6, d, 'wood'), b(w / 2 - .07, .3, 0, .12, .6, d, 'wood'),
      b(0, .55, .05, w * .92, .05, d * .6, 'blood'),
    ];
    case 'balcao': return [
      b(0, .55, 0, w, 1.1, d, 'cloth'), b(0, 1.14, 0, w + .18, .09, d + .18, 'paper'),
      b(0, .62, d / 2 + .02, w * .96, .8, .05, 'blood'),
      b(-w / 4, 1.3, 0, .5, .24, .4, 'chrome'), sph(w / 4, 1.32, 0, .3, .28, .3, 'glass'),
    ];
    case 'cama': return [
      b(0, .32, 0, w, .42, d, 'wood'), b(0, .6, .06, w - .12, .22, d - .14, 'paper'),
      b(0, .68, d * .18, w - .1, .12, d * .58, 'cloth'),
      b(0, .76, -d / 2 + .32, w * .62, .16, .48, 'paper'),
      b(0, .85, -d / 2 + .06, w, 1.15, .12, 'wood'),
    ];
    case 'sofa': return [
      b(0, .42, 0, w, .55, d, 'leaves'), b(0, .85, -d / 2 + .14, w, .85, .28, 'leaves'),
      b(-w / 2 + .16, .68, 0, .32, .75, d, 'leaves'), b(w / 2 - .16, .68, 0, .32, .75, d, 'leaves'),
      b(-w / 4, .72, .08, w * .4, .16, d * .62, 'dust'), b(w / 4, .72, .08, w * .4, .16, d * .62, 'dust'),
    ];
    case 'estante': return [
      b(-w / 2 + .05, 1.05, 0, .1, 2.1, d, 'wood'), b(w / 2 - .05, 1.05, 0, .1, 2.1, d, 'wood'),
      b(0, 2.12, 0, w, .08, d, 'wood'), b(0, .06, 0, w, .12, d, 'wood'),
      ...[.62, 1.18, 1.7].map(y => b(0, y, 0, w - .12, .06, d - .06, 'wood')),
      ...[-.36, -.18, .02, .2, .37].flatMap((fx, i) => [
        b(fx * w, .9, .02, .13, .5, d * .66, (['blood', 'cloth', 'leaves', 'dust', 'rust'] as Role[])[i % 5] ?? 'cloth'),
        b(fx * w + .07, 1.45, .02, .11, .46, d * .66, (['cloth', 'rust', 'blood', 'leaves', 'dust'] as Role[])[i % 5] ?? 'cloth'),
      ]),
    ];
    case 'prateleira': return [
      b(-w / 2 + .06, .95, 0, .12, 1.9, d, 'metal'), b(w / 2 - .06, .95, 0, .12, 1.9, d, 'metal'),
      ...[.28, .85, 1.42, 1.92].map(y => b(0, y, 0, w, .07, d, 'metal')),
      ...[-.4, -.24, -.08, .08, .24, .4].flatMap((fx, i) => [
        cyl(fx * w, .52, .08, .17, .42, .17, (['amber', 'blood', 'leaves', 'dust'] as Role[])[i % 4] ?? 'dust'),
        b(fx * w + .1, 1.08, -.05, .24, .4, .3, (['cloth', 'rust', 'paper', 'leaves'] as Role[])[i % 4] ?? 'paper'),
        cyl(fx * w - .06, 1.64, .05, .15, .36, .15, (['blood', 'amber', 'dust', 'cloth'] as Role[])[i % 4] ?? 'dust'),
      ]),
    ];
    case 'armario': return [
      b(0, 1.05, 0, w, 2.1, d, 'wood'),
      b(-w / 4, 1.05, d / 2 + .02, w / 2 - .08, 1.9, .05, 'dust'),
      b(w / 4, 1.05, d / 2 + .02, w / 2 - .08, 1.9, .05, 'dust'),
      sph(-.09, 1.05, d / 2 + .08, .09, .09, .09, 'amber'), sph(.09, 1.05, d / 2 + .08, .09, .09, .09, 'amber'),
    ];
    case 'escrivaninha': return [
      b(0, .76, 0, w, .08, d, 'wood'),
      b(-w / 2 + .3, .38, 0, .55, .72, d - .1, 'cloth'), b(w / 2 - .3, .38, 0, .55, .72, d - .1, 'cloth'),
      b(0, .83, -.12, .55, .05, .4, 'paper'), sph(w / 2 - .3, 1.02, -.2, .2, .24, .2, 'amber', { emissive: true }),
      cyl(w / 2 - .3, .9, -.2, .05, .22, .05, 'metal'),
    ];
    case 'fogao': return [
      b(0, .46, 0, w, .92, d, 'paper'), b(0, .95, 0, w, .06, d, 'metal'),
      ...[-1, 1].flatMap(sx => [-1, 1].map(sz => cyl(sx * w * .24, .99, sz * d * .22, .3, .03, .3, 'hair'))),
      b(0, .42, d / 2 + .02, w * .74, .52, .05, 'glass'),
    ];
    case 'geladeira': return [
      b(0, .92, 0, w, 1.84, d, 'paper'), b(0, 1.32, d / 2 + .02, w - .1, .04, .04, 'chrome'),
      b(w / 2 - .12, 1.05, d / 2 + .06, .06, .55, .06, 'chrome'),
    ];
    case 'tv': return [
      b(0, .3, 0, w, .6, d, 'wood'), b(0, 1.02, -.04, w * .88, .78, .34, 'metal'),
      b(0, 1.02, .15, w * .74, .62, .04, 'ghost', { emissive: true }),
      cyl(-.3, 1.62, -.1, .03, .65, .03, 'chrome', { rz: .5 }), cyl(.3, 1.62, -.1, .03, .65, .03, 'chrome', { rz: -.5 }),
    ];
    case 'jukebox': return [
      b(0, .72, 0, w, 1.44, d, 'blood'), sph(0, 1.44, 0, w, .62, d, 'blood'),
      b(0, 1.06, d / 2 + .02, w * .68, .72, .05, 'amber', { emissive: true }),
      b(0, .42, d / 2 + .02, w * .8, .5, .05, 'chrome'),
    ];
    case 'piano': return [
      b(0, .78, -.08, w, 1.56, d - .18, 'hair'), b(0, .72, d / 2 - .12, w * .9, .1, .34, 'hair'),
      b(0, .78, d / 2 - .1, w * .82, .04, .26, 'paper'),
      ...[-.3, -.15, 0, .15, .3].map(fx => b(fx * w, .8, d / 2 - .16, .07, .05, .16, 'hair')),
      sph(-w * .32, 1.68, -.08, .14, .22, .14, 'amber', { emissive: true }),
    ];
    case 'altar': return [
      b(0, .52, 0, w, 1.04, d, 'stone'), b(0, 1.08, 0, w + .16, .09, d + .16, 'paper'),
      b(0, 1.62, -.18, .12, 1.05, .12, 'wood'), b(0, 1.82, -.18, .62, .12, .12, 'wood'),
      sph(-w * .34, 1.28, .18, .15, .3, .15, 'amber', { emissive: true }),
      sph(w * .34, 1.28, .18, .15, .3, .15, 'amber', { emissive: true }),
    ];
    case 'banheira': return [
      b(0, .34, 0, w, .68, d, 'paper'), b(0, .62, 0, w - .22, .1, d - .22, 'water'),
      cyl(-w / 2 + .16, .82, 0, .07, .34, .07, 'chrome'),
    ];
    case 'caixa': return [
      b(0, .45, 0, w, .9, d, 'wood'), b(0, .92, 0, w + .06, .07, d + .06, 'dust'),
      b(0, .45, d / 2 + .02, w * .9, .16, .04, 'dust'), b(0, .45, -d / 2 - .02, w * .9, .16, .04, 'dust'),
    ];
    case 'barril': return [
      cyl(0, .55, 0, w, 1.1, d, 'rust'), cyl(0, .28, 0, w + .05, .08, d + .05, 'metal'),
      cyl(0, .84, 0, w + .05, .08, d + .05, 'metal'),
    ];
    case 'fardo': return [
      cyl(0, .72, 0, 1.45, w, 1.45, 'amber', { rz: Math.PI / 2 }),
      cyl(0, .72, 0, 1.5, w * .4, 1.5, 'dust', { rz: Math.PI / 2 }),
    ];
    case 'cocho': return [
      b(0, .42, 0, w, .84, d, 'wood'), b(0, .8, 0, w - .24, .1, d - .24, 'water'),
    ];
    case 'tapete': return [b(0, .025, 0, w, .05, d, 'blood'), b(0, .055, 0, w * .82, .02, d * .8, 'cloth')];
    case 'quadro': return [
      b(0, 1.85, 0, w, 1.05, .07, 'wood'), b(0, 1.85, .045, w - .18, .88, .04, 'dust'),
      sph(0, 1.98, .07, .3, .38, .05, 'hair'),
    ];
    case 'luminaria': return [
      cyl(0, 2.78, 0, .05, .5, .05, 'metal'),
      sph(0, 2.48, 0, .42, .34, .42, 'amber', { emissive: true }),
    ];
    case 'velas': return [
      cyl(-.16, .14, .05, .11, .28, .11, 'paper'), cyl(.14, .1, -.08, .1, .2, .1, 'paper'),
      sph(-.16, .36, .05, .09, .16, .09, 'amber', { emissive: true }),
      sph(.14, .27, -.08, .08, .14, .08, 'amber', { emissive: true }),
    ];
  }
}

/** Todos os móveis de todos os interiores, instanciados por forma/cor. */
export function Furniture({ palette: p }: { palette: Palette }) {
  const groups = useMemo(() => {
    const byKey = new Map<string, { shape: Part['shape']; color: Role; emissive: boolean;
      items: { pos: [number, number, number]; rot: [number, number, number]; scale: [number, number, number] }[] }>();
    for (const spec of INTERIORS) {
      const baseY = terrainHeight(spec.baseAt?.x ?? spec.x, spec.baseAt?.z ?? spec.z) + .18;
      for (const f of spec.furniture) {
        const size = FURN_SIZE[f.kind];
        const yaw = spec.yaw + (f.yaw ?? 0);
        const center = interiorToWorld(spec, f.x, f.z);
        const c = Math.cos(yaw); const s = Math.sin(yaw);
        for (const part of partsFor(f.kind, f.w ?? size.w, f.d ?? size.d)) {
          const key = `${part.shape}|${part.color}|${part.emissive ? 1 : 0}`;
          let group = byKey.get(key);
          if (!group) { group = { shape: part.shape, color: part.color, emissive: !!part.emissive, items: [] }; byKey.set(key, group); }
          group.items.push({
            pos: [center.x + part.dx * c + part.dz * s, baseY + part.dy, center.z - part.dx * s + part.dz * c],
            rot: [0, yaw, part.rz ?? 0],
            scale: [part.sx, part.sy, part.sz],
          });
        }
      }
    }
    return [...byKey.values()];
  }, []);
  return <>{groups.map((group, i) =>
    <Instances key={i} items={group.items} shadow={!group.emissive}>
      {group.shape === 'box' && <boxGeometry args={[1, 1, 1]} />}
      {group.shape === 'cyl' && <cylinderGeometry args={[.5, .5, 1, 10]} />}
      {group.shape === 'sphere' && <sphereGeometry args={[.5, 10, 8]} />}
      <meshStandardMaterial color={p[group.color]} roughness={.85} envMapIntensity={.4}
        {...(group.emissive ? { emissive: p[group.color], emissiveIntensity: 1.35 } : {})} />
    </Instances>)}</>;
}

const LIGHT_STYLE: Record<InteriorSpec['light'], { role: Role; intensity: number; flicker: number }> = {
  quente: { role: 'amber', intensity: 13, flicker: 0 },
  frio: { role: 'ghost', intensity: 9, flicker: .25 },
  vermelho: { role: 'blood', intensity: 10, flicker: .55 },
  vela: { role: 'amber', intensity: 8, flicker: .4 },
};

/** Uma luz só para todos os interiores: acende no clima do lugar onde o
 *  jogador está (custo fixo, pensado para celular). */
export function InteriorLight({ palette: p }: { palette: Palette }) {
  const light = useRef<PointLight>(null);
  useFrame(({ clock }) => {
    const lamp = light.current; if (!lamp) return;
    const s = useGame.getState().sim;
    const spec = s.driving ? null : interiorAt(s.player.x, s.player.z);
    if (!spec) { lamp.intensity = 0; return; }
    const style = LIGHT_STYLE[spec.light];
    const t = clock.elapsedTime;
    const flicker = 1 - style.flicker * Math.max(0, Math.sin(t * 13.7) * Math.sin(t * 4.3));
    lamp.color.copy(p[style.role]);
    lamp.intensity = style.intensity * flicker;
    lamp.position.set(spec.x, terrainHeight(spec.x, spec.z) + 2.7, spec.z);
  });
  return <pointLight ref={light} intensity={0} distance={23} decay={1.9} />;
}

/** Arbusto decorativo reutilizável junto às entradas. */
export function EntryBush({ pos, palette: p }: { pos: [number, number, number]; palette: Palette }) {
  return <Ball pos={pos} scale={[.8, .55, .65]} color={p.pine} rough={1} flat shadow />;
}
