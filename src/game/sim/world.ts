// Fase 3 — fonte única do mundo físico.
//
// As posições dos objetos grandes (prédios, casas, árvores, muros, lápides,
// postes, carros abandonados, pedras…) vivem AQUI, em `sim` (sem React nem
// Three, como manda o AGENTS.md). A renderização (`scene/World.tsx`) desenha
// a partir destas listas e a simulação (`sim/engine.ts`) colide com os
// colisores derivados delas — desenho e física nunca divergem.
//
// Colisores simples e baratos para celular: caixas (com rotação opcional) e
// círculos no plano XZ. Resolução por empurrão (push-out) iterativo.

export type Obstacle =
  | { kind: 'box'; x: number; z: number; hw: number; hd: number; yaw: number; label: string }
  | { kind: 'circle'; x: number; z: number; r: number; label: string };

const box = (x: number, z: number, hw: number, hd: number, label: string, yaw = 0): Obstacle =>
  ({ kind: 'box', x, z, hw, hd, yaw, label });
const circle = (x: number, z: number, r: number, label: string): Obstacle =>
  ({ kind: 'circle', x, z, r, label });

/** Aleatório determinístico (mesma fórmula que a cena já usava). */
export const seeded = (n: number) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };

// ---------------------------------------------------------------- prédios
export const DINER = { x: -20, z: -1, buildingZ: -4, hw: 8.5, hd: 4.5 };
export const MOTEL = { x: 30, z: 52, hw: 13, hd: 5, officeX: 21, officeZ: 41 };
export const HAUNTED = { x: -65, z: -195, hw: 6.5, hd: 5 };
export const BARN = { x: 64, z: 142, hw: 7.5, hd: 7 };
export const GRAVEYARD = { x: 36, z: -88 };

/** Prédios abandonados (modelo .glb) de Hollow Creek, variados. */
export const ABANDONED_BUILDINGS = [
  { x: -38, z: -92, scale: 1, yaw: Math.PI / 2 },
  { x: -41, z: -117, scale: 1.25, yaw: Math.PI / 2 + .12 },
  { x: -38, z: -143, scale: .85, yaw: Math.PI / 2 - .08 },
];

/** Casas procedurais da cidade: cada uma com tamanho/cor/telhado próprios. */
export type HouseSpec = {
  x: number; z: number; w: number; d: number; h: number; yaw: number;
  wall: 'siding' | 'brick' | 'plaster'; roof: 'gable' | 'hip' | 'flat';
  lit: boolean; porch: boolean; tint: number;
};
export const HOUSES: HouseSpec[] = [
  { x: 27, z: -92, w: 10, d: 9, h: 5.6, yaw: -Math.PI / 2, wall: 'siding', roof: 'gable', lit: true, porch: true, tint: 0 },
  { x: 31, z: -114, w: 12, d: 10, h: 7.2, yaw: -Math.PI / 2, wall: 'brick', roof: 'hip', lit: false, porch: false, tint: 1 },
  { x: 27, z: -137, w: 9, d: 8, h: 5, yaw: -Math.PI / 2, wall: 'plaster', roof: 'gable', lit: true, porch: true, tint: 2 },
  { x: -25, z: -104, w: 9, d: 8, h: 5.2, yaw: Math.PI / 2, wall: 'siding', roof: 'hip', lit: false, porch: true, tint: 3 },
  { x: -26, z: -128, w: 11, d: 9, h: 6.4, yaw: Math.PI / 2, wall: 'brick', roof: 'gable', lit: true, porch: false, tint: 4 },
  { x: 24, z: 86, w: 10, d: 9, h: 5.4, yaw: -Math.PI / 2, wall: 'plaster', roof: 'gable', lit: true, porch: true, tint: 5 },
  { x: -27, z: 118, w: 10, d: 8, h: 5, yaw: Math.PI / 2, wall: 'siding', roof: 'gable', lit: false, porch: true, tint: 6 },
  { x: -30, z: -238, w: 11, d: 9, h: 6, yaw: Math.PI / 2, wall: 'siding', roof: 'hip', lit: true, porch: true, tint: 7 },
];

// ------------------------------------------------------------- cemitério
export const GRAVESTONES = Array.from({ length: 22 }, (_, i) => ({
  x: GRAVEYARD.x + (i % 5 - 2) * 3.8,
  z: GRAVEYARD.z - Math.floor(i / 5) * 4,
  tilt: (seeded(i) - .5) * .22,
  tall: 1 + seeded(i + 40) * .5,
  cross: i % 6 === 3,
}));
export const MAUSOLEUM = { x: 45, z: -101, hw: 3, hd: 2.6 };
export const WATER_TOWER = { x: -54, z: -152 };
export const CHAPEL = { x: 36, z: -162, hw: 5, hd: 7 };

// ------------------------------------------------------------ estrada
/** Postes de luz da Rota 13 (alternando os lados). */
export const LAMPS = Array.from({ length: 17 }, (_, i) => {
  const z = -352 + i * 44;
  return { x: i % 2 ? -7.6 : 7.6, z, side: i % 2 ? 1 : -1 };
}).filter(l => Math.abs(l.z - 270) > 16);

/** Postes de energia (fiação) do lado oeste, como já existiam. */
export const UTILITY_POLES = Array.from({ length: 24 }, (_, i) => ({ x: -12, z: -370 + i * 32 }));

export const SIGNS = [
  { x: 7, z: 3, text: 'ROTA 13', sub: 'ASHWOOD COUNTY' },
  { x: 7, z: 262, text: 'MARCO 13', sub: 'NÃO FAÇA ACORDOS' },
  { x: -8, z: -70, text: 'HOLLOW CREEK', sub: 'POPULAÇÃO: —' },
  { x: 8.5, z: -64, text: 'SANTA CINZA', sub: 'CEMITÉRIO →' },
  { x: -8, z: 128, text: 'RED HOLLOW', sub: 'FAZENDA →' },
  { x: 8.5, z: 34, text: 'MOTEL', sub: 'VAGAS · TV · CAFÉ' },
];

export const ABANDONED_CARS = [
  { x: 9.5, z: -58, yaw: .5, tint: 0, hoodOpen: true },
  { x: -10, z: 96, yaw: -.35, tint: 1, hoodOpen: false },
  { x: 11, z: 198, yaw: 2.8, tint: 2, hoodOpen: false },
  { x: -9.5, z: -162, yaw: .18, tint: 3, hoodOpen: true },
  { x: 17, z: 258, yaw: 1.35, tint: 4, hoodOpen: false },
  { x: -14, z: -118, yaw: 1.62, tint: 5, hoodOpen: false },
];

export const ROCKS = Array.from({ length: 46 }, (_, i) => {
  const x = (seeded(i + 700) - .5) * 620;
  const z = (seeded(i + 900) - .5) * 700;
  return { x, z, r: .55 + seeded(i + 300) * 1.05, rot: seeded(i + 500) * Math.PI * 2 };
}).filter(r => Math.abs(r.x) > 13 && Math.abs(r.z - 270) > 11 &&
  Math.hypot(r.x - DINER.x, r.z - DINER.z) > 22 && Math.hypot(r.x - MOTEL.x, r.z - MOTEL.z) > 24);

/** Cercas: segmentos retos (x1,z1)-(x2,z2) com altura de cerca de fazenda. */
export const FENCES: { x1: number; z1: number; x2: number; z2: number; broken?: boolean }[] = [
  // pasto leste, perto do celeiro (com abertura)
  { x1: 42, z1: 118, x2: 42, z2: 138 }, { x1: 42, z1: 146, x2: 42, z2: 168 },
  { x1: 42, z1: 168, x2: 86, z2: 168 },
  // curral do celeiro
  { x1: 50, z1: 152, x2: 82, z2: 152 }, { x1: 82, z1: 152, x2: 82, z2: 128 },
  // frente da Casa dos Sussurros (portão no meio)
  { x1: -78, z1: -184, x2: -69, z2: -184, broken: true }, { x1: -61, z1: -184, x2: -52, z2: -184 },
  { x1: -78, z1: -184, x2: -78, z2: -206 }, { x1: -52, z1: -184, x2: -52, z2: -206, broken: true },
  // quintais da cidade
  { x1: 18, z1: -86, x2: 18, z2: -99 }, { x1: 18, z1: -131, x2: 18, z2: -143 },
  // beira da estrada, trecho sul
  { x1: -14, z1: 170, x2: -14, z2: 214 }, { x1: 14, z1: -196, x2: 14, z2: -236, broken: true },
];

// ---------------------------------------------------------------- árvores
const TREE_CLEARINGS: { x: number; z: number; r: number }[] = [
  { x: DINER.x, z: DINER.z, r: 30 }, { x: MOTEL.x, z: MOTEL.z, r: 30 },
  { x: GRAVEYARD.x, z: GRAVEYARD.z, r: 26 }, { x: -32, z: -116, r: 34 },
  { x: HAUNTED.x, z: HAUNTED.z, r: 28 }, { x: BARN.x, z: BARN.z, r: 30 },
  { x: 110, z: -240, r: 10 }, { x: 5, z: 20, r: 16 },
];
export const TREES = Array.from({ length: 260 }, (_, i) => {
  const x = (seeded(i + 15) - .5) * 760;
  const z = (seeded(i + 1000) - .5) * 760;
  return { x, z, scale: 3.7 + seeded(i + 27) * 3.5, rot: seeded(i + 37) * Math.PI * 2 };
}).filter(t =>
  Math.abs(t.x) > 17 && Math.abs(t.z - 270) > 15 &&
  !TREE_CLEARINGS.some(c => Math.hypot(t.x - c.x, t.z - c.z) < c.r));

/** Árvores mortas (procedurais) perto do cemitério e da casa assombrada. */
export const DEAD_TREES = [
  { x: 27, z: -100, scale: 1.15 }, { x: 46, z: -84, scale: .95 },
  { x: -55, z: -188, scale: 1.3 }, { x: -76, z: -202, scale: 1.05 },
  { x: 14, z: -44, scale: 1 }, { x: -13, z: 226, scale: 1.2 },
];

// -------------------------------------------------------------- colisores
export const OBSTACLES: Obstacle[] = [
  box(DINER.x, DINER.buildingZ, DINER.hw, DINER.hd, 'diner'),
  circle(-9.5, 5, .95, 'bomba de gasolina'),
  circle(-31, 6, .45, 'letreiro do diner'),
  box(-30.5, -7, 1.6, 1.1, 'caçamba do diner'),
  box(MOTEL.x, MOTEL.z, MOTEL.hw, MOTEL.hd, 'motel'),
  box(MOTEL.officeX, MOTEL.officeZ, 5, 4, 'escritório do motel'),
  circle(11, 44, .45, 'letreiro do motel'),
  box(HAUNTED.x, HAUNTED.z, HAUNTED.hw, HAUNTED.hd, 'casa assombrada'),
  circle(HAUNTED.x - 6.2, HAUNTED.z + 3.4, 2.35, 'torre da casa assombrada'),
  box(HAUNTED.x, HAUNTED.z + 6.4, 7.5, 1.8, 'varanda da casa assombrada'),
  box(BARN.x, BARN.z, BARN.hw, BARN.hd, 'celeiro'),
  circle(79, 131, 3, 'silo'),
  circle(55, 138, 1.5, 'fardo de feno'),
  circle(73, 152, 1.5, 'fardo de feno'),
  // muros do cemitério (frente aberta no portão, entre x=32 e x=40)
  box(GRAVEYARD.x - 13, GRAVEYARD.z - 5, .35, 14, 'muro do cemitério'),
  box(GRAVEYARD.x + 13, GRAVEYARD.z - 5, .35, 14, 'muro do cemitério'),
  box(GRAVEYARD.x, GRAVEYARD.z - 19, 13, .35, 'muro do cemitério'),
  box(27.5, GRAVEYARD.z + 9, 4.5, .3, 'grade do cemitério'),
  box(44.5, GRAVEYARD.z + 9, 4.5, .3, 'grade do cemitério'),
  box(MAUSOLEUM.x, MAUSOLEUM.z, MAUSOLEUM.hw, MAUSOLEUM.hd, 'mausoléu'),
  circle(WATER_TOWER.x, WATER_TOWER.z, 4.2, 'caixa d\'água'),
  box(CHAPEL.x, CHAPEL.z, CHAPEL.hd, CHAPEL.hw, 'capela'), // capela é rotacionada: frente p/ a estrada
  ...GRAVESTONES.map(s => box(s.x, s.z, .6, .28, 'lápide')),
  ...ABANDONED_BUILDINGS.map(b => box(b.x, b.z, 6.2 * b.scale, 6.2 * b.scale, 'prédio abandonado', b.yaw - Math.PI / 2)),
  ...HOUSES.map(h => box(h.x, h.z, h.w / 2, h.d / 2, 'casa', h.yaw)),
  ...HOUSES.filter(h => h.porch).map(h => box(
    h.x + Math.sin(h.yaw) * (h.d / 2 + 1.5), h.z + Math.cos(h.yaw) * (h.d / 2 + 1.5),
    h.w * .41, 1.5, 'varanda', h.yaw)),
  ...LAMPS.map(l => circle(l.x, l.z, .34, 'poste de luz')),
  ...UTILITY_POLES.map(p => circle(p.x, p.z, .34, 'poste de energia')),
  ...SIGNS.map(s => circle(s.x, s.z, .3, 'placa')),
  ...ABANDONED_CARS.map(c => box(c.x, c.z, 1.15, 2.45, 'carro abandonado', c.yaw)),
  ...ROCKS.map(r => circle(r.x, r.z, r.r * .9, 'pedra')),
  ...TREES.map(t => circle(t.x, t.z, .5 + t.scale * .09, 'árvore')),
  ...DEAD_TREES.map(t => circle(t.x, t.z, .55 * t.scale, 'árvore morta')),
  ...FENCES.map(f => {
    const mx = (f.x1 + f.x2) / 2; const mz = (f.z1 + f.z2) / 2;
    const len = Math.hypot(f.x2 - f.x1, f.z2 - f.z1);
    const yaw = Math.atan2(f.x2 - f.x1, f.z2 - f.z1);
    return box(mx, mz, .22, len / 2, 'cerca', yaw);
  }),
];

// ------------------------------------------------------------- matemática
type Vec = { x: number; z: number };

// Convenção igual à do Three (rotation.y = yaw): o eixo local +z aponta
// para (sin yaw, cos yaw) no mundo.
function toLocal(o: Extract<Obstacle, { kind: 'box' }>, p: Vec): Vec {
  const dx = p.x - o.x; const dz = p.z - o.z;
  const c = Math.cos(o.yaw); const s = Math.sin(o.yaw);
  return { x: dx * c - dz * s, z: dx * s + dz * c };
}
function toWorld(o: Extract<Obstacle, { kind: 'box' }>, p: Vec): Vec {
  const c = Math.cos(o.yaw); const s = Math.sin(o.yaw);
  return { x: o.x + p.x * c + p.z * s, z: o.z - p.x * s + p.z * c };
}

/** O ponto está dentro de algum colisor (com folga `pad`)? */
export function pointInObstacle(x: number, z: number, pad = 0, obstacles: Obstacle[] = OBSTACLES): Obstacle | null {
  for (const o of obstacles) {
    if (o.kind === 'circle') {
      if (Math.hypot(x - o.x, z - o.z) < o.r + pad) return o;
    } else {
      const l = toLocal(o, { x, z });
      if (Math.abs(l.x) < o.hw + pad && Math.abs(l.z) < o.hd + pad) return o;
    }
  }
  return null;
}

/**
 * Empurra um círculo (personagem/carro/monstro) para fora de todos os
 * colisores. Muta `pos`; retorna true se houve contato.
 */
export function resolveCollisions(pos: Vec, radius: number, obstacles: Obstacle[] = OBSTACLES): boolean {
  let hit = false;
  for (let pass = 0; pass < 3; pass++) {
    for (const o of obstacles) {
      // descarte rápido por distância ao centro
      const reach = (o.kind === 'circle' ? o.r : Math.hypot(o.hw, o.hd)) + radius;
      if (Math.abs(pos.x - o.x) > reach || Math.abs(pos.z - o.z) > reach) continue;
      if (o.kind === 'circle') {
        const dx = pos.x - o.x; const dz = pos.z - o.z;
        const d = Math.hypot(dx, dz); const min = o.r + radius;
        if (d >= min) continue;
        hit = true;
        if (d < .0001) { pos.x = o.x + min; continue; }
        pos.x = o.x + dx / d * min; pos.z = o.z + dz / d * min;
      } else {
        const l = toLocal(o, pos);
        const cx = Math.max(-o.hw, Math.min(o.hw, l.x));
        const cz = Math.max(-o.hd, Math.min(o.hd, l.z));
        const dx = l.x - cx; const dz = l.z - cz;
        const d = Math.hypot(dx, dz);
        if (d >= radius) continue;
        hit = true;
        if (d > .0001) {
          const pushed = toWorld(o, { x: cx + dx / d * radius, z: cz + dz / d * radius });
          pos.x = pushed.x; pos.z = pushed.z;
        } else {
          // centro dentro da caixa: sai pelo lado de menor penetração
          const px = o.hw - Math.abs(l.x); const pz = o.hd - Math.abs(l.z);
          const local = px < pz
            ? { x: Math.sign(l.x || 1) * (o.hw + radius), z: l.z }
            : { x: l.x, z: Math.sign(l.z || 1) * (o.hd + radius) };
          const pushed = toWorld(o, local);
          pos.x = pushed.x; pos.z = pushed.z;
        }
      }
    }
  }
  return hit;
}

/**
 * Primeiro impacto do segmento a→b com um colisor expandido por `expand`.
 * Retorna t em [0,1] ou null. Usado por tiro (parede bloqueia) e câmera
 * (não entra na parede).
 */
export function segmentHitT(a: Vec, b: Vec, expand = 0, obstacles: Obstacle[] = OBSTACLES): number | null {
  const dx = b.x - a.x; const dz = b.z - a.z;
  const length = Math.hypot(dx, dz);
  if (length < .0001) return null;
  let best: number | null = null;
  for (const o of obstacles) {
    const reach = (o.kind === 'circle' ? o.r : Math.hypot(o.hw, o.hd)) + expand;
    // descarte rápido: centro longe demais do segmento
    const tc = Math.max(0, Math.min(1, ((o.x - a.x) * dx + (o.z - a.z) * dz) / (length * length)));
    if (Math.hypot(o.x - (a.x + dx * tc), o.z - (a.z + dz * tc)) > reach) continue;
    let t: number | null = null;
    if (o.kind === 'circle') {
      const r = o.r + expand;
      const fx = a.x - o.x; const fz = a.z - o.z;
      const qa = dx * dx + dz * dz; const qb = 2 * (fx * dx + fz * dz);
      const qc = fx * fx + fz * fz - r * r;
      const disc = qb * qb - 4 * qa * qc;
      if (disc >= 0) {
        const root = (-qb - Math.sqrt(disc)) / (2 * qa);
        if (root >= 0 && root <= 1) t = root;
        else if (qc < 0) t = 0; // começa dentro
      }
    } else {
      const la = toLocal(o, a); const lb = toLocal(o, b);
      const ldx = lb.x - la.x; const ldz = lb.z - la.z;
      let tMin = 0; let tMax = 1; let ok = true;
      for (const [start, dir, half] of [[la.x, ldx, o.hw + expand], [la.z, ldz, o.hd + expand]] as const) {
        if (Math.abs(dir) < .000001) { if (Math.abs(start) > half) { ok = false; break; } continue; }
        let t1 = (-half - start) / dir; let t2 = (half - start) / dir;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tMin = Math.max(tMin, t1); tMax = Math.min(tMax, t2);
        if (tMin > tMax) { ok = false; break; }
      }
      if (ok) t = tMin;
    }
    if (t !== null && (best === null || t < best)) best = t;
  }
  return best;
}

/** Há um obstáculo entre a e b? (tiro/ataque à distância) */
export function segmentBlocked(a: Vec, b: Vec, expand = .05): boolean {
  const t = segmentHitT(a, b, expand);
  // impacto colado no alvo (t≈1) é o próprio alvo encostado na parede
  return t !== null && t < .92;
}
