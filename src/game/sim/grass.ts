// Distribuição da grama e das manchas de chão (lógica pura, sem Three).
//
// A renderização (scene/grass.tsx) só desenha o que sai daqui: tufos
// instanciados agrupados em células de 48 m para ligar/desligar por
// distância do jogador (celular). Os tufos concentram onde o jogador
// anda — acostamento da Rota 13, quintais das casas, cemitério, cercas e
// arredores dos lugares — e nunca nascem sobre asfalto, trilhas de terra,
// estacionamentos nem dentro dos interiores.
import {
  ABANDONED_BUILDINGS, BARN, CHAPEL, DINER, DIRT_PATHS, FENCES, GAS_STATION,
  GRAVEYARD, HAUNTED, HOUSES, MARKET, MOTEL, POLICE, TRAILER, interiorAt, seeded,
} from './world';

export type Tuft = {
  x: number; z: number;
  /** Altura do tufo (m) e raio da base (m). */
  h: number; r: number;
  rot: number;
  /** 0 = verde noturno fechado, 1 = capim seco/amarelado. */
  dry: number;
  /** Fase do balanço no vento. */
  phase: number;
};

export type GroundPatch = {
  x: number; z: number; r: number; rot: number;
  /** 0 = terra escura úmida, 1 = capim seco, 2 = cascalho claro. */
  kind: 0 | 1 | 2;
};

/** Lado da célula de LOD (m): chunks fora do raio são desligados. */
export const GRASS_CELL = 48;
/** Raio em que os tufos aparecem ao redor do jogador (m). */
export const GRASS_VIEW_RADIUS = 105;

function distToSegment(x: number, z: number, x1: number, z1: number, x2: number, z2: number) {
  const dx = x2 - x1; const dz = z2 - z1;
  const len2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / len2));
  return Math.hypot(x - (x1 + dx * t), z - (z1 + dz * t));
}

/** Áreas pavimentadas onde grama não nasce (asfalto/concreto do desenho). */
const PAVED: { x: number; z: number; hw: number; hd: number }[] = [
  { x: DINER.x + 2, z: DINER.z + 10, hw: 15.5, hd: 7 }, // estacionamento do diner
  { x: MOTEL.x - 11, z: MOTEL.z, hw: 7, hd: 17.5 }, // estacionamento do motel
  { x: GAS_STATION.x - 8, z: GAS_STATION.z, hw: 13.5, hd: 11 }, // pátio do posto
];

/** O ponto pode receber grama/mancha? (fora de pista, trilha e interior) */
export function grassAllowed(x: number, z: number, pad = 0): boolean {
  if (Math.abs(x) < 6.9 + pad) return false; // Rota 13 + acostamento de cascalho
  if (Math.abs(z - 270) < 6.4 + pad && Math.abs(x) < 195) return false; // cruzamento
  if (Math.abs(z + 112) < 5.2 + pad && x > -52 && x < 42) return false; // rua da cidade
  if (interiorAt(x, z)) return false;
  for (const p of PAVED) if (Math.abs(x - p.x) < p.hw + pad && Math.abs(z - p.z) < p.hd + pad) return false;
  for (const path of DIRT_PATHS) {
    const reach = path.width / 2 + .25 + pad;
    // descarte rápido pela caixa do segmento (a geração roda na montagem)
    if (x < Math.min(path.from[0], path.to[0]) - reach || x > Math.max(path.from[0], path.to[0]) + reach
      || z < Math.min(path.from[1], path.to[1]) - reach || z > Math.max(path.from[1], path.to[1]) + reach) continue;
    if (distToSegment(x, z, path.from[0], path.from[1], path.to[0], path.to[1]) < reach) return false;
  }
  // dentro da pegada das casas/prédios fechados também não (interiorAt só
  // cobre os exploráveis)
  for (const h of HOUSES) {
    if (Math.abs(x - h.x) > 12 || Math.abs(z - h.z) > 12) continue;
    const dx = x - h.x; const dz = z - h.z;
    const c = Math.cos(h.yaw); const s = Math.sin(h.yaw);
    if (Math.abs(dx * c - dz * s) < h.w / 2 + .4 && Math.abs(dx * s + dz * c) < h.d / 2 + .4) return false;
  }
  for (const b of ABANDONED_BUILDINGS) {
    if (Math.hypot(x - b.x, z - b.z) < 6.4 * b.scale) return false;
  }
  return true;
}

const PLACES = [
  { x: DINER.x, z: DINER.z, r: 26 }, { x: MOTEL.x, z: MOTEL.z, r: 30 },
  { x: GRAVEYARD.x, z: GRAVEYARD.z, r: 24 }, { x: HAUNTED.x, z: HAUNTED.z, r: 26 },
  { x: BARN.x, z: BARN.z, r: 30 }, { x: CHAPEL.x, z: CHAPEL.z, r: 22 },
  { x: GAS_STATION.x, z: GAS_STATION.z, r: 24 }, { x: MARKET.x, z: MARKET.z, r: 22 },
  { x: POLICE.x, z: POLICE.z, r: 22 }, { x: TRAILER.x, z: TRAILER.z, r: 20 },
  ...HOUSES.map(h => ({ x: h.x, z: h.z, r: 19 })),
];

/** Todos os tufos do mapa (determinístico, ~9 mil). */
export function grassTufts(): Tuft[] {
  const tufts: Tuft[] = [];
  let n = 0;
  const push = (x: number, z: number, tall: number, dryBias: number) => {
    n++;
    if (!grassAllowed(x, z)) return;
    tufts.push({
      x, z,
      h: (.34 + seeded(n + 31) * .34) * tall,
      r: .3 + seeded(n + 47) * .3,
      rot: seeded(n + 59) * Math.PI * 2,
      dry: Math.min(1, Math.max(0, dryBias + (seeded(n + 71) - .5) * .7)),
      phase: seeded(n + 83) * Math.PI * 2,
    });
  };

  // 1) acostamento da Rota 13: faixa densa dos dois lados, raleando p/ fora
  for (let i = 0; i < 5200; i++) {
    const side = seeded(i + 101) > .5 ? 1 : -1;
    const dist = 7.1 + Math.pow(seeded(i + 103), 1.7) * 26;
    push(side * dist, (seeded(i + 107) - .5) * 780, 1, dist < 10 ? .45 : .15);
  }
  // 2) quintais e arredores dos lugares/casas (anel ao redor do prédio)
  for (let i = 0; i < 4200; i++) {
    const place = PLACES[Math.floor(seeded(i + 211) * PLACES.length)] ?? PLACES[0]!;
    const angle = seeded(i + 223) * Math.PI * 2;
    const dist = 6 + Math.pow(seeded(i + 227), 1.4) * place.r;
    push(place.x + Math.cos(angle) * dist, place.z + Math.sin(angle) * dist, 1.05, .1);
  }
  // 3) mato alto encostado nas cercas e dentro do cemitério
  for (let i = 0; i < 900; i++) {
    const fence = FENCES[Math.floor(seeded(i + 307) * FENCES.length)] ?? FENCES[0]!;
    const t = seeded(i + 311);
    const off = (seeded(i + 313) - .5) * 2.6;
    const dx = fence.x2 - fence.x1; const dz = fence.z2 - fence.z1;
    const len = Math.hypot(dx, dz) || 1;
    push(fence.x1 + dx * t - dz / len * off, fence.z1 + dz * t + dx / len * off, 1.45, .35);
  }
  for (let i = 0; i < 420; i++) {
    push(GRAVEYARD.x + (seeded(i + 401) - .5) * 24, GRAVEYARD.z - 4 + (seeded(i + 409) - .5) * 26, 1.3, .3);
  }
  // 4) manchas de campo aberto longe da estrada (esparsas, secas)
  for (let i = 0; i < 1600; i++) {
    const x = (seeded(i + 503) - .5) * 620;
    const z = (seeded(i + 509) - .5) * 740;
    if (Math.abs(x) < 34) continue;
    push(x, z, 1.15, .55);
  }
  return tufts;
}

/** Manchas de terra/capim seco/cascalho que quebram o plano do chão. */
export function groundPatches(): GroundPatch[] {
  const patches: GroundPatch[] = [];
  for (let i = 0; i < 1500; i++) {
    const nearRoad = i < 950;
    const x = nearRoad
      ? (seeded(i + 601) > .5 ? 1 : -1) * (7.4 + Math.pow(seeded(i + 607), 1.5) * 42)
      : (seeded(i + 601) - .5) * 560;
    const z = (seeded(i + 613) - .5) * 760;
    if (!grassAllowed(x, z, 1.2)) continue;
    patches.push({
      x, z,
      r: 1.1 + seeded(i + 617) * 2.6,
      rot: seeded(i + 619) * Math.PI * 2,
      kind: (seeded(i + 631) > .78 ? 2 : seeded(i + 631) > .45 ? 1 : 0) as GroundPatch['kind'],
    });
  }
  return patches;
}

/** Agrupa itens em células de LOD pela posição. */
export function chunkByCell<T extends { x: number; z: number }>(items: T[]) {
  const cells = new Map<string, { cx: number; cz: number; items: T[] }>();
  for (const item of items) {
    const cx = Math.floor(item.x / GRASS_CELL);
    const cz = Math.floor(item.z / GRASS_CELL);
    const key = `${cx},${cz}`;
    let cell = cells.get(key);
    if (!cell) { cell = { cx, cz, items: [] }; cells.set(key, cell); }
    cell.items.push(item);
  }
  return [...cells.values()].map(cell => ({
    centerX: (cell.cx + .5) * GRASS_CELL,
    centerZ: (cell.cz + .5) * GRASS_CELL,
    items: cell.items,
  }));
}
