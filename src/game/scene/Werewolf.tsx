// Lobisomem esculpido (refação de qualidade visual pedida pelo dono):
// nada de caixas/esferas facetadas aparentes. O corpo é uma superfície
// contínua de revolução (lathe) deformada por vértice — peitorais e
// abdômen bege são relevo esculpido na própria malha (sulcos sombreados
// por cor de vértice), nunca "bolinhas" coladas. Membros, focinho,
// mandíbula, dedos e garras são tubos afunilados ao longo de curvas;
// a pelagem é feita de mechas curvas instanciadas em camadas com direção
// de fluxo (juba, costas, braços, coxas, cauda), com gradiente
// base-escura → ponta-clara. Texturas procedurais em canvas (fibras de
// pelo, couro) e materiais PBR (olho/nariz/garra com brilho, couro fosco).
//
// Identidade da referência mantida: bípede musculoso, pelagem cinza
// espetada, cabeça de lobo de focinho alongado e olhos vermelhos,
// peito/abdômen bege definidos, braços longos com garras, cinto +
// tanga de couro rasgada, pernas digitígradas e cauda grossa.
// As 4 variações (cinzento/marrom/alfa/pálido) seguem sem tocar em
// vida/velocidade (content.ts); comportamento/bote/fraqueza vivem na
// simulação — aqui só a pose sobre os mesmos nós de antes.
//
// O modelo é construído por buildWerewolfModel() (three puro, sem React)
// e o componente só o monta: a prévia de estúdio renderiza exatamente o
// mesmo modelo do jogo. O toolkit de escultura abaixo é compartilhado
// com o Vampire.tsx (que já importava daqui).
import { forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import {
  BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, DoubleSide,
  Float32BufferAttribute, Group, InstancedMesh, Mesh, MeshStandardMaterial,
  Object3D, RepeatWrapping, SRGBColorSpace, SphereGeometry, Vector3,
  type Material, type Texture,
} from 'three';
import { terrainHeight, WOLF_VARIANTS } from '../sim/content';
import type { Monster } from '../sim/engine';
import type { Palette } from './palette';
import { GlbActor, type GlbActorHandle } from './glb/GlbActor';
import { GlbBoundary } from './glb/GlbBoundary';
import { hasGlbModel } from './glb/models';

export type CreatureRigHandle = { draw: (m: Monster) => void };
export type V3 = [number, number, number];

/* ================= toolkit de escultura (compartilhado) ================= */

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const sstep = (a: number, b: number, v: number) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const gauss = (v: number, c: number, w: number) => Math.exp(-(((v - c) / w) ** 2));
/** Ruído determinístico 0..1 (variação de cor/pelagem sem Math.random). */
export const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

function cr(p0: number, p1: number, p2: number, p3: number, t: number) {
  const t2 = t * t, t3 = t2 * t;
  return .5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}
/** Amostra uma lista de valores com Catmull-Rom em t∈[0,1]. */
function spline1(vals: number[], t: number) {
  const n = vals.length - 1, f = clamp01(t) * n, i = Math.min(n - 1, Math.floor(f));
  return cr(vals[Math.max(0, i - 1)]!, vals[i]!, vals[i + 1]!, vals[Math.min(n, i + 2)]!, f - i);
}

type Deform = (x: number, y: number, z: number, a: number, b: number) => V3;
type ColorFn = (x: number, y: number, z: number, a: number, b: number) => Color;

/** Normais suaves por vértice, soldando vértices coincidentes (costuras). */
function smoothNormals(geo: BufferGeometry) {
  geo.computeVertexNormals();
  const pos = geo.attributes['position']!, nor = geo.attributes['normal']!;
  const acc = new Map<string, [number, number, number, number[]]>();
  for (let i = 0; i < pos.count; i++) {
    const k = `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
    const e = acc.get(k) ?? [0, 0, 0, []];
    e[0] += nor.getX(i); e[1] += nor.getY(i); e[2] += nor.getZ(i); e[3].push(i);
    acc.set(k, e);
  }
  for (const [x, y, z, idx] of acc.values()) {
    if (idx.length < 2) continue;
    const l = Math.hypot(x, y, z) || 1;
    for (const i of idx) nor.setXYZ(i, x / l, y / l, z / l);
  }
  return geo;
}

function gridGeo(rows: V3[][], uvs: [number, number][][], colors?: Color[][]) {
  const nv = rows.length, nu = rows[0]!.length;
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    pos.push(...rows[j]![i]!); uv.push(...uvs[j]![i]!);
    if (colors) { const c = colors[j]![i]!; col.push(c.r, c.g, c.b); }
  }
  for (let j = 0; j < nv - 1; j++) for (let i = 0; i < nu - 1; i++) {
    const a = j * nu + i, b = a + 1, c = a + nu, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  if (colors) geo.setAttribute('color', new Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  return smoothNormals(geo);
}

/**
 * Superfície de revolução esculpida: perfil [raio, y] suavizado por
 * spline, deformação e cor por vértice. θ=0 é a frente (+Z).
 */
export function latheGeo(profile: [number, number][], opts: {
  seg?: number; rows?: number; thetaStart?: number; thetaLength?: number;
  deform?: Deform; color?: ColorFn; uv?: [number, number];
} = {}) {
  const seg = opts.seg ?? 28, rows = opts.rows ?? Math.max(10, profile.length * 4);
  const t0 = opts.thetaStart ?? 0, tl = opts.thetaLength ?? Math.PI * 2;
  const rs = profile.map(p => p[0]), ys = profile.map(p => p[1]);
  const P: V3[][] = [], U: [number, number][][] = [], C: Color[][] = [];
  for (let j = 0; j <= rows; j++) {
    const v = j / rows, r = Math.max(.0001, spline1(rs, v)), y = spline1(ys, v);
    const pr: V3[] = [], pu: [number, number][] = [], pc: Color[] = [];
    for (let i = 0; i <= seg; i++) {
      const th = t0 + tl * (i / seg);
      let p: V3 = [Math.sin(th) * r, y, Math.cos(th) * r];
      if (opts.deform) p = opts.deform(p[0], p[1], p[2], th, v);
      pr.push(p); pu.push([i / seg * (opts.uv?.[0] ?? 1), v * (opts.uv?.[1] ?? 1)]);
      if (opts.color) pc.push(opts.color(p[0], p[1], p[2], th, v));
    }
    P.push(pr); U.push(pu); if (opts.color) C.push(pc);
  }
  return gridGeo(P, U, opts.color ? C : undefined);
}

/**
 * Tubo afunilado ao longo de curva (membro, focinho, dedo, garra, mecha):
 * raio elíptico [rx, ry] por ponto de controle, pontas arredondadas,
 * frames por transporte paralelo (sem torção).
 */
export function tubeGeo(points: V3[], radii: (number | [number, number])[], opts: {
  radial?: number; segs?: number; deform?: Deform; color?: ColorFn;
  capStart?: boolean; capEnd?: boolean; uv?: [number, number]; flat?: number;
} = {}) {
  const radial = opts.radial ?? 12, segs = opts.segs ?? Math.max(8, (points.length - 1) * 6);
  const curve = new CatmullRomCurve3(points.map(p => new Vector3(...p)), false, 'centripetal');
  const rxs = radii.map(r => Array.isArray(r) ? r[0] : r);
  const rys = radii.map(r => (Array.isArray(r) ? r[1] : r) * (opts.flat ?? 1));
  type Ring = { c: Vector3; n: Vector3; b: Vector3; rx: number; ry: number; t: number };
  const rings: Ring[] = [];
  let normal = new Vector3(1, 0, 0);
  const tan0 = curve.getTangentAt(0);
  if (Math.abs(tan0.x) > .8) normal = new Vector3(0, 0, 1);
  normal.sub(tan0.clone().multiplyScalar(normal.dot(tan0))).normalize();
  for (let j = 0; j <= segs; j++) {
    const t = j / segs, c = curve.getPointAt(t), tan = curve.getTangentAt(t);
    normal = normal.clone().sub(tan.clone().multiplyScalar(normal.dot(tan)));
    if (normal.lengthSq() < 1e-6) normal = new Vector3(0, 1, 0).cross(tan);
    normal.normalize();
    rings.push({ c, n: normal.clone(), b: new Vector3().crossVectors(tan, normal), rx: spline1(rxs, t), ry: spline1(rys, t), t });
  }
  const cap = (ring: Ring, dir: 1 | -1, t: number): Ring[] => {
    const tan = curve.getTangentAt(t).multiplyScalar(dir), r = Math.max(ring.rx, ring.ry);
    return [.62, .18].map((s, k) => ({
      c: ring.c.clone().addScaledVector(tan, r * (k ? 1.02 : .68)),
      n: ring.n, b: ring.b, rx: ring.rx * s, ry: ring.ry * s, t,
    }));
  };
  const all = [
    ...(opts.capStart === false ? [] : cap(rings[0]!, -1, 0).reverse()),
    ...rings,
    ...(opts.capEnd === false ? [] : cap(rings[rings.length - 1]!, 1, 1)),
  ];
  const P: V3[][] = [], U: [number, number][][] = [], C: Color[][] = [];
  for (const ring of all) {
    const pr: V3[] = [], pu: [number, number][] = [], pc: Color[] = [];
    for (let i = 0; i <= radial; i++) {
      const a = i / radial * Math.PI * 2;
      const p = ring.c.clone()
        .addScaledVector(ring.n, Math.cos(a) * ring.rx)
        .addScaledVector(ring.b, Math.sin(a) * ring.ry);
      let v: V3 = [p.x, p.y, p.z];
      if (opts.deform) v = opts.deform(v[0], v[1], v[2], a, ring.t);
      pr.push(v); pu.push([i / radial * (opts.uv?.[0] ?? 1), ring.t * (opts.uv?.[1] ?? 1)]);
      if (opts.color) pc.push(opts.color(v[0], v[1], v[2], a, ring.t));
    }
    P.push(pr); U.push(pu); if (opts.color) C.push(pc);
  }
  return gridGeo(P, U, opts.color ? C : undefined);
}

/** Elipsoide esculpido: esfera densa deformada (crânio, ombro, palma…). */
export function blobGeo(radii: V3, opts: {
  deform?: Deform; color?: ColorFn; w?: number; h?: number;
  phiStart?: number; phiLength?: number; thetaStart?: number; thetaLength?: number;
} = {}) {
  const geo = new SphereGeometry(1, opts.w ?? 18, opts.h ?? 13,
    opts.phiStart ?? 0, opts.phiLength ?? Math.PI * 2, opts.thetaStart ?? 0, opts.thetaLength ?? Math.PI);
  const pos = geo.attributes['position']!, colors: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const ux = pos.getX(i), uy = pos.getY(i), uz = pos.getZ(i);
    let p: V3 = [ux * radii[0], uy * radii[1], uz * radii[2]];
    if (opts.deform) p = opts.deform(p[0], p[1], p[2], Math.atan2(ux, uz), uy);
    pos.setXYZ(i, ...p);
    if (opts.color) { const c = opts.color(p[0], p[1], p[2], Math.atan2(ux, uz), uy); colors.push(c.r, c.g, c.b); }
  }
  if (opts.color) geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return smoothNormals(geo);
}

/** Superfície paramétrica (capa drapeada, gola, tanga, babado…). */
export function surfGeo(nu: number, nv: number, fn: (u: number, v: number) => V3, opts: {
  color?: (u: number, v: number, p: V3) => Color; uv?: [number, number];
} = {}) {
  const P: V3[][] = [], U: [number, number][][] = [], C: Color[][] = [];
  for (let j = 0; j <= nv; j++) {
    const pr: V3[] = [], pu: [number, number][] = [], pc: Color[] = [];
    for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv, p = fn(u, v);
      pr.push(p); pu.push([u * (opts.uv?.[0] ?? 1), v * (opts.uv?.[1] ?? 1)]);
      if (opts.color) pc.push(opts.color(u, v, p));
    }
    P.push(pr); U.push(pu); if (opts.color) C.push(pc);
  }
  return gridGeo(P, U, opts.color ? C : undefined);
}

export function meshOf(geo: BufferGeometry, mat: Material, opts: {
  pos?: V3; rot?: V3; scale?: V3; shadow?: boolean;
} = {}) {
  const m = new Mesh(geo, mat);
  if (opts.pos) m.position.set(...opts.pos);
  if (opts.rot) m.rotation.set(...opts.rot);
  if (opts.scale) m.scale.set(...opts.scale);
  m.castShadow = opts.shadow ?? true;
  return m;
}

export type Instance = { pos: V3; dir?: V3; rot?: V3; scale: V3; color?: Color; roll?: number };
/** Muitas cópias da mesma peça (mechas de pelo, dentes, botões) em 1 draw call. */
export function instancedOf(geo: BufferGeometry, mat: Material, items: Instance[]) {
  const mesh = new InstancedMesh(geo, mat, Math.max(1, items.length));
  const dummy = new Object3D(), up = new Vector3(0, 1, 0);
  items.forEach((item, i) => {
    dummy.position.set(...item.pos);
    dummy.quaternion.identity();
    if (item.dir) {
      dummy.quaternion.setFromUnitVectors(up, new Vector3(...item.dir).normalize());
      if (item.roll) dummy.rotateY(item.roll);
    }
    if (item.rot) dummy.rotation.set(...item.rot);
    dummy.scale.set(...item.scale);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (item.color) mesh.setColorAt(i, item.color);
  });
  mesh.count = items.length;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}

/** Textura procedural em canvas (fibras, couro, xadrez, tecido). */
export function canvasTex(size: number, draw: (ctx: CanvasRenderingContext2D, s: number) => void, repeat: [number, number] = [1, 1]): Texture | undefined {
  if (typeof document === 'undefined') return undefined;
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx, size);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.repeat.set(...repeat);
  tex.anisotropy = 4;
  return tex;
}

/** Fibras verticais em tons de cinza (multiplica a cor do material/vértice). */
export function fiberTex(base = '#d8d8d8', dark = 'rgba(40,40,46,.3)', light = 'rgba(255,255,255,.28)', count = 2000) {
  return canvasTex(256, (ctx, s) => {
    ctx.fillStyle = base; ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < count; i++) {
      const x = hash(i * 3 + 1) * s, y = hash(i * 3 + 2) * s, len = 16 + hash(i * 3 + 3) * 46;
      ctx.strokeStyle = i % 3 ? dark : light;
      ctx.globalAlpha = .07 + hash(i + 40) * .17;
      ctx.lineWidth = .8 + hash(i + 80) * 1.3;
      for (const dy of [-s, 0, s]) { // wrap vertical: textura sem costura
        ctx.beginPath(); ctx.moveTo(x, y + dy);
        ctx.quadraticCurveTo(x + (hash(i + 9) - .5) * 7, y + dy + len / 2, x + (hash(i + 19) - .5) * 10, y + dy + len);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  });
}

/** Couro: manchas, poros e rachaduras finas em cinza (multiplica a cor). */
export function leatherTex() {
  return canvasTex(256, (ctx, s) => {
    ctx.fillStyle = '#c4c4c4'; ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 240; i++) {
      ctx.globalAlpha = .05 + hash(i) * .13;
      ctx.fillStyle = i % 2 ? '#5a5a5a' : '#efefef';
      ctx.beginPath();
      ctx.ellipse(hash(i + 300) * s, hash(i + 600) * s, 8 + hash(i + 9) * 34, 5 + hash(i + 19) * 20, hash(i) * 3, 0, 7);
      ctx.fill();
    }
    ctx.globalAlpha = .35; ctx.strokeStyle = '#4a4a4a'; ctx.lineWidth = 1;
    for (let i = 0; i < 46; i++) {
      let x = hash(i + 900) * s, y = hash(i + 1200) * s;
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let j = 0; j < 5; j++) { x += (hash(i * 7 + j) - .5) * 30; y += (hash(i * 11 + j) - .5) * 30; ctx.lineTo(x, y); }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  });
}

export function stdMat(color: number | Color, rough = .85, opts: {
  metal?: number; map?: Texture | undefined; vertexColors?: boolean; emissive?: number | Color;
  ei?: number; side?: typeof DoubleSide; bump?: Texture | undefined; bumpScale?: number;
} = {}) {
  return new MeshStandardMaterial({
    color, roughness: rough, metalness: opts.metal ?? 0,
    ...(opts.map ? { map: opts.map } : {}),
    ...(opts.bump ? { bumpMap: opts.bump, bumpScale: opts.bumpScale ?? .6 } : {}),
    vertexColors: opts.vertexColors ?? false,
    ...(opts.emissive !== undefined ? { emissive: opts.emissive, emissiveIntensity: opts.ei ?? 1 } : {}),
    ...(opts.side ? { side: opts.side } : {}),
  });
}

/* ================= lobisomem ================= */

const BULK: Record<string, number> = { cinzento: .97, marrom: 1.06, alfa: 1.24, palido: .84 };
const MANE: Record<string, number> = { cinzento: 1, marrom: 1.06, alfa: 1.4, palido: .85 };
const EYES: Record<string, number> = { cinzento: 0xff1e1e, marrom: 0xff2c14, alfa: 0xff0000, palido: 0xff4545 };
const CHEST: Record<string, number> = { cinzento: 0x6b583f, marrom: 0x71563e, alfa: 0x54483c, palido: 0x8a7a5e };
const BELT = 0x2c140b, LEATHER = 0x3a1c0d, LOIN = 0x211a1c, NOSE = 0x101014;

export type WerewolfNodes = {
  body: Group; head: Group; jaw: Group; chest: Group; tail: Group;
  thighs: Group[]; shins: Group[]; shoulders: Group[]; elbows: Group[];
};

/** Mecha de pelo: clump curvo afunilado e achatado, gradiente escuro→claro. */
function tuftGeo() {
  return latheGeo([[.095, 0], [.074, .35], [.04, .7], [.003, 1]], {
    seg: 7, rows: 3,
    deform: (x, y, z) => [x + .34 * y * y, y, z * .58],
    color: (_x, y) => { const g = .3 + clamp01(y) * .3; return new Color(g, g, g * 1.02); },
  });
}

export function buildWerewolfModel(id: string, bone = 0xe8e2d2, blood = 0x8a1420) {
  const variant = WOLF_VARIANTS[id as keyof typeof WOLF_VARIANTS] ?? WOLF_VARIANTS.cinzento;
  const bulk = BULK[id] ?? 1, mane = MANE[id] ?? 1;
  const furBase = new Color(variant.fur);
  const furDark = furBase.clone().multiplyScalar(.55);
  const furLight = furBase.clone().lerp(new Color(0xc3cad4), .38);
  const chestCol = new Color(CHEST[id] ?? 0xd9c8ab);

  const furTex = fiberTex();
  const furMat = stdMat(furBase.clone().multiplyScalar(.8), .96, { map: furTex, bump: furTex, bumpScale: .018 });
  const furDarkMat = stdMat(furDark, .97, { map: furTex });
  const furLightMat = stdMat(furLight, .95, { map: furTex });
  const torsoMat = stdMat(0xffffff, .92, { map: furTex, bump: furTex, bumpScale: .012, vertexColors: true });
  const tuftMat = stdMat(0xffffff, .97, { vertexColors: true });
  const leatherMat = stdMat(LEATHER, .82, { map: leatherTex(), bump: leatherTex(), bumpScale: .015, side: DoubleSide });
  const beltMat = stdMat(BELT, .72, { map: leatherTex() });
  const loinMat = stdMat(LOIN, .9, { map: leatherTex(), side: DoubleSide });
  const metalMat = stdMat(0x6e767e, .55, { metal: .45 });
  const noseMat = stdMat(NOSE, .28);
  const clawMat = stdMat(0x17171c, .34);
  const boneMat = stdMat(new Color(bone).multiplyScalar(.6), .42);
  const mouthMat = stdMat(0x2a0a10, .6);
  const tongueMat = stdMat(blood, .38);
  const eyeMat = stdMat(EYES[id] ?? 0xff1e1e, .16, { emissive: EYES[id] ?? 0xff1e1e, ei: .7 });

  const group = new Group();
  const body = new Group(); group.add(body);
  const tuft = tuftGeo();
  const tuftColor = (n: number, light = 0) =>
    furBase.clone().lerp(furLight, .03 + light + hash(n) * .26).multiplyScalar(.34 + hash(n + 500) * .22);

  /* ---- tronco contínuo esculpido: peitorais/abdômen em relevo ---- */
  const chest = new Group(); body.add(chest);
  const groove = (x: number, y: number) =>
    gauss(y, 1.605, .022) + gauss(y, 1.49, .022) + gauss(y, 1.38, .022);
  const torso = meshOf(latheGeo(
    [[.02, .94], [.3, 1.0], [.4, 1.13], [.41, 1.29], [.38, 1.43], [.41, 1.57],
     [.455, 1.73], [.49, 1.9], [.475, 2.04], [.42, 2.16], [.31, 2.27], [.2, 2.35], [.02, 2.41]],
    {
      seg: 25, rows: 32, uv: [5, 2.4],
      deform: (x, y, z, th) => {
        const front = Math.max(0, Math.cos(th)), back = Math.max(0, -Math.cos(th));
        let dz = 0;
        // peitorais: dois volumes contínuos com sulco central e sombra inferior
        dz += .075 * gauss(Math.abs(x), .23, .23) * gauss(y, 1.93, .18) * front;
        dz -= .042 * gauss(x, 0, .045) * sstep(1.42, 1.62, y) * (1 - sstep(2.02, 2.16, y)) * front;
        dz -= .02 * gauss(y, 1.755, .05) * gauss(x, 0, .34) * front; // dobra sob o peito
        // abdômen: gomos suaves separados por sulcos horizontais
        for (const yc of [1.665, 1.55, 1.435])
          dz += .03 * gauss(Math.abs(x), .125, .14) * gauss(y, yc, .065) * front;
        dz -= .024 * groove(x, y) * gauss(x, 0, .26) * front;
        dz += .02 * gauss(Math.abs(x), .34, .09) * gauss(y, 1.58, .2) * front; // oblíquos
        // costas: sulco da coluna + dorsais
        dz += .04 * gauss(x, 0, .055) * sstep(1.2, 1.5, y) * (1 - sstep(2.05, 2.3, y)) * back;
        dz -= .05 * gauss(Math.abs(x), .27, .16) * gauss(y, 1.82, .3) * back;
        // trapézios sobem para o pescoço
        const dy = .05 * gauss(Math.abs(x), .3, .18) * gauss(y, 2.2, .12);
        return [x * bulk, y + dy, z * .79 + dz];
      },
      color: (x, y, z, th) => {
        const front = Math.cos(th);
        const edge = .3 + Math.sin(y * 22 + Math.sin(th * 7) * 2.2) * .08; // borda irregular do pelo
        const beige = sstep(edge, edge + .5, front) * sstep(1.26, 1.4, y) * (1 - sstep(2.08, 2.24, y));
        const fur = furBase.clone().multiplyScalar(.82).lerp(furLight, .08)
          .lerp(furDark, Math.max(0, -front) * .55 + sstep(1.5, 1.0, y) * .25)
          .lerp(furLight, Math.max(0, Math.sin(th)) ** 2 * .22)
          .multiplyScalar(.86 + hash(Math.round(th * 40) * 7 + Math.round(y * 30)) * .26);
        const skin = chestCol.clone()
          .multiplyScalar(1 - .24 * Math.min(1, groove(x / bulk, y)) * gauss(x / bulk, 0, .26)
            - .22 * gauss(y, 1.755, .05) - .16 * gauss(x / bulk, 0, .05) * sstep(1.45, 1.65, y))
          .multiplyScalar(.94 + hash(Math.round(x * 90) + Math.round(y * 90) * 3) * .1);
        return fur.lerp(skin, beige);
      },
    },
  ), torsoMat);
  chest.add(torso);
  // trapézios/ombros fundidos ao tronco (mesma pelagem, mechas escondem a junção)
  chest.add(meshOf(blobGeo([.43 * bulk, .21, .3], {
    deform: (x, y, z) => [x, y - Math.abs(x) * .16, z - Math.max(0, y) * .1],
  }), furMat, { pos: [0, 2.22, -.07] }));
  for (const side of [-1, 1])
    chest.add(meshOf(blobGeo([.2 * bulk, .23, .205], {
      deform: (x, y, z) => [x + side * Math.max(0, -y) * .12, y, z],
    }), furMat, { pos: [side * .48 * bulk, 2.06, 0] }));
  // pescoço grosso
  chest.add(meshOf(tubeGeo([[0, 2.14, .0], [0, 2.34, .05], [0, 2.5, .1]], [.27, .235, .2], { radial: 12 }),
    furMat, { scale: [bulk, 1, .9] }));

  /* ---- juba e pelagem das costas em mechas com fluxo ---- */
  const maneItems: Instance[] = [];
  let seed = 0;
  for (let layer = 0; layer < 4; layer++) {
    const n = 17 - layer * 2, y = 2.42 - layer * .16, rad = (.3 + layer * .075) * bulk;
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2;
      if (Math.cos(a) > .5 && layer < 3) continue; // garganta livre p/ o peito bege
      const len = (.36 + layer * .04 + hash(seed) * .1) * mane;
      maneItems.push({
        pos: [Math.sin(a) * rad, y, Math.cos(a) * rad * .8 - .03],
        dir: [Math.sin(a) * .75, -1, Math.cos(a) * .55 - .25],
        scale: [.52, len, .52], color: tuftColor(seed++, layer * .06), roll: hash(seed) * 6.28,
      });
    }
  }
  for (let i = 0; i < 9; i++) for (const side of [-1, 1]) // fileiras da espinha
    maneItems.push({
      pos: [side * (.1 + (i % 2) * .13) * bulk, 2.14 - i * .105, -.34 + i * .014],
      dir: [side * .35, -1, -.55], scale: [.58, (.32 + hash(seed) * .08) * mane, .58],
      color: tuftColor(seed++), roll: hash(seed) * 6.28,
    });
  for (const side of [-1, 1]) {
    for (let i = 0; i < 7; i++) { // ombreiras
      const a = i / 6 * Math.PI;
      maneItems.push({
        pos: [side * (.44 + Math.sin(a) * .14) * bulk, 2.24 - i * .055, Math.cos(a) * .17 - .04],
        dir: [side * .9, -.75, Math.cos(a) * .3], scale: [.48, .34 * mane, .48],
        color: tuftColor(seed++, .1), roll: hash(seed) * 6.28,
      });
    }
    for (let i = 0; i < 6; i++) // franja na borda do peito bege
      maneItems.push({
        pos: [side * (.37 + Math.sin(i) * .02) * bulk, 2.02 - i * .13, .21 - i * .012],
        dir: [side * .55, -1, .35], scale: [.3, .2 * mane, .3],
        color: tuftColor(seed++), roll: hash(seed) * 6.28,
      });
  }
  body.add(instancedOf(tuft, tuftMat, maneItems));

  /* ---- cinto, fivela, tanga de couro rasgada ---- */
  body.add(meshOf(latheGeo(
    [[.425, 1.235], [.445, 1.27], [.445, 1.345], [.425, 1.385]],
    { seg: 25, rows: 8, uv: [6, 1], deform: (x, y, z) => [x * bulk, y, z * .8] },
  ), beltMat));
  const buckle = new Group(); buckle.position.set(0, 1.31, .345); body.add(buckle);
  for (const y of [.052, -.052])
    buckle.add(meshOf(tubeGeo([[-.068, y, 0], [.068, y, 0]], [.013, .013], { radial: 7, segs: 2 }), metalMat, { shadow: false }));
  for (const x of [-.069, .069])
    buckle.add(meshOf(tubeGeo([[x, -.052, 0], [x, .052, 0]], [.013, .013], { radial: 7, segs: 2 }), metalMat, { shadow: false }));
  const studs: Instance[] = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + .31;
    if (Math.abs(Math.sin(a)) < .25 && Math.cos(a) > 0) continue;
    studs.push({ pos: [Math.sin(a) * .448 * bulk, 1.31, Math.cos(a) * .358], scale: [.015, .015, .015] });
  }
  body.add(instancedOf(blobGeo([1, 1, 1], { w: 7, h: 5 }), metalMat, studs));

  // saiote de couro: faixa + abas drapeadas rasgadas ao redor
  body.add(meshOf(latheGeo(
    [[.43, 1.27], [.455, 1.16], [.475, 1.05]],
    { seg: 25, rows: 7, uv: [6, 1], deform: (x, y, z) => [x * bulk, y, z * .8] },
  ), leatherMat));
  const flap = (angle: number, len: number, w: number, mat: Material) => {
    const geo = surfGeo(8, 10, (u, v) => {
      const uu = u * 2 - 1;
      const torn = v > .72 ? Math.abs(Math.sin(u * Math.PI * 2.5 + angle)) * .16 * (v - .72) / .28 : 0;
      const sway = Math.sin(u * 5 + angle * 3) * .018 * v;
      return [uu * w * (1 - v * .18), -v * len + torn, Math.cos(uu * 1.2) * .035 + sway + v * v * .05];
    }, { uv: [1.4, 1.4] });
    const m = meshOf(geo, mat);
    m.position.set(Math.sin(angle) * .44 * bulk, 1.1, Math.cos(angle) * .355);
    m.rotation.y = angle;
    m.rotation.x = .1;
    return m;
  };
  for (let i = 0; i < 11; i++) {
    const a = i / 11 * Math.PI * 2;
    if (Math.cos(a) > .86) continue; // frente tem o painel central
    body.add(flap(a, .35 + hash(i * 3) * .14, .115, i % 2 ? leatherMat : loinMat));
  }
  // painel central escuro, longo e drapeado
  body.add(meshOf(surfGeo(12, 14, (u, v) => {
    const uu = u * 2 - 1;
    const torn = v > .8 ? Math.abs(Math.sin(u * Math.PI * 3)) * .12 * (v - .8) / .2 : 0;
    return [uu * .16 * bulk * (1 - v * .3), 1.24 - v * .55 + torn,
      .345 - Math.abs(uu) * .045 + Math.sin(u * 9) * .014 * v + v * v * .035];
  }, { uv: [1.6, 1.6] }), loinMat));

  /* ---- cabeça de lobo esculpida ---- */
  const head = new Group(); head.position.set(0, 2.52, .12); head.scale.setScalar(1.13); body.add(head);
  head.add(meshOf(blobGeo([.26 * bulk, .275, .295], {
    w: 20, h: 14,
    deform: (x, y, z) => {
      const jawTaper = 1 - .3 * sstep(-.02, -.26, y) * sstep(.16, .3, z); // estreita p/ o focinho
      const cheek = 1 + .13 * gauss(y, -.1, .11) * gauss(Math.abs(x), .2, .09);
      const brow = .035 * gauss(y, .1, .07) * gauss(z, .24, .1);
      const flatTop = y > .17 ? .17 + (y - .17) * .72 : y;
      return [x * jawTaper * cheek, flatTop, z + brow - .04 * gauss(y, -.24, .1)];
    },
  }), furMat));
  // focinho alongado afunilando, ponte nasal marcada
  head.add(meshOf(tubeGeo(
    [[0, .03, .1], [0, .005, .36], [0, -.035, .59], [0, -.055, .74]],
    [[.205, .175], [.168, .148], [.128, .115], [.098, .09]],
    {
      radial: 11, segs: 13, uv: [3, 2],
      deform: (x, y, z) => [x, y + .028 * gauss(x, 0, .045) * sstep(.05, .12, y) * sstep(.2, .45, z), z],
    },
  ), furMat));
  // bochechas claras do focinho
  head.add(meshOf(blobGeo([.135, .09, .22], {
    deform: (x, y, z) => [x, y - .02 * sstep(0, .2, z), z],
  }), furMat, { pos: [0, -.095, .44] }));
  // nariz preto brilhante com narinas
  head.add(meshOf(blobGeo([.082, .066, .066], {
    deform: (x, y, z) => [x * (1 + .18 * sstep(0, -.07, y)), y, z + .02 * gauss(x, 0, .04)],
  }), noseMat, { pos: [0, -.032, .775] }));
  for (const side of [-1, 1])
    head.add(meshOf(blobGeo([.03, .02, .02], { w: 10, h: 8 }), noseMat,
      { pos: [side * .04, -.055, .83], rot: [0, side * .5, 0], shadow: false }));
  // interior da boca
  head.add(meshOf(blobGeo([.135, .1, .3], { w: 17, h: 12 }), mouthMat, { pos: [0, -.13, .34], shadow: false }));
  // presas superiores curvas + dentes
  for (const side of [-1, 1]) {
    head.add(meshOf(tubeGeo(
      [[side * .105, -.13, .64], [side * .11, -.2, .66], [side * .108, -.26, .64]],
      [.025, .019, .004], { radial: 7, segs: 8 }), boneMat, { shadow: false }));
    head.add(meshOf(tubeGeo(
      [[side * .135, -.12, .42], [side * .14, -.2, .44], [side * .138, -.27, .425]],
      [.024, .017, .003], { radial: 7, segs: 7 }), boneMat, { shadow: false }));
  }
  const upperTeeth: Instance[] = [-.062, -.021, .021, .062].map(x => ({
    pos: [x, -.155, .705] as V3, dir: [0, -1, .12] as V3, scale: [.13, .07, .13],
  }));
  head.add(instancedOf(tuft, boneMat, upperTeeth));
  // olhos vermelhos sob sobrancelha pesada
  for (const side of [-1, 1]) {
    head.add(meshOf(blobGeo([.062, .04, .03], { w: 14, h: 10 }), furDarkMat,
      { pos: [side * .148, .135, .225], rot: [0, side * .3, side * -.25], shadow: false }));
    head.add(meshOf(blobGeo([.038, .038, .038], { w: 15, h: 12 }), eyeMat,
      { pos: [side * .142, .075, .25], shadow: false }));
    head.add(meshOf(blobGeo([.011, .011, .011], { w: 8, h: 6 }),
      stdMat(0xffffff, .1, { emissive: 0xffffff, ei: .5 }),
      { pos: [side * .132, .112, .288], shadow: false }));
    // orelha pontuda alta, achatada e levemente curvada + interior
    head.add(meshOf(tubeGeo(
      [[side * .155, .17, -.05], [side * .19, .34, -.075], [side * .23, .5, -.105]],
      [[.115, .058], [.09, .045], [.008, .006]], { radial: 10, segs: 10 }), furMat));
    head.add(meshOf(tubeGeo(
      [[side * .16, .22, -.005], [side * .19, .35, -.03], [side * .215, .45, -.055]],
      [[.042, .014], [.03, .01], [.003, .002]], { radial: 7, segs: 8 }),
      stdMat(0x3d2c33, .85), { shadow: false }));
  }
  // mandíbula articulada com língua e presas inferiores
  const jaw = new Group(); jaw.position.set(0, -.14, .0); head.add(jaw);
  jaw.add(meshOf(tubeGeo(
    [[0, -.02, -.02], [0, -.055, .3], [0, -.05, .54], [0, -.035, .67]],
    [[.15, .095], [.128, .078], [.098, .062], [.068, .045]],
    { radial: 11, segs: 13, uv: [3, 2] }), furDarkMat));
  jaw.add(meshOf(blobGeo([.078, .03, .21], {
    deform: (x, y, z) => [x, y + .012 * gauss(z, .1, .12), z],
  }), tongueMat, { pos: [0, -.005, .4], shadow: false }));
  for (const side of [-1, 1])
    jaw.add(meshOf(tubeGeo(
      [[side * .092, -.01, .57], [side * .096, .06, .595], [side * .094, .125, .585]],
      [.028, .02, .003], { radial: 8, segs: 8 }), boneMat, { shadow: false }));
  jaw.add(instancedOf(tuft, boneMat, [-.045, 0, .045].map(x => ({
    pos: [x, .0, .63] as V3, dir: [0, 1, .1] as V3, scale: [.15, .055, .15],
  }))));
  // juba da cabeça: bochechas, nuca, barba, sobrancelhas
  const headTufts: Instance[] = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 8; i++) {
      const a = i / 7;
      headTufts.push({
        pos: [side * (.23 + Math.sin(a * 2.4) * .045) * bulk, .14 - a * .34, -.06 - Math.cos(a * 2) * .1],
        dir: [side * .85, -.8, -.35], scale: [.4, .27 * mane, .4],
        color: tuftColor(seed++), roll: hash(seed) * 6.28,
      });
    }
    for (let i = 0; i < 3; i++)
      headTufts.push({
        pos: [side * (.07 + i * .055), .13, .22 - i * .02], dir: [side * .5, .25, .8],
        scale: [.26, .1, .26], color: tuftColor(seed++, .05), roll: hash(seed) * 6.28,
      });
    for (let i = 0; i < 3; i++)
      headTufts.push({
        pos: [side * .17, .3 + i * .1, -.1], dir: [side * .45, .5, -.8],
        scale: [.38, .26 * mane, .38], color: tuftColor(seed++), roll: hash(seed) * 6.28,
      });
  }
  for (let i = 0; i < 7; i++) {
    const a = (i / 6 - .5) * 2.2;
    headTufts.push({
      pos: [Math.sin(a) * .2, .2 - Math.abs(a) * .12, -.22], dir: [Math.sin(a) * .7, -.35, -1],
      scale: [.44, .36 * mane, .44], color: tuftColor(seed++), roll: hash(seed) * 6.28,
    });
  }
  for (let i = 0; i < 4; i++)
    headTufts.push({
      pos: [(i - 1.5) * .045, -.3, .3], dir: [(i - 1.5) * .2, -1, .25],
      scale: [.3, .17, .3], color: tuftColor(seed++), roll: hash(seed) * 6.28,
    });
  head.add(instancedOf(tuft, tuftMat, headTufts));

  /* ---- cauda grossa curvada com mechas ---- */
  const tail = new Group(); tail.position.set(0, 1.2, -.3); body.add(tail);
  tail.add(meshOf(tubeGeo(
    [[0, .02, .02], [0, -.3, -.18], [0, -.64, -.25], [0, -.94, -.17], [0, -1.12, -.06]],
    [.155, .175, .145, .095, .03], { radial: 11, segs: 18, uv: [3, 3] }), furMat));
  const tailTufts: Instance[] = [];
  for (let i = 0; i < 26; i++) {
    const t = i / 25, a = hash(i * 7) * Math.PI * 2;
    const y = -.08 - t * .95, z = -.08 - Math.sin(t * 2.4) * .15, r = .15 * (1 - t * .45);
    tailTufts.push({
      pos: [Math.sin(a) * r, y, z + Math.cos(a) * r * .8],
      dir: [Math.sin(a) * .7, -1, Math.cos(a) * .5 - .3],
      scale: [.42, .3 * mane, .42], color: tuftColor(seed++, t * .25), roll: hash(seed) * 6.28,
    });
  }
  tail.add(instancedOf(tuft, tuftMat, tailTufts));

  /* ---- braços longos musculosos, mãos de garras curvas ---- */
  const shoulders: Group[] = [], elbows: Group[] = [];
  const thighs: Group[] = [], shins: Group[] = [];
  for (const side of [-1, 1]) {
    const shoulder = new Group(); shoulder.position.set(side * .54 * bulk, 2.08, .01); body.add(shoulder);
    shoulders.push(shoulder);
    shoulder.add(meshOf(tubeGeo(
      [[0, .1, 0], [side * .035, -.26, .015], [side * .02, -.55, .04]],
      [[.225 * bulk, .215], [.2 * bulk, .19], [.14, .135]],
      {
        radial: 11, segs: 12, uv: [3, 2],
        deform: (x, y, z) => [x, y, z + .045 * gauss(y, -.24, .17) * sstep(.02, .16, z)], // bíceps
      }), furMat));
    const elbow = new Group(); elbow.position.set(side * .02, -.58, .04); shoulder.add(elbow);
    elbows.push(elbow);
    elbow.add(meshOf(tubeGeo(
      [[0, .12, 0], [0, -.28, .02], [0, -.54, .05]],
      [[.155 * bulk, .15], [.165 * bulk, .158], [.1, .095]],
      {
        radial: 11, segs: 12, uv: [3, 2],
        deform: (x, y, z) => [x, y, z - .04 * gauss(y, -.2, .16) * sstep(-.02, -.14, z)], // antebraço
      }), furMat));
    // palma + dedos longos + garras curvas
    elbow.add(meshOf(blobGeo([.115, .155, .12], {
      deform: (x, y, z) => [x * (1 - .25 * sstep(-.05, -.14, y)), y, z + .02 * sstep(0, -.12, y)],
    }), furDarkMat, { pos: [0, -.64, .06] }));
    for (let f = 0; f < 4; f++) {
      const fx = (f - 1.5) * .058, spread = (f - 1.5) * .16, len = .3 - Math.abs(f - 1.5) * .025;
      elbow.add(meshOf(tubeGeo(
        [[fx, -.74, .075], [fx + spread * .06, -.74 - len * .55, .1], [fx + spread * .1, -.74 - len, .15]],
        [.033, .027, .017], { radial: 7, segs: 8 }), furDarkMat));
      elbow.add(meshOf(tubeGeo(
        [[fx + spread * .1, -.74 - len + .01, .15], [fx + spread * .13, -.78 - len, .21], [fx + spread * .14, -.86 - len, .23]],
        [.019, .013, .002], { radial: 6, segs: 7 }), clawMat, { shadow: false }));
    }
    elbow.add(meshOf(tubeGeo( // polegar interno
      [[-side * .085, -.66, .09], [-side * .13, -.78, .13], [-side * .145, -.88, .16]],
      [.03, .024, .015], { radial: 7, segs: 8 }), furDarkMat));
    elbow.add(meshOf(tubeGeo(
      [[-side * .145, -.88, .16], [-side * .155, -.96, .2]],
      [.016, .002], { radial: 7, segs: 6 }), clawMat, { shadow: false }));
    // mechas no lado externo do braço
    const armTufts: Instance[] = [];
    for (let i = 0; i < 9; i++)
      armTufts.push({
        pos: [side * (.15 - i * .006), -.08 - i * .055, -.07 + (i % 3) * .05],
        dir: [side * .45, -1.5, -.25], scale: [.4, .27 * mane, .4],
        color: tuftColor(seed++), roll: hash(seed) * 6.28,
      });
    shoulder.add(instancedOf(tuft, tuftMat, armTufts));
    const foreTufts: Instance[] = [];
    for (let i = 0; i < 8; i++)
      foreTufts.push({
        pos: [side * .11, -.06 - i * .06, -.06 + (i % 3) * .045],
        dir: [side * .4, -1.5, -.3], scale: [.38, .25 * mane, .38],
        color: tuftColor(seed++), roll: hash(seed) * 6.28,
      });
    elbow.add(instancedOf(tuft, tuftMat, foreTufts));

    /* ---- perna digitígrada: coxa peluda, canela longa, pé de lobo ---- */
    const thigh = new Group(); thigh.position.set(side * .27 * bulk, 1.18, 0); body.add(thigh);
    thighs.push(thigh);
    thigh.add(meshOf(tubeGeo(
      [[0, .12, 0], [side * .02, -.28, .07], [0, -.58, .03]],
      [[.255 * bulk, .24], [.235 * bulk, .22], [.14, .135]],
      {
        radial: 11, segs: 12, uv: [3, 2],
        deform: (x, y, z) => [x, y, z + .055 * gauss(y, -.26, .2) * sstep(.03, .18, z)], // quadríceps
      }), furMat));
    const shin = new Group(); shin.position.set(0, -.6, .03); thigh.add(shin);
    shins.push(shin);
    shin.add(meshOf(tubeGeo(
      [[0, .05, 0], [0, -.26, -.06], [0, -.5, -.03]],
      [[.14, .135], [.108, .105], [.076, .074]],
      {
        radial: 11, segs: 13, uv: [3, 2],
        deform: (x, y, z) => [x, y, z - .04 * gauss(y, -.14, .13) * sstep(-.02, -.12, z)], // panturrilha
      }), furDarkMat));
    // pé alongado com dedos e garras
    shin.add(meshOf(tubeGeo(
      [[0, -.52, -.04], [0, -.555, .16], [0, -.56, .38]],
      [[.095, .08], [.09, .066], [.076, .055]], { radial: 10, segs: 10 }), furDarkMat));
    for (let tI = -1; tI <= 1; tI++) {
      shin.add(meshOf(tubeGeo(
        [[tI * .062, -.565, .3], [tI * .072, -.575, .45]],
        [.04, .03], { radial: 7, segs: 6 }), furDarkMat));
      shin.add(meshOf(tubeGeo(
        [[tI * .072, -.575, .45], [tI * .078, -.6, .57]],
        [.024, .003], { radial: 7, segs: 7 }), clawMat, { shadow: false }));
    }
    const legTufts: Instance[] = [];
    for (let i = 0; i < 8; i++)
      legTufts.push({
        pos: [side * .17, -.06 - i * .065, -.09 + (i % 3) * .06],
        dir: [side * .4, -1.5, -.35], scale: [.42, .3 * mane, .42],
        color: tuftColor(seed++), roll: hash(seed) * 6.28,
      });
    thigh.add(instancedOf(tuft, tuftMat, legTufts));
    const shinTufts: Instance[] = [];
    for (let i = 0; i < 5; i++)
      shinTufts.push({
        pos: [side * .07, -.08 - i * .09, -.08],
        dir: [side * .3, -1.5, -.4], scale: [.34, .22 * mane, .34],
        color: tuftColor(seed++), roll: hash(seed) * 6.28,
      });
    shin.add(instancedOf(tuft, tuftMat, shinTufts));
  }

  return { group, nodes: { body, head, jaw, chest, tail, thighs, shins, shoulders, elbows } as WerewolfNodes };
}

const WerewolfProcedural = forwardRef<CreatureRigHandle, { monster: Monster; palette: Palette }>(function WerewolfProcedural({ monster, palette: p }, ref) {
  const root = useRef<Group>(null);
  const id = monster.variant ?? 'cinzento';
  const variant = WOLF_VARIANTS[id];
  const model = useMemo(() => buildWerewolfModel(id, p.bone.getHex(), p.blood.getHex()), [id, p.bone, p.blood]);

  useImperativeHandle(ref, () => ({ draw(m) {
    const r = root.current; if (!r) return;
    const n = model.nodes;
    r.visible = m.health > 0 && m.visible;
    r.position.set(m.x, terrainHeight(m.x, m.z), m.z);
    r.rotation.y = m.yaw; r.scale.setScalar(variant.scale);
    const gait = Math.sin(m.phase * 7.6);
    const attack = m.lunge > 0 ? Math.sin((1 - m.lunge / .42) * Math.PI) : 0;
    n.body.rotation.x = .07 + attack * .4 + Math.sin(m.phase * 3.8) * .025;
    n.body.rotation.z = gait * .04;
    n.body.position.y = Math.abs(Math.cos(m.phase * 7.6)) * .09;
    const breath = 1 + Math.sin(m.phase * 2.6) * .03;
    n.chest.scale.set(breath, 1, breath);
    n.head.rotation.x = -.03 + Math.sin(m.phase * 3.8) * .05 - attack * .16;
    n.head.rotation.y = Math.sin(m.phase * 1.9) * .13;
    n.jaw.rotation.x = .1 + Math.max(0, Math.sin(m.phase * 2.2)) * .15 + attack * .55;
    n.thighs.forEach((leg, i) => { leg.rotation.x = gait * (i ? .62 : -.62) - attack * .2; });
    n.shins.forEach((leg, i) => { leg.rotation.x = .38 + Math.max(0, -gait * (i ? 1 : -1)) * .7; });
    n.shoulders.forEach((arm, i) => {
      arm.rotation.x = -gait * (i ? .48 : -.48) - .1 - attack * 1.3;
      arm.rotation.z = (i ? 1 : -1) * (.16 + attack * .3);
    });
    n.elbows.forEach(arm => { arm.rotation.x = -.28 - attack * .5; });
    n.tail.rotation.y = Math.sin(m.phase * 4.6) * .45;
    n.tail.rotation.x = .18 + Math.sin(m.phase * 3.1) * .13 + attack * .2;
  } }), [model, variant.scale]);

  return <group ref={root} position={[monster.x, terrainHeight(monster.x, monster.z), monster.z]}><primitive object={model.group} /></group>;
});


/**
 * Lobisomem com GLB opcional (glb/models.ts): sem modelo registrado é o
 * procedural acima; com modelo, mesma assinatura draw(m) e mesma escala de
 * variante (a cor da variante não vira tint — tingiria o modelo inteiro;
 * mandíbula/cauda do procedural não existem no skinning genérico).
 */
export const Werewolf = forwardRef<CreatureRigHandle, { monster: Monster; palette: Palette }>(
  function Werewolf(props, ref) {
    const procedural = useRef<CreatureRigHandle>(null);
    const glb = useRef<GlbActorHandle>(null);
    const root = useRef<Group>(null);
    const variant = WOLF_VARIANTS[props.monster.variant ?? 'cinzento'];
    useImperativeHandle(ref, () => ({ draw(m) {
      if (!glb.current || !root.current) { procedural.current?.draw(m); return; }
      const r = root.current;
      r.visible = m.health > 0 && m.visible;
      r.position.set(m.x, terrainHeight(m.x, m.z), m.z);
      r.rotation.y = m.yaw;
      r.scale.setScalar(variant.scale);
      glb.current.pose({
        phase: m.phase * 7.6, amp: .8, lean: .12, crouch: .15, soft: .7,
        attack: m.lunge > 0 ? Math.sin((1 - m.lunge / .42) * Math.PI) : 0,
        dash: m.lunge > 0 ? Math.sin((1 - m.lunge / .42) * Math.PI) * .6 : 0,
        armSpread: .25, headYaw: Math.sin(m.phase * 1.9) * .13,
      });
    } }), [variant.scale]);
    if (!hasGlbModel('lobisomem')) return <WerewolfProcedural ref={ref} {...props} />;
    // Variantes sobre o mesmo modelo real: escala (acima) + tint leve.
    const tint = { cinzento: 0xffffff, marrom: 0xd9b48c, alfa: 0x8a8fa3, palido: 0xe9edff }[props.monster.variant ?? 'cinzento'];
    return <group ref={root}>
      <GlbBoundary label="lobisomem" fallback={<WerewolfProcedural ref={procedural} {...props} />}>
        <GlbActor ref={glb} actor="lobisomem" tint={tint} />
      </GlbBoundary>
    </group>;
  });
