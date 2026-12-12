// Skinning procedural em runtime para GLBs estáticos (image-to-3D).
//
// Os modelos gerados vêm sem esqueleto: aqui geramos 13 ossos espelhando as
// juntas procedurais do jogo (hips/torso/chest/neck/head, ombros/cotovelos,
// coxas/canelas) e pesos por vértice a partir de região (altura relativa +
// lateralidade), com transições suaves. É uma aproximação: funciona bem para
// andar/atacar/inclinar, mas não substitui um rig de verdade (sem dedos,
// sem mandíbula/cauda/cabelo, capa e saia seguem o quadril).
//
// Convenções (iguais ao resto da cena): frente = +Z, pés em y=0, altura do
// personagem = `height` em metros. Lado direito = +X (mesma convenção do
// caçador procedural: rShoulder fica em +X), esquerdo = -X.
//
// Este arquivo é puro (sem React/three) para ser testável: GlbActor.tsx
// traduz ossos/pesos/pose para objetos three.

export type BoneName =
  | 'hips' | 'torso' | 'chest' | 'neck' | 'head'
  | 'shoulderL' | 'elbowL' | 'shoulderR' | 'elbowR'
  | 'thighL' | 'shinL' | 'thighR' | 'shinR';

export const BONE_ORDER: BoneName[] = [
  'hips', 'torso', 'chest', 'neck', 'head',
  'shoulderL', 'elbowL', 'shoulderR', 'elbowR',
  'thighL', 'shinL', 'thighR', 'shinR',
];

export const BONE_PARENT: Record<BoneName, BoneName | null> = {
  hips: null, torso: 'hips', chest: 'torso', neck: 'chest', head: 'neck',
  shoulderL: 'chest', elbowL: 'shoulderL',
  shoulderR: 'chest', elbowR: 'shoulderR',
  thighL: 'hips', shinL: 'thighL',
  thighR: 'hips', shinR: 'thighR',
};

/** Posições de repouso dos ossos, em frações da altura (x, y, z). */
export const BONE_REST: Record<BoneName, [number, number, number]> = {
  hips: [0, .52, 0],
  torso: [0, .62, 0],
  chest: [0, .74, 0],
  neck: [0, .84, 0],
  head: [0, .87, 0],
  // Pivôs perto do corpo real dos protagonistas (ombro ~.13H, cotovelo
  // ~.20H no caçador; parceira mais estreita): pivô longe do braço fazia
  // o balanço virar órbita e esticar a jaqueta/camisa em folha.
  shoulderL: [-.15, .82, 0],
  elbowL: [-.18, .62, 0],
  shoulderR: [.15, .82, 0],
  elbowR: [.18, .62, 0],
  thighL: [-.09, .52, 0],
  shinL: [-.095, .28, 0],
  thighR: [.09, .52, 0],
  shinR: [.095, .28, 0],
};

export function boneRestPositions(
  height: number,
  legBoneX?: number,
): Record<BoneName, [number, number, number]> {
  const out = {} as Record<BoneName, [number, number, number]>;
  for (const name of BONE_ORDER) {
    const [x, y, z] = BONE_REST[name];
    // Pivô da perna alinhado ao centro real da perna do modelo: o padrão
    // (±.09 da altura) serve para a postura aberta do caçador, mas a
    // parceira tem pernas estreitas (±.05) — com o pivô longe do centro
    // da perna, o balanço vira órbita e as pernas se cruzam ao andar.
    const isLeg = name.startsWith('thigh') || name.startsWith('shin');
    const bx = isLeg && legBoneX !== undefined ? Math.sign(x) * legBoneX : x;
    out[name] = [bx * height, y * height, z * height];
  }
  return out;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** Smoothstep que aceita a > b (transição decrescente). */
export const sstep = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Faixa vertical suave: sobe em [a,b], desce em [c,d]. */
const band = (t: number, a: number, b: number, c: number, d: number) =>
  sstep(a, b, t) * (1 - sstep(c, d, t));

export type SkinWeights = { index: [number, number, number, number]; weight: [number, number, number, number] };

/**
 * Pesos de skinning de um vértice já normalizado (pés em y=0, centrado em
 * x/z, altura total = `height`). Devolve até 4 influências somando 1.
 *
 * Heurística por região:
 * - cabeça/pescoço: topo do corpo, perto do eixo;
 * - braços: longe do eixo (|x| grande) na metade superior — cobre braços
 *   para baixo, em A ou em T; antebraço é a parte mais baixa/afastada;
 * - pernas: metade inferior, lado pelo sinal de x; centro baixo (capa,
 *   saia, barra de casaco) fica com o quadril em vez de rasgar entre pernas;
 * - tronco: faixas de altura hips/torso/chest com mistura suave.
 */
export function skinWeights(x: number, y: number, z: number, height: number): SkinWeights {
  const t = y / height; // altura relativa 0..1
  const ax = Math.abs(x) / height;
  const sideR = sstep(-.015, .015, x / height); // 1 = lado direito (+X)
  const sideL = 1 - sideR;
  const center = 1 - sstep(.05, .13, ax); // perto do eixo vertical

  // Braço: fora da elipse do tronco (rx~.10H, rz~.078H medidos nos GLBs
  // dos protagonistas) e acima da cintura. O limiar antigo (|x| .155-.235H)
  // quase nunca era alcançado: a parceira tem braços até .161H e o caçador
  // até .219H — resultado: braços colados no corpo (pedido do Paulo).
  // Gradiente largo de propósito: os modelos gerados têm braço fundido ao
  // tronco, e peso concentrado estica a roupa em folha ao girar o ombro.
  // Some acima do ombro (espingarda nas costas/cabelo não balançam) e
  // abaixo do quadril (barra de camisa/capa é quadril).
  const ellipse = Math.hypot(x / (.102 * height), z / (.078 * height));
  // Faixa inferior estreita de propósito: barra da jaqueta/camisa e
  // pochetes no quadril (t<.5, frente do corpo) NÃO são braço — com a
  // faixa antiga elas seguiam o cotovelo e viravam uma folha/prancha
  // puxada junto com a arma (prints do Paulo, 2026-12-12).
  const armBody = sstep(.07, .17, ax) * sstep(.85, 1.9, ellipse)
    * sstep(.49, .57, t) * (1 - sstep(.84, .905, t));
  // Mão/antebraço na frente do quadril (mãos no cinto/bolso na pose
  // gerada) segue o cotovelo, senão a mão fica e o antebraço estica.
  // Janela apertada na mão real (ax .07-.22, z bem à frente): pochete
  // e cinto ficam mais ao centro/atrás e não entram.
  const handFront = sstep(.07, .11, ax) * (1 - sstep(.17, .22, ax))
    * sstep(.47, .52, t) * (1 - sstep(.60, .65, t)) * sstep(.03, .07, z / height);
  const armness = Math.max(armBody, handFront * .85);
  // Antebraço: parte baixa do braço (braços p/ baixo) ou muito afastada (T/A).
  const fore = Math.max(sstep(.68, .57, t), sstep(.34, .44, ax));
  const upper = 1 - fore;

  // Perna: o quadril só segura a faixa central estreita (entrepernas/
  // capa). Antes `center` largo fazia o quadril segurar ~55% da coxa
  // alta: correndo, a coxa ficava e a canela girava sozinha até ficar
  // horizontal e esticada para trás (print do Paulo). Agora coxa/canela
  // dominam o corredor da perna e a transição do joelho centra no pivô.
  const legCenter = 1 - sstep(.022, .055, ax);
  const legness = 1 - sstep(.44, .52, t); // acaba no pivô do quadril (.52)
  const thighBand = sstep(.225, .325, t);
  const shinBand = 1 - thighBand;

  const scores: Record<BoneName, number> = {
    hips: band(t, .34, .46, .58, .68) * (0.35 + 0.65 * center)
      + legness * legCenter * .9, // capa/saia no centro segue o quadril
    torso: band(t, .52, .60, .68, .76),
    chest: band(t, .64, .72, .80, .87),
    neck: band(t, .79, .83, .86, .90) * (0.25 + 0.75 * center),
    head: sstep(.845, .885, t) * (0.2 + 0.8 * Math.max(center, 1 - armness)),
    shoulderL: armness * upper * sideL * 2.1,
    elbowL: armness * fore * sideL * 2.1,
    shoulderR: armness * upper * sideR * 2.1,
    elbowR: armness * fore * sideR * 2.1,
    thighL: legness * thighBand * sideL * (1 - legCenter * .55) * 2.3,
    shinL: legness * shinBand * sideL * (1 - legCenter * .55) * 2.3,
    thighR: legness * thighBand * sideR * (1 - legCenter * .55) * 2.3,
    shinR: legness * shinBand * sideR * (1 - legCenter * .55) * 2.3,
  };
  // Tronco não deve puxar vértice de braço/perna já classificado.
  const trunkDamp = (1 - armness * .92) * (1 - legness * (1 - legCenter) * .85);
  scores.torso *= trunkDamp;
  scores.chest *= (1 - armness * .92);
  scores.neck *= (1 - armness * .75);
  scores.head *= (1 - armness * .55);
  scores.hips *= (1 - armness * .6) * (1 - legness * (1 - legCenter) * .88);

  const ranked = BONE_ORDER
    .map(name => ({ name, score: scores[name] }))
    .filter(e => e.score > 1e-6)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);
  if (!ranked.length) ranked.push({ name: 'hips', score: 1 });
  const total = ranked.reduce((sum, e) => sum + e.score, 0);
  const index: SkinWeights['index'] = [0, 0, 0, 0];
  const weight: SkinWeights['weight'] = [0, 0, 0, 0];
  ranked.forEach((e, i) => {
    index[i] = BONE_ORDER.indexOf(e.name);
    weight[i] = e.score / total;
  });
  return { index, weight };
}

/** Osso dominante de um vértice (útil em testes e depuração). */
export function dominantBone(x: number, y: number, z: number, height: number): BoneName {
  const { index } = skinWeights(x, y, z, height);
  return BONE_ORDER[index[0]]!;
}

/**
 * Pesos de skinning com difusão laplaciana sobre a adjacência da malha.
 *
 * A semente é a heurística por região (skinWeights); a difusão suaviza
 * as transições entre ossos seguindo a superfície (vizinhos de verdade
 * na malha, não só proximidade no espaço), com ancoragem na semente
 * para não diluir mão/perna nos ossos do tronco. Avaliado em render
 * offline (modelos-3d/render_armas_corrida.py): semente só por
 * distância aos segmentos dos ossos foi PIOR (mão a 15-20 cm do cabo,
 * antebraço em folha — a malha gerada é fundida e a distância não
 * separa mão de pochete); difusão ancorada manteve a mão a ~5 cm do
 * cabo e suavizou as juntas. Custo único no carregamento (cacheado em
 * GlbActor): 6 iterações sobre as arestas (~0,25 s p/ 25 mil vértices
 * medido em desktop; sem custo por frame).
 * Sem índice (malha não-indexada), cai para a heurística pura.
 */
export function diffuseSkinWeights(
  positions: Float32Array,
  index: ArrayLike<number> | null,
  height: number,
  iterations = 6,
  alpha = .65,
): { skinIndex: Uint16Array; skinWeight: Float32Array } {
  const count = Math.floor(positions.length / 3);
  const bones = BONE_ORDER.length;
  const seed = new Float32Array(count * bones);
  for (let i = 0; i < count; i++) {
    const w = skinWeights(positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!, height);
    for (let k = 0; k < 4; k++) seed[i * bones + w.index[k]!] = w.weight[k]!;
  }
  let weights = seed;
  if (index && index.length >= 3 && iterations > 0) {
    // Adjacência CSR: 6 arestas dirigidas por triângulo.
    const degree = new Uint32Array(count);
    for (let f = 0; f + 2 < index.length; f += 3) {
      const a = index[f]!; const b = index[f + 1]!; const c = index[f + 2]!;
      if (a >= count || b >= count || c >= count) continue;
      degree[a]! += 2; degree[b]! += 2; degree[c]! += 2;
    }
    const offset = new Uint32Array(count + 1);
    for (let i = 0; i < count; i++) offset[i + 1] = offset[i]! + degree[i]!;
    const neighbors = new Uint32Array(offset[count]!);
    const cursor = offset.slice(0, count);
    const link = (a: number, b: number) => { neighbors[cursor[a]!++] = b; };
    for (let f = 0; f + 2 < index.length; f += 3) {
      const a = index[f]!; const b = index[f + 1]!; const c = index[f + 2]!;
      if (a >= count || b >= count || c >= count) continue;
      link(a, b); link(a, c); link(b, a); link(b, c); link(c, a); link(c, b);
    }
    let current = seed.slice();
    const avg = new Float32Array(count * bones);
    for (let iter = 0; iter < iterations; iter++) {
      avg.fill(0);
      for (let i = 0; i < count; i++) {
        const deg = degree[i]!;
        if (!deg) continue;
        const base = i * bones;
        for (let e = offset[i]!; e < offset[i + 1]!; e++) {
          const nb = neighbors[e]! * bones;
          for (let b = 0; b < bones; b++) avg[base + b]! += current[nb + b]!;
        }
        for (let b = 0; b < bones; b++) avg[base + b]! /= deg;
      }
      for (let i = 0; i < current.length; i++) {
        current[i] = (1 - alpha) * seed[i]! + alpha * avg[i]!;
      }
    }
    weights = current;
  }
  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  const ranked: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    ranked.length = 0;
    for (let b = 0; b < bones; b++) {
      const w = weights[i * bones + b]!;
      if (w > 1e-6) ranked.push([b, w]);
    }
    ranked.sort((a, b) => b[1] - a[1]);
    const top = ranked.slice(0, 4);
    if (!top.length) top.push([0, 1]);
    const total = top.reduce((sum, e) => sum + e[1], 0);
    top.forEach(([bone, w], k) => {
      skinIndex[i * 4 + k] = bone;
      skinWeight[i * 4 + k] = w / total;
    });
  }
  return { skinIndex, skinWeight };
}

/**
 * Valores de um atributo de geometria como Float32, desquantizando.
 *
 * GLBs otimizados (KHR_mesh_quantization) trazem posição como int16
 * normalizado (-1..1) com a escala real no nó. Escrever a posição já
 * normalizada para metros de volta nesse atributo estoura o int16:
 * qualquer coordenada > 1 m vira negativa (wrap) e o modelo "explode"
 * em cone/borrão — foi o bug dos prints do Paulo (a parceira, cuja
 * altura alvo é 1,68 m; o caçador escapava porque, centrado, nenhuma
 * coordenada passava de 1). Por isso o GlbActor converte os atributos
 * quantizados para float ANTES de aplicar a matriz de normalização.
 */
export function floatAttributeValues(attr: {
  count: number;
  itemSize: number;
  getComponent: (index: number, component: number) => number;
}): Float32Array {
  const out = new Float32Array(attr.count * attr.itemSize);
  for (let i = 0; i < attr.count; i++) {
    for (let c = 0; c < attr.itemSize; c++) {
      out[i * attr.itemSize + c] = attr.getComponent(i, c);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Descruzar pernas da pose gerada (parceira: referência com pernas
// cruzadas em tesoura — coxa esquerda à frente vira canela atrás, e as
// pernas convergem para o centro). Andando com skinning por região, isso
// vira perna cruzada o tempo todo; o Paulo pediu pernas normais.
//
// Correção na geometria já normalizada (pés em y=0, altura = height):
// mede o centroide de cada perna em faixas de altura e desloca os
// vértices da faixa para uma linha central reta (x = ±legBoneX·height,
// z ≈ 0), preservando a forma da perna (deslocamento rígido por faixa,
// suavizado entre faixas e sumindo no quadril). Só abaixo do quadril e
// perto do eixo — camisa/cabelo/braços não são tocados.
// ---------------------------------------------------------------------------
export function uncrossLegs(
  positions: Float32Array,
  height: number,
  legBoneX = .05,
): void {
  const binH = .04 * height;
  const binCount = Math.ceil(.56 * height / binH);
  // Centroide por faixa e lado (só vértices plausíveis de perna).
  const sums = new Float64Array(binCount * 2 * 3); // [bin][side][x,z,n]
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]!; const y = positions[i + 1]!; const z = positions[i + 2]!;
    if (y >= .56 * height || Math.abs(x) > .14 * height) continue;
    const bin = Math.min(binCount - 1, Math.floor(y / binH));
    const side = x < 0 ? 0 : 1;
    const o = (bin * 2 + side) * 3;
    sums[o] = sums[o]! + x; sums[o + 1] = sums[o + 1]! + z; sums[o + 2] = sums[o + 2]! + 1;
  }
  const centers: ([number, number] | null)[][] = [];
  for (let bin = 0; bin < binCount; bin++) {
    centers.push([0, 1].map(side => {
      const o = (bin * 2 + side) * 3;
      const n = sums[o + 2]!;
      return n > 8 ? [sums[o]! / n, sums[o + 1]! / n] as [number, number] : null;
    }));
  }
  // Preenche faixas vazias e suaviza entre vizinhas (sem degrau na malha).
  for (let side = 0; side < 2; side++) {
    let last: [number, number] = [side === 0 ? -legBoneX * height : legBoneX * height, 0];
    for (let bin = 0; bin < binCount; bin++) {
      const c = centers[bin]![side];
      if (c) last = c; else centers[bin]![side] = last;
    }
    for (let pass = 0; pass < 2; pass++) {
      const prev = centers.map(row => row[side]!);
      for (let bin = 0; bin < binCount; bin++) {
        const a = prev[Math.max(0, bin - 1)]!; const b = prev[bin]!;
        const c = prev[Math.min(binCount - 1, bin + 1)]!;
        centers[bin]![side] = [(a[0] + 2 * b[0] + c[0]) / 4, (a[1] + 2 * b[1] + c[1]) / 4];
      }
    }
  }
  // Reconstrução forte (a versão suave não bastou no aparelho): cada
  // vértice abaixo do quadril é remapeado para a linha central reta da
  // sua perna (x = ±legBoneX·height, z = 0), preservando o deslocamento
  // local dentro da perna. Peso cheio até o meio da coxa, some no quadril.
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]!; const y = positions[i + 1]!; const z = positions[i + 2]!;
    const t = y / height;
    if (t >= .56 || Math.abs(x) > .16 * height) continue;
    const w = sstep(.56, .46, t);
    if (w <= 0) continue;
    const bin = Math.min(binCount - 1, Math.floor(y / binH));
    const blendR = sstep(-.012 * height, .012 * height, x);
    let nx = 0; let nz = 0;
    for (const side of [0, 1] as const) {
      const share = side === 1 ? blendR : 1 - blendR;
      if (share <= 0) continue;
      const [cx, cz] = centers[bin]![side]!;
      const targetX = (side === 1 ? legBoneX : -legBoneX) * height;
      nx += share * (targetX + (x - cx) * .92);
      nz += share * ((z - cz) * .92);
    }
    positions[i] = x + (nx - x) * w;
    positions[i + 2] = z + (nz - z) * w;
  }
}

// ---------------------------------------------------------------------------
// Normalização: caixa envolvente (já girada pelo yawOffset) -> escala +
// deslocamento tais que p' = (p - [cx, minY, cz]) * scale, ou seja, pés no
// chão (y=0), centrado em x/z e com a altura (ou comprimento) alvo.
// ---------------------------------------------------------------------------
export type NormalizeOptions = {
  /** Altura alvo em metros (personagens). */
  height: number;
  /** Se definido, escala pelo comprimento em z em vez da altura (carro). */
  fitLength?: number;
};
export type NormalizeTransform = {
  scale: number;
  /** Centro/min a subtrair antes de escalar: [cx, minY, cz]. */
  subtract: [number, number, number];
  /** Dimensões finais em metros. */
  size: [number, number, number];
};

export function normalizeTransform(
  min: [number, number, number],
  max: [number, number, number],
  opts: NormalizeOptions,
): NormalizeTransform {
  const size: [number, number, number] = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const basis = opts.fitLength !== undefined ? size[2] : size[1];
  const target = opts.fitLength !== undefined ? opts.fitLength : opts.height;
  const scale = basis > 1e-9 ? target / basis : 1;
  return {
    scale,
    subtract: [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2],
    size: [size[0] * scale, size[1] * scale, size[2] * scale],
  };
}

// ---------------------------------------------------------------------------
// Pose normalizada: os atores convertem seu estado (Monster, NPC, sim) para
// estes parâmetros 0..1 e applyPose traduz para rotações dos ossos, com os
// mesmos sinais das juntas procedurais (rotation.x negativo = membro para a
// frente, canela dobra para trás com x positivo etc.).
// ---------------------------------------------------------------------------
export type ArmPose = 'down' | 'apose' | 'tpose';

export type GlbPose = {
  /** Fase da passada (radianos, avança com o movimento). */
  phase?: number;
  /** Amplitude da passada 0..1 (0 = parado). */
  amp?: number;
  /** Inclinação do tronco para a frente (radianos). */
  lean?: number;
  /** Ataque 0..1 (braços alcançam à frente, tronco avança). */
  attack?: number;
  /** Investida/deslize 0..1 (tronco inclina, braços abrem). */
  dash?: number;
  /** Espasmo/contorção 0..1 (cabeça e tronco tremem). */
  spasm?: number;
  /** No ar 0..1 (pernas dobradas, braços abertos). */
  airborne?: number;
  /** Deslocamento vertical extra do quadril (metros). */
  bob?: number;
  /** Inclinação lateral da cabeça (radianos). */
  headTilt?: number;
  /** Giro da cabeça (radianos). */
  headYaw?: number;
  /** Abertura lateral dos braços 0..1. */
  armSpread?: number;
  /** Agachamento 0..1. */
  crouch?: number;
  /** Giro do tronco (radianos) — mira com arma, por exemplo. */
  twist?: number;
  /** Suaviza membros 0..1 (1 = balanço cheio). Modelos gerados com mãos
   *  nos bolsos/quadril deformam feio com skinning por região: parceira e
   *  caçador usam ~.4 — corpo inteiro balança, membros quase rígidos. */
  soft?: number;
  /** Suaviza só as pernas (padrão: mesmo valor de `soft`). Pernas
   *  reconstruídas (legs.ts) articulam de verdade: parceira usa
   *  soft baixo nos braços (mãos nos bolsos) e legSoft 1. */
  legSoft?: number;
  /** Pose explícita dos braços [ombroX, ombroZ, cotoveloX, cotoveloZ?,
   *  ombroY?] por lado. Quando presente, substitui balanço/ataque
   *  genéricos daquele lado (poses por arma do caçador). */
  armR?: [number, number, number, number?, number?];
  armL?: [number, number, number, number?, number?];
  /** Relógio em segundos p/ vida idle: respiração, micro-movimentos de
   *  cabeça/ombros e transferência de peso quando parado. */
  time?: number;
  /** Multiplicador do balanço dos braços ao andar (1 = padrão). Os
   *  protagonistas usam >1: braço fundido ao tronco no GLB precisa de
   *  giro maior p/ o balanço aparecer sem deformar. */
  armSwing?: number;
};

/** Amplitude da passada (0..1) casada com a velocidade real: andar
 *  1,7 m/s -> ~.57, correr 4,3 m/s -> ~.92. */
export function gaitAmp(speed: number): number {
  return clamp(speed <= .05 ? 0 : .34 + speed * .135, 0, .95);
}

/**
 * Velocidade angular da fase da passada (rad/s) sem deslizar: o ciclo
 * cobre duas passadas de 2·perna·sin(balanço efetivo) — coxa gira
 * .52·amp em applyPose, mas a flexão do joelho alonga o alcance do pé
 * (efetivo ~.58·amp) e a perna tem ~.52 da altura. Andar 1,7 m/s
 * (amp .57, H 1,86) -> ~8,5 rad/s; correr 4,3 -> ~13,7 rad/s.
 */
export function gaitPhaseRate(speed: number, height: number, amp: number): number {
  if (speed <= .05 || amp <= .01) return 0;
  const cycle = 4 * .52 * height * Math.sin(.58 * amp);
  return Math.min(16, 2 * Math.PI * speed / Math.max(.3, cycle));
}

export type BoneLike = {
  rotation: { x: number; y: number; z: number; set: (x: number, y: number, z: number) => void };
  position: { x: number; y: number; z: number };
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function applyPose(
  bones: Record<BoneName, BoneLike>,
  pose: GlbPose,
  height: number,
  armPose: ArmPose = 'down',
): void {
  const phase = pose.phase ?? 0;
  const amp = clamp(pose.amp ?? 0, 0, 1);
  const lean = pose.lean ?? 0;
  const attack = clamp(pose.attack ?? 0, 0, 1);
  const dash = clamp(pose.dash ?? 0, 0, 1);
  const spasm = clamp(pose.spasm ?? 0, 0, 1);
  const air = clamp(pose.airborne ?? 0, 0, 1);
  const spread = clamp(pose.armSpread ?? 0, 0, 1);
  const crouch = clamp(pose.crouch ?? 0, 0, 1);
  const soft = clamp(pose.soft ?? 1, .1, 1);
  const legSoft = clamp(pose.legSoft ?? soft, .1, 1);
  const swing = Math.sin(phase) * amp;
  const spasmWave = Math.sin(phase * 7.3) * Math.sin(phase * 2.9) * spasm;
  const rest = boneRestPositions(height);
  // Vida idle (pose.time): respiração no peito/ombros, cabeça vagando
  // devagar e peso trocando de perna — some conforme a passada assume.
  const time = pose.time ?? 0;
  const idle = pose.time !== undefined ? 1 - Math.min(1, amp * 1.6) : 0;
  const breathe = Math.sin(time * 1.55) * idle;
  const weightShift = Math.sin(time * .45) * idle;

  const hips = bones.hips;
  hips.position.y = rest.hips[1]
    + Math.abs(Math.cos(phase)) * .035 * height * amp
    + (pose.bob ?? 0) - crouch * .09 * height;
  // Quadril balança lateral com a passada; parado, transfere o peso.
  hips.position.x = swing * .018 * height + weightShift * .012 * height;
  hips.rotation.set(lean * .35 + crouch * .3, swing * .09,
    swing * .055 + weightShift * .035 + spasmWave * .06);

  bones.torso.rotation.set(
    lean * .65 + attack * .30 + dash * .22 + crouch * .35 + breathe * .012,
    (pose.twist ?? 0) - swing * .11, spasmWave * .05 - weightShift * .02);
  bones.chest.rotation.set(
    lean * .45 + attack * .22 + dash * .16 + breathe * .022,
    (pose.twist ?? 0) * .6 - swing * .075, spasmWave * .04);
  bones.neck.rotation.set(-lean * .5 - attack * .12, (pose.headYaw ?? 0) * .4, 0);
  bones.head.rotation.set(
    -lean * .55 - attack * .18 + Math.sin(phase * 1.7) * .03 * (1 - amp)
      + breathe * .01 + Math.sin(time * .61) * .018 * idle,
    (pose.headYaw ?? 0) * .8 + Math.sin(phase * .9) * .05 * (1 - amp)
      + Math.sin(time * .37) * .07 * idle,
    (pose.headTilt ?? 0) + spasmWave * .3 + swing * .03
      + Math.sin(time * .53) * .022 * idle);

  // Braços: o eixo do balanço depende da pose em que o modelo foi gerado.
  // down: balanço em rotation.x; tpose (braços horizontais): em rotation.z;
  // apose: mistura dos dois. Ataque sempre alcança à frente (x negativo
  // quando o braço desce; em T, gira o braço horizontal para a frente em y).
  const tMix = armPose === 'tpose' ? 1 : armPose === 'apose' ? .45 : 0;
  for (const side of [-1, 1] as const) {
    const shoulder = side < 0 ? bones.shoulderL : bones.shoulderR;
    const elbow = side < 0 ? bones.elbowL : bones.elbowR;
    const explicit = side < 0 ? pose.armL : pose.armR;
    if (explicit) {
      shoulder.rotation.set(explicit[0], explicit[4] ?? 0, explicit[1]);
      elbow.rotation.set(explicit[2], 0, explicit[3] ?? 0);
      continue;
    }
    const armSwing = (side < 0 ? -swing : swing) * .58 * soft
      * clamp(pose.armSwing ?? 1, .2, 2); // contralateral à perna
    const reach = -attack * 1.25 - dash * .35;
    shoulder.rotation.set(
      (armSwing + reach) * (1 - tMix) + air * -.5 * (1 - tMix),
      reach * tMix * side * -1,
      side * (.08 + spread * .55 + attack * .3 + dash * .3 + air * .5)
        + armSwing * tMix * side + side * breathe * .014);
    elbow.rotation.set(
      (-.16 * soft - attack * .3 - amp * soft * Math.max(0, side < 0 ? swing : -swing) * .3) * (1 - tMix * .6),
      -.3 * tMix * side * (0.4 + attack),
      side * spasmWave * .08);
  }

  for (const side of [-1, 1] as const) {
    const thigh = side < 0 ? bones.thighL : bones.thighR;
    const shin = side < 0 ? bones.shinL : bones.shinR;
    // Coxa com amplitude contida correndo (amp .92 -> ~27° p/ cada lado;
    // .62·amp virava espacate) e joelho com pico logo após a saída do
    // pé, estendendo antes do apoio: o desenho antigo (pico tardio de
    // .8·amp) somava coxa p/ trás + canela até ~75° da vertical — a
    // perna horizontal/esticada do print. u = fase local da perna
    // (sin(u) > 0 = coxa para trás).
    const u = phase + (side < 0 ? 0 : Math.PI);
    const legSwing = Math.sin(u) * amp * .52 * legSoft;
    const knee = Math.pow(Math.max(0, Math.sin(u - .30)), 1.6) * .62 * amp * legSoft + .03;
    thigh.rotation.set(
      legSwing * (1 - air) + (side < 0 ? -.55 : .3) * air - crouch * .7 - attack * .12,
      0, side * (.02 + air * .12));
    shin.rotation.set(
      knee * (1 - air)
        + (side < 0 ? .95 : .45) * air + crouch * 1.0,
      0, 0);
  }
}
