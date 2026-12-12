// Fantasma remodelado a partir da referência do dono (frente e costas),
// com acabamento esculpido: homem magro, alto e triste, translúcido com
// brilho azul-esverdeado espectral e fios de névoa subindo ao redor do
// corpo. Cabelo castanho bagunçado em mechas, rosto pálido alongado,
// olheiras profundas, sobrancelhas caídas, expressão sofrida, orelhas
// aparentes, pescoço fino, camisa social clara com gola aberta, bolso no
// peito e mangas enroladas até o cotovelo, gravata escura frouxa com nó
// baixo, cinto fino, calça social cinza com vinco, sapatos sociais,
// braços longos caídos com mãos pálidas de dedos longos, flutuando com
// os pés fora do chão e as pontas para baixo. Costas: pala/costura da
// camisa, bolsos traseiros da calça e névoa ao redor.
//
// Geometria suave esculpida (lofts de perfil, tubos afunilados, blobs
// deformados por vértice, normais suaves, sombreamento por vértice) e
// materiais PBR com textura procedural de tecido/couro/pele/cabelo —
// nenhuma primitiva aparente. Peças fundidas por material: poucos draw
// calls, bem abaixo de ~25 mil triângulos.
//
// Efeitos: transparência real em todas as peças (opacity .62–.88,
// depthWrite desligado para uma peça não cortar a outra), emissivo ciano
// suave, halo aditivo ao redor do corpo + brilho no chão sob os pés,
// fumaça procedural barata (gotas instanciadas subindo em hélice +
// faíscas instanciadas, 2 draw calls), flutuação com balanço e fade ao
// piscar — o comportamento de visibilidade continua o da simulação
// (m.visible alternando); aqui só a opacidade interpola em ~0,35s em vez
// de cortar seco. Fraquezas (sal/ferro) e interface com Monsters/Scene
// inalteradas: mesmo draw(m), mesma assinatura { palette, spirit }.
// Cores locais fiéis à referência em qualquer tema; o ciano espectral
// acompanha a paleta (p.ghost).
//
// Espírito e fantasma são a MESMA criatura (correção do dono): as duas
// aparições usam este corpo/rosto. O espírito (caso do sino no cemitério)
// só ganha acessórios sobre o mesmo modelo — correntes cruzadas no peito
// e o sino enferrujado na mão — sem virar outra criatura. Nomes, casos e
// fraquezas (sal/ferro nos dois) ficam como estão no bestiário.
import { forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import {
  AdditiveBlending, BackSide, BufferGeometry, CatmullRomCurve3, DataTexture,
  DoubleSide, Euler, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Mesh,
  Object3D, Quaternion, RepeatWrapping, SRGBColorSpace, TorusGeometry, Vector3,
  type Material,
} from 'three';
import { terrainHeight } from '../sim/content';
import type { CreatureRigHandle } from './Werewolf';
import type { Palette } from './palette';
import type { Vec3 } from './rig';
import type { Monster } from '../sim/engine';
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
    { y: -.5, rx: .001, rz: .001 }, { y: -.3, rx: .62, rz: .62 },
    { y: .02, rx: .92, rz: .92 }, { y: .34, rx: .58, rz: .58 },
    { y: .55, rx: .001, rz: .001 },
  ], 5);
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

// ===== Fantasma / espírito esculpido =====
const GLOW = 0x9fe8e0;
const GMAT = {
  skin: { color: 0xb7ccc6, opacity: .88, emissive: GLOW, ei: .1, rough: .62, tex: 'skin', texRepeat: [2, 2], bump: .15, depthWrite: false },
  skinShade: { color: 0x93aca6, opacity: .78, emissive: GLOW, ei: .08, rough: .55, tex: 'skin', texRepeat: [2, 2], bump: .15, depthWrite: false },
  lip: { color: 0x8fb0aa, opacity: .72, emissive: GLOW, ei: .2, rough: .5, depthWrite: false },
  socket: { color: 0x39525e, opacity: .62, emissive: GLOW, ei: .1, rough: .7, depthWrite: false },
  dark: { color: 0x16242e, opacity: .88, emissive: GLOW, ei: .05, rough: .35, depthWrite: false },
  hair: { color: 0x5a3d2c, opacity: .92, emissive: GLOW, ei: .06, rough: .85, tex: 'hair', texRepeat: [6, 3], bump: .45, depthWrite: false },
  shirt: { color: 0x9db8b1, opacity: .88, emissive: GLOW, ei: .15, rough: .62, tex: 'fabric', texRepeat: [4, 3], bump: .35, depthWrite: false },
  shirtShade: { color: 0x8fa8a2, opacity: .72, emissive: GLOW, ei: .13, rough: .68, tex: 'fabric', texRepeat: [4, 3], bump: .35, depthWrite: false },
  tie: { color: 0x465e63, opacity: .84, emissive: GLOW, ei: .14, rough: .6, tex: 'fabric', texRepeat: [2, 4], bump: .3, depthWrite: false },
  belt: { color: 0x303f3d, opacity: .84, emissive: GLOW, ei: .16, rough: .55, tex: 'leather', texRepeat: [6, 1], bump: .4, depthWrite: false },
  buckle: { color: 0x9fb4b2, opacity: .85, emissive: GLOW, ei: .25, rough: .3, metal: .85, depthWrite: false },
  pants: { color: 0x6b7d84, opacity: .9, emissive: GLOW, ei: .13, rough: .78, tex: 'twill', texRepeat: [3, 4], bump: .35, depthWrite: false },
  pantsDark: { color: 0x5a6b71, opacity: .76, emissive: GLOW, ei: .2, rough: .82, tex: 'twill', texRepeat: [3, 4], bump: .35, depthWrite: false },
  shoe: { color: 0x39484a, opacity: .82, emissive: GLOW, ei: .18, rough: .42, tex: 'leather', texRepeat: [3, 2], bump: .35, depthWrite: false },
  chain: { color: 0x8fa5a8, opacity: .8, emissive: GLOW, ei: .16, rough: .42, metal: .85, depthWrite: false },
  bell: { color: 0x8a5638, opacity: .82, emissive: GLOW, ei: .12, rough: .55, metal: .55, tex: 'leather', texRepeat: [4, 2], bump: .6, depthWrite: false, doubleSide: true },
} satisfies Record<string, MatDef>;

/** Cabeça alongada e triste: crânio deformado + feições suaves esculpidas. */
function ghostHead(): PartDef[] {
  const skull = blob(.118, .156, .118, {
    w: 21, h: 16,
    deform: (x, y, z) => {
      const front = sstep(-.1, .75, z);
      // Mandíbula afunilando até o queixo; têmporas estreitas.
      const jaw = sstep(.05, -.95, y);
      x *= 1 - .17 * jaw * jaw - .08 * gauss(y, .35, .3);
      // Maçãs do rosto salientes, bochechas ocas de tristeza.
      x *= 1 + .07 * gauss(y, -.22, .2) * Math.abs(x);
      z -= .1 * gauss(Math.abs(x), .62, .34) * gauss(y, -.42, .26) * front;
      // Testa levemente inclinada, crista da sobrancelha suave.
      z -= .05 * sstep(.45, 1, y) * front;
      z += .045 * gauss(y, .24, .15) * front;
      // Órbitas fundas (olhos encovados).
      z -= .13 * gauss(Math.abs(x), .4, .3) * gauss(y, .06, .24) * front;
      // Queixo pequeno projetado; nuca cheia.
      z += .06 * gauss(y, -.88, .2) * front;
      if (z < 0) z *= 1.06;
      return [x, y, z];
    },
    shadeFn: (x, y, z) => {
      const front = sstep(0, .7, z);
      let s = 1;
      s -= .5 * gauss(Math.abs(x), .4, .34) * gauss(y, -.02, .3) * front; // olheiras fundas
      s -= .2 * gauss(Math.abs(x), .62, .3) * gauss(y, -.45, .28) * front; // bochecha oca
      s -= .16 * gauss(y, -.98, .25); // sob o queixo
      s -= .12 * gauss(Math.abs(x), .18, .16) * gauss(y, -.35, .3) * front; // lados do nariz
      return [s * .9, s * .98, s * 1.06];
    },
  });
  xf(skull, [0, .045, 0]);
  const skinParts: BufferGeometry[] = [skull];
  const shadeParts: BufferGeometry[] = [];
  const darkParts: BufferGeometry[] = [];
  const browParts: BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    // Orelha aparente com hélice interna.
    const ear = blob(.015, .04, .027, { w: 14, h: 11, deform: (x, y, z) => [x, y, z - .25 * gauss(y, .1, .7) * Math.abs(x)] });
    skinParts.push(xf(ear, [side * .11, .025, -.006], [0, 0, side * -.08]));
    shadeParts.push(tube([
      [side * .124, .052, .006], [side * .127, .02, -.01], [side * .121, -.01, .0],
    ], t => .0055 * (1 - t * .4), 5, 5));
    // Olho amendoado fundo e escuro, menor que a órbita.
    const eye = blob(.0145, .0105, .009, { w: 10, h: 8 });
    darkParts.push(xf(eye, [side * .041, .05, .099]));
    darkParts.push(tube([
      [side * .025, .058, .102], [side * .041, .062, .105], [side * .058, .056, .098],
    ], t => .0026 * (1 - Math.abs(t - .5)), 5, 6));
    // Sobrancelha fina caída de tristeza (ponta interna erguida).
    browParts.push(tube([
      [side * .013, .096, .105], [side * .044, .091, .105], [side * .077, .074, .091],
    ], t => .0046 * (1 - t * .5), 6, 6));
    // Sulco nasolabial sofrido.
    shadeParts.push(tube([
      [side * .026, -.05, .096], [side * .037, -.072, .092], [side * .04, -.088, .086],
    ], () => .0024, 5, 5));
    // Asa do nariz + narina.
    const wing = blob(.015, .011, .012, { w: 8, h: 6 });
    shadeParts.push(xf(wing, [side * .02, -.048, .102]));
    const nostril = blob(.007, .005, .006, { w: 8, h: 6 });
    darkParts.push(xf(nostril, [side * .01, -.058, .106]));
  }
  // Nariz: ponte, dorso, ponta e base num tubo contínuo.
  skinParts.push(tube([
    [0, .056, .102], [0, .026, .108], [0, -.006, .114], [0, -.032, .108], [0, -.046, .1],
  ], t => .009 + .004 * gauss(t, .7, .3), 9, 9));
  // Boca pequena virada para baixo: lábios + linha escura entre eles.
  const lipParts: BufferGeometry[] = [
    tube([[-.035, -.082, .088], [-.018, -.072, .1], [0, -.074, .103], [.018, -.072, .1], [.035, -.082, .088]],
      t => .005 * (1 - Math.abs(t - .5) * .7), 6, 9),
    tube([[-.024, -.09, .09], [0, -.094, .1], [.024, -.09, .09]],
      t => .006 * (1 - Math.abs(t - .5) * .8), 6, 8),
  ];
  darkParts.push(tube([[-.031, -.08, .094], [0, -.079, .104], [.031, -.08, .094]], () => .0028, 5, 8));
  // Rugas da testa.
  for (const [wy, wz] of [[.138, .094], [.16, .086]] as const) {
    shadeParts.push(tube([[-.05, wy - .006, wz - .018], [0, wy, wz], [.05, wy - .006, wz - .018]], () => .0027, 5, 8));
  }
  return [
    { geo: merge(skinParts), mat: GMAT.skin },
    { geo: merge(shadeParts), mat: GMAT.skinShade },
    { geo: merge(darkParts), mat: GMAT.dark },
    { geo: merge(browParts), mat: { ...GMAT.hair, color: 0x3d2b20 } },
    { geo: merge(lipParts), mat: GMAT.lip },
    { geo: ghostHair(), mat: GMAT.hair },
  ];
}

/** Cabelo castanho bagunçado: casca com volume natural + mechas finas
 *  deitadas sobre a casca, franja irregular sobre a testa. */
function ghostHair(): BufferGeometry {
  const shell = blob(.13, .166, .135, {
    w: 23, h: 17,
    deform: (x, y, z) => {
      // Linha do cabelo: franja baixa e irregular na frente, laterais
      // cobrindo o topo das orelhas, nuca baixa atrás.
      const front = sstep(-.55, .75, z);
      const ang = Math.atan2(z, x);
      const edge = -.78 + front * 1.16 + .15 * Math.sin(ang * 7 + 1.7) * front + .07 * Math.sin(ang * 13) * front
        + .05 * Math.sin(ang * 5 - .6) * (1 - front);
      const below = sstep(edge, edge - .34, y);
      x *= 1 - .55 * below; z = z * (1 - .55 * below) - .13 * below;
      y += .18 * below;
      // Volume bagunçado suave (sem espetar): ondulação larga da massa.
      const n = Math.sin(ang * 6 + y * 4.5) * .02 + Math.sin(y * 13 + x * 7) * .011;
      const r = 1 + n * sstep(-.3, .7, y);
      // Topo levemente achatado, massa caindo para os lados.
      y -= .06 * sstep(.55, 1, y) * Math.abs(x);
      y += .045 * gauss(x, -.32, .45) * sstep(.25, 1, y); // volume assimétrico bagunçado
      x += .03 * sstep(.2, 1, y) * front; // massa varrida para o lado
      return [x * r, y, z * r - .035];
    },
    shadeFn: (x, y) => { const s = .66 + .34 * sstep(-.8, .9, y); return [s, s, s]; },
  });
  xf(shell, [0, .08, -.014]);
  const parts: BufferGeometry[] = [shell];
  // Ponto sobre a casca (elipsoide) para deitar as mechas finas.
  const scalp = (az: number, pol: number, lift = 1.015): Vec3 => [
    Math.sin(pol) * Math.sin(az) * .13 * lift,
    .08 + Math.cos(pol) * .166 * lift,
    -.014 + Math.sin(pol) * Math.cos(az) * .135 * lift - .005,
  ];
  // Mechas finas seguindo a casca da coroa para baixo (textura de cabelo,
  // não tentáculos): raio ~6-9 mm, achatadas, pontas afuniladas.
  for (let i = 0; i < 44; i++) {
    const az = (i / 44) * Math.PI * 2 + Math.sin(i * 12.9898) * .09;
    const frontness = Math.cos(az); // 1 = frente
    const polEnd = frontness > .45 ? 1.02 + .14 * Math.abs(Math.sin(i * 7.3))
      : 1.85 + .35 * Math.abs(Math.sin(i * 5.1)) - .3 * Math.max(0, frontness);
    const sway = Math.sin(i * 3.7) * .07;
    parts.push(tube([
      scalp(az, .32),
      scalp(az + sway * .5, polEnd * .55),
      scalp(az + sway, polEnd),
    ], t => (.0088 - .0045 * t) * (0.55 + .45 * sstep(0, .25, t)), 5, 7,
      { flat: .5, shade: t => .66 + .44 * t }));
  }
  // Franja irregular: fios finos caindo sobre a testa, comprimentos variados.
  for (let i = 0; i < 11; i++) {
    const fx = -.082 + i * .0164 + Math.sin(i * 9.1) * .004;
    const tipY = .132 + Math.abs(Math.sin(i * 4.3 + 1.2)) * .03;
    parts.push(tube([
      [fx * .8, .205, .09], [fx, .175, .115], [fx * 1.05, tipY, .12],
    ], t => .0095 * (1 - t * .5), 5, 6, { flat: .38, shade: t => .78 + .3 * t }));
  }
  for (const side of [-1, 1]) { // costeletas curtas junto à orelha
    const burn = blob(.012, .04, .022, { w: 8, h: 6 });
    parts.push(xf(burn, [side * .108, .012, .036]));
  }
  return merge(parts);
}

/** Mão pálida de dedos longos (palma voltada para a coxa). */
function ghostHand(): BufferGeometry[] {
  const palm = blob(.027, .078, .05, {
    w: 14, h: 11,
    deform: (x, y, z) => [x * (1 - .25 * sstep(.2, -1, y)), y, z * (1 - .3 * sstep(.3, -1, y))],
  });
  xf(palm, [0, -.755, .004]);
  const parts: BufferGeometry[] = [palm];
  const fingers: [number, number][] = [[-.031, .09], [-.011, .11], [.01, .103], [.03, .076]];
  for (const [zo, len] of fingers) {
    parts.push(tube([
      [0, -.8, zo], [.002, -.8 - len * .55, zo * 1.04], [.008, -.8 - len, zo * .92],
    ], t => .0092 * (1 - t * .4) * (1 + .16 * gauss(t, .45, .16)), 7, 8));
  }
  // Polegar na frente, curvado para dentro.
  parts.push(tube([[0, -.72, .038], [-.012, -.79, .05], [-.02, -.855, .042]],
    t => .0095 * (1 - t * .42), 7, 8));
  return parts;
}

/** Braço (lado +X): manga enrolada até o cotovelo, antebraço e mão pálidos. */
function ghostArm(): PartDef[] {
  const sleeve = loft([
    { y: .015, rx: .064, rz: .066 }, { y: -.07, rx: .059, rz: .06, fold: .04, foldN: 6 },
    { y: -.18, rx: .052, rz: .053, cz: .012, fold: .045, foldN: 6, foldPhase: 1.2 },
    { y: -.28, rx: .047, rz: .048, cz: .02, fold: .035, foldN: 6 },
    { y: -.32, rx: .046, rz: .047, cz: .022 },
  ], 13, { capTop: .05 });
  const cap = blob(.055, .062, .062, {
    w: 18, h: 13,
    deform: (x, y, z) => [x * (1 - .3 * sstep(0, -1, y)), y, z * (1 - .22 * sstep(0, -1, y))],
  });
  xf(cap, [-.008, -.012, 0]);
  // Punho enrolado: banda com bojo e dobra, sombra por baixo.
  const cuff = loft([
    { y: -.295, rx: .053, rz: .054 }, { y: -.325, rx: .065, rz: .066, fold: .055, foldN: 7 },
    { y: -.365, rx: .067, rz: .068, fold: .06, foldN: 7, foldPhase: .8 },
    { y: -.4, rx: .059, rz: .06, shade: .8 }, { y: -.415, rx: .048, rz: .049, shade: .68 },
  ], 13);
  const forearm = loft([
    { y: -.36, rx: .047, rz: .049, cz: .022 }, { y: -.46, rx: .046, rz: .048, cz: .024 },
    { y: -.56, rx: .039, rz: .041, cz: .018 }, { y: -.66, rx: .032, rz: .034, cz: .01 },
    { y: -.72, rx: .027, rz: .029, cz: .004 }, { y: -.75, rx: .025, rz: .027 },
  ], 12, { shadeFn: (th, y, base) => base * (1 - .18 * gauss(y, -.4, .05)) });
  // Cotovelo: bojo ósseo atrás, na dobra da manga enrolada.
  const elbow = blob(.04, .045, .042, { w: 10, h: 8 });
  xf(elbow, [0, -.4, -.012]);
  return [
    { geo: merge([sleeve, cap]), mat: GMAT.shirt },
    { geo: cuff, mat: GMAT.shirtShade },
    { geo: merge([forearm, elbow, ...ghostHand()]), mat: GMAT.skin },
  ];
}

/** Perna (lado +X): calça social com vinco, barra enrolada, sapato caído. */
function ghostLeg(): PartDef[] {
  const leg = loft([
    { y: .08, rx: .083, rz: .08 }, { y: -.06, rx: .079, rz: .077, fold: .018, foldN: 6 },
    { y: -.24, rx: .07, rz: .068, fold: .022, foldN: 6, foldPhase: .7 },
    { y: -.42, rx: .054, rz: .055, cz: .004 }, // joelho
    { y: -.56, rx: .055, rz: .058, cz: -.012, fold: .02, foldN: 6 }, // panturrilha
    { y: -.72, rx: .047, rz: .049, cz: -.006 },
    { y: -.83, rx: .043, rz: .045 },
    { y: -.855, rx: .05, rz: .052, fold: .055, foldN: 7 }, // barra enrolada
    { y: -.895, rx: .051, rz: .053, fold: .05, foldN: 7, foldPhase: .9, shade: .86 },
    { y: -.92, rx: .046, rz: .048, shade: .72 },
  ], 14, {
    capTop: .05, capBottom: .025,
    shadeFn: (th, y, base) => {
      const front = gauss(Math.atan2(Math.sin(th - Math.PI / 2), Math.cos(th - Math.PI / 2)), 0, .16);
      const back = gauss(Math.atan2(Math.sin(th + Math.PI / 2), Math.cos(th + Math.PI / 2)), 0, .16);
      return base * (1 - .22 * front * sstep(-.85, -.5, y) - .18 * back);
    },
  });
  // Sapato social com a ponta caída (flutuando).
  const shoeParts: BufferGeometry[] = [];
  const upper = blob(.062, .047, .104, {
    w: 18, h: 13,
    deform: (x, y, z) => {
      const toe = sstep(.05, 1, z);
      x *= 1 - .13 * toe * toe; // biqueira arredondada, não pontuda
      y -= .16 * toe * toe;
      y *= 1 - .35 * sstep(-.2, -1, y); // sola plana
      return [x, y, z];
    },
  });
  shoeParts.push(xf(upper, [0, 0, .03]));
  const sole = blob(.058, .015, .114, { w: 18, h: 13, deform: (x, y, z) => [x * (1 - .16 * sstep(.2, 1, z)), y, z] });
  shoeParts.push(xf(sole, [0, -.034, .032]));
  const heel = blob(.044, .032, .036, { w: 8, h: 6 });
  shoeParts.push(xf(heel, [0, -.048, -.058]));
  for (let i = 0; i < 3; i++) { // cadarços
    shoeParts.push(tube([[-.03, .032 - i * .004, -.01 + i * .026], [0, .04 - i * .004, -.004 + i * .026], [.03, .032 - i * .004, -.01 + i * .026]],
      () => .0042, 5, 5));
  }
  const shoe = merge(shoeParts);
  xf(shoe, [0, -.95, -.012], [.34, 0, 0]);
  return [
    { geo: leg, mat: GMAT.pants },
    { geo: shoe, mat: GMAT.shoe },
  ];
}

/** Tronco: camisa social solta, gola aberta, bolso, pala nas costas. */
function ghostTorso(): PartDef[] {
  const shirtGeo = loft([
    { y: 1.09, rx: .158, rz: .107, exp: 2.6, fold: .014, foldN: 8, shade: .9 },
    { y: 1.17, rx: .15, rz: .103, exp: 2.6, fold: .02, foldN: 8 },
    { y: 1.26, rx: .167, rz: .111, exp: 2.6, fold: .024, foldN: 8, foldPhase: .6 },
    { y: 1.36, rx: .183, rz: .119, exp: 2.55, cz: .003, fold: .018, foldN: 8 },
    { y: 1.45, rx: .19, rz: .121, exp: 2.5, cz: .005, fold: .012, foldN: 8 },
    { y: 1.53, rx: .196, rz: .119, exp: 2.5, cz: .003 },
    { y: 1.59, rx: .192, rz: .111, exp: 2.45 },
    { y: 1.64, rx: .174, rz: .1, exp: 2.4 },
    { y: 1.68, rx: .142, rz: .087, exp: 2.3 },
    { y: 1.705, rx: .09, rz: .066, exp: 2.2, shade: .85 },
  ], 18, {
    capTop: .035,
    shadeFn: (th, y, base) => {
      const side = Math.abs(Math.cos(th));
      let s = base * (1 - .16 * gauss(side, 1, .35) * gauss(y, 1.5, .16)); // axilas
      s *= 1 - .13 * (0.5 + 0.5 * Math.sin(th * 9 + y * 4)) * gauss(y, 1.32, .3); // dobras verticais
      s *= 1 - .12 * gauss(y, 1.18, .05); // sombra sobre o cinto
      return s;
    },
  });
  const shirtParts: BufferGeometry[] = [shirtGeo];
  // Bolso no peito (lado esquerdo dele) com aba.
  const pocket = blob(.054, .062, .016, { w: 14, h: 11, deform: (x, y, z) => [x, y - .18 * sstep(.4, -1, y) * Math.abs(x), z] });
  shirtParts.push(xf(pocket, [.104, 1.448, .104], [.06, -.28, 0]));
  const flap = blob(.052, .017, .016, { w: 10, h: 6 });
  shirtParts.push(xf(flap, [.106, 1.512, .11], [.06, -.28, 0]));
  // Gola: banda atrás/lados + pontas abertas na frente.
  const bandPts: Vec3[] = [];
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * (.72 + (i / 10) * 1.56); // arco pelas costas
    bandPts.push([Math.cos(a) * .088, 1.7 + Math.sin(i / 10 * Math.PI) * .012, Math.sin(a) * .07]);
  }
  shirtParts.push(tube(bandPts, () => .023, 7, 12, { flat: .5 }));
  const collarParts: BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const leaf = blob(.041, .07, .011, {
      w: 14, h: 11,
      deform: (x, y, z) => [x * (1 - .5 * sstep(0, -1, y)), y, z],
    });
    collarParts.push(xf(leaf, [side * .06, 1.655, .08], [.28, side * -.3, side * .3]));
  }
  const shadeParts: BufferGeometry[] = [];
  // Vista frontal (placket) com costuras laterais visíveis ao lado da gravata.
  shadeParts.push(tube([[0, 1.62, .114], [0, 1.46, .13], [0, 1.3, .12], [0, 1.16, .112]],
    () => .021, 7, 9, { flat: .38 }));
  for (const side of [-1, 1]) {
    shadeParts.push(tube([[side * .04, 1.6, .108], [side * .041, 1.45, .124], [side * .04, 1.3, .114], [side * .039, 1.17, .106]],
      () => .0035, 5, 8));
    // Costura do bolso (contorno) no lado esquerdo dele.
    if (side > 0) {
      shadeParts.push(tube([[.058, 1.5, .118], [.104, 1.512, .126], [.148, 1.495, .1], [.146, 1.4, .098], [.104, 1.388, .12], [.06, 1.4, .116]],
        () => .0032, 5, 12));
    }
  }
  const buttonParts: BufferGeometry[] = [];
  for (const [by, bz] of [[1.642, .112]] as const) {
    const btn = blob(.0085, .0085, .005, { w: 8, h: 6 });
    buttonParts.push(xf(btn, [0, by, bz]));
  }
  // Pala e prega central nas costas.
  shadeParts.push(tube([[-.155, 1.575, -.1], [0, 1.585, -.118], [.155, 1.575, -.1]], () => .004, 5, 9));
  shadeParts.push(tube([[0, 1.58, -.117], [0, 1.38, -.12], [0, 1.2, -.108]], () => .0036, 5, 8));
  // Peito pálido no V da gola + pescoço fino com pomo de adão.
  const chestV = blob(.046, .072, .034, { w: 8, h: 6 });
  xf(chestV, [0, 1.63, .068]);
  const neck = loft([
    { y: 1.62, rx: .058, rz: .052 }, { y: 1.7, rx: .044, rz: .042, cz: .004 },
    { y: 1.78, rx: .041, rz: .04, cz: .006 }, { y: 1.86, rx: .045, rz: .044, cz: .006 },
  ], 12, { shadeFn: (th, y, base) => base * (1 - .2 * gauss(y, 1.68, .06)) });
  const adam = blob(.016, .02, .014, { w: 8, h: 6 });
  xf(adam, [0, 1.745, .042]);
  const pocketBtn = blob(.008, .008, .005, { w: 8, h: 6 });
  buttonParts.push(xf(pocketBtn, [.106, 1.512, .128], [0, -.28, 0]));
  return [
    { geo: merge(shirtParts), mat: GMAT.shirt },
    { geo: merge(shadeParts), mat: GMAT.shirtShade },
    { geo: merge(buttonParts), mat: GMAT.dark },
    { geo: merge(collarParts), mat: GMAT.shirt },
    { geo: merge([chestV, neck, adam]), mat: GMAT.skinShade },
  ];
}

/** Quadril, cinto fino com fivela, bolsos da calça. */
function ghostHips(): PartDef[] {
  const hips = loft([
    { y: .93, rx: .146, rz: .102, exp: 2.5, shade: .88 },
    { y: 1.0, rx: .161, rz: .112, exp: 2.55 },
    { y: 1.08, rx: .16, rz: .111, exp: 2.55 },
    { y: 1.135, rx: .155, rz: .107, exp: 2.5 },
  ] , 22, { capBottom: .035, capTop: .02 });
  const darkParts: BufferGeometry[] = [];
  darkParts.push(tube([[0, 1.12, .108], [0, 1.02, .113], [0, .96, .104]], () => .0038, 5, 6)); // braguilha
  for (const side of [-1, 1]) {
    darkParts.push(tube([[side * .145, 1.1, .062], [side * .115, 1.045, .092], [side * .082, 1.015, .104]],
      () => .0038, 5, 6)); // boca do bolso frontal
    const backPocket = blob(.05, .056, .011, { w: 14, h: 11, deform: (x, y, z) => [Math.sign(x) * Math.pow(Math.abs(x), .62), Math.sign(y) * Math.pow(Math.abs(y), .62), z] });
    darkParts.push(xf(backPocket, [side * .08, 1.025, -.102], [-.05, side * .22, 0]));
  }
  const beltGeo = loft([
    { y: 1.112, rx: .166, rz: .113, exp: 2.6, shade: .85 },
    { y: 1.138, rx: .17, rz: .116, exp: 2.6 },
    { y: 1.164, rx: .166, rz: .113, exp: 2.6, shade: .92 },
  ], 18);
  const beltParts: BufferGeometry[] = [beltGeo];
  for (const a of [-.5, -.18, .18, .5, Math.PI]) { // passadores
    const loop = blob(.013, .034, .008, { w: 8, h: 6 });
    beltParts.push(xf(loop, [Math.sin(a) * .168, 1.138, Math.cos(a) * .115], [0, a, 0]));
  }
  const buckleParts: BufferGeometry[] = [];
  const frame = blob(.04, .027, .011, { w: 14, h: 11, deform: (x, y, z) => [Math.sign(x) * Math.pow(Math.abs(x), .62), Math.sign(y) * Math.pow(Math.abs(y), .62), z] });
  buckleParts.push(xf(frame, [0, 1.138, .114]));
  const pin = tube([[0, 1.138, .126], [.02, 1.138, .124]], () => .0035, 5, 5);
  buckleParts.push(pin);
  const inner = blob(.029, .017, .008, { w: 11, h: 9, deform: (x, y, z) => [Math.sign(x) * Math.pow(Math.abs(x), .62), Math.sign(y) * Math.pow(Math.abs(y), .62), z] });
  xf(inner, [0, 1.138, .118]);
  return [
    { geo: hips, mat: GMAT.pants },
    { geo: merge(darkParts), mat: GMAT.pantsDark },
    { geo: merge(beltParts), mat: GMAT.belt },
    { geo: merge(buckleParts), mat: GMAT.buckle },
    { geo: inner, mat: GMAT.belt },
  ];
}

/** Gravata frouxa: nó trapezoidal baixo, lâmina larga com caimento e
 *  ponta, lâmina traseira espiando ao lado. */
function ghostTie(): PartDef[] {
  const knot = blob(.027, .033, .019, {
    w: 11, h: 9,
    deform: (x, y, z) => [x * (1 - .38 * sstep(.25, -1, y)), y, z * (1 - .25 * Math.abs(x))],
  });
  xf(knot, [0, -.012, .006], [.16, 0, .06]);
  const blade = loft([
    { y: -.035, rx: .02, rz: .0085, cz: .004 }, { y: -.13, rx: .03, rz: .009, cz: .012, cx: .002 },
    { y: -.25, rx: .034, rz: .0095, cz: .018, cx: .005 }, { y: -.36, rx: .035, rz: .0095, cz: .022, cx: .008 },
    { y: -.435, rx: .027, rz: .0085, cz: .024, cx: .009 }, { y: -.49, rx: .001, rz: .002, cz: .025, cx: .009 },
  ], 13, {
    shadeFn: (th, y, base) => {
      const front = gauss(Math.atan2(Math.sin(th - Math.PI / 2), Math.cos(th - Math.PI / 2)), 0, .55);
      // Vinco central + listras diagonais sutis do tecido da gravata.
      return base * (1 - .3 * gauss(Math.atan2(Math.sin(th - Math.PI / 2), Math.cos(th - Math.PI / 2)), 0, .16))
        * (1 - .16 * front * (0.5 + 0.5 * Math.sin(y * 46 + Math.cos(th) * 2.4)));
    },
  });
  const backBlade = loft([
    { y: -.04, rx: .016, rz: .006, cx: -.026, cz: -.004 }, { y: -.18, rx: .021, rz: .0065, cx: -.031, cz: 0 },
    { y: -.3, rx: .013, rz: .005, cx: -.033, cz: .004 }, { y: -.35, rx: .001, rz: .002, cx: -.033, cz: .005 },
  ], 11);
  shade(backBlade, () => [.7, .7, .7]);
  return [{ geo: merge([knot, blade, backBlade]), mat: GMAT.tie }];
}

/** Correntes cruzadas + sino enferrujado (espírito = mesmo corpo + acessórios). */
function ghostChains(): PartDef[] {
  const links: BufferGeometry[] = [];
  const strand = (from: Vec3, to: Vec3, sag: number, n: number) => {
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const p: Vec3 = [
        from[0] + (to[0] - from[0]) * t,
        from[1] + (to[1] - from[1]) * t - Math.sin(t * Math.PI) * sag,
        from[2] + (to[2] - from[2]) * t + Math.sin(t * Math.PI) * .035,
      ];
      const link = new TorusGeometry(.022, .007, 6, 10);
      shade(link, () => [.85, .85, .85]);
      links.push(xf(link, p, [i % 2 ? Math.PI / 2 : .25, .35, Math.atan2(to[1] - from[1], to[0] - from[0])]));
    }
  };
  strand([-.17, 1.58, .1], [.16, 1.18, .11], .03, 9);
  strand([.17, 1.58, .1], [-.16, 1.18, .11], .03, 9);
  strand([-.13, 1.62, .09], [.13, 1.62, .09], .17, 7); // laço pendurado
  return [{ geo: merge(links), mat: GMAT.chain }];
}
function ghostBell(): PartDef[] {
  const handle = tube([[0, .02, 0], [0, -.07, .005], [0, -.13, .01]], t => .017 * (1 - t * .25), 7, 5);
  const bodyGeo = loft([
    { y: -.13, rx: .032, rz: .032 }, { y: -.17, rx: .062, rz: .062 },
    { y: -.23, rx: .082, rz: .082 }, { y: -.29, rx: .095, rz: .095 },
    { y: -.335, rx: .118, rz: .118 }, { y: -.355, rx: .122, rz: .122, shade: .8 },
  ], 14, { capTop: .03 });
  const clapper = blob(.034, .04, .034, { w: 8, h: 6 });
  xf(clapper, [0, -.385, 0]);
  return [
    { geo: handle, mat: { ...GMAT.bell, color: 0x6b4a33, metal: 0 } },
    { geo: bodyGeo, mat: GMAT.bell },
    { geo: clapper, mat: GMAT.dark },
  ];
}

interface GhostModel {
  torso: PartDef[]; hips: PartDef[]; head: PartDef[]; tie: PartDef[];
  armL: PartDef[]; armR: PartDef[]; legL: PartDef[]; legR: PartDef[];
  chains: PartDef[]; bell: PartDef[];
}
const mirrorParts = (parts: PartDef[]): PartDef[] => parts.map(p => ({ ...p, geo: mirrorX(p.geo) }));
function buildGhost(spirit: boolean): GhostModel {
  const armR = ghostArm(); const legR = ghostLeg();
  return {
    torso: ghostTorso(), hips: ghostHips(), head: ghostHead(), tie: ghostTie(),
    armR, armL: mirrorParts(armR), legR, legL: mirrorParts(legR),
    chains: spirit ? ghostChains() : [], bell: spirit ? ghostBell() : [],
  };
}

const WISPS = 12; const SPARKS = 12;

const GhostProcedural = forwardRef<CreatureRigHandle, { palette: Palette; spirit?: boolean }>(function GhostProcedural({ palette: p, spirit = false }, ref) {
  const root = useRef<Group>(null); const body = useRef<Group>(null); const head = useRef<Group>(null);
  const tie = useRef<Group>(null); const bell = useRef<Group>(null);
  const arms = useRef<(Group | null)[]>([]); const legs = useRef<(Group | null)[]>([]);
  const wisps = useRef<InstancedMesh>(null); const sparks = useRef<InstancedMesh>(null);
  const dummy = useRef(new Object3D());
  const mats = useRef<Material[]>([]); const fade = useRef(0); const lastPhase = useRef<number | null>(null);
  const model = useMemo(() => buildGhost(spirit), [spirit]);
  const wispGeo = useMemo(() => teardrop(), []);
  // blob(1,5,5) com scale [.46,1.12,.4] virava oval de ~11 m (o cone
  // azulado gigante dos prints/vídeo do Paulo): raio unitário + scale.
  const haloGeo = useMemo(() => blob(1, 1, 1, { w: 11, h: 8 }), []);

  useImperativeHandle(ref, () => ({ draw(m) {
    const r = root.current; if (!r) return;
    // Fade do piscar: m.visible continua mandando; só a opacidade interpola.
    const dt = lastPhase.current === null ? 0 : Math.min(.1, Math.max(0, m.phase - lastPhase.current));
    lastPhase.current = m.phase;
    if (m.health <= 0) { fade.current = 0; r.visible = false; return; }
    const target = m.visible ? 1 : 0;
    fade.current += Math.sign(target - fade.current) * Math.min(Math.abs(target - fade.current), dt / .35);
    r.visible = fade.current > .02;
    if (!r.visible) return;
    if (!mats.current.length) r.traverse(o => {
      if (o instanceof Mesh) {
        const mat = o.material as Material & { opacity: number };
        mat.userData['baseOpacity'] = mat.opacity; mats.current.push(mat);
      }
    });
    const flicker = .96 + Math.sin(m.phase * 7.3) * .04;
    for (const mat of mats.current) (mat as Material & { opacity: number }).opacity =
      (mat.userData['baseOpacity'] as number) * fade.current * flicker;

    r.position.set(m.x, terrainHeight(m.x, m.z) + .3 + Math.sin(m.phase * 1.4) * .08, m.z);
    r.rotation.y = m.yaw;
    const attack = m.lunge > 0 ? Math.sin((1 - m.lunge / .42) * Math.PI) : 0;
    if (body.current) {
      body.current.rotation.x = .05 + attack * .38;
      body.current.rotation.z = Math.sin(m.phase * 1.1) * .045;
      body.current.rotation.y = Math.sin(m.phase * .7) * .06;
    }
    if (head.current) { // cabisbaixo e triste; levanta no ataque
      head.current.rotation.x = .2 - attack * .34 + Math.sin(m.phase * .9) * .04;
      head.current.rotation.z = Math.sin(m.phase * .8) * .07;
    }
    if (tie.current) tie.current.rotation.x = Math.sin(m.phase * 1.7) * .06 + attack * .3;
    if (bell.current) bell.current.rotation.z = Math.sin(m.phase * 3.2) * .4;
    arms.current.forEach((arm, i) => { // caídos ao lado do corpo; alcançam no ataque
      if (!arm) return;
      arm.rotation.x = Math.sin(m.phase * 1.3 + i * Math.PI) * .07 - attack * 1.25;
      arm.rotation.z = (i ? -1 : 1) * (.1 + attack * .18);
    });
    legs.current.forEach((leg, i) => {
      if (!leg) return;
      leg.rotation.x = Math.sin(m.phase * 1.15 + i * Math.PI) * .06 - attack * .18;
      leg.rotation.z = (i ? -1 : 1) * .03;
    });
    // Névoa: fios subindo em hélice ao redor do corpo (escala some nas pontas).
    const d = dummy.current;
    if (wisps.current) {
      for (let i = 0; i < WISPS; i++) {
        const t = (m.phase * .06 + i / WISPS) % 1;
        const a = i * 2.4 + m.phase * .45 + t * 3.2;
        const rad = .27 + Math.sin(t * Math.PI) * .13;
        const s = Math.sin(t * Math.PI);
        d.position.set(Math.sin(a) * rad, .05 + t * 2.05, Math.cos(a) * rad);
        d.rotation.set(Math.cos(a) * .5, 0, -Math.sin(a) * .5);
        d.scale.set(.008 + s * .018, .1 + s * .14, .007 + s * .011);
        d.updateMatrix(); wisps.current.setMatrixAt(i, d.matrix);
      }
      wisps.current.instanceMatrix.needsUpdate = true;
    }
    if (sparks.current) {
      for (let i = 0; i < SPARKS; i++) {
        const t = (m.phase * .09 + i / SPARKS) % 1;
        const a = i * 3.7 + m.phase * .3;
        const rad = .28 + (i % 5) * .07;
        const s = Math.sin(t * Math.PI) * .016;
        d.position.set(Math.sin(a) * rad, t * 2.15, Math.cos(a) * rad);
        d.rotation.set(0, 0, 0); d.scale.set(s, s * 1.6, s);
        d.updateMatrix(); sparks.current.setMatrixAt(i, d.matrix);
      }
      sparks.current.instanceMatrix.needsUpdate = true;
    }
  } }), []);

  return <group ref={root}>
    {/* halo espectral ao redor do corpo + brilho no chão sob os pés */}
    <mesh geometry={haloGeo} position={[0, 1.05, 0]} scale={[.42, 1.02, .36]} renderOrder={1}>
      <meshBasicMaterial color={p.ghost} transparent opacity={.028} depthWrite={false}
        blending={AdditiveBlending} side={BackSide} />
    </mesh>
    <mesh position={[0, -.26, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
      <circleGeometry args={[.45, 24]} />
      <meshBasicMaterial color={GLOW} transparent opacity={.055} depthWrite={false} blending={AdditiveBlending} />
    </mesh>
    <group ref={body}>
      {[-1, 1].map((side, i) => <group key={side} ref={g => { legs.current[i] = g; }} position={[side * .093, 1.04, 0]}>
        <Parts parts={side < 0 ? model.legL : model.legR} />
      </group>)}
      <Parts parts={model.hips} />
      <Parts parts={model.torso} />
      <group ref={tie} position={[0, 1.6, .132]}><Parts parts={model.tie} /></group>
      <Parts parts={model.chains} />
      {[-1, 1].map((side, i) => <group key={side} ref={g => { arms.current[i] = g; }} position={[side * .202, 1.575, 0]}>
        <Parts parts={side < 0 ? model.armL : model.armR} />
        {spirit && i === 1 && <group ref={bell} position={[0, -.86, .03]}><Parts parts={model.bell} /></group>}
      </group>)}
      <group ref={head} position={[0, 1.885, .015]} scale={1.12}><Parts parts={model.head} /></group>
    </group>
    {/* névoa procedural: fios em hélice + faíscas subindo (2 draw calls) */}
    <instancedMesh ref={wisps} geometry={wispGeo} frustumCulled={false} renderOrder={2} args={[undefined, undefined, WISPS]}>
      <meshBasicMaterial color={GLOW} transparent opacity={.09} depthWrite={false} blending={AdditiveBlending} />
    </instancedMesh>
    <instancedMesh ref={sparks} geometry={wispGeo} frustumCulled={false} renderOrder={3} args={[undefined, undefined, SPARKS]}>
      <meshBasicMaterial color={0xd8fff8} transparent opacity={.55} depthWrite={false} blending={AdditiveBlending} />
    </instancedMesh>
  </group>;
});

/** Pose neutra achatada para as prévias (render por software do modelo real). */
export function previewGhost(spirit = false): PreviewPart[] {
  const m = buildGhost(spirit);
  const out: PreviewPart[] = [];
  const push = (parts: PartDef[], matrix: Matrix4) => parts.forEach(part => out.push({ ...part, matrix }));
  const bodyM = mat4([0, .3, 0], [.04, 0, .015]);
  push(m.hips, bodyM); push(m.torso, bodyM); push(m.chains, bodyM);
  push(m.tie, bodyM.clone().multiply(mat4([0, 1.6, .132], [.05, 0, 0])));
  push(m.head, bodyM.clone().multiply(mat4([0, 1.885, .015], [.1, 0, .04], [1.12, 1.12, 1.12])));
  for (const side of [-1, 1]) {
    push(side < 0 ? m.armL : m.armR,
      bodyM.clone().multiply(mat4([side * .202, 1.575, 0], [-.04, 0, side * -.1])));
    push(side < 0 ? m.legL : m.legR,
      bodyM.clone().multiply(mat4([side * .093, 1.04, 0], [side * .035, 0, side * -.025])));
  }
  if (spirit) {
    push(m.bell, bodyM.clone().multiply(mat4([.202, 1.575, 0], [-.04, 0, -.1]))
      .multiply(mat4([0, -.86, .03], [0, 0, .12])));
  }
  // Faíscas espectrais estáticas (halo/névoa do jogo são sutis demais p/ a prévia).
  const wisp = teardrop();
  for (let i = 0; i < SPARKS; i++) {
    const t = (i + .37) / SPARKS;
    const a = i * 3.7;
    const rad = .3 + (i % 5) * .07;
    const s = Math.sin(t * Math.PI) * .016;
    out.push({
      geo: wisp, mat: { color: 0xd8fff8, opacity: .5, additive: true, depthWrite: false },
      matrix: mat4([Math.sin(a) * rad, .3 + t * 2.15, Math.cos(a) * rad], [0, 0, 0], [s, s * 1.6, s]),
    });
  }
  return out;
}


/**
 * Fantasma/espírito com GLB opcional (glb/models.ts): sem modelo registrado
 * é o procedural acima; com modelo, mesma assinatura draw(m) e mesmo fade
 * de piscar (setOpacity com materiais clonados). Espírito usa o mesmo GLB
 * do fantasma (mesma criatura, correção do dono); correntes/sino, halo e
 * névoa procedurais não acompanham o GLB por enquanto.
 */
export const Ghost = forwardRef<CreatureRigHandle, { palette: Palette; spirit?: boolean }>(
  function Ghost(props, ref) {
    const procedural = useRef<CreatureRigHandle>(null);
    const glb = useRef<GlbActorHandle>(null);
    const root = useRef<Group>(null);
    const fade = useRef(0);
    const lastPhase = useRef<number | null>(null);
    useImperativeHandle(ref, () => ({ draw(m: Monster) {
      if (!glb.current || !root.current) { procedural.current?.draw(m); return; }
      const r = root.current;
      const dt = lastPhase.current === null ? 0 : Math.min(.1, Math.max(0, m.phase - lastPhase.current));
      lastPhase.current = m.phase;
      if (m.health <= 0) { fade.current = 0; r.visible = false; return; }
      const target = m.visible ? 1 : 0;
      fade.current += Math.sign(target - fade.current) * Math.min(Math.abs(target - fade.current), dt / .35);
      r.visible = fade.current > .02;
      if (!r.visible) return;
      glb.current.setOpacity(fade.current * (.96 + Math.sin(m.phase * 7.3) * .04));
      r.position.set(m.x, terrainHeight(m.x, m.z) + .3 + Math.sin(m.phase * 1.4) * .08, m.z);
      r.rotation.y = m.yaw;
      glb.current.pose({
        phase: m.phase * 1.3, amp: .18, lean: .05,
        attack: m.lunge > 0 ? Math.sin((1 - m.lunge / .42) * Math.PI) : 0,
        headTilt: Math.sin(m.phase * .8) * .07,
      });
    } }), []);
    if (!hasGlbModel('fantasma')) return <GhostProcedural ref={ref} {...props} />;
    return <group ref={root}>
      <GlbBoundary label="fantasma" fallback={<GhostProcedural ref={procedural} {...props} />}>
        <GlbActor ref={glb} actor="fantasma" mutableMaterial />
      </GlbBoundary>
    </group>;
  });
