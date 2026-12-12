// Pernas reconstruídas do zero (parceira) — pedido explícito do Paulo:
// "a perna dela torta isso deve ser da textura cara refaça a das pernas dela".
//
// O GLB da parceira (figurine sem textura, cores projetadas) traz as pernas
// cruzadas em tesoura da referência e a textura riscada nas pernas. Os
// descruzamentos anteriores (uncrossLegs) deslocavam a malha torta, mas a
// forma/textura continuavam as da pose cruzada. Aqui a parte inferior é
// SUBSTITUÍDA: os triângulos originais abaixo do quadril são recortados
// (cropLegTriangles) e entram pernas novas geradas por código — coxa,
// canela e bota proporcionais, retas e separadas, com cor limpa por
// vértice (jeans azul com costura/desbotado suave, bota marrom de cadarço
// com solado), casando com a cintura/cinto/fivela que ficam do modelo.
//
// Pesos de skinning explícitos por faixa (quadril→coxa→canela): a perna
// balança como membro rígido articulado no joelho, sem torção nem
// cruzamento; parada, fica lado a lado. Um tampo de pelve (jeans, osso
// quadril) fecha o vão do recorte entre as coxas.
//
// Arquivo puro (sem React/three), como skin.ts: GlbActor traduz para
// BufferGeometry + MeshStandardMaterial com vertexColors. As cores são
// sRGB 0..1; quem monta o material converte para o espaço linear.
import { BONE_ORDER, sstep, type BoneName } from './skin.ts';

export type LegsGeometry = {
  positions: Float32Array;
  /** Cores sRGB 0..1 por vértice (jeans/bota limpos, sem riscado). */
  colors: Float32Array;
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
  index: Uint32Array;
};

/** Altura relativa do recorte: abaixo da barra da camisa/mãos nos bolsos
 *  (t≈.46) e acima de onde as pernas originais se cruzam. */
export const LEG_CUT_T = .47;
/** |x| máximo (fração da altura) do recorte: poupa as pontas laterais da
 *  camisa xadrez, que descem fora desse corredor. */
export const LEG_CUT_MAX_X = .135;
/** Centro de cada perna nova (fração da altura) — casa com o quadril do
 *  modelo (largura externa ±.166 m a 1,68 m) e com o pivô dos ossos. */
export const LEG_CENTER_X = .052;
const LEG_CENTER_Z = -.008;

type RGB = [number, number, number];
const rgb = (hex: number): RGB => [
  ((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255,
];
const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t,
];
const scale = (a: RGB, t: number): RGB => [a[0] * t, a[1] * t, a[2] * t];

// Jeans azul médio da referência (frente desbotada, laterais mais fundas),
// costura ocre, couro marrom da bota e solado escuro.
const JEANS = rgb(0x2b4560);
const JEANS_FADE = rgb(0x4e6d90);
const JEANS_DARK = rgb(0x1d2f45);
const STITCH = rgb(0xc08a4a);
const BOOT = rgb(0x5d3a22);
const BOOT_DARK = rgb(0x3c2415);
const LACE = rgb(0x2a1a0e);
const SOLE = rgb(0x241a12);

/**
 * Recorta os triângulos da malha original abaixo do quadril.
 * Devolve os índices mantidos (triângulos inteiros) e quantos saíram.
 * Só sai o corredor das pernas (y < corte e |x| < corredor): barra da
 * camisa, mãos nos bolsos, cabelo e tronco ficam intactos.
 */
export function cropLegTriangles(
  positions: Float32Array,
  index: ArrayLike<number> | null,
  height: number,
  cutT = LEG_CUT_T,
  maxX = LEG_CUT_MAX_X,
): { kept: Uint32Array; removed: number } {
  const triCount = index ? Math.floor(index.length / 3) : Math.floor(positions.length / 9);
  const kept: number[] = [];
  let removed = 0;
  for (let tri = 0; tri < triCount; tri++) {
    let cx = 0; let minY = Infinity;
    for (let k = 0; k < 3; k++) {
      const vi = index ? index[tri * 3 + k]! : tri * 3 + k;
      cx += positions[vi * 3]!;
      minY = Math.min(minY, positions[vi * 3 + 1]!);
    }
    cx /= 3;
    // Qualquer vértice abaixo do corte sai: triângulo longo cruzando o
    // plano viraria franja rasgada pendurada no quadril.
    if (minY < cutT * height && Math.abs(cx) < maxX * height) { removed++; continue; }
    for (let k = 0; k < 3; k++) kept.push(index ? index[tri * 3 + k]! : tri * 3 + k);
  }
  return { kept: new Uint32Array(kept), removed };
}

// Perfil da perna (jeans skinny): [t, raioX, raioZ, deslocamentoZ] em
// frações da altura. Coxa cheia casando com o quadril, joelho, panturrilha,
// tornozelo fino entrando na bota. O topo (t=.54) fica dentro do corpo.
const JEANS_PROFILE: [number, number, number, number][] = [
  [.540, .0520, .053, 0],
  [.500, .0510, .052, 0],
  [.460, .0495, .051, 0],
  [.420, .0465, .048, .001],
  [.380, .0425, .044, .001],
  [.340, .0395, .041, .002],
  [.305, .0365, .038, .003], // joelho
  [.270, .0345, .036, -.001],
  [.230, .0355, .0385, -.006], // panturrilha
  [.195, .0305, .032, -.004],
  [.165, .0280, .029, -.001], // barra sobre a bota
  [.150, .0270, .028, 0],
];
// Cano da bota (couro, um pouco mais largo que o tornozelo do jeans).
const BOOT_PROFILE: [number, number, number, number][] = [
  [.155, .0300, .0320, 0],
  [.130, .0310, .0330, 0],
  [.100, .0315, .0335, 0],
  [.070, .0320, .0340, .001],
  [.045, .0330, .0350, .002],
  [.025, .0335, .0355, .003],
];

function profileAt(profile: [number, number, number, number][], t: number) {
  if (t >= profile[0]![0]) return profile[0]!;
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1]!; const b = profile[i]!;
    if (t >= b[0]) {
      const f = (a[0] - t) / (a[0] - b[0]);
      return [t,
        a[1] + (b[1] - a[1]) * f,
        a[2] + (b[2] - a[2]) * f,
        a[3] + (b[3] - a[3]) * f] as [number, number, number, number];
    }
  }
  return profile[profile.length - 1]!;
}

/** Cor do jeans num ponto da perna: desbotado na frente, fundo nas
 *  laterais, costura ocre tracejada na lateral externa, vinco interno. */
function jeansColor(angle: number, t: number, side: number): RGB {
  // angle: 0 = frente (+Z), ±PI/2 = laterais, PI = trás.
  const front = Math.max(0, Math.cos(angle));
  const fadeZone = sstep(.14, .30, t) * (1 - sstep(.44, .54, t));
  let color = mix(JEANS, JEANS_FADE, front * front * (.35 + .45 * fadeZone));
  color = mix(color, JEANS_DARK, Math.abs(Math.sin(angle)) * .35); // laterais
  color = mix(color, JEANS_DARK, Math.max(0, -Math.cos(angle)) * .25); // trás
  // Fios verticais sutis do denim (regulares, sem riscado aleatório).
  color = scale(color, 1 + Math.sin(angle * 36) * .008);
  // Costura externa tracejada e costura interna escura.
  const outer = Math.abs(Math.abs(angle) - Math.PI / 2) < .07
    && Math.sign(Math.sin(angle)) === side;
  const inner = Math.abs(Math.abs(angle) - Math.PI / 2) < .07
    && Math.sign(Math.sin(angle)) !== side;
  if (outer && Math.sin(t * 340) > .1) color = mix(color, STITCH, .45);
  if (inner) color = mix(color, JEANS_DARK, .6);
  // Barra da calça sobre a bota: faixa um tom mais funda.
  if (t < .168) color = mix(color, JEANS_DARK, .35);
  return color;
}

/** Cor da bota: couro marrom, painel de cadarço na frente com travessões. */
function bootColor(angle: number, t: number): RGB {
  const front = Math.cos(angle);
  let color = mix(BOOT, BOOT_DARK, Math.abs(Math.sin(angle)) * .45
    + Math.max(0, -front) * .3);
  color = scale(color, 1 + Math.sin(angle * 24 + t * 40) * .006);
  // Painel frontal escuro + cadarços horizontais regulares.
  if (front > .72) {
    color = mix(color, BOOT_DARK, .55);
    const laceBand = Math.sin(t * 620) > .25;
    if (front > .86 && laceBand) color = mix(color, LACE, .85);
  }
  // Tira/fivela do cano (referência tem correia no topo da bota).
  if (t > .132 && t < .150) color = mix(color, BOOT_DARK, .5);
  return color;
}

class Builder {
  positions: number[] = [];
  colors: number[] = [];
  skinIndex: number[] = [];
  skinWeight: number[] = [];
  index: number[] = [];

  vertex(
    x: number, y: number, z: number, color: RGB,
    weights: [BoneName, number][],
  ): number {
    this.positions.push(x, y, z);
    this.colors.push(color[0], color[1], color[2]);
    const idx = [0, 0, 0, 0]; const w = [0, 0, 0, 0];
    const total = weights.reduce((sum, [, v]) => sum + v, 0) || 1;
    weights.slice(0, 4).forEach(([bone, v], i) => {
      idx[i] = BONE_ORDER.indexOf(bone); w[i] = v / total;
    });
    this.skinIndex.push(...idx);
    this.skinWeight.push(...w);
    return this.positions.length / 3 - 1;
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.index.push(a, b, c, a, c, d);
  }
}

/** Pesos da perna por altura: quadril no topo (dentro do corpo), coxa até
 *  o joelho, canela abaixo — transição suave só nas juntas. */
function legWeights(t: number, side: number): [BoneName, number][] {
  const thigh: BoneName = side < 0 ? 'thighL' : 'thighR';
  const shin: BoneName = side < 0 ? 'shinL' : 'shinR';
  const hipW = sstep(.455, .535, t);
  const shinW = sstep(.315, .245, t);
  return [['hips', hipW], [thigh, (1 - hipW) * (1 - shinW)], [shin, (1 - hipW) * shinW]];
}

const SEGMENTS = 28;

/** Tubo elíptico ao longo do perfil (anéis finos p/ cadarço/costura). */
function loft(
  b: Builder, height: number, side: number,
  profile: [number, number, number, number][],
  colorAt: (angle: number, t: number) => RGB,
  step = .0075,
): void {
  const tTop = profile[0]![0]; const tBottom = profile[profile.length - 1]![0];
  const rings: number[][] = [];
  for (let t = tTop; t >= tBottom - 1e-9; t -= step) {
    const tt = Math.max(t, tBottom);
    const [, rx, rz, dz] = profileAt(profile, tt);
    const ring: number[] = [];
    for (let i = 0; i <= SEGMENTS; i++) {
      const angle = (i / SEGMENTS) * Math.PI * 2; // 0 = frente
      const x = side * LEG_CENTER_X * height + Math.sin(angle) * rx * height;
      const z = (LEG_CENTER_Z + dz) * height + Math.cos(angle) * rz * height;
      ring.push(b.vertex(x, tt * height, z, colorAt(angle > Math.PI ? angle - Math.PI * 2 : angle, tt),
        legWeights(tt, side)));
    }
    rings.push(ring);
    if (tt <= tBottom + 1e-9) break;
  }
  for (let r = 1; r < rings.length; r++) {
    for (let i = 0; i < SEGMENTS; i++) {
      b.quad(rings[r - 1]![i]!, rings[r]![i]!, rings[r]![i + 1]!, rings[r - 1]![i + 1]!);
    }
  }
  // Tampa inferior (dentro da bota/jeans, só fecha a malha).
  const [, , , dz] = profileAt(profile, tBottom);
  const center = b.vertex(side * LEG_CENTER_X * height, tBottom * height,
    (LEG_CENTER_Z + dz) * height, colorAt(0, tBottom), legWeights(tBottom, side));
  const last = rings[rings.length - 1]!;
  for (let i = 0; i < SEGMENTS; i++) b.index.push(center, last[i + 1]!, last[i]!);
}

/** Pé da bota: loft ao longo de z (calcanhar→biqueira arredondada) +
 *  solado grosso escuro por baixo, como a bota da referência. */
function bootFoot(b: Builder, height: number, side: number): void {
  const shin: BoneName = side < 0 ? 'shinL' : 'shinR';
  const cx = side * LEG_CENTER_X * height;
  // [z, meia-largura, altura do topo] em frações da altura.
  const sections: [number, number, number][] = [
    [-.046, .025, .042], [-.038, .031, .054], [-.016, .033, .060],
    [.008, .033, .055], [.034, .032, .047], [.058, .030, .039],
    [.078, .026, .032], [.090, .018, .025], [.095, .008, .017],
  ];
  const soleTop = .020;
  const build = (yBase: number, widen: number, color: (z: number, top: boolean) => RGB) => {
    const rings: number[][] = [];
    for (const [z, halfW, top] of sections) {
      const ring: number[] = [];
      const topY = yBase > 0 ? top : soleTop;
      // Seção em U invertido: do chão de um lado ao topo e ao chão do outro.
      for (let i = 0; i <= SEGMENTS / 2; i++) {
        const a = (i / (SEGMENTS / 2)) * Math.PI; // 0..PI
        const x = cx + Math.cos(a) * (halfW + widen) * height;
        const y = (yBase + Math.sin(a) ** .72 * (topY - yBase)) * height;
        ring.push(b.vertex(x, y, (LEG_CENTER_Z + z) * height,
          color(z, Math.sin(a) > .85), [[shin, 1]]));
      }
      rings.push(ring);
    }
    for (let r = 1; r < rings.length; r++) {
      for (let i = 0; i < SEGMENTS / 2; i++) {
        b.quad(rings[r - 1]![i]!, rings[r - 1]![i + 1]!, rings[r]![i + 1]!, rings[r]![i]!);
      }
    }
    // Fecha a sola por baixo (faixa entre as bordas do U).
    for (let r = 1; r < rings.length; r++) {
      const a = rings[r - 1]!; const bRing = rings[r]!;
      b.quad(a[0]!, bRing[0]!, bRing[bRing.length - 1]!, a[a.length - 1]!);
    }
    // Fecha calcanhar e biqueira com leques.
    for (const [ring, flip] of [[rings[0]!, false], [rings[rings.length - 1]!, true]] as const) {
      const mid = ring[Math.floor(ring.length / 2)]!;
      for (let i = 0; i + 1 < ring.length; i++) {
        if (flip) b.index.push(mid, ring[i]!, ring[i + 1]!);
        else b.index.push(mid, ring[i + 1]!, ring[i]!);
      }
    }
  };
  // Solado primeiro (mais largo, escuro), couro por cima.
  build(0, .0035, () => SOLE);
  build(soleTop * .55, 0, (z, top) => {
    let color = mix(BOOT, BOOT_DARK, .25);
    // Cadarço sobre o peito do pé: travessões escuros no topo.
    if (top && z > -.01 && z < .055 && Math.sin(z * 900) > 0) color = mix(color, LACE, .8);
    if (z > .075) color = mix(color, BOOT_DARK, .35); // biqueira
    return color;
  });
}

/** Tampo da pelve em jeans: fecha o recorte entre as coxas e casa com o
 *  quadril original (largura/frente/costas medidos no modelo). */
function pelvisCap(b: Builder, height: number): void {
  const cy = .490; const rx = .104; const ry = .056; const rz = .057;
  const cz = -.014;
  const rings: number[][] = [];
  const latSteps = 12;
  for (let j = 0; j <= latSteps; j++) {
    const phi = (j / latSteps) * Math.PI; // topo→baixo
    const ring: number[] = [];
    for (let i = 0; i <= SEGMENTS; i++) {
      const angle = (i / SEGMENTS) * Math.PI * 2;
      const x = Math.sin(phi) * Math.sin(angle) * rx * height;
      const y = (cy + Math.cos(phi) * ry) * height;
      const z = (cz + Math.sin(phi) * Math.cos(angle) * rz) * height;
      // Jeans com costura central na frente (zíper) e desbotado leve.
      const a = angle > Math.PI ? angle - Math.PI * 2 : angle;
      let color = mix(JEANS, JEANS_DARK, Math.abs(Math.sin(a)) * .3);
      if (Math.abs(a) < .06 && y / height < .52) color = mix(color, JEANS_DARK, .65);
      if (Math.abs(Math.abs(a) - .16) < .035 && y / height < .52
        && Math.sin(y / height * 300) > 0) color = mix(color, STITCH, .55);
      ring.push(b.vertex(x, y, z, color, [['hips', 1]]));
    }
    rings.push(ring);
  }
  for (let j = 1; j < rings.length; j++) {
    for (let i = 0; i < SEGMENTS; i++) {
      b.quad(rings[j - 1]![i]!, rings[j]![i]!, rings[j]![i + 1]!, rings[j - 1]![i + 1]!);
    }
  }
}

/**
 * Pernas novas completas (as duas + tampo da pelve), pés em y=0, frente
 * +Z, na altura alvo. Retas, separadas e proporcionais ao modelo.
 */
export function buildLegsGeometry(height: number): LegsGeometry {
  const b = new Builder();
  pelvisCap(b, height);
  for (const side of [-1, 1] as const) {
    loft(b, height, side, JEANS_PROFILE, (angle, t) => jeansColor(angle, t, side));
    loft(b, height, side, BOOT_PROFILE, bootColor, .005);
    bootFoot(b, height, side);
  }
  return {
    positions: new Float32Array(b.positions),
    colors: new Float32Array(b.colors),
    skinIndex: new Uint16Array(b.skinIndex),
    skinWeight: new Float32Array(b.skinWeight),
    index: new Uint32Array(b.index),
  };
}
