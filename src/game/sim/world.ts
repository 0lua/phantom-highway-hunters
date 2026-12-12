// Fonte única do mundo físico.
//
// As posições dos objetos grandes (prédios, casas, árvores, muros, lápides,
// postes, carros abandonados, pedras…) vivem AQUI, em `sim` (sem React nem
// Three, como manda o AGENTS.md). A renderização (`scene/World.tsx`,
// `scene/interiors.tsx`, `scene/places.tsx`) desenha a partir destas listas
// e a simulação (`sim/engine.ts`) colide com os colisores derivados delas —
// desenho e física nunca divergem.
//
// Lugares principais são exploráveis: em vez de uma caixa sólida, cada um
// tem paredes com vão de porta de verdade (`INTERIORS`), interior mobiliado
// (móveis também são dados daqui) e colisão em volta do vão — a parede
// bloqueia, a porta não. O carro não cabe nas portas de pedestre.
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
// Motel com a fachada longa para a estrada (oeste): 7 quartos em fila no
// eixo z, cada um com sua porta. Escritório separado, perto da placa.
export const MOTEL = { x: 30, z: 52, hw: 5, hd: 13, officeX: 19, officeZ: 33 };
export const HAUNTED = { x: -65, z: -195, hw: 8.1, hd: 6.3 };
export const BARN = { x: 64, z: 142, hw: 7.5, hd: 7 };
export const GRAVEYARD = { x: 36, z: -88 };
export const CHAPEL = { x: 36, z: -162, hw: 5, hd: 7 };
/** Posto de gasolina ao sul, loja + cobertura com bombas. */
export const GAS_STATION = { x: 26, z: 204, hw: 6, hd: 4, yaw: -Math.PI / 2 };
/** Mercado abandonado de Hollow Creek. */
export const MARKET = { x: -27, z: -78, hw: 7.5, hd: 5.6, yaw: Math.PI / 2 };
/** Delegacia pequena do condado, a leste da cidade. */
export const POLICE = { x: 26, z: -150, hw: 6.9, hd: 5, yaw: -Math.PI / 2 };
/** Trailer de viajante parado ao sul, perto do cruzamento. */
export const TRAILER = { x: -22, z: 232, hw: 4.2, hd: 1.7, yaw: Math.PI / 2 - .14 };

/** Prédios abandonados (modelo .glb) de Hollow Creek, variados. */
export const ABANDONED_BUILDINGS = [
  { x: -43, z: -92, scale: 1.3, yaw: Math.PI / 2 },
  { x: -46, z: -117, scale: 1.6, yaw: Math.PI / 2 + .12 },
  { x: -43, z: -143, scale: 1.1, yaw: Math.PI / 2 - .08 },
];

/** Casas procedurais: cada uma com tamanho/cor/telhado próprios. As
 *  `enterable` têm porta de verdade e interior mobiliado. */
export type HouseSpec = {
  x: number; z: number; w: number; d: number; h: number; yaw: number;
  wall: 'siding' | 'brick' | 'plaster'; roof: 'gable' | 'hip' | 'flat';
  lit: boolean; porch: boolean; tint: number; enterable?: boolean;
};
export const HOUSES: HouseSpec[] = [
  { x: 27, z: -52, w: 13.5, d: 12.2, h: 7.2, yaw: -Math.PI / 2, wall: 'siding', roof: 'gable', lit: true, porch: true, tint: 0, enterable: true },
  { x: 31, z: -114, w: 16.2, d: 13.5, h: 8.4, yaw: -Math.PI / 2, wall: 'brick', roof: 'hip', lit: false, porch: false, tint: 1 },
  { x: 27, z: -137, w: 12.2, d: 10.8, h: 6.6, yaw: -Math.PI / 2, wall: 'plaster', roof: 'gable', lit: true, porch: true, tint: 2, enterable: true },
  { x: -25, z: -104, w: 12.2, d: 10.8, h: 6.8, yaw: Math.PI / 2, wall: 'siding', roof: 'hip', lit: false, porch: true, tint: 3 },
  { x: -26, z: -128, w: 14.9, d: 12.2, h: 8.0, yaw: Math.PI / 2, wall: 'brick', roof: 'gable', lit: true, porch: false, tint: 4 },
  { x: 24, z: 86, w: 13.5, d: 12.2, h: 7.0, yaw: -Math.PI / 2, wall: 'plaster', roof: 'gable', lit: true, porch: true, tint: 5, enterable: true },
  { x: -27, z: 118, w: 13.5, d: 10.8, h: 6.6, yaw: Math.PI / 2, wall: 'siding', roof: 'gable', lit: false, porch: true, tint: 6 },
  { x: -30, z: -238, w: 14.9, d: 12.2, h: 7.6, yaw: Math.PI / 2, wall: 'siding', roof: 'hip', lit: true, porch: true, tint: 7, enterable: true },
  // casas novas: cidade crescendo e casas de beira de estrada
  { x: 27, z: -68, w: 13.5, d: 12.2, h: 7.0, yaw: -Math.PI / 2, wall: 'brick', roof: 'gable', lit: true, porch: true, tint: 3, enterable: true },
  { x: -26, z: -152, w: 13.5, d: 12.2, h: 7.4, yaw: Math.PI / 2, wall: 'siding', roof: 'gable', lit: false, porch: true, tint: 1, enterable: true },
  { x: 26, z: 124, w: 12.2, d: 10.8, h: 6.7, yaw: -Math.PI / 2, wall: 'siding', roof: 'hip', lit: true, porch: true, tint: 6, enterable: true },
  { x: -28, z: 66, w: 13.5, d: 10.8, h: 6.9, yaw: Math.PI / 2, wall: 'plaster', roof: 'gable', lit: true, porch: false, tint: 0, enterable: true },
  { x: 28, z: -196, w: 13.5, d: 12.2, h: 7.8, yaw: -Math.PI / 2, wall: 'brick', roof: 'hip', lit: false, porch: true, tint: 4, enterable: true },
  { x: -29, z: -262, w: 13.5, d: 12.2, h: 7.1, yaw: Math.PI / 2, wall: 'siding', roof: 'gable', lit: true, porch: true, tint: 2, enterable: true },
  { x: 27, z: 238, w: 14.9, d: 12.2, h: 5.9, yaw: -Math.PI / 2, wall: 'plaster', roof: 'flat', lit: false, porch: false, tint: 5 },
];

// ------------------------------------------------- interiores exploráveis
// Quadro local de cada prédio: x atravessa a largura (hw), z a profundidade
// (hd), frente = +z local, girado por `yaw` no mundo (convenção do Three:
// +z local aponta para (sin yaw, cos yaw)). Paredes têm 0,3 de espessura,
// centradas a 0,15 para dentro do perímetro — a face externa fica exatamente
// onde ficava a caixa sólida antiga, então janelas/placas não mudam de lugar.
export const WALL_T = .3;

export type DoorSpec = {
  side: 'front' | 'back' | 'left' | 'right';
  /** Posição do centro do vão ao longo da parede (x na frente/fundo, z nas laterais). */
  offset: number;
  width: number;
  height?: number;
  double?: boolean;
};

export type FurnKind =
  | 'mesa' | 'mesa-redonda' | 'cadeira' | 'banqueta' | 'banco' | 'balcao'
  | 'cama' | 'sofa' | 'estante' | 'prateleira' | 'armario' | 'escrivaninha'
  | 'fogao' | 'geladeira' | 'tv' | 'jukebox' | 'piano' | 'altar' | 'banheira'
  | 'caixa' | 'barril' | 'fardo' | 'cocho'
  | 'tapete' | 'quadro' | 'luminaria' | 'velas';

/** Pegada de cada móvel (largura × profundidade) — colisor e desenho usam. */
export const FURN_SIZE: Record<FurnKind, { w: number; d: number }> = {
  mesa: { w: 1.8, d: 1.1 }, 'mesa-redonda': { w: 1.15, d: 1.15 },
  cadeira: { w: .55, d: .55 }, banqueta: { w: .5, d: .5 },
  banco: { w: 3.4, d: .68 }, balcao: { w: 4.5, d: 1.1 },
  cama: { w: 1.6, d: 2.25 }, sofa: { w: 2.45, d: 1.05 },
  estante: { w: 2.2, d: .5 }, prateleira: { w: 3.6, d: .72 },
  armario: { w: 1.9, d: .72 }, escrivaninha: { w: 1.85, d: .92 },
  fogao: { w: 1.1, d: .82 }, geladeira: { w: .95, d: .85 },
  tv: { w: 1.55, d: .55 }, jukebox: { w: 1.15, d: .8 },
  piano: { w: 1.65, d: .72 }, altar: { w: 2.6, d: 1.05 },
  banheira: { w: 1.75, d: .88 }, caixa: { w: .92, d: .92 },
  barril: { w: .84, d: .84 }, fardo: { w: 2.1, d: 1.5 }, cocho: { w: 3.2, d: 1.1 },
  tapete: { w: 3.2, d: 2.3 }, quadro: { w: 1.3, d: .1 },
  luminaria: { w: .4, d: .4 }, velas: { w: .6, d: .6 },
};
const NO_COLLIDE: ReadonlySet<FurnKind> = new Set(['tapete', 'quadro', 'luminaria', 'velas']);

export type FurnSpec = {
  kind: FurnKind; x: number; z: number; yaw?: number;
  /** Sobrescreve a pegada padrão (balcão comprido, banco curto…). */
  w?: number; d?: number;
};

export type InteriorSpec = {
  id: string; label: string;
  x: number; z: number; hw: number; hd: number; yaw: number;
  doors: DoorSpec[];
  /** Paredes internas retas no quadro local (quartos do motel). */
  partitions?: { x1: number; z1: number; x2: number; z2: number }[];
  furniture: FurnSpec[];
  /** Clima da luz interior (uma luz reaproveitada segue o jogador). */
  light: 'quente' | 'frio' | 'vermelho' | 'vela';
  /** Onde o piso foi desenhado, se diferente do centro (diner/torre). */
  baseAt?: { x: number; z: number };
};

const furn = (kind: FurnKind, x: number, z: number, yaw = 0, w?: number, d?: number): FurnSpec =>
  ({ kind, x, z, yaw, ...(w !== undefined ? { w } : {}), ...(d !== undefined ? { d } : {}) });

/** Móveis de casa: sala, cozinha e quarto num cômodo só, caminho da porta livre. */
function houseFurniture(spec: HouseSpec): FurnSpec[] {
  const { w, d } = spec;
  const m = spec.tint % 2 ? -1 : 1; // espelha a planta em metade das casas
  const items: FurnSpec[] = [
    furn('sofa', m * (-w / 2 + .95), .7, m * Math.PI / 2),
    furn('tv', m * (w / 2 - .55), .7, m * -Math.PI / 2),
    furn('tapete', 0, .7),
    furn('mesa-redonda', m * (w / 2 - 1.75), d / 2 - 1.8),
    furn('cadeira', m * (w / 2 - 1.75), d / 2 - 2.85, Math.PI),
    furn('cadeira', m * (w / 2 - 2.85), d / 2 - 1.8, m * Math.PI / 2),
    furn('cama', m * (-w / 2 + 1.15), -d / 2 + 1.35),
    furn('armario', m * (-w / 2 + .6), -d / 2 + 3.6, m * Math.PI / 2),
    furn('estante', m * .4, -d / 2 + .5, 0, 2.6),
    furn('fogao', m * (w / 2 - .85), -d / 2 + .65),
    furn('geladeira', m * (w / 2 - .62), -d / 2 + 1.95, m * -Math.PI / 2),
    furn('quadro', m * -1.9, -d / 2 + .2),
    furn('luminaria', 0, 0),
  ];
  if (!spec.lit) items.push(furn('caixa', m * (-w / 2 + .8), d / 2 - .85), furn('velas', m * (w / 2 - 1.75), d / 2 - 1.8));
  return items;
}

/** Quartos do motel: cama, escrivaninha, TV e banheira em cada um. */
function motelFurniture(): FurnSpec[] {
  const items: FurnSpec[] = [];
  for (let i = 0; i < 7; i++) {
    const zc = -10.5 + i * 3.5;
    items.push(
      furn('cama', 2.7, zc - .72, Math.PI / 2),
      furn('escrivaninha', 4.05, zc + .95, -Math.PI / 2, 1.4),
      furn('cadeira', 3.15, zc + .95, Math.PI / 2),
      furn('tv', -4.35, zc + 1.05, Math.PI / 2, 1.2),
      furn('banheira', -3.55, zc - 1.25),
      furn('tapete', .4, zc),
      furn('luminaria', 0, zc),
    );
  }
  return items;
}

export const INTERIORS: InteriorSpec[] = [
  {
    id: 'diner', label: 'diner', x: DINER.x, z: DINER.buildingZ, hw: DINER.hw, hd: DINER.hd, yaw: 0,
    baseAt: { x: DINER.x, z: DINER.z },
    doors: [{ side: 'front', offset: 0, width: 2, height: 2.9, double: true }],
    light: 'quente',
    furniture: [
      furn('balcao', -1, -2.6, 0, 9),
      ...[-4.5, -2.5, -.5, 1.5, 3.5].map(x => furn('banqueta', x, -1.5)),
      ...[-6.8, -3.8, 3.8, 6.8].flatMap(x => [
        furn('mesa', x, 2.75), furn('cadeira', x - .5, 1.8), furn('cadeira', x + .5, 1.8),
      ]),
      furn('jukebox', -7.75, .9, Math.PI / 2),
      furn('fogao', -7.35, -3.85), furn('geladeira', 7.65, -3.75),
      furn('estante', 5.6, -4.05, 0, 3), furn('caixa', 7.8, -1.6), furn('caixa', 7.8, -.55),
      furn('tapete', 0, 1.4), furn('quadro', 2.2, -4.3),
      furn('luminaria', -4, 0), furn('luminaria', 0, 0), furn('luminaria', 4, 0),
    ],
  },
  {
    id: 'motel', label: 'motel', x: MOTEL.x, z: MOTEL.z, hw: MOTEL.hw, hd: MOTEL.hd, yaw: 0,
    doors: Array.from({ length: 7 }, (_, i) => ({
      side: 'left' as const, offset: -10.5 + i * 3.5, width: 1.7, height: 2.7,
    })),
    partitions: [-8.75, -5.25, -1.75, 1.75, 5.25, 8.75].map(z => ({ x1: -5, z1: z, x2: 5, z2: z })),
    light: 'quente',
    furniture: motelFurniture(),
  },
  {
    id: 'motel-escritorio', label: 'escritório do motel', x: MOTEL.officeX, z: MOTEL.officeZ,
    hw: 5, hd: 4, yaw: 0,
    doors: [{ side: 'left', offset: 0, width: 1.9, height: 2.7 }],
    light: 'quente',
    furniture: [
      furn('balcao', -1.2, 0, Math.PI / 2, 4.6),
      furn('sofa', 1.6, -3.25), furn('estante', 4.35, 1.4, -Math.PI / 2),
      furn('mesa', 2.9, 2.7), furn('cadeira', 2.9, 1.75), furn('cadeira', 2.9, 3.6, Math.PI),
      furn('caixa', -3.9, 3.25), furn('tapete', 1.8, -.4),
      furn('quadro', 1.6, -3.8), furn('luminaria', .6, 0),
    ],
  },
  {
    id: 'casa-assombrada', label: 'casa assombrada', x: HAUNTED.x, z: HAUNTED.z,
    hw: HAUNTED.hw, hd: HAUNTED.hd, yaw: 0,
    doors: [{ side: 'front', offset: 0, width: 2, height: 3.1 }],
    light: 'vermelho',
    furniture: [
      furn('piano', 6.9, 3.2, -Math.PI / 2),
      furn('sofa', -2.4, -1.6, .28), furn('mesa', 2.9, -2.1, -.15),
      furn('velas', 2.9, -2.1), furn('cadeira', 4.6, -.9, 2.4),
      furn('cama', -6.1, -4.4), furn('armario', -2, -5.3),
      furn('estante', 1.8, -5.3, 0, 3.4), furn('altar', 6.7, -4.2, -Math.PI / 2),
      furn('tapete', 0, 2.4, 0, 4.2, 3), furn('velas', -1.6, 2.4), furn('velas', 1.6, 2.4),
      furn('quadro', -4.2, -6), furn('luminaria', 0, -.5),
      furn('estante', -7.4, .8, Math.PI / 2, 3), furn('caixa', 7.1, 5.2), furn('caixa', 7.1, 4.1),
    ],
  },
  {
    id: 'celeiro', label: 'celeiro', x: BARN.x, z: BARN.z, hw: BARN.hw, hd: BARN.hd, yaw: 0,
    doors: [{ side: 'back', offset: 0, width: 5, height: 4.5, double: true }],
    light: 'vela',
    furniture: [
      furn('fardo', -5.1, -4.2), furn('fardo', -5.1, -1.4, .4), furn('fardo', 5.6, 4.4, -.3),
      furn('caixa', 6.2, -5.4), furn('caixa', 5.1, -5.6), furn('caixa', 6.2, -4.3),
      furn('cocho', -6.2, 3.4, Math.PI / 2), furn('barril', -6.6, 6.1), furn('barril', -5.5, 6.3),
      furn('estante', -3.6, 6.45, 0, 3.6), furn('mesa', 1.6, 6.3, 0, 2.6),
      furn('armario', 5.6, 6.3), furn('luminaria', 0, -1),
    ],
  },
  {
    id: 'capela', label: 'capela', x: CHAPEL.x, z: CHAPEL.z, hw: CHAPEL.hw, hd: CHAPEL.hd,
    yaw: -Math.PI / 2,
    doors: [{ side: 'front', offset: 0, width: 2, height: 3.3, double: true }],
    light: 'vela',
    furniture: [
      furn('altar', 0, -5.7), furn('velas', -1.9, -5.7), furn('velas', 1.9, -5.7),
      ...[-2.9, -1, .9, 2.8].flatMap(z => [furn('banco', -2.65, z), furn('banco', 2.65, z)]),
      furn('tapete', 0, .4, 0, 1.7, 9),
      furn('quadro', -4.8, -.6, Math.PI / 2), furn('quadro', 4.8, -.6, -Math.PI / 2),
      furn('luminaria', 0, -2.4), furn('luminaria', 0, 2.4),
    ],
  },
  {
    // Vestíbulo da torre sineira: entra-se pela torre e sai na nave.
    id: 'capela-torre', label: 'torre da capela', x: 28.4, z: CHAPEL.z, hw: 1.7, hd: 1.7,
    yaw: -Math.PI / 2, baseAt: { x: CHAPEL.x, z: CHAPEL.z },
    doors: [
      { side: 'front', offset: 0, width: 1.9, height: 3.3 },
      { side: 'back', offset: 0, width: 1.9, height: 3.3 },
    ],
    light: 'vela',
    furniture: [furn('velas', -1.15, 0), furn('velas', 1.15, 0), furn('caixa', -1.05, -1.05)],
  },
  {
    id: 'posto', label: 'posto de gasolina', x: GAS_STATION.x, z: GAS_STATION.z,
    hw: GAS_STATION.hw, hd: GAS_STATION.hd, yaw: GAS_STATION.yaw,
    doors: [{ side: 'front', offset: 0, width: 2, height: 2.8, double: true }],
    light: 'quente',
    furniture: [
      furn('balcao', 2.6, -2.85, 0, 4.2),
      furn('prateleira', -3.7, -.9, Math.PI / 2), furn('prateleira', -.6, -3.15),
      furn('geladeira', 5.35, -1.9, -Math.PI / 2), furn('geladeira', 5.35, -.75, -Math.PI / 2),
      furn('caixa', -5.1, 2.9), furn('caixa', -5.1, 1.85),
      furn('mesa-redonda', 3.9, 2.5), furn('cadeira', 3.9, 1.55),
      furn('quadro', -2.8, -3.8), furn('luminaria', 0, 0),
    ],
  },
  {
    id: 'mercado', label: 'mercado abandonado', x: MARKET.x, z: MARKET.z,
    hw: MARKET.hw, hd: MARKET.hd, yaw: MARKET.yaw,
    doors: [{ side: 'front', offset: 0, width: 2, height: 2.8, double: true }],
    light: 'frio',
    furniture: [
      furn('prateleira', -4.6, -.7, Math.PI / 2), furn('prateleira', 4.6, -.7, Math.PI / 2),
      furn('prateleira', 0, -4.9, 0, 6.4),
      furn('balcao', 5.3, 4.15, 0, 3.6),
      furn('caixa', -6.1, 4.3), furn('caixa', -4.6, 4.5), furn('caixa', 2.3, 3.6),
      furn('barril', 6.6, -4.5), furn('barril', -6.6, -4.6),
      furn('prateleira', 0, -.7, 0, 4.6),
      furn('tapete', 0, 2, 0, 4.2, 3), furn('luminaria', 0, .2),
    ],
  },
  {
    id: 'delegacia', label: 'delegacia', x: POLICE.x, z: POLICE.z,
    hw: POLICE.hw, hd: POLICE.hd, yaw: POLICE.yaw,
    doors: [{ side: 'front', offset: 0, width: 2, height: 2.8 }],
    light: 'frio',
    furniture: [
      furn('escrivaninha', -4.5, -2, Math.PI / 2), furn('cadeira', -3.3, -2, -Math.PI / 2),
      furn('escrivaninha', 4.5, -2, -Math.PI / 2), furn('cadeira', 3.3, -2, Math.PI / 2),
      furn('estante', 0, -4.5, 0, 5.4),
      furn('sofa', -4.6, 3.9, Math.PI), furn('armario', 6.1, 3.4, -Math.PI / 2),
      furn('escrivaninha', 0, -2), furn('cadeira', 0, -1),
      furn('tapete', 0, .8, 0, 4.2, 3), furn('quadro', 0, -4.8), furn('luminaria', 0, 0),
    ],
  },
  {
    id: 'trailer', label: 'trailer', x: TRAILER.x, z: TRAILER.z,
    hw: TRAILER.hw, hd: TRAILER.hd, yaw: TRAILER.yaw,
    doors: [{ side: 'front', offset: -1.6, width: 1.5, height: 2.3 }],
    light: 'quente',
    furniture: [
      furn('cama', 3.05, 0, Math.PI / 2, 1.5, 2.1),
      furn('mesa', -3.35, .78, 0, 1.55, .95), furn('banco', -3.35, -.18, 0, 1.55, .5),
      furn('fogao', -.15, -1.12, 0, 1.05, .78), furn('geladeira', .95, -1.12, 0, .82, .78),
      furn('armario', 1.72, -1.18, 0, .72, .62),
      furn('tapete', -1.6, -.25, 0, 1.6, 1.6), furn('luminaria', -.4, 0),
    ],
  },
  ...HOUSES.filter(h => h.enterable).map((h): InteriorSpec => ({
    id: `casa-${h.x}-${h.z}`, label: 'casa',
    x: h.x, z: h.z, hw: h.w / 2, hd: h.d / 2, yaw: h.yaw,
    doors: [{ side: 'front', offset: 0, width: 1.9, height: 2.75 }],
    light: h.lit ? 'quente' : 'vela',
    furniture: houseFurniture(h),
  })),
];

/** Interior pelo id (a renderização pede a planta pelo nome). */
export function specOf(id: string): InteriorSpec {
  const spec = INTERIORS.find(s => s.id === id);
  if (!spec) throw new Error(`Interior desconhecido: ${id}`);
  return spec;
}

/** Ponto do quadro local de um interior → mundo. */
export function interiorToWorld(spec: InteriorSpec, lx: number, lz: number) {
  const c = Math.cos(spec.yaw); const s = Math.sin(spec.yaw);
  return { x: spec.x + lx * c + lz * s, z: spec.z - lx * s + lz * c };
}
/** Ponto do mundo → quadro local de um interior. */
export function worldToInterior(spec: InteriorSpec, x: number, z: number) {
  const dx = x - spec.x; const dz = z - spec.z;
  const c = Math.cos(spec.yaw); const s = Math.sin(spec.yaw);
  return { x: dx * c - dz * s, z: dx * s + dz * c };
}
/** Interior em que o ponto está (para câmera/luz), ou null na rua. */
export function interiorAt(x: number, z: number): InteriorSpec | null {
  for (const spec of INTERIORS) {
    const l = worldToInterior(spec, x, z);
    if (Math.abs(l.x) < spec.hw && Math.abs(l.z) < spec.hd) return spec;
  }
  return null;
}

/** Segmentos de parede (quadro local) já com os vãos de porta recortados. */
export function wallSegments(spec: InteriorSpec) {
  const segments: { x: number; z: number; hw: number; hd: number }[] = [];
  const cut = (from: number, to: number, side: DoorSpec['side']) => {
    const gaps = spec.doors.filter(d => d.side === side)
      .map(d => [d.offset - d.width / 2, d.offset + d.width / 2] as const)
      .sort((a, b) => a[0] - b[0]);
    const pieces: [number, number][] = [];
    let cursor = from;
    for (const [a, b] of gaps) {
      if (a > cursor) pieces.push([cursor, Math.min(a, to)]);
      cursor = Math.max(cursor, b);
    }
    if (cursor < to) pieces.push([cursor, to]);
    return pieces.filter(([a, b]) => b - a > .04);
  };
  for (const [a, b] of cut(-spec.hw, spec.hw, 'front'))
    segments.push({ x: (a + b) / 2, z: spec.hd - WALL_T / 2, hw: (b - a) / 2, hd: WALL_T / 2 });
  for (const [a, b] of cut(-spec.hw, spec.hw, 'back'))
    segments.push({ x: (a + b) / 2, z: -(spec.hd - WALL_T / 2), hw: (b - a) / 2, hd: WALL_T / 2 });
  for (const [a, b] of cut(-(spec.hd - WALL_T), spec.hd - WALL_T, 'left'))
    segments.push({ x: -(spec.hw - WALL_T / 2), z: (a + b) / 2, hw: WALL_T / 2, hd: (b - a) / 2 });
  for (const [a, b] of cut(-(spec.hd - WALL_T), spec.hd - WALL_T, 'right'))
    segments.push({ x: spec.hw - WALL_T / 2, z: (a + b) / 2, hw: WALL_T / 2, hd: (b - a) / 2 });
  return segments;
}

function interiorObstacles(spec: InteriorSpec): Obstacle[] {
  const walls = wallSegments(spec).map(seg => {
    const p = interiorToWorld(spec, seg.x, seg.z);
    return box(p.x, p.z, seg.hw, seg.hd, spec.label, spec.yaw);
  });
  const partitions = (spec.partitions ?? []).map(part => {
    const p = interiorToWorld(spec, (part.x1 + part.x2) / 2, (part.z1 + part.z2) / 2);
    const hw = Math.abs(part.x2 - part.x1) / 2 || .12;
    const hd = Math.abs(part.z2 - part.z1) / 2 || .12;
    return box(p.x, p.z, hw, hd, spec.label, spec.yaw);
  });
  const furniture = spec.furniture
    .filter(f => !NO_COLLIDE.has(f.kind))
    .map(f => {
      const size = FURN_SIZE[f.kind];
      const p = interiorToWorld(spec, f.x, f.z);
      return box(p.x, p.z, (f.w ?? size.w) / 2, (f.d ?? size.d) / 2, 'móvel', spec.yaw + (f.yaw ?? 0));
    });
  return [...walls, ...partitions, ...furniture];
}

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
  { x: 8.5, z: 188, text: 'POSTO', sub: 'ESTRELA CADENTE →' },
  { x: -8, z: -58, text: 'MERCADO', sub: 'HOLLOW · FECHADO' },
  { x: 8.5, z: -146, text: 'DELEGACIA', sub: 'ASHWOOD →' },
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
  Math.hypot(r.x - DINER.x, r.z - DINER.z) > 22 && Math.hypot(r.x - MOTEL.x, r.z - MOTEL.z) > 24 &&
  !interiorAt(r.x, r.z) &&
  HOUSES.every(h => Math.hypot(r.x - h.x, r.z - h.z) > 16));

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
  { x1: 18, z1: -131, x2: 18, z2: -143 },
  { x1: 15, z1: -60, x2: 15, z2: -76 },
  // beira da estrada, trecho sul
  { x1: -14, z1: 170, x2: -14, z2: 214 }, { x1: 14, z1: -196, x2: 14, z2: -236, broken: true },
  // quintal da casa da delegacia e do trailer
  { x1: 17.5, z1: -142, x2: 17.5, z2: -158, broken: true },
  { x1: -15, z1: 222, x2: -15, z2: 242 },
];

// ---------------------------------------------------------------- árvores
const TREE_CLEARINGS: { x: number; z: number; r: number }[] = [
  { x: DINER.x, z: DINER.z, r: 30 }, { x: MOTEL.x, z: MOTEL.z, r: 30 },
  { x: GRAVEYARD.x, z: GRAVEYARD.z, r: 26 }, { x: -32, z: -116, r: 34 },
  { x: HAUNTED.x, z: HAUNTED.z, r: 28 }, { x: BARN.x, z: BARN.z, r: 30 },
  { x: 110, z: -240, r: 10 }, { x: 5, z: 20, r: 16 },
  { x: GAS_STATION.x, z: GAS_STATION.z, r: 24 }, { x: MARKET.x, z: MARKET.z, r: 20 },
  { x: POLICE.x, z: POLICE.z, r: 22 }, { x: TRAILER.x, z: TRAILER.z, r: 18 },
  { x: CHAPEL.x, z: CHAPEL.z, r: 20 },
  ...HOUSES.map(h => ({ x: h.x, z: h.z, r: 18 })),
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

/** Trilhas de terra ligando a estrada aos lugares (desenho + grama). */
export const DIRT_PATHS: { from: [number, number]; to: [number, number]; width: number }[] = [
  { from: [5, 8], to: [-9, 8], width: 5 },
  { from: [5, 44], to: [13, 46], width: 6 },
  { from: [5, -80], to: [32, -79], width: 4.5 },
  { from: [36, -79], to: [36, -100], width: 3.4 },
  { from: [-5, -112], to: [-58, -184], width: 4.5 },
  { from: [5, 132], to: [58, 134], width: 5 },
  { from: [5, -226], to: [96, -238], width: 4 },
  { from: [20, -112], to: [30, -154], width: 4 },
  { from: [5, 204], to: [14, 204], width: 6 },
  { from: [-5, -78], to: [-21, -78], width: 4.5 },
  { from: [5, -150], to: [20, -150], width: 4.5 },
  { from: [-5, 232], to: [-17, 232], width: 4 },
  // caminhos da porta de cada casa até a estrada
  ...HOUSES.map(h => {
    const fx = Math.sin(h.yaw); const fz = Math.cos(h.yaw);
    const door: [number, number] = [h.x + fx * (h.d / 2 + 3.6), h.z + fz * (h.d / 2 + 3.6)];
    return { from: door, to: [Math.sign(h.x) * 7, h.z] as [number, number], width: 1.9 };
  }),
];

// -------------------------------------------------------------- colisores
/** Pilares de varanda: a varanda em si é piso baixo e dá para subir nela
 *  até a porta; só os pilares bloqueiam. */
function porchPosts(h: HouseSpec): Obstacle[] {
  if (!h.porch) return [];
  const spec = { x: h.x, z: h.z, yaw: h.yaw } as InteriorSpec;
  return [-1, 1].map(side => {
    const p = interiorToWorld(spec, side * h.w * .38, h.d / 2 + 3.1);
    return circle(p.x, p.z, .17, 'pilar da varanda');
  });
}

export const OBSTACLES: Obstacle[] = [
  // prédios exploráveis: paredes com vão de porta + móveis
  ...INTERIORS.flatMap(interiorObstacles),
  circle(-9.5, 5, .95, 'bomba de gasolina'),
  circle(-31, 6, .45, 'letreiro do diner'),
  box(-30.5, -7, 1.6, 1.1, 'caçamba do diner'),
  circle(11, 44, .45, 'letreiro do motel'),
  circle(HAUNTED.x - 7.8, HAUNTED.z + 4.3, 2.65, 'torre da casa assombrada'),
  ...[-8.5, -2.9, 2.9, 8.5].map(x => circle(HAUNTED.x + x, HAUNTED.z + 9.2, .17, 'pilar da varanda')),
  circle(79, 131, 3, 'silo'),
  circle(55, 138, 1.5, 'fardo de feno'),
  circle(73, 152, 1.5, 'fardo de feno'),
  // posto: pilares da cobertura, bombas e letreiro
  circle(14, 197.5, .28, 'pilar do posto'), circle(14, 210.5, .28, 'pilar do posto'),
  circle(21, 197.5, .28, 'pilar do posto'), circle(21, 210.5, .28, 'pilar do posto'),
  box(17.5, 200.5, .45, .75, 'bomba do posto'), box(17.5, 207.5, .45, .75, 'bomba do posto'),
  circle(11.5, 191, .35, 'letreiro do posto'),
  box(-27, -88.5, 1.5, 1, 'caçamba do mercado'),
  circle(19.6, -143.4, .16, 'mastro da delegacia'),
  // muros do cemitério (frente aberta no portão, entre x=32 e x=40)
  box(GRAVEYARD.x - 13, GRAVEYARD.z - 5, .35, 14, 'muro do cemitério'),
  box(GRAVEYARD.x + 13, GRAVEYARD.z - 5, .35, 14, 'muro do cemitério'),
  box(GRAVEYARD.x, GRAVEYARD.z - 19, 13, .35, 'muro do cemitério'),
  box(27.5, GRAVEYARD.z + 9, 4.5, .3, 'grade do cemitério'),
  box(44.5, GRAVEYARD.z + 9, 4.5, .3, 'grade do cemitério'),
  box(MAUSOLEUM.x, MAUSOLEUM.z, MAUSOLEUM.hw, MAUSOLEUM.hd, 'mausoléu'),
  circle(WATER_TOWER.x, WATER_TOWER.z, 4.2, 'caixa d\'água'),
  ...GRAVESTONES.map(s => box(s.x, s.z, .6, .28, 'lápide')),
  ...ABANDONED_BUILDINGS.map(b => box(b.x, b.z, 6.2 * b.scale, 6.2 * b.scale, 'prédio abandonado', b.yaw - Math.PI / 2)),
  // casas fechadas continuam sólidas; as exploráveis já entraram via INTERIORS
  ...HOUSES.filter(h => !h.enterable).map(h => box(h.x, h.z, h.w / 2, h.d / 2, 'casa', h.yaw)),
  ...HOUSES.flatMap(porchPosts),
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
