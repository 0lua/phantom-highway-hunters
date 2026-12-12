// Demônio possuído remodelado a partir da referência do dono (frente/costas),
// com acabamento esculpido: homem enorme e muito musculoso — ombros/braços/
// trapézio gigantes, pescoço curto e grosso, cabeça relativamente pequena —
// pele clara, cabelo preto bem curto (topo achatado, laterais raspadas),
// sobrancelhas grossas franzidas, olhos TOTALMENTE NEGROS de possuído com
// fumacinha vermelha subindo dos olhos, nariz largo, dentes cerrados à
// mostra, mandíbula quadrada, orelhas aparentes, regata vermelha de gola
// em U, cinto preto largo de fivela prateada retangular grande, calça
// marrom escura larga com vinco/dobras e botas pretas de combate altas com
// cadarços e sola grossa. Costas: regata vermelha, trapézio/nuca, fumaça
// vista de trás, cinto, calça e botas.
//
// Geometria suave esculpida (lofts de perfil, músculos em teardrop
// deformados por vértice, tubos afunilados para dedos/veias/cadarços,
// normais suaves, sombreamento por vértice) e materiais PBR com textura
// procedural de tecido/couro/pele/cabelo — nenhuma primitiva aparente,
// nenhum flatShading. Peças fundidas por material: poucos draw calls,
// bem abaixo de ~25 mil triângulos.
//
// Comportamento/interface inalterados: mesmo draw(m) do antigo Demon
// (cambaleio em espasmos, cabeça torta, passos pesados, ataque de braços),
// mesma assinatura { palette } para o Monsters.tsx. Círculo de sal e
// fraqueza à água benta são lógica da simulação (engine/bestiário) e não
// mudam aqui. Cores locais fiéis à referência em qualquer tema.
import { forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import {
  AdditiveBlending, BufferGeometry, CatmullRomCurve3, DataTexture, DoubleSide,
  Euler, Float32BufferAttribute, Group, Matrix4, Mesh, MeshBasicMaterial,
  Quaternion, RepeatWrapping, SRGBColorSpace, Vector3,
} from 'three';
import { terrainHeight } from '../sim/content';
import type { Monster } from '../sim/engine';
import type { CreatureRigHandle } from './Werewolf';
import type { Palette } from './palette';
import type { Vec3 } from './rig';
import { GlbActor, type GlbActorHandle } from './glb/GlbActor';
import { GlbBoundary } from './glb/GlbBoundary';
import { hasGlbModel } from './glb/models';

// ===== Kit de escultura procedural (suave, sem primitivas aparentes) =====
// Corpos montados com superfícies contínuas de normais suaves por vértice:
//  - loft: anéis elípticos/superelípticos ao longo de um eixo, com perfil
//    esculpido (afunila, incha, desloca o centro), dobras de tecido e
//    sombreamento por vértice (vinco, oclusão suave nas reentrâncias);
//  - tube: tubo de raio variável ao longo de uma curva (mechas de cabelo,
//    dedos, veias, costuras, cadarços, sobrancelhas, lábios);
//  - blob: esfera densa deformada por vértice (crânio, mandíbula, peitorais,
//    deltoides, biqueira da bota) — nunca uma esfera "crua" visível.
// Peças do mesmo material são fundidas (merge) num único mesh por grupo
// animado: poucos draw calls e bem abaixo de ~25 mil triângulos por criatura.
// Texturas PBR procedurais em DataTexture (tecido, couro, pele, cabelo):
// geradas uma vez, compartilhadas, sem custo por quadro.

export type TexKind = 'fabric' | 'leather' | 'skin' | 'hair' | 'twill';
export interface TexData { w: number; h: number; data: Uint8Array }
export interface MatDef {
  color: number; opacity?: number; emissive?: number; ei?: number;
  rough?: number; metal?: number; tex?: TexKind; texRepeat?: [number, number];
  bump?: number; additive?: boolean; doubleSide?: boolean; depthWrite?: boolean;
}
export interface PartDef { geo: BufferGeometry; mat: MatDef; shadow?: boolean }

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const sstep = (a: number, b: number, v: number) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Gaussiana 1D para esculpir reentrâncias/saliências suaves. */
export const gauss = (v: number, c: number, w: number) => Math.exp(-((v - c) * (v - c)) / (w * w));

export function mat4(pos: Vec3 = [0, 0, 0], rot: Vec3 = [0, 0, 0], scale: Vec3 = [1, 1, 1]): Matrix4 {
  return new Matrix4().compose(
    new Vector3(...pos),
    new Quaternion().setFromEuler(new Euler(...rot)),
    new Vector3(...scale),
  );
}
/** Aplica transformação à geometria (no lugar) e recalcula normais suaves. */
export function xf(geo: BufferGeometry, pos: Vec3 = [0, 0, 0], rot: Vec3 = [0, 0, 0], scale: Vec3 = [1, 1, 1]): BufferGeometry {
  geo.applyMatrix4(mat4(pos, rot, scale));
  geo.computeVertexNormals();
  return geo;
}
/** Espelha em X (lado esquerdo -> direito) corrigindo a orientação. */
export function mirrorX(geo: BufferGeometry): BufferGeometry {
  const g = geo.clone();
  g.applyMatrix4(new Matrix4().makeScale(-1, 1, 1));
  const idx = g.getIndex();
  if (idx) { const a = idx.array as Uint32Array; for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]!; a[i + 1] = a[i + 2]!; a[i + 2] = t; } }
  g.computeVertexNormals();
  return g;
}

/** Define a cor por vértice (multiplicador de sombreamento esculpido). */
export function shade(geo: BufferGeometry, fn: (x: number, y: number, z: number) => [number, number, number]): BufferGeometry {
  const pos = geo.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const c = fn(pos.getX(i), pos.getY(i), pos.getZ(i));
    col.set(c, i * 3);
  }
  geo.setAttribute('color', new Float32BufferAttribute(col, 3));
  return geo;
}
const grey = (v: number): [number, number, number] => [v, v, v];

/** Funde geometrias indexadas (position/normal/uv/color) num mesh só. */
export function merge(parts: BufferGeometry[]): BufferGeometry {
  let vTotal = 0; let iTotal = 0;
  for (const g of parts) { vTotal += g.getAttribute('position').count; iTotal += g.getIndex()!.count; }
  const pos = new Float32Array(vTotal * 3); const nor = new Float32Array(vTotal * 3);
  const uv = new Float32Array(vTotal * 2); const col = new Float32Array(vTotal * 3).fill(1);
  const idx = new Uint32Array(iTotal);
  let vo = 0; let io = 0;
  for (const g of parts) {
    const p = g.getAttribute('position'); const n = g.getAttribute('normal');
    const u = g.getAttribute('uv'); const c = g.getAttribute('color'); const ix = g.getIndex()!;
    pos.set(p.array as Float32Array, vo * 3);
    nor.set(n.array as Float32Array, vo * 3);
    if (u) uv.set(u.array as Float32Array, vo * 2);
    if (c) col.set(c.array as Float32Array, vo * 3);
    for (let i = 0; i < ix.count; i++) idx[io + i] = ix.getX(i) + vo;
    vo += p.count; io += ix.count;
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  out.setAttribute('color', new Float32BufferAttribute(col, 3));
  out.setIndex(Array.from(idx));
  return out;
}

export interface Ring {
  y: number; rx: number; rz: number; cx?: number; cz?: number;
  /** Expoente superelíptico: 2 = elipse, >2 = lados mais planos (tronco, mandíbula). */
  exp?: number;
  /** Amplitude das dobras verticais de tecido neste anel. */
  fold?: number; foldN?: number; foldPhase?: number;
  /** Sombreamento por vértice base do anel (oclusão suave). */
  shade?: number;
  /** Deslocamento vertical da borda na frente (+Z) e atrás (-Z): decote em U. */
  dipF?: number; dipB?: number;
}
/**
 * Loft esculpido ao longo de Y: perfil de anéis interpolado com suavização
 * (Catmull-Rom sobre os parâmetros), tampas em cúpula opcionais.
 * `shadeFn(theta, y, ringShade)` permite vinco frontal, sombra sob o peito…
 */
export function loft(rings: Ring[], seg = 26, opts: {
  capTop?: number; capBottom?: number; vRepeat?: number;
  shadeFn?: (theta: number, y: number, base: number) => number;
} = {}): BufferGeometry {
  // Suaviza o perfil: subdivide cada intervalo com interpolação suave.
  const prof: Required<Ring>[] = [];
  const norm = (r: Ring): Required<Ring> => ({
    y: r.y, rx: r.rx, rz: r.rz, cx: r.cx ?? 0, cz: r.cz ?? 0, exp: r.exp ?? 2,
    fold: r.fold ?? 0, foldN: r.foldN ?? 7, foldPhase: r.foldPhase ?? 0, shade: r.shade ?? 1,
    dipF: r.dipF ?? 0, dipB: r.dipB ?? 0,
  });
  const src = rings.map(norm);
  const sub = 2;
  for (let i = 0; i < src.length - 1; i++) {
    const a = src[i]!; const b = src[i + 1]!;
    for (let j = 0; j < sub; j++) {
      const t = j / sub; const s = t * t * (3 - 2 * t);
      const r = { ...a };
      (Object.keys(a) as (keyof Ring)[]).forEach(k => { r[k] = a[k] + (b[k] - a[k]) * s; });
      prof.push(r);
    }
  }
  prof.push(src[src.length - 1]!);
  // Cúpulas: anéis extras encolhendo até quase fechar.
  const dome = (end: Required<Ring>, dir: 1 | -1, h: number): Required<Ring>[] => {
    const out: Required<Ring>[] = [];
    for (let i = 1; i <= 4; i++) {
      const t = i / 4; const k = Math.cos(t * Math.PI * .5);
      out.push({ ...end, y: end.y + dir * h * Math.sin(t * Math.PI * .5), rx: Math.max(.001, end.rx * k), rz: Math.max(.001, end.rz * k), fold: 0 });
    }
    return out;
  };
  let all = prof;
  if (opts.capBottom) all = [...dome(prof[0]!, -1, opts.capBottom).reverse(), ...all];
  if (opts.capTop) all = [...all, ...dome(prof[prof.length - 1]!, 1, opts.capTop)];

  const rows = all.length; const cols = seg + 1;
  const pos = new Float32Array(rows * cols * 3);
  const uv = new Float32Array(rows * cols * 2);
  const col = new Float32Array(rows * cols * 3);
  const y0 = all[0]!.y; const y1 = all[all.length - 1]!.y;
  all.forEach((r, ri) => {
    for (let ci = 0; ci < cols; ci++) {
      const th = (ci / seg) * Math.PI * 2;
      const c = Math.cos(th); const s = Math.sin(th);
      const e = 2 / r.exp;
      let x = r.rx * Math.sign(c) * Math.pow(Math.abs(c), e);
      let z = r.rz * Math.sign(s) * Math.pow(Math.abs(s), e);
      if (r.fold) {
        const f = 1 + r.fold * Math.sin(r.foldN * th + r.foldPhase + r.y * 2.2)
          + r.fold * .5 * Math.sin((r.foldN * 2 + 1) * th - r.foldPhase);
        x *= f; z *= f;
      }
      const o = (ri * cols + ci);
      const dipY = r.dipF * Math.pow(Math.max(0, s), 2.5) + r.dipB * Math.pow(Math.max(0, -s), 2.5);
      pos.set([r.cx + x, r.y + dipY, r.cz + z], o * 3);
      uv.set([ci / seg, ((r.y - y0) / Math.max(.001, y1 - y0)) * (opts.vRepeat ?? 1)], o * 2);
      const sh = opts.shadeFn ? opts.shadeFn(th, r.y, r.shade) : r.shade;
      col.set(grey(Math.min(1.15, Math.max(.25, sh))), o * 3);
    }
  });
  const idx: number[] = [];
  for (let ri = 0; ri < rows - 1; ri++) for (let ci = 0; ci < seg; ci++) {
    const a = ri * cols + ci; const b = a + 1; const c2 = a + cols; const d = c2 + 1;
    idx.push(a, c2, b, b, c2, d);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Tubo de raio variável ao longo de curva suave (mechas, dedos, costuras).
 * `radius(t)` dá o raio; pontas fecham em cúpula. `flat` achata um eixo local.
 */
export function tube(points: Vec3[], radius: (t: number) => number, seg = 10, steps = 14,
  opts: { flat?: number; shade?: (t: number) => number } = {}): BufferGeometry {
  const curve = new CatmullRomCurve3(points.map(p => new Vector3(...p)));
  const frames = curve.computeFrenetFrames(steps, false);
  const rows: { c: Vector3; r: number; t: number }[] = [];
  const capSteps = 3;
  for (let i = -capSteps; i <= steps + capSteps; i++) {
    const t = Math.min(1, Math.max(0, i / steps));
    const c = curve.getPointAt(t);
    let r = radius(t);
    if (i < 0 || i > steps) {
      const k = Math.abs(i < 0 ? i : i - steps) / capSteps;
      const tan = curve.getTangentAt(t);
      c.addScaledVector(tan, (i < 0 ? -1 : 1) * r * Math.sin(k * Math.PI * .5) * .9);
      r *= Math.cos(k * Math.PI * .5);
    }
    rows.push({ c, r: Math.max(.0008, r), t });
  }
  const cols = seg + 1;
  const pos = new Float32Array(rows.length * cols * 3);
  const uv = new Float32Array(rows.length * cols * 2);
  const col = new Float32Array(rows.length * cols * 3);
  rows.forEach((row, ri) => {
    const fi = Math.min(steps, Math.max(0, Math.round(row.t * steps)));
    const N = frames.normals[fi]!; const B = frames.binormals[fi]!;
    for (let ci = 0; ci < cols; ci++) {
      const th = (ci / seg) * Math.PI * 2;
      const v = new Vector3()
        .addScaledVector(N, Math.cos(th) * row.r)
        .addScaledVector(B, Math.sin(th) * row.r * (opts.flat ?? 1))
        .add(row.c);
      const o = ri * cols + ci;
      pos.set([v.x, v.y, v.z], o * 3);
      uv.set([ci / seg, row.t * 3], o * 2);
      col.set(grey(opts.shade ? opts.shade(row.t) : 1), o * 3);
    }
  });
  const idx: number[] = [];
  for (let ri = 0; ri < rows.length - 1; ri++) for (let ci = 0; ci < seg; ci++) {
    const a = ri * cols + ci; const b = a + 1; const c2 = a + cols; const d = c2 + 1;
    idx.push(a, b, c2, b, d, c2);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Blob esculpido: esfera densa (normais suaves) deformada por vértice.
 * `deform(x,y,z)` recebe coordenadas unitárias e devolve as novas; depois
 * escala por (rx,ry,rz). `shadeFn` pinta oclusão/manchas por vértice.
 */
export function blob(rx: number, ry: number, rz: number, opts: {
  w?: number; h?: number;
  deform?: (x: number, y: number, z: number) => [number, number, number];
  shadeFn?: (x: number, y: number, z: number) => [number, number, number];
} = {}): BufferGeometry {
  const w = opts.w ?? 24; const h = opts.h ?? 18;
  const rows = h + 1; const cols = w + 1;
  const pos = new Float32Array(rows * cols * 3);
  const uv = new Float32Array(rows * cols * 2);
  const col = new Float32Array(rows * cols * 3).fill(1);
  for (let ri = 0; ri < rows; ri++) {
    const phi = (ri / h) * Math.PI;
    for (let ci = 0; ci < cols; ci++) {
      const th = (ci / w) * Math.PI * 2;
      let x = Math.sin(phi) * Math.cos(th); let y = Math.cos(phi); let z = Math.sin(phi) * Math.sin(th);
      if (opts.deform) [x, y, z] = opts.deform(x, y, z);
      const o = ri * cols + ci;
      pos.set([x * rx, y * ry, z * rz], o * 3);
      uv.set([ci / w * 2, ri / h * 2], o * 2);
      if (opts.shadeFn) col.set(opts.shadeFn(x, y, z), o * 3);
    }
  }
  const idx: number[] = [];
  for (let ri = 0; ri < h; ri++) for (let ci = 0; ci < w; ci++) {
    const a = ri * cols + ci; const b = a + 1; const c2 = a + cols; const d = c2 + 1;
    idx.push(a, b, c2, b, d, c2);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Gota/lágrima suave (fios de névoa e fumaça instanciados). */
export function teardrop(): BufferGeometry {
  return loft([
    { y: -.5, rx: .001, rz: .001 }, { y: -.3, rx: .5, rz: .5 },
    { y: .02, rx: .8, rz: .8 }, { y: .34, rx: .52, rz: .52 },
    { y: .55, rx: .001, rz: .001 },
  ], 8);
}

// ---------- Texturas procedurais (luminância perto do branco: tinge pela cor) ----------
function hash(x: number, y: number): number {
  let n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}
function vnoise(x: number, y: number): number {
  const xi = Math.floor(x); const yi = Math.floor(y);
  const xf = x - xi; const yf = y - yi;
  const s = (t: number) => t * t * (3 - 2 * t);
  const a = hash(xi, yi); const b = hash(xi + 1, yi); const c = hash(xi, yi + 1); const d = hash(xi + 1, yi + 1);
  return a + (b - a) * s(xf) + (c - a) * s(yf) + (a - b - c + d) * s(xf) * s(yf);
}
function fbm(x: number, y: number, oct = 4): number {
  let v = 0; let amp = .5; let f = 1;
  for (let i = 0; i < oct; i++) { v += amp * vnoise(x * f, y * f); f *= 2.03; amp *= .5; }
  return v;
}
export function texData(kind: TexKind): TexData {
  const S = 256; const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S; const v = y / S;
    let lum = 1; let tint: [number, number, number] = [1, 1, 1];
    if (kind === 'fabric') { // trama de tecido (camisa/regata)
      const weave = ((x >> 1) + (y >> 1)) % 2 ? .94 : 1.02;
      lum = weave * (.92 + fbm(u * 9, v * 9, 3) * .14);
    } else if (kind === 'twill') { // sarja diagonal (calças)
      const diag = Math.sin((x + y) * .9) * .035;
      lum = .93 + diag + fbm(u * 7, v * 7, 3) * .12;
    } else if (kind === 'leather') { // couro craquelado (cinto, botas, sapato)
      const cell = fbm(u * 22, v * 22, 4);
      const crack = sstep(.46, .5, Math.abs(cell - .5)) * .16;
      lum = .88 + cell * .2 - crack;
      tint = [1.02, .99, .96];
    } else if (kind === 'skin') { // pele: manchas suaves + poros finos
      lum = .95 + fbm(u * 6, v * 6, 4) * .09 + (hash(x, y) - .5) * .035;
      tint = [1.03, .995, .97];
    } else { // cabelo: fios verticais ondulados
      const strand = Math.sin((u * 90 + fbm(u * 5, v * 5, 3) * 14) * Math.PI) * .5 + .5;
      lum = .72 + strand * .42 + fbm(u * 12, v * 3, 3) * .14;
    }
    const o = (y * S + x) * 4;
    data[o] = Math.min(255, 255 * lum * tint[0]);
    data[o + 1] = Math.min(255, 255 * lum * tint[1]);
    data[o + 2] = Math.min(255, 255 * lum * tint[2]);
    data[o + 3] = 255;
  }
  return { w: S, h: S, data };
}
const texCache = new Map<string, DataTexture>();
export function getTexture(kind: TexKind, repeat: [number, number]): DataTexture {
  const key = `${kind}:${repeat[0]}:${repeat[1]}`;
  let tex = texCache.get(key);
  if (!tex) {
    const d = texData(kind);
    tex = new DataTexture(d.data, d.w, d.h);
    tex.colorSpace = SRGBColorSpace;
    tex.wrapS = tex.wrapT = RepeatWrapping;
    tex.repeat.set(...repeat);
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    texCache.set(key, tex);
  }
  return tex;
}

interface PreviewPart extends PartDef { matrix: Matrix4; halo?: boolean }

/** Material PBR a partir da definição (textura procedural + cor por vértice). */
function Mat(m: MatDef) {
  const tex = m.tex ? getTexture(m.tex, m.texRepeat ?? [2, 2]) : null;
  return <meshStandardMaterial color={m.color} roughness={m.rough ?? .8} metalness={m.metal ?? 0}
    transparent={(m.opacity ?? 1) < 1} opacity={m.opacity ?? 1}
    depthWrite={m.depthWrite ?? true} vertexColors
    {...(m.emissive !== undefined ? { emissive: m.emissive, emissiveIntensity: m.ei ?? 1 } : {})}
    {...(tex ? { map: tex, bumpMap: tex, bumpScale: m.bump ?? .3 } : {})}
    {...(m.doubleSide ? { side: DoubleSide } : {})}
    {...(m.additive ? { blending: AdditiveBlending } : {})} />;
}
/** Peças fundidas de um grupo animado (1 draw call por material). */
function Parts({ parts }: { parts: PartDef[] }) {
  return <>{parts.map((part, i) => <mesh key={i} geometry={part.geo} castShadow={part.shadow ?? false}>
    <Mat {...part.mat} />
  </mesh>)}</>;
}

// ===== Demônio possuído esculpido =====
const DMAT = {
  skin: { color: 0xe9c9ae, rough: .56, tex: 'skin', texRepeat: [2, 2], bump: .2 },
  skinShade: { color: 0xd8b096, rough: .62, tex: 'skin', texRepeat: [3, 3], bump: .2 },
  skinDeep: { color: 0xc99e7f, rough: .68, tex: 'skin', texRepeat: [3, 3], bump: .2 },
  hair: { color: 0x17120f, rough: .88, tex: 'hair', texRepeat: [4, 2], bump: .5 },
  brow: { color: 0x0d0a08, rough: .95, tex: 'hair', texRepeat: [2, 1], bump: .4 },
  eye: { color: 0x030303, rough: .1, metal: .15 },
  socket: { color: 0x2a0a08, rough: .6 },
  teeth: { color: 0xd8cbb0, rough: .32, tex: 'skin', texRepeat: [1, 1], bump: .1 },
  mouth: { color: 0x3d0d0d, rough: .5 },
  gum: { color: 0x6e1a1a, rough: .45 },
  tank: { color: 0xa81c1c, rough: .76, tex: 'fabric', texRepeat: [5, 4], bump: .4 },
  tankDark: { color: 0x7c1113, rough: .82, tex: 'fabric', texRepeat: [5, 2], bump: .4 },
  belt: { color: 0x1d1713, rough: .58, tex: 'leather', texRepeat: [8, 1], bump: .5 },
  silver: { color: 0xbcc9d8, rough: .24, metal: .95 },
  pants: { color: 0x54331f, rough: .9, tex: 'twill', texRepeat: [4, 4], bump: .4 },
  pantsDark: { color: 0x38220f, rough: .93, tex: 'twill', texRepeat: [4, 4], bump: .4 },
  boot: { color: 0x1a1511, rough: .48, tex: 'leather', texRepeat: [4, 3], bump: .55 },
  bootDark: { color: 0x0f0c09, rough: .62, tex: 'leather', texRepeat: [4, 2], bump: .55 },
  lace: { color: 0x55432e, rough: .9, tex: 'fabric', texRepeat: [2, 2], bump: .3 },
  nail: { color: 0xcbb59e, rough: .4 },
} satisfies Record<string, MatDef>;

/** Cabeça relativamente pequena: mandíbula quadrada, olhos negros, dentes cerrados. */
function demonHead(): PartDef[] {
  const skull = blob(.148, .17, .152, {
    w: 16, h: 11,
    deform: (x, y, z) => {
      const front = sstep(-.1, .75, z);
      // Mandíbula quadrada e larga, masseter saliente; crânio firme.
      const jaw = sstep(.1, -.9, y);
      x *= 1 - .1 * jaw + .1 * gauss(y, -.55, .28) * Math.abs(x);
      if (y < -.25) x = Math.sign(x) * Math.pow(Math.abs(x), .82) * .96;
      // Crista da sobrancelha projetada, órbitas fundas sob ela.
      z += .075 * gauss(y, .3, .17) * front;
      z -= .1 * gauss(Math.abs(x), .42, .3) * gauss(y, .1, .22) * front;
      // Maçãs do rosto e queixo forte.
      x *= 1 + .06 * gauss(y, -.15, .2) * Math.abs(x);
      z += .055 * gauss(y, -.88, .2) * front;
      y -= .05 * sstep(.65, 1, y); // topo achatado sob o cabelo curto
      if (z < 0) z *= 1.05;
      return [x, y, z];
    },
    shadeFn: (x, y, z) => {
      const front = sstep(0, .7, z);
      let s = 1;
      s -= .38 * gauss(Math.abs(x), .42, .34) * gauss(y, .08, .3) * front; // órbitas
      s -= .14 * gauss(y, -.3, .22) * front; // sob as maçãs
      // Barba por fazer na mandíbula/queixo.
      const stubble = sstep(-.35, -.75, y) * sstep(-.4, .3, z);
      const n = .9 + .1 * Math.sin(x * 90 + y * 70);
      return [s * (1 - .1 * stubble * n), s * (1 - .13 * stubble * n), s * (1 - .13 * stubble * n)];
    },
  });
  xf(skull, [0, .17, 0]);
  const skinParts: BufferGeometry[] = [skull];
  const shadeParts: BufferGeometry[] = [];
  const darkParts: BufferGeometry[] = [];
  const eyeParts: BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const ear = blob(.02, .048, .038, { w: 8, h: 7 });
    skinParts.push(xf(ear, [side * .142, .165, -.012], [0, 0, side * -.06]));
    shadeParts.push(tube([[side * .17, .2, .012], [side * .174, .16, -.014], [side * .166, .125, .004]],
      t => .007 * (1 - t * .4), 5, 5));
    // Olho TOTALMENTE NEGRO brilhante, fundo na órbita avermelhada.
    const eye = blob(.024, .02, .018, { w: 8, h: 6 });
    eyeParts.push(xf(eye, [side * .058, .203, .132]));
    // Pálpebra superior tensa + sobrancelha grossa franzida em V.
    const lid = blob(.034, .013, .016, { w: 8, h: 6 });
    shadeParts.push(xf(lid, [side * .058, .232, .134], [.2, side * .15, side * .3]));
    darkParts.push(tube([
      [side * .01, .236, .148], [side * .058, .262, .146], [side * .112, .254, .118],
    ] , t => .0125 * (1 - t * .35), 7, 8));
    // Sulco de raiva do nariz ao canto da boca.
    shadeParts.push(tube([[side * .043, .083, .132], [side * .064, .045, .124], [side * .068, .014, .116]],
      () => .003, 5, 6));
    // Asa do nariz larga + narina.
    const wing = blob(.022, .018, .02, { w: 8, h: 6 });
    shadeParts.push(xf(wing, [side * .034, .1, .132]));
    const nostril = blob(.011, .008, .009, { w: 8, h: 6 });
    darkParts.push(xf(nostril, [side * .021, .082, .154]));
  }
  // Nariz largo: ponte, dorso, ponta, base.
  skinParts.push(tube([[0, .245, .132], [0, .19, .15], [0, .14, .162], [0, .102, .146]],
    t => .018 + .009 * gauss(t, .72, .3), 9, 9));
  // Boca tensa: fundo escuro, gengiva, dentes cerrados em duas fileiras.
  const mouthParts: BufferGeometry[] = [];
  const mouthIn = blob(.034, .013, .013, { w: 8, h: 7 });
  mouthParts.push(xf(mouthIn, [0, .014, .126]));
  const gum = blob(.042, .007, .01, { w: 8, h: 6 });
  mouthParts.push(xf(gum, [0, .034, .134]));
  const teethParts: BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const cx = (i - 2.5) * .0125;
    const upper = blob(.0075, .0075, .006, { w: 8, h: 6, deform: (x, y, z) => [x * (1 - .3 * sstep(0, -1, y)), y, z] });
    teethParts.push(xf(upper, [cx, .02, .137], [0, cx * 1.4, 0]));
    const lower = blob(.007, .006, .006, { w: 8, h: 6 });
    teethParts.push(xf(lower, [cx + .006, .008, .136], [0, cx * 1.4, 0]));
  }
  // Lábios tensos.
  shadeParts.push(tube([[-.044, .04, .12], [0, .047, .136], [.044, .04, .12]],
    t => .009 * (1 - Math.abs(t - .5) * .6), 6, 9));
  shadeParts.push(tube([[-.042, -.008, .118], [0, -.016, .13], [.042, -.008, .118]],
    t => .010 * (1 - Math.abs(t - .5) * .6), 6, 9));
  return [
    { geo: merge(skinParts), mat: DMAT.skin, shadow: true },
    { geo: merge(shadeParts), mat: DMAT.skinShade },
    { geo: merge(darkParts), mat: DMAT.socket },
    { geo: merge(eyeParts), mat: DMAT.eye },
    { geo: merge(mouthParts), mat: DMAT.mouth },
    { geo: merge(teethParts), mat: DMAT.teeth },
    { geo: demonHair(), mat: DMAT.hair, shadow: true },
  ];
}

/** Cabelo preto bem curto: topo achatado, laterais raspadas (fade). */
function demonHair(): BufferGeometry {
  const shell = blob(.156, .168, .16, {
    w: 16, h: 11,
    deform: (x, y, z) => {
      const front = sstep(-.5, .8, z);
      const edge = -.4 + front * .84; // testa exposta, nuca baixa
      const below = sstep(edge, edge - .38, y);
      x *= 1 - .42 * below; z = z * (1 - .42 * below) - .1 * below;
      y += .13 * below;
      y = Math.min(y, .84 + .1 * (1 - Math.abs(x))); // topo achatado
      const n = Math.sin(Math.atan2(z, x) * 11 + y * 8) * .012;
      return [x * (1 + n), y, z * (1 + n) - .03];
    },
    shadeFn: (x, y) => { const s = .62 + .38 * sstep(-.5, .8, y); return [s, s, s]; },
  });
  xf(shell, [0, .2, -.02]);
  return shell;
}

/** Mão grande de dedos grossos semicurvados (palma para dentro). */
function demonHand(): { skin: BufferGeometry[]; nails: BufferGeometry[] } {
  const palm = blob(.076, .098, .04, {
    w: 13, h: 9,
    deform: (x, y, z) => [x * (1 - .24 * sstep(.2, -1, y)), y, z * (1 - .2 * sstep(.3, -1, y))],
  });
  xf(palm, [0, -.585, .002]);
  const skin: BufferGeometry[] = [palm];
  const nails: BufferGeometry[] = [];
  const fingers: [number, number][] = [[-.058, .145], [-.02, .17], [.019, .16], [.056, .122]];
  for (const [xo, len] of fingers) {
    skin.push(tube([
      [xo, -.66, .004], [xo * 1.05, -.66 - len * .52, .016],
      [xo * .98, -.66 - len * .84, .042], [xo * .88, -.66 - len * .94, .068],
    ], t => .019 * (1 - t * .36) * (1 + .2 * gauss(t, .42, .15) + .14 * gauss(t, .74, .12)), 7, 8));
    const nail = blob(.016, .02, .011, { w: 8, h: 6 });
    nails.push(xf(nail, [xo * .9, -.66 - len * .92, .052], [.7, 0, 0]));
  }
  skin.push(tube([[-.072, -.53, .02], [-.098, -.62, .045], [-.095, -.715, .075]],
    t => .023 * (1 - t * .36) * (1 + .18 * gauss(t, .5, .18)), 7, 8));
  const thumbNail = blob(.016, .02, .011, { w: 8, h: 6 });
  nails.push(xf(thumbNail, [-.092, -.7, .062], [.6, 0, .3]));
  return { skin, nails };
}

/** Braço (lado +X): deltoide, bíceps/tríceps esculpidos, antebraço enorme. */
function demonArm(): { upper: PartDef[]; fore: PartDef[] } {
  const upperLoft = loft([
    { y: -.02, rx: .152, rz: .154 }, { y: -.13, rx: .162, rz: .16, cz: .006 },
    { y: -.25, rx: .152, rz: .15, cz: .008 }, { y: -.37, rx: .13, rz: .128 },
    { y: -.46, rx: .112, rz: .11 }, { y: -.52, rx: .104, rz: .103 },
  ], 14, {
    capTop: .07,
    shadeFn: (th, y, base) => {
      const side = Math.abs(Math.cos(th));
      return base * (1 - .3 * gauss(side, 1, .28) * gauss(y, -.26, .22) - .16 * gauss(y, -.48, .05));
    },
  });
  const delt = blob(.165, .175, .165, {
    w: 16, h: 11,
    deform: (x, y, z) => {
      const taper = 1 - .5 * sstep(.1, -1, y);
      return [x * taper + .18 * sstep(-.2, 1, y) * Math.abs(x), y, z * taper];
    },
    shadeFn: (x, y) => { const s = 1 - .16 * sstep(-.2, -1, y); return [s, s, s]; },
  });
  xf(delt, [.02, -.05, 0]);
  const bicep = blob(.108, .19, .1, {
    w: 16, h: 11,
    deform: (x, y, z) => [x * (1 - .38 * Math.abs(y) ** 2), y, z * (1 - .3 * Math.abs(y) ** 2)],
  });
  xf(bicep, [0, -.23, .055]);
  const tricep = blob(.104, .2, .095, {
    w: 16, h: 11,
    deform: (x, y, z) => [x * (1 - .34 * Math.abs(y) ** 2), y, z * (1 - .28 * Math.abs(y) ** 2)],
  });
  xf(tricep, [0, -.26, -.06]);
  const foreLoft = loft([
    { y: .03, rx: .118, rz: .118 }, { y: -.09, rx: .138, rz: .134, cz: .008 },
    { y: -.2, rx: .13, rz: .126, cz: .006 }, { y: -.32, rx: .108, rz: .105 },
    { y: -.42, rx: .09, rz: .088 }, { y: -.5, rx: .082, rz: .081 },
  ], 14, {
    capTop: .05,
    shadeFn: (th, y, base) => base * (1 - .13 * gauss(Math.abs(Math.cos(th)), 1, .3) * gauss(y, -.2, .18)),
  });
  const brachio = blob(.096, .16, .088, {
    w: 16, h: 11,
    deform: (x, y, z) => [x * (1 - .4 * Math.abs(y) ** 2), y, z * (1 - .32 * Math.abs(y) ** 2)],
  });
  xf(brachio, [.035, -.15, .03], [0, 0, -.18]);
  const veins: BufferGeometry[] = [
    tube([[.065, -.06, .105], [.092, -.2, .092], [.07, -.36, .078], [.046, -.46, .064]], () => .0045, 5, 9),
    tube([[-.045, -.1, .118], [-.018, -.26, .114], [.008, -.42, .086]], () => .004, 5, 9),
    tube([[.122, -.14, .028], [.118, -.3, .02], [.092, -.44, .028]], () => .0038, 5, 9),
  ];
  const hand = demonHand();
  return {
    upper: [{ geo: merge([upperLoft, delt, bicep, tricep]), mat: DMAT.skin, shadow: true }],
    fore: [
      { geo: merge([foreLoft, brachio, ...hand.skin]), mat: DMAT.skin, shadow: true },
      { geo: merge(veins), mat: DMAT.skinDeep },
      { geo: merge(hand.nails), mat: DMAT.nail },
    ],
  };
}

/** Perna (lado +X): calça marrom larga embolada sobre bota de combate. */
function demonLeg(): PartDef[] {
  const leg = loft([
    { y: .08, rx: .2, rz: .185, exp: 2.3 }, { y: -.1, rx: .207, rz: .192, exp: 2.3, fold: .018, foldN: 6 },
    { y: -.28, rx: .192, rz: .18, exp: 2.25, fold: .022, foldN: 6, foldPhase: .8 },
    { y: -.45, rx: .16, rz: .155, cz: .006 }, // joelho
    { y: -.56, rx: .16, rz: .158, cz: -.01, fold: .034, foldN: 6 }, // panturrilha sob a calça
    { y: -.66, rx: .152, rz: .147, fold: .05, foldN: 7, foldPhase: .5 },
    { y: -.715, rx: .15, rz: .145, fold: .065, foldN: 7, shade: .88 }, // barra embolada sobre a bota
    { y: -.75, rx: .14, rz: .136, fold: .04, foldN: 7, shade: .76 },
  ], 14, {
    capTop: .06, capBottom: .03,
    shadeFn: (th, y, base) => {
      const front = gauss(Math.atan2(Math.sin(th - Math.PI / 2), Math.cos(th - Math.PI / 2)), 0, .15);
      const back = gauss(Math.atan2(Math.sin(th + Math.PI / 2), Math.cos(th + Math.PI / 2)), 0, .15);
      return base * (1 - .26 * front * sstep(-.72, -.35, y) - .18 * back - .16 * gauss(y, -.47, .045) - .12 * gauss(y, -.68, .04));
    },
  });
  // Bota de combate: cano, língua, cadarços cruzados, biqueira, sola grossa.
  const bootParts: BufferGeometry[] = [];
  bootParts.push(loft([
    { y: -.68, rx: .128, rz: .123 }, { y: -.78, rx: .121, rz: .116 },
    { y: -.88, rx: .115, rz: .111 }, { y: -.99, rx: .11, rz: .107 },
  ], 13, { capBottom: .03 }));
  const foot = blob(.11, .075, .21, {
    w: 16, h: 11,
    deform: (x, y, z) => {
      const toe = sstep(.15, 1, z);
      x *= 1 - .3 * toe * toe;
      y -= .22 * toe * toe;
      y *= 1 - .4 * sstep(-.15, -1, y);
      return [x, y, z];
    },
  });
  bootParts.push(xf(foot, [0, -.968, .068]));
  const tongue = blob(.056, .14, .02, { w: 8, h: 7 });
  bootParts.push(xf(tongue, [0, -.82, .104], [.1, 0, 0]));
  const darkParts: BufferGeometry[] = [];
  darkParts.push(loft([
    { y: -.675, rx: .135, rz: .13, shade: .9 }, { y: -.71, rx: .137, rz: .132 },
    { y: -.745, rx: .131, rz: .126, shade: .85 },
  ], 13));
  const sole = blob(.11, .026, .215, {
    w: 16, h: 11,
    deform: (x, y, z) => [Math.sign(x) * Math.pow(Math.abs(x), .7) * (1 - .25 * sstep(.3, 1, z)), y, z],
  });
  darkParts.push(xf(sole, [0, -1.014, .07]));
  const heel = blob(.096, .042, .072, { w: 8, h: 6 });
  darkParts.push(xf(heel, [0, -1.0, -.062]));
  const laceParts: BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    const y = -.725 - i * .052; const z = .124 + i * .003;
    laceParts.push(tube([[-.052, y, z], [0, y - .024, z + .012], [.052, y - .048, z]], () => .008, 5, 6));
    laceParts.push(tube([[.052, y, z], [0, y - .024, z + .016], [-.052, y - .048, z]], () => .008, 5, 6));
    for (const side of [-1, 1]) {
      const eyelet = blob(.009, .009, .007, { w: 8, h: 6 });
      darkParts.push(xf(eyelet, [side * .058, y - .01, z - .004]));
    }
  }
  return [
    { geo: leg, mat: DMAT.pants, shadow: true },
    { geo: merge(bootParts), mat: DMAT.boot, shadow: true },
    { geo: merge(darkParts), mat: DMAT.bootDark },
    { geo: merge(laceParts), mat: DMAT.lace },
  ];
}

/** Tronco: regata vermelha sobre peitorais/abdômen, trapézio, pescoço grosso. */
function demonTorso(): PartDef[] {
  const tankGeo = loft([
    { y: 1.26, rx: .348, rz: .238, exp: 2.65, fold: .03, foldN: 9, shade: .88 },
    { y: 1.36, rx: .34, rz: .235, exp: 2.65, fold: .03, foldN: 9 },
    { y: 1.48, rx: .378, rz: .255, exp: 2.6, cz: .008, fold: .02, foldN: 9 },
    { y: 1.6, rx: .435, rz: .282, exp: 2.55, cz: .016 },
    { y: 1.72, rx: .475, rz: .3, exp: 2.5, cz: .02 },
    { y: 1.82, rx: .484, rz: .288, exp: 2.5, cz: .012, dipF: -.05, dipB: .0 },
    { y: 1.98, rx: .448, rz: .262, exp: 2.5, cz: .01, shade: .94, dipF: -.13, dipB: -.05 },
  ], 19, {
    shadeFn: (th, y, base) => {
      const front = gauss(Math.atan2(Math.sin(th - Math.PI / 2), Math.cos(th - Math.PI / 2)), 0, .85);
      let s = base;
      s *= 1 - .16 * front * gauss(y, 1.6, .045); // sombra sob os peitorais
      s *= 1 - .13 * front * gauss(y, 1.47, .03) - .13 * front * gauss(y, 1.37, .03); // gomos do abdômen
      s *= 1 - .15 * gauss(Math.atan2(Math.sin(th - Math.PI / 2), Math.cos(th - Math.PI / 2)), 0, .13) * gauss(y, 1.47, .16);
      s *= 1 - .14 * gauss(Math.abs(Math.cos(th)), 1, .3) * gauss(y, 1.86, .14); // axilas
      s *= 1 - .08 * (0.5 + 0.5 * Math.sin(th * 11 + y * 5)) * gauss(y, 1.45, .35); // dobras do tecido
      s *= 1 - .18 * front * gauss(y, 1.66, .05); // sombra sob o peitoral
      return s;
    },
  });
  const tankParts: BufferGeometry[] = [tankGeo];
  const trimParts: BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    // Alça larga sobre o ombro: do peito, por cima do trapézio, às costas.
    tankParts.push(tube([
      [side * .27, 1.82, .225], [side * .325, 1.94, .145], [side * .345, 2.0, .0],
      [side * .325, 1.96, -.145], [side * .27, 1.88, -.215],
    ], t => .07 * (1 - .15 * Math.abs(t - .5) * 2), 9, 12, { flat: .34 }));
    // Viés escuro na borda interna da alça e na cava do braço.
    trimParts.push(tube([
      [side * .185, 1.855, .24], [side * .24, 1.95, .16], [side * .265, 2.0, .0],
      [side * .24, 1.96, -.16], [side * .185, 1.89, -.23],
    ], () => .014, 6, 12, { flat: .5 }));
    trimParts.push(tube([
      [side * .42, 1.86, .16], [side * .465, 1.78, .02], [side * .43, 1.72, -.14],
    ], () => .016, 6, 8, { flat: .55 }));
  }
  // Viés da gola em U na frente.
  trimParts.push(tube([
    [-.2, 1.865, .235], [-.1, 1.825, .27], [0, 1.815, .28], [.1, 1.825, .27], [.2, 1.865, .235],
  ], () => .015, 6, 10, { flat: .55 }));
  const darkParts: BufferGeometry[] = [];
  darkParts.push(loft([ // barra inferior da regata
    { y: 1.245, rx: .352, rz: .242, exp: 2.65, fold: .04, foldN: 9, shade: .85 },
    { y: 1.29, rx: .356, rz: .245, exp: 2.65, fold: .035, foldN: 9 },
    { y: 1.325, rx: .35, rz: .24, exp: 2.65, shade: .92 },
  ], 17));
  // Pele no decote, trapézio gigante, pescoço curto e grosso, ECM.
  const skinParts: BufferGeometry[] = [];
  skinParts.push(loft([
    { y: 1.72, rx: .45, rz: .266, exp: 2.5, cz: .01 },
    { y: 1.84, rx: .43, rz: .252, exp: 2.45, cz: .008 },
    { y: 1.9, rx: .4, rz: .238, exp: 2.4, cz: .005 },
  ], 19, {
    shadeFn: (th, y, base) => {
      const front = gauss(Math.atan2(Math.sin(th - Math.PI / 2), Math.cos(th - Math.PI / 2)), 0, .8);
      return base * (1 - .18 * front * gauss(y, 1.86, .04));
    },
  }));
  // Trapézio: massa inclinada do pescoço aos ombros (sem laje horizontal).
  const trap = blob(.43, .13, .215, {
    w: 19, h: 13,
    deform: (x, y, z) => {
      y -= .62 * sstep(.18, 1, Math.abs(x)); // ombros caem
      y -= .18 * sstep(.3, 1, Math.abs(z)) * sstep(0, 1, y);
      z *= 1 - .18 * sstep(.4, 1, Math.abs(x));
      return [x, y, z];
    },
    shadeFn: (x, y, z) => {
      const front = sstep(0, .7, z);
      let sh = 1 - .2 * gauss(Math.abs(x), .42, .3) * gauss(y, -.25, .35) * front; // sombra sob peitoral
      sh -= .12 * gauss(x, 0, .16) * front; // sulco entre peitorais
      return [sh, sh, sh];
    },
  });
  skinParts.push(xf(trap, [0, 1.885, -.015]));
  skinParts.push(loft([
    { y: 1.88, rx: .14, rz: .13 }, { y: 1.97, rx: .122, rz: .116, cz: .006 },
    { y: 2.05, rx: .115, rz: .11, cz: .01 }, { y: 2.12, rx: .118, rz: .112, cz: .012 },
  ], 15, { shadeFn: (th, y, base) => base * (1 - .18 * gauss(y, 1.94, .07)) }));
  const shadeParts: BufferGeometry[] = [];
  const adam = blob(.024, .03, .02, { w: 8, h: 6 });
  shadeParts.push(xf(adam, [0, 2.06, .128]));
  return [
    { geo: merge(tankParts), mat: DMAT.tank, shadow: true },
    { geo: merge([...darkParts, ...trimParts]), mat: DMAT.tankDark },
    { geo: merge(skinParts), mat: DMAT.skin, shadow: true },
    { geo: merge(shadeParts), mat: DMAT.skinShade },
  ];
}

/** Quadril da calça, cinto largo de fivela prateada grande. */
function demonHips(): PartDef[] {
  const hips = loft([
    { y: .9, rx: .325, rz: .238, exp: 2.55, shade: .86 },
    { y: 1.0, rx: .355, rz: .256, exp: 2.6 },
    { y: 1.09, rx: .352, rz: .253, exp: 2.6 },
    { y: 1.15, rx: .342, rz: .246, exp: 2.55 },
  ], 17, { capBottom: .09, capTop: .025 });
  const darkParts: BufferGeometry[] = [];
  darkParts.push(tube([[0, 1.13, .248], [0, 1.02, .256], [0, .95, .24]], () => .005, 5, 6));
  for (const side of [-1, 1]) {
    darkParts.push(tube([[side * .32, 1.12, .14], [side * .26, 1.05, .2], [side * .19, 1.01, .235]],
      () => .005, 5, 6));
    const backPocket = blob(.105, .11, .018, { w: 13, h: 9, deform: (x, y, z) => [Math.sign(x) * Math.pow(Math.abs(x), .62), Math.sign(y) * Math.pow(Math.abs(y), .62), z] });
    darkParts.push(xf(backPocket, [side * .17, 1.0, -.232], [-.04, side * .2, 0]));
  }
  const beltGeo = loft([
    { y: 1.115, rx: .362, rz: .26, exp: 2.65, shade: .85 },
    { y: 1.185, rx: .37, rz: .266, exp: 2.65 },
    { y: 1.255, rx: .362, rz: .26, exp: 2.65, shade: .92 },
  ], 17);
  const beltParts: BufferGeometry[] = [beltGeo];
  for (const a of [-.55, -.2, .2, .55, Math.PI - .5, Math.PI + .5]) {
    const loop = blob(.026, .082, .014, { w: 8, h: 6 });
    beltParts.push(xf(loop, [Math.sin(a) * .366, 1.185, Math.cos(a) * .263], [0, a, 0]));
  }
  for (let i = 0; i < 4; i++) { // furos do cinto
    const hole = blob(.009, .009, .006, { w: 8, h: 6 });
    beltParts.push(xf(hole, [.17 + i * .055, 1.185, .252 - i * .014], [0, .3 + i * .16, 0]));
  }
  const superRect = (x: number, y: number, z: number): [number, number, number] =>
    [Math.sign(x) * Math.pow(Math.abs(x), .6), Math.sign(y) * Math.pow(Math.abs(y), .6), z];
  const buckleParts: BufferGeometry[] = [];
  const frame = blob(.108, .074, .02, { w: 13, h: 9, deform: superRect });
  buckleParts.push(xf(frame, [0, 1.185, .26]));
  buckleParts.push(tube([[0, 1.185, .282], [.055, 1.185, .278]], () => .007, 6, 5));
  const inner = blob(.084, .052, .016, { w: 13, h: 9, deform: superRect });
  xf(inner, [0, 1.185, .266]);
  return [
    { geo: hips, mat: DMAT.pants, shadow: true },
    { geo: merge(darkParts), mat: DMAT.pantsDark },
    { geo: merge(beltParts), mat: DMAT.belt, shadow: true },
    { geo: merge(buckleParts), mat: DMAT.silver },
    { geo: inner, mat: DMAT.belt },
  ];
}

interface DemonModel {
  torso: PartDef[]; hips: PartDef[]; head: PartDef[];
  armL: { upper: PartDef[]; fore: PartDef[] }; armR: { upper: PartDef[]; fore: PartDef[] };
  legL: PartDef[]; legR: PartDef[];
}
const mirrorParts = (parts: PartDef[]): PartDef[] => parts.map(p => ({ ...p, geo: mirrorX(p.geo) }));
function buildDemon(): DemonModel {
  const armR = demonArm(); const legR = demonLeg();
  return {
    torso: demonTorso(), hips: demonHips(), head: demonHead(),
    armR, armL: { upper: mirrorParts(armR.upper), fore: mirrorParts(armR.fore) },
    legR, legL: mirrorParts(legR),
  };
}

const SIDES = [-1, 1] as const;
const WISPS = 12; // fios finos de fumaça por olho
const SMOKE = 0xff2c18;

const PossessedProcedural = forwardRef<CreatureRigHandle, { palette: Palette }>(function PossessedProcedural(_props, ref) {
  const root = useRef<Group>(null); const body = useRef<Group>(null); const head = useRef<Group>(null);
  const arms = useRef<(Group | null)[]>([]); const elbows = useRef<(Group | null)[]>([]);
  const legs = useRef<(Group | null)[]>([]);
  const smoke = useRef<(Mesh | null)[]>([]);
  const glow = useRef<{ intensity: number } | null>(null);
  const model = useMemo(() => buildDemon(), []);
  const wispGeo = useMemo(() => teardrop(), []);

  useImperativeHandle(ref, () => ({ draw(m: Monster) {
    const r = root.current; if (!r) return;
    r.visible = m.health > 0 && m.visible;
    r.position.set(m.x, terrainHeight(m.x, m.z), m.z);
    r.rotation.y = m.yaw;
    const attack = m.lunge > 0 ? Math.sin((1 - m.lunge / .42) * Math.PI) : 0;
    // Contorção de possuído: espasmo contínuo + tranco ocasional.
    const spasm = Math.sin(m.phase * 13.7) * Math.sin(m.phase * 3.9);
    const twitch = Math.sin(m.phase * 23.3) > .93 ? .14 : 0;
    const step = m.phase * 4.6; // passos pesados e lentos
    if (body.current) {
      body.current.rotation.x = .1 + attack * .38 + spasm * .04;
      body.current.rotation.z = Math.sin(step) * .055 + spasm * .07 + twitch;
      body.current.position.y = Math.abs(Math.sin(step)) * .045;
    }
    if (head.current) {
      // Cabeça inclinada de forma errada, sacudindo em espasmos.
      head.current.rotation.z = .2 + spasm * .26 + twitch * 1.7;
      head.current.rotation.x = -.14 + Math.sin(m.phase * 7.3) * .09 - attack * .3;
      head.current.rotation.y = Math.sin(m.phase * 2.7) * .32;
    }
    arms.current.forEach((arm, i) => {
      if (!arm) return;
      const side = i === 0 ? -1 : 1;
      arm.rotation.x = Math.sin(step + i * Math.PI) * .34 - .08 - attack * 1.85;
      arm.rotation.z = side * (.17 + spasm * .06 + attack * .3);
    });
    elbows.current.forEach((elbow, i) => {
      if (elbow) elbow.rotation.x = -.18 - attack * .45 + Math.sin(step + i * Math.PI) * .1;
    });
    legs.current.forEach((leg, i) => {
      if (leg) leg.rotation.x = Math.sin(step + i * Math.PI) * .4;
    });
    // Fumacinha vermelha: fios sobem dos olhos, curvam para fora/trás
    // (visíveis também de costas) e dissipam.
    smoke.current.forEach((wisp, i) => {
      if (!wisp) return;
      const side = i < WISPS ? -1 : 1;
      const t = (m.phase * .5 + (i % WISPS) / WISPS) % 1;
      wisp.position.set(
        side * (.058 + t * .07) + Math.sin(m.phase * 3.1 + i * 1.7) * .026 * t,
        .21 + t * .44,
        .145 - t * .13,
      );
      const s = .0035 + t * .008;
      wisp.scale.set(s, .035 + t * .05, s);
      wisp.rotation.z = side * t * .28;
      (wisp.material as MeshBasicMaterial).opacity = (1 - t) * .22;
    });
    if (glow.current) glow.current.intensity = .5 + Math.sin(m.phase * 9.1) * .18 + attack * .5;
  } }), []);

  return <group ref={root}><group ref={body}>
    <Parts parts={model.torso} />
    <Parts parts={model.hips} />
    <group ref={head} position={[0, 2.02, .03]}>
      <Parts parts={model.head} />
      {/* fumacinha vermelha subindo dos olhos + brilho fraco no rosto */}
      {SIDES.flatMap((side, s) => Array.from({ length: WISPS }, (_, i) => (
        <mesh key={`${side}-${i}`} geometry={wispGeo}
          ref={mesh => { smoke.current[s * WISPS + i] = mesh; }}
          position={[side * .065, .24 + i * .07, .13]}>
          <meshBasicMaterial color={SMOKE} transparent opacity={.3} depthWrite={false} blending={AdditiveBlending} />
        </mesh>
      )))}
      <pointLight ref={glow as never} position={[0, .22, .34]} color={SMOKE} intensity={.5} distance={1.7} decay={2} />
    </group>
    {SIDES.map((side, i) => {
      const arm = side < 0 ? model.armL : model.armR;
      return <group key={side} ref={g => { arms.current[i] = g; }} position={[side * .5, 1.9, 0]}>
        <Parts parts={arm.upper} />
        <group ref={g => { elbows.current[i] = g; }} position={[0, -.48, 0]}>
          <Parts parts={arm.fore} />
        </group>
      </group>;
    })}
    {SIDES.map((side, i) => <group key={side} ref={g => { legs.current[i] = g; }} position={[side * .19, 1.04, 0]}>
      <Parts parts={side < 0 ? model.legL : model.legR} />
    </group>)}
  </group></group>;
});

/** Pose neutra achatada para as prévias (render por software do modelo real). */
export function previewDemon(): PreviewPart[] {
  const m = buildDemon();
  const out: PreviewPart[] = [];
  const push = (parts: PartDef[], matrix: Matrix4) => parts.forEach(part => out.push({ ...part, matrix }));
  const bodyM = mat4([0, 0, 0], [.07, 0, .03]);
  push(m.torso, bodyM); push(m.hips, bodyM);
  const headM = bodyM.clone().multiply(mat4([0, 2.02, .03], [-.05, .1, .15]));
  push(m.head, headM);
  for (const side of SIDES) {
    const arm = side < 0 ? m.armL : m.armR;
    const armM = bodyM.clone().multiply(mat4([side * .5, 1.9, 0], [-.07, 0, side * .15]));
    push(arm.upper, armM);
    push(arm.fore, armM.clone().multiply(mat4([0, -.48, 0], [-.3, 0, 0])));
    push(side < 0 ? m.legL : m.legR,
      bodyM.clone().multiply(mat4([side * .19, 1.04, 0], [side * .06, 0, side * -.02])));
  }
  // Fumaça vermelha estática subindo dos olhos.
  const wisp = teardrop();
  for (const side of SIDES) for (let i = 0; i < WISPS; i++) {
    const t = (i + .5) / WISPS;
    const s = .0035 + t * .008;
    out.push({
      geo: wisp, mat: { color: SMOKE, opacity: (1 - t) * .04, additive: true, depthWrite: false },
      matrix: headM.clone().multiply(mat4(
        [side * (.06 + t * .1) + Math.sin(i * 1.7) * .02 * t, .21 + t * .5, .145 - t * .13],
        [0, 0, side * t * .55], [s, .055 + t * .085, s])),
    });
  }
  return out;
}


/**
 * Possuído/demônio com GLB opcional (glb/models.ts): sem modelo registrado
 * é o procedural acima; com modelo, mesma assinatura draw(m), com espasmo
 * virando parâmetro de pose. A fumacinha vermelha dos olhos e o brilho do
 * procedural não acompanham o GLB (overlay futuro via socket cabeca).
 */
export const Possessed = forwardRef<CreatureRigHandle, { palette: Palette }>(function Possessed(props, ref) {
  const procedural = useRef<CreatureRigHandle>(null);
  const glb = useRef<GlbActorHandle>(null);
  const root = useRef<Group>(null);
  useImperativeHandle(ref, () => ({ draw(m: Monster) {
    if (!glb.current || !root.current) { procedural.current?.draw(m); return; }
    const r = root.current;
    r.visible = m.health > 0 && m.visible;
    r.position.set(m.x, terrainHeight(m.x, m.z), m.z);
    r.rotation.y = m.yaw;
    glb.current.pose({
      phase: m.phase * 4.6, amp: .7, lean: .1, spasm: 1,
      attack: m.lunge > 0 ? Math.sin((1 - m.lunge / .42) * Math.PI) : 0,
      headTilt: .2, headYaw: Math.sin(m.phase * 2.7) * .32,
    });
  } }), []);
  if (!hasGlbModel('demonio')) return <PossessedProcedural ref={ref} {...props} />;
  return <group ref={root}>
    <GlbBoundary label="demonio" fallback={<PossessedProcedural ref={procedural} {...props} />}>
      <GlbActor ref={glb} actor="demonio" />
    </GlbBoundary>
  </group>;
});
