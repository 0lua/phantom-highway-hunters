// Policial NPC da Delegacia de Ashwood, a partir da referência do dono
// (4 vistas): homem forte e corpulento, barba com cavanhaque pontudo e
// bigode, cabelo castanho nas laterais/nuca, quepe azul claro com aba
// preta sombreando os olhos, casaco azul acinzentado longo até a coxa com
// gola alta e botões duplos (3 fileiras), cinto largo escuro com fivela
// retangular clara grande, bandoleira diagonal com cartucheira no quadril,
// luvas grandes marrom-pretas de cano largo até o antebraço, calça escura
// azul-cinza e botas altas pretas até o joelho com espora no calcanhar.
// Visual genérico: nenhum logo/insígnia/emblema — no braço só um círculo
// amarelo liso, sem símbolo dentro.
//
// Acabamento esculpido (sem primitivas aparentes, sem flatShading):
// lofts de seções superelípticas com perfil Catmull-Rom (casaco, saia,
// membros, cabeça, canos de bota/luva), tubos de raio variável (nariz,
// dedos, bigode, costuras, espora), esferas deformadas por vértice
// (rosto, deltoides, palmas, pés) e patches aderentes (barba, cabelo
// lateral, aba do quepe). Texturas procedurais em canvas (tecido, couro,
// fios). Modelo construído imperativamente (buildPoliceman) e montado
// via <primitive>; posição/patrulha vêm da simulação (sim/policeman.ts).
// Convenção: frente = +Z, esquerdo anatômico = +X (círculo do braço e
// ombro da bandoleira), cartucheira no quadril direito (-X).
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  BoxGeometry, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color,
  Float32BufferAttribute, Group, LatheGeometry, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, RepeatWrapping, SRGBColorSpace,
  SphereGeometry, Vector2, Vector3, type Material, type Texture,
} from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { useGame } from '../store';
import { terrainHeight } from '../sim/content';
import { damp, type Vec3 } from './rig';
import { GlbActor, type GlbActorHandle } from './glb/GlbActor';
import { GlbBoundary } from './glb/GlbBoundary';
import { hasGlbModel } from './glb/models';

const C = {
  skin: 0xb57f57, skinShadow: 0x9c6a48, hair: 0x4a3220, beard: 0x3d2a18,
  coat: 0x38536a, coatDark: 0x2d4557, cap: 0x4d6d86, brim: 0x17181a,
  button: 0x23272c, belt: 0x2a2d30, buckle: 0xcac29e, strap: 0x2e2620,
  glove: 0x2f2318, pants: 0x28333d, boot: 0x241a13, bootDark: 0x171008,
  spur: 0x9a9484, patch: 0xd9b84a, eye: 0x1a120c, lips: 0x8f5a48, stitch: 0x7e97a8,
};

// === SCULPT TOOLKIT START ===
// Ferramentas de escultura procedural compartilhadas pelos personagens
// (duplicadas em Policeman.tsx para manter cada arquivo autônomo).
const V3 = (a: Vec3) => new Vector3(a[0], a[1], a[2]);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const sstep = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const gauss = (d: number, s: number) => Math.exp(-(d * d) / (2 * s * s));
const hash = (i: number) => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
function catmull(p0: number, p1: number, p2: number, p3: number, t: number) {
  const t2 = t * t, t3 = t2 * t;
  return .5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}
/** Interpola uma lista de valores com Catmull-Rom (t em 0..1). */
function sampleList(vals: number[], t: number) {
  const n = vals.length - 1, x = clamp(t, 0, 1) * n, i = Math.min(n - 1, Math.floor(x)), f = x - i;
  return catmull(vals[Math.max(0, i - 1)]!, vals[i]!, vals[i + 1]!, vals[Math.min(n, i + 2)]!, f);
}

export type Prof = [number, number, number, number?][]; // [y, rx, rz, cz?]
type LoftOpts = {
  seg?: number; power?: number; subdiv?: number; capTop?: boolean; capBottom?: boolean;
  theta0?: number; thetaLen?: number; uv?: [number, number]; capScale?: number;
  shape?: (theta: number, y: number) => number | [number, number];
};
/**
 * Loft de seções superelípticas ao longo de Y: theta=0 é a frente (+Z).
 * power<1 achata frente/costas (torso), power=1 é elipse. O perfil é
 * reamostrado com Catmull-Rom, então ombro/cintura/quadril/joelho
 * nascem de um perfil contínuo, sem emendas de primitivas. Tampas em
 * cúpula (anel encolhido + ápice) fecham as pontas suavemente.
 */
export function loft(prof: Prof, o: LoftOpts = {}): BufferGeometry {
  const seg = o.seg ?? 20, power = o.power ?? 1, subdiv = o.subdiv ?? 1;
  const theta0 = o.theta0 ?? 0, thetaLen = o.thetaLen ?? Math.PI * 2;
  const full = thetaLen >= Math.PI * 2 - 1e-4;
  const rows: [number, number, number, number][] = [];
  const n = prof.length;
  for (let i = 0; i < n - 1; i++) {
    for (let k = 0; k < subdiv; k++) {
      const t = k / subdiv, at = (j: number, c: number) => prof[clamp(j, 0, n - 1)]![c] ?? 0;
      const y = catmull(at(i - 1, 0), at(i, 0), at(i + 1, 0), at(i + 2, 0), t);
      rows.push([
        clamp(y, Math.min(at(i, 0), at(i + 1, 0)), Math.max(at(i, 0), at(i + 1, 0))),
        Math.max(.001, catmull(at(i - 1, 1), at(i, 1), at(i + 1, 1), at(i + 2, 1), t)),
        Math.max(.001, catmull(at(i - 1, 2), at(i, 2), at(i + 1, 2), at(i + 2, 2), t)),
        catmull(at(i - 1, 3), at(i, 3), at(i + 1, 3), at(i + 2, 3), t),
      ]);
    }
  }
  const last = prof[n - 1]!;
  rows.push([last[0], last[1], last[2], last[3] ?? 0]);
  const capRow = (r: [number, number, number, number], dir: 1 | -1, f: number, h: number) =>
    [r[0] + dir * h, Math.max(.0015, r[1] * f), Math.max(.0015, r[2] * f), r[3]] as [number, number, number, number];
  if (full && o.capBottom !== false) {
    const r = rows[0]!, h = Math.min(r[1], r[2]) * .95;
    rows.unshift(capRow(r, -1, .08, h), capRow(r, -1, .6, h * .55));
  }
  if (full && o.capTop !== false) {
    const r = rows[rows.length - 1]!, h = Math.min(r[1], r[2]) * .95;
    rows.push(capRow(r, 1, .6, h * .55), capRow(r, 1, .08, h));
  }
  const descending = prof[prof.length - 1]![0] < prof[0]![0];
  const sp = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), power);
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const [uu, vv] = o.uv ?? [3, 3];
  rows.forEach(([y, rx, rz, cz], ri) => {
    for (let ci = 0; ci <= seg; ci++) {
      const th = theta0 + (ci / seg) * thetaLen;
      let mx = 1, mz = 1;
      if (o.shape) { const s = o.shape(th, y); if (Array.isArray(s)) [mx, mz] = s; else mx = mz = s; }
      pos.push(rx * mx * sp(Math.sin(th)), y, cz + rz * mz * sp(Math.cos(th)));
      uv.push((ci / seg) * uu, y * vv);
      if (ri > 0 && ci < seg) {
        const a = (ri - 1) * (seg + 1) + ci, b = a + seg + 1;
        // perfil ascendente e descendente têm windings opostos
        if (descending) idx.push(a, b, a + 1, a + 1, b, b + 1);
        else idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

type TubeOpts = { seg?: number; samples?: number; ellipse?: [number, number]; cap?: boolean; side?: Vec3; uv?: [number, number]; closed?: boolean };
/** Tubo de raio variável ao longo de uma curva (dedos, nariz, costuras…). */
export function tube(pts: Vec3[], radii: number | number[], o: TubeOpts = {}): BufferGeometry {
  const seg = o.seg ?? 5;
  const pathLen = pts.reduce((acc, q, i) => i ? acc + Math.hypot(q[0] - pts[i - 1]![0], q[1] - pts[i - 1]![1], q[2] - pts[i - 1]![2]) : acc, 0);
  const samples = o.samples ?? clamp(Math.round(pathLen / .075), 6, 12);
  const curve = new CatmullRomCurve3(pts.map(V3), o.closed ?? false, 'centripetal');
  const rad = Array.isArray(radii) ? radii : [radii, radii];
  const [ex, ez] = o.ellipse ?? [1, 1];
  let side = V3(o.side ?? [1, 0, 0]);
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const ring = (center: Vector3, sd: Vector3, nm: Vector3, r: number, v: number) => {
    for (let ci = 0; ci <= seg; ci++) {
      const a = (ci / seg) * Math.PI * 2;
      const p = center.clone()
        .addScaledVector(sd, Math.cos(a) * r * ex)
        .addScaledVector(nm, Math.sin(a) * r * ez);
      pos.push(p.x, p.y, p.z); uv.push((ci / seg) * (o.uv?.[0] ?? 1), v * (o.uv?.[1] ?? 2));
    }
  };
  let firstFrame: [Vector3, Vector3, Vector3, Vector3] | null = null;
  let lastFrame: [Vector3, Vector3, Vector3, Vector3] | null = null;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const center = curve.getPointAt(t), tan = curve.getTangentAt(t).normalize();
    side = side.clone().addScaledVector(tan, -side.dot(tan));
    if (side.lengthSq() < 1e-6) side = new Vector3(0, 0, 1).addScaledVector(tan, -tan.z);
    side.normalize();
    const nm = new Vector3().crossVectors(tan, side).normalize();
    const r = Math.max(.0008, sampleList(rad, t));
    ring(center, side, nm, r, t);
    if (i === 0) firstFrame = [center, tan, side.clone(), nm];
    lastFrame = [center, tan, side.clone(), nm];
    if (i > 0) for (let ci = 0; ci < seg; ci++) {
      const a = (i - 1) * (seg + 1) + ci, b = a + seg + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  if (!o.closed && o.cap !== false && firstFrame && lastFrame) {
    const addCap = (fr: [Vector3, Vector3, Vector3, Vector3], dir: 1 | -1, baseRow: number) => {
      const [center, tan, sd, nm] = fr;
      const r = Math.max(.0008, sampleList(rad, dir < 0 ? 0 : 1));
      const start = pos.length / 3;
      ring(center.clone().addScaledVector(tan, dir * r * .62), sd, nm, r * .66, dir < 0 ? -.05 : 1.05);
      ring(center.clone().addScaledVector(tan, dir * r * 1.05), sd, nm, r * .1, dir < 0 ? -.1 : 1.1);
      for (let k = 0; k < 2; k++) for (let ci = 0; ci < seg; ci++) {
        const a = (k === 0 ? baseRow : start) + ci, b = (k === 0 ? start : start + seg + 1) + ci;
        if (dir > 0) idx.push(a, a + 1, b, a + 1, b + 1, b);
        else idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    };
    addCap(firstFrame, -1, 0);
    addCap(lastFrame, 1, samples * (seg + 1));
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** Esfera de muitos segmentos escalada e deformada por vértice. */
export function ball(rx: number, ry: number, rz: number,
  deform?: (p: Vector3, dir: Vector3) => void, w = 9, h = 7): BufferGeometry {
  const g = new SphereGeometry(1, w, h);
  const attr = g.getAttribute('position');
  const p = new Vector3(), dir = new Vector3();
  for (let i = 0; i < attr.count; i++) {
    dir.fromBufferAttribute(attr, i).normalize();
    p.set(dir.x * rx, dir.y * ry, dir.z * rz);
    if (deform) deform(p, dir);
    attr.setXYZ(i, p.x, p.y, p.z);
  }
  g.computeVertexNormals();
  return g;
}

/** Superfície de grade paramétrica (barba, couro cabeludo, lapelas…). */
export function patch(nu: number, nv: number, fn: (u: number, v: number) => Vec3): BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const p = fn(i / nu, j / nv);
    pos.push(p[0], p[1], p[2]); uv.push(i / nu * 2, j / nv * 2);
    if (i < nu && j < nv) {
      const a = j * (nu + 1) + i, b = a + nu + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** Fita com espessura seguindo um caminho sobre o corpo (bandoleira, cinto). */
export function ribbon(pts: Vec3[], nrms: Vec3[], width: number, thick: number): BufferGeometry {
  const curve = new CatmullRomCurve3(pts.map(V3), false, 'centripetal');
  const nCurve = new CatmullRomCurve3(nrms.map(V3), false, 'centripetal');
  const samples = Math.max(10, pts.length * 2);
  const corners: Vector3[][] = [];
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const c = curve.getPointAt(t), tan = curve.getTangentAt(t).normalize();
    let nm = nCurve.getPoint(t).normalize();
    nm = nm.addScaledVector(tan, -nm.dot(tan)).normalize();
    const sd = new Vector3().crossVectors(tan, nm).normalize();
    corners.push([
      c.clone().addScaledVector(sd, width / 2).addScaledVector(nm, thick / 2),
      c.clone().addScaledVector(sd, -width / 2).addScaledVector(nm, thick / 2),
      c.clone().addScaledVector(sd, -width / 2).addScaledVector(nm, -thick / 2),
      c.clone().addScaledVector(sd, width / 2).addScaledVector(nm, -thick / 2),
    ]);
  }
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let s = 0; s < 4; s++) {
    const base = pos.length / 3;
    corners.forEach((row, i) => {
      [row[s]!, row[(s + 1) % 4]!].forEach((p, k) => { pos.push(p.x, p.y, p.z); uv.push(k, i / samples * 4); });
      if (i > 0) { const a = base + (i - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    });
  }
  [0, samples].forEach((rowI, end) => {
    const base = pos.length / 3;
    corners[rowI]!.forEach(p => { pos.push(p.x, p.y, p.z); uv.push(0, 0); });
    if (end === 0) idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** Caixa de cantos arredondados de verdade (receivers, pochetes, solas). */
export function roundedBox(w: number, h: number, d: number, r: number, seg = 2): BufferGeometry {
  let g: BufferGeometry = new BoxGeometry(w, h, d, seg, seg, seg);
  g = mergeVertices(g, 1e-4);
  const inner = new Vector3(w / 2 - r, h / 2 - r, d / 2 - r);
  const attr = g.getAttribute('position'); const p = new Vector3(), q = new Vector3();
  for (let i = 0; i < attr.count; i++) {
    p.fromBufferAttribute(attr, i);
    q.set(clamp(p.x, -inner.x, inner.x), clamp(p.y, -inner.y, inner.y), clamp(p.z, -inner.z, inner.z));
    const diff = p.clone().sub(q);
    if (diff.lengthSq() > 1e-9) p.copy(q).addScaledVector(diff.normalize(), r);
    attr.setXYZ(i, p.x, p.y, p.z);
  }
  g.computeVertexNormals();
  return g;
}
/** Textura procedural em canvas (multiplica a cor base; sem arquivos). */
const texCache = new Map<string, Texture | undefined>();
export function procTex(kind: 'leather' | 'denim' | 'cloth' | 'strands' | 'wood' | 'skin'): Texture | undefined {
  if (texCache.has(kind)) return texCache.get(kind);
  let tex: Texture | undefined;
  try {
    if (typeof document !== 'undefined') {
      const cv = document.createElement('canvas'); cv.width = cv.height = 256;
      const ctx = cv.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#d8d8d8'; ctx.fillRect(0, 0, 256, 256);
        let seed = kind.length * 977 + 13;
        const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
        if (kind === 'leather' || kind === 'skin') {
          for (let i = 0; i < 2600; i++) {
            const g = 165 + Math.floor(rnd() * 80);
            ctx.fillStyle = `rgba(${g},${g},${g},.5)`;
            ctx.beginPath(); ctx.ellipse(rnd() * 256, rnd() * 256, 2 + rnd() * 9, 1 + rnd() * 5, rnd() * 3, 0, 7); ctx.fill();
          }
          ctx.strokeStyle = 'rgba(90,90,90,.35)'; ctx.lineWidth = .7;
          for (let i = 0; i < 130; i++) {
            ctx.beginPath(); const x = rnd() * 256, y = rnd() * 256;
            ctx.moveTo(x, y); ctx.lineTo(x + (rnd() - .5) * 26, y + (rnd() - .5) * 26); ctx.stroke();
          }
        } else if (kind === 'denim') {
          for (let i = -256; i < 512; i += 3) {
            ctx.strokeStyle = i % 6 ? 'rgba(120,120,120,.55)' : 'rgba(235,235,235,.5)';
            ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 128, 256); ctx.stroke();
          }
          for (let i = 0; i < 60; i++) {
            ctx.fillStyle = `rgba(240,240,240,${.04 + rnd() * .08})`;
            ctx.fillRect(rnd() * 256, 0, 2 + rnd() * 7, 256);
          }
        } else if (kind === 'cloth') {
          for (let i = 0; i < 256; i += 2) {
            ctx.fillStyle = i % 4 ? 'rgba(110,110,110,.4)' : 'rgba(240,240,240,.35)';
            ctx.fillRect(i, 0, 1, 256); ctx.fillRect(0, i, 256, 1);
          }
        } else if (kind === 'strands') {
          for (let i = 0; i < 900; i++) {
            const g = 70 + Math.floor(rnd() * 150);
            ctx.strokeStyle = `rgba(${g},${g},${g},.65)`; ctx.lineWidth = .8 + rnd();
            const x = rnd() * 256, y = rnd() * 256;
            ctx.beginPath(); ctx.moveTo(x, y);
            ctx.quadraticCurveTo(x + (rnd() - .5) * 8, y + 14, x + (rnd() - .5) * 12, y + 26 + rnd() * 22); ctx.stroke();
          }
        } else { // wood
          for (let y = 0; y < 256; y += 2) {
            const g = 150 + Math.floor(70 * Math.sin(y * .32 + Math.sin(y * .05) * 3) + rnd() * 26);
            ctx.fillStyle = `rgb(${g},${g},${g})`; ctx.fillRect(0, y, 256, 2);
          }
        }
        tex = new CanvasTexture(cv);
        tex.wrapS = tex.wrapT = RepeatWrapping;
        tex.colorSpace = SRGBColorSpace;
        tex.anisotropy = 4;
      }
    }
  } catch { tex = undefined; }
  texCache.set(kind, tex);
  return tex;
}

export type MatOpts = {
  rough?: number; metal?: number; map?: Texture | undefined; bump?: number; opacity?: number;
  emissive?: number; ei?: number; side?: 0 | 1 | 2; flat?: boolean;
};
export function std(color: number | Color, o: MatOpts = {}): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color, roughness: o.rough ?? .85, metalness: o.metal ?? 0,
    ...(o.map ? { map: o.map, bumpMap: o.map, bumpScale: o.bump ?? .6 } : {}),
    ...(o.opacity !== undefined ? { transparent: true, opacity: o.opacity, depthWrite: o.opacity > .6 } : {}),
    ...(o.emissive !== undefined ? { emissive: o.emissive, emissiveIntensity: o.ei ?? 1 } : {}),
    ...(o.side ? { side: o.side } : {}),
    flatShading: o.flat ?? false,
  });
}
export function M(geo: BufferGeometry, mat: Material, pos: Vec3 = [0, 0, 0],
  rot: Vec3 = [0, 0, 0], scale: Vec3 = [1, 1, 1], shadow = true): Mesh {
  const m = new Mesh(geo, mat);
  m.position.set(...pos); m.rotation.set(...rot); m.scale.set(...scale);
  m.castShadow = shadow;
  return m;
}
export function G(pos: Vec3 = [0, 0, 0], rot: Vec3 = [0, 0, 0], ...children: Object3D[]): Group {
  const g = new Group();
  g.position.set(...pos); g.rotation.set(...rot);
  children.forEach(c => g.add(c));
  return g;
}
/** Botão/fivela torneado (lathe) com borda e cúpula. */
export function latheDisc(r: number, h: number): BufferGeometry {
  const pts = [new Vector2(.001, -h / 2), new Vector2(r * .82, -h / 2), new Vector2(r, -h * .12),
    new Vector2(r * .94, h * .28), new Vector2(r * .55, h / 2), new Vector2(.001, h * .56)];
  return new LatheGeometry(pts, 18);
}
// === SCULPT TOOLKIT END ===

// ---------------------------------------------------------------------
function policeMats() {
  const cloth = procTex('cloth'), leather = procTex('leather');
  const strands = procTex('strands'), skinT = procTex('skin');
  return {
    skin: std(C.skin, { rough: .58, map: skinT, bump: .15 }),
    skinShadow: std(C.skinShadow, { rough: .65, map: skinT, bump: .15 }),
    hair: std(C.hair, { rough: .85, map: strands, bump: .8, side: 2 }),
    beard: std(C.beard, { rough: .92, map: strands, bump: 1.2, side: 2 }),
    coat: std(C.coat, { rough: .88, map: cloth, bump: .45 }),
    coatShell: std(C.coat, { rough: .88, map: cloth, bump: .45, side: 2 }),
    coatDark: std(C.coatDark, { rough: .88, map: cloth, bump: .45, side: 2 }),
    cap: std(C.cap, { rough: .85, map: cloth, bump: .4 }),
    brim: std(C.brim, { rough: .3, metal: .08, side: 2 }),
    button: std(C.button, { rough: .42, metal: .35 }),
    belt: std(C.belt, { rough: .58, map: leather, bump: .5 }),
    buckle: std(C.buckle, { rough: .34, metal: .8 }),
    strap: std(C.strap, { rough: .66, map: leather, bump: .55 }),
    glove: std(C.glove, { rough: .6, map: leather, bump: .55 }),
    gloveDark: std(C.bootDark, { rough: .68, map: leather, bump: .5 }),
    pants: std(C.pants, { rough: .92, map: cloth, bump: .45 }),
    boot: std(C.boot, { rough: .42, metal: .05, map: leather, bump: .45 }),
    bootDark: std(C.bootDark, { rough: .7, map: leather, bump: .4 }),
    spur: std(C.spur, { rough: .32, metal: .85 }),
    patch: std(C.patch, { rough: .85, map: cloth, bump: .3 }),
    lips: std(C.lips, { rough: .55 }),
    eyeWhite: std(0xf2ece2, { rough: .25 }),
    iris: std(0x2e1c10, { rough: .18 }),
    pupil: std(0x0d0906, { rough: .15 }),
    stitch: std(C.stitch, { rough: .95 }),
  };
}
type Mats = ReturnType<typeof policeMats>;

// Cabeça forte: mandíbula larga, testa sob o quepe, queixo firme.
const HEAD_PROF: Prof = [
  [.01, .044, .05, .014], [.04, .066, .072, .016], [.072, .076, .082, .011],
  [.104, .081, .088, .005], [.136, .083, .092, 0], [.168, .084, .094, -.004],
  [.2, .081, .092, -.008], [.228, .071, .083, -.01], [.248, .05, .063, -.011],
];
function headRadiusAt(y: number): [number, number, number] {
  let i = 0;
  while (i < HEAD_PROF.length - 2 && HEAD_PROF[i + 1]![0] < y) i++;
  const a = HEAD_PROF[i]!, b = HEAD_PROF[i + 1]!;
  const f = clamp((y - a[0]) / Math.max(1e-5, b[0] - a[0]), 0, 1);
  return [lerp(a[1], b[1], f), lerp(a[2], b[2], f), lerp(a[3] ?? 0, b[3] ?? 0, f)];
}

function buildHead(m: Mats): Group {
  const head = new Group();
  head.add(M(loft([[-.07, .07, .064, -.004], [-.02, .06, .056, 0], [.03, .055, .052, .002], [.08, .057, .054, .004]],
    { seg: 20, power: .92 }), m.skin));
  const skull = loft(HEAD_PROF, { seg: 28, power: .94, subdiv: 2, uv: [2, 2] });
  {
    const attr = skull.getAttribute('position'); const p = new Vector3();
    for (let i = 0; i < attr.count; i++) {
      p.fromBufferAttribute(attr, i);
      const front = sstep(.015, .065, p.z);
      if (p.z > .032 && p.y > .045 && p.y < .2) p.z = .032 + (p.z - .032) * .87;
      for (const sx of [-1, 1]) {
        const d = Math.hypot(p.x - sx * .036, (p.y - .143) * 1.5);
        p.z -= .007 * gauss(d, .021) * front; // órbitas fundas sob a aba
        const d2 = Math.hypot(p.x - sx * .058, (p.y - .11) * 1.4);
        p.z += .005 * gauss(d2, .026) * front; // maçãs
        p.x += sx * .0035 * gauss(d2, .028);
        // ângulo da mandíbula marcado
        const d3 = Math.hypot(p.x - sx * .066, (p.y - .055) * 1.5);
        p.x += sx * .004 * gauss(d3, .026);
      }
      p.z += .0055 * gauss(p.y - .164, .015) * gauss(p.x, .05) * front; // arco superciliar forte
      p.z += .006 * gauss(Math.hypot(p.x, (p.y - .028) * 1.6), .028) * front; // queixo
      if (p.z < -.055 && p.y > .09 && p.y < .21) p.z += .006 * sstep(-.055, -.09, p.z);
      attr.setXYZ(i, p.x, p.y, p.z);
    }
    skull.computeVertexNormals();
  }
  head.add(M(skull, m.skin));

  // Nariz largo e firme.
  head.add(M(tube([[0, .17, .078], [0, .15, .089], [0, .128, .098], [0, .111, .104], [0, .099, .096], [0, .091, .084]],
    [.0095, .0105, .0125, .016, .0145, .01], { seg: 10, ellipse: [1.18, .82], side: [1, 0, 0] }), m.skin));
  for (const sx of [-1, 1]) {
    head.add(M(ball(.013, .0095, .0115, (p) => { p.y -= Math.abs(p.x) * .25; }, 10, 8), m.skin,
      [sx * .015, .097, .09], [0, sx * .3, sx * -.2]));
    head.add(M(ball(.0046, .0032, .0038, undefined, 10, 8), m.skinShadow, [sx * .0095, .09, .095]));
  }

  for (const sx of [-1, 1]) {
    const eye = G([sx * .036, .142, .082], [0, sx * .14, 0]);
    eye.add(M(ball(.0175, .0102, .0095, (p, dir) => {
      const taper = 1 - .38 * Math.pow(Math.abs(dir.x), 3);
      p.y *= taper; p.z *= .75 + .25 * taper;
    }, 10, 8), m.eyeWhite));
    eye.add(M(ball(.0068, .0068, .0034, undefined, 10, 8), m.iris, [0, .0005, .0076]));
    eye.add(M(ball(.0032, .0032, .002, undefined, 10, 8), m.pupil, [0, .0005, .0102]));
    eye.add(M(ball(.0017, .0017, .0012, undefined, 8, 6),
      new MeshBasicMaterial({ color: 0xffffff }), [.003, .0034, .0114], [0, 0, 0], [1, 1, 1], false));
    const lidPts: Vec3[] = [], lashPts: Vec3[] = [];
    for (let k = 0; k <= 6; k++) {
      const a = (k / 6 - .5) * 2;
      lidPts.push([a * .0165, .0082 - Math.abs(a) * .0048, .0072 - Math.abs(a) * .0024]);
      lashPts.push([a * .0168, .0065 - Math.abs(a) * .0054, .0088 - Math.abs(a) * .0026]);
    }
    eye.add(M(tube(lidPts, [.0024, .0046, .005, .0046, .0024], { seg: 6, ellipse: [1, .72] }), m.skinShadow));
    eye.add(M(tube(lashPts, [.001, .002, .0022, .002, .001], { seg: 5 }), m.beard));
    head.add(eye);
    // sobrancelha grossa e reta, sombreando o olhar
    const browPts: Vec3[] = [];
    for (let k = 0; k <= 6; k++) {
      const a = k / 6;
      browPts.push([sx * (.014 + a * .041), .1605 + Math.sin(a * Math.PI) * .0035 - a * .0035,
        .0875 - a * .0145]);
    }
    head.add(M(tube(browPts, [.0034, .006, .0064, .005, .0026],
      { seg: 7, ellipse: [1.3, .62], side: [0, 1, 0] }), m.beard));
    const ear = G([sx * .082, .132, -.002], [0, sx * .18, sx * .06]);
    ear.add(M(ball(.012, .028, .021, (p, dir) => {
      p.x *= .72 + .28 * Math.abs(dir.y);
      if (dir.y < -.55) p.z += .004;
    }, 10, 8), m.skin));
    ear.add(M(ball(.0065, .016, .012, undefined, 10, 8), m.skinShadow, [sx * .0055, .002, .001]));
    head.add(ear);
  }

  // Boca firme sob o bigode.
  const lipArc = (y: number, w: number, bow: number): Vec3[] => {
    const pts: Vec3[] = [];
    for (let k = 0; k <= 8; k++) {
      const a = (k / 8 - .5) * 2;
      pts.push([a * w, y + bow * (1 - a * a) - Math.abs(a) * .002, .086 - a * a * .01]);
    }
    return pts;
  };
  head.add(M(tube(lipArc(.0755, .02, .0026), [.0018, .004, .0032, .004, .0018],
    { seg: 7, ellipse: [1.15, .78], side: [0, 1, 0] }), m.lips));
  head.add(M(tube(lipArc(.0675, .018, -.002), [.0018, .0046, .0052, .0046, .0018],
    { seg: 7, ellipse: [1.15, .82], side: [0, 1, 0] }), m.lips));
  head.add(M(tube(lipArc(.0718, .0205, .0005), [.0007, .0013, .0015, .0013, .0007],
    { seg: 5, ellipse: [1.3, .6], side: [0, 1, 0] }), m.skinShadow));

  // Barba aderente nas laterais/queixo + cavanhaque pontudo projetado.
  head.add(M(patch(30, 10, (u, v) => {
    const th = (u - .5) * Math.PI * 1.78;
    const topY = .074 + .048 * Math.pow(Math.abs(Math.sin(th)), 1.5);
    const y = lerp(topY, -.002, Math.pow(v, .92));
    const [rx, rz, cz] = headRadiusAt(Math.max(.014, y));
    let off = .005 + .004 * Math.sin(v * Math.PI);
    off -= .0095 * gauss(th, .44) * gauss(y - .072, .02); // boca livre
    // cavanhaque: volume extra no centro, descendo além do queixo
    const goatee = gauss(th, .5) * sstep(.45, 1, v);
    off += .016 * goatee;
    const yy = y - .075 * goatee * v;
    const n = (hash(Math.floor(u * 80) * 7 + Math.floor(v * 20)) - .5) * .0034;
    const r = off + n;
    return [(rx + r) * Math.sin(th) * (1 - .34 * goatee), yy, cz + (rz + r) * Math.cos(th) * .97];
  }), m.beard));
  // ponta do cavanhaque afunilando para frente/baixo
  head.add(M(tube([[0, .05, .09], [0, .006, .102], [0, -.026, .105], [0, -.052, .1]],
    [.048, .042, .027, .005], { seg: 10, ellipse: [.84, 1], side: [1, 0, 0] }), m.beard));
  for (const sx of [-1, 1]) {
    // bigode cheio caindo nas pontas
    head.add(M(tube([[sx * .003, .0855, .09], [sx * .016, .0845, .092], [sx * .029, .079, .085], [sx * .035, .068, .074]],
      [.0038, .0062, .0058, .0028], { seg: 7, ellipse: [1.25, .72], side: [0, 1, 0] }), m.beard));
    head.add(M(ball(.01, .034, .018, undefined, 10, 8), m.beard, [sx * .0775, .126, .018], [0, 0, sx * .08]));
  }

  // Cabelo castanho nas laterais e nuca (sob o quepe), com volume.
  head.add(M(patch(36, 9, (u, v) => {
    const th = lerp(.72, Math.PI * 2 - .72, u); // sem a testa
    const side = Math.abs(Math.sin(th));
    const yEdge = lerp(.072, .15, Math.pow(side, 1.3));
    const y = lerp(yEdge, .262, Math.pow(v, .85));
    const [rx, rz, cz] = headRadiusAt(Math.min(.248, y));
    const shrink = 1 - .72 * Math.pow(v, 3);
    const n = (hash(Math.floor(u * 70) * 3 + Math.floor(v * 14)) - .5) * .0028;
    return [(rx + .006 + n) * shrink * Math.sin(th), y, cz - .004 * v + (rz + .006 + n) * shrink * Math.cos(th)];
  }), m.hair));

  // Quepe azul claro: banda, copa inclinada para a frente, aba preta
  // curva sombreando os olhos, botão no topo e tira de queixo. Sem insígnia.
  head.add(M(loft([[.172, .097, .104, -.002], [.2, .099, .106, -.002], [.228, .098, .105, -.002]],
    { seg: 28, power: .92, capTop: false, capBottom: false }), m.cap));
  head.add(M(loft([[.222, .102, .109, -.002], [.25, .119, .125, .002], [.276, .111, .117, .008],
    [.294, .084, .09, .01], [.303, .042, .048, .01]],
    { seg: 28, power: .9, subdiv: 2, shape: (th, y) => {
      const front = Math.cos(th);
      return 1 + .06 * Math.max(0, front) * sstep(.24, .31, y); // copa avança na frente
    } }), m.cap));
  head.add(M(ball(.011, .006, .011, undefined, 10, 8), m.coatDark, [0, .308, .011]));
  // aba larga e curva, baixa sobre os olhos (sombra no olhar)
  head.add(M(patch(24, 8, (u, v) => {
    const th = (u - .5) * 2.5;
    const r = lerp(.02, .158, Math.pow(v, .9));
    return [Math.sin(th) * r * 1.08, .188 - .046 * v * v - .014 * Math.abs(Math.sin(th)),
      .048 + Math.cos(th) * r];
  }), m.brim));
  head.add(M(tube([[-.092, .192, .045], [-.052, .178, .108], [0, .174, .128], [.052, .178, .108], [.092, .192, .045]],
    .0042, { seg: 6, ellipse: [1.5, .55] }), m.brim)); // tira sobre a aba
  for (const sx of [-1, 1])
    head.add(M(latheDisc(.011, .01), m.button, [sx * .094, .194, .038], [0, 0, sx * Math.PI / 2]));
  return head;
}

/** Luva grande de cano largo: manga, cano afunilado, mão e dedos. */
function buildGlove(m: Mats, side: 1 | -1): Group {
  const g = new Group();
  // manga do casaco até dentro do cano da luva (sem emenda visível)
  g.add(M(loft([[.05, .075, .079, 0], [-.06, .073, .077, 0], [-.16, .069, .073, 0]],
    { seg: 19, power: .92, capTop: false, capBottom: false }), m.coat));
  // cano largo (gauntlet) abrindo no antebraço e fechando no pulso
  g.add(M(loft([[-.1, .108, .112, 0], [-.16, .098, .102, 0], [-.26, .084, .088, 0],
    [-.36, .072, .076, 0], [-.435, .064, .068, 0]],
    { seg: 20, power: .94, subdiv: 2, capTop: false, shape: (th, y) =>
      1 + .014 * Math.sin(th * 8 + y * 6) }), m.glove));
  g.add(M(loft([[-.095, .114, .118, 0], [-.125, .116, .12, 0], [-.15, .11, .114, 0]],
    { seg: 20, power: .94, capTop: false, capBottom: false }), m.gloveDark)); // borda virada
  g.add(M(tube([[side * .105, -.14, 0], [side * .086, -.28, 0], [side * .07, -.42, 0]],
    .003, { seg: 4, ellipse: [.55, 1.3] }), m.stitch));
  const hand = G([0, -.46, .004]);
  hand.add(M(ball(.052, .066, .03, (p, dir) => {
    p.z *= 1 - .16 * Math.max(0, dir.z);
    if (dir.y > .4) p.x *= .84;
  }, 10, 8), m.glove, [0, -.014, 0]));
  hand.add(M(ball(.025, .038, .022, undefined, 10, 8), m.glove, [-side * .03, -.032, .01], [0, 0, side * .3]));
  const fingers: [number, number][] = [[-.034, .078], [-.0115, .09], [.0115, .085], [.033, .066]];
  for (const [x, len] of fingers) {
    hand.add(M(tube([
      [x, -.07, .005],
      [x * 1.05, -.07 - len * .45, .012],
      [x * 1.06, -.07 - len * .82, .02],
      [x * 1.04, -.07 - len, .014],
    ], [.0135, .0128, .0115, .0088], { seg: 8, ellipse: [.92, 1.05] }), m.glove));
  }
  hand.add(M(tube([[-side * .042, -.024, .014], [-side * .06, -.058, .028], [-side * .054, -.096, .034], [-side * .036, -.12, .028]],
    [.015, .014, .012, .009], { seg: 8 }), m.glove));
  g.add(hand);
  return g;
}

const COAT_PROF: Prof = [
  [-.06, .248, .196, 0], [.04, .252, .2, .002], [.16, .262, .208, .004],
  [.28, .278, .218, .002], [.38, .284, .22, 0], [.46, .272, .212, -.003],
  [.52, .238, .19, -.005], [.56, .168, .142, -.007],
];
// Topo do casaco sem funil: ombros em linha, frente sob a gola alta.
function coatDeform(pt: Vec3): Vec3 {
  const [x, y, z] = pt;
  if (y <= .42) return pt;
  const f = sstep(.42, .56, y), f2 = f * f;
  const ang = Math.atan2(x, z);
  return [x * (1 - .3 * f2), y - f2 * (.014 + .03 * Math.max(0, Math.cos(ang)) + .01 * Math.abs(Math.sin(ang))),
    z * (1 - .24 * f2)];
}
const coatPoint = (th: number, y: number, off = 0): Vec3 =>
  coatDeform(surfPoint(COAT_PROF, th, y, off));
function profAt(prof: Prof, y: number): [number, number, number] {
  let i = 0;
  while (i < prof.length - 2 && prof[i + 1]![0] < y) i++;
  const a = prof[i]!, b = prof[i + 1]!;
  const f = clamp((y - a[0]) / Math.max(1e-5, b[0] - a[0]), 0, 1);
  return [lerp(a[1], b[1], f), lerp(a[2], b[2], f), lerp(a[3] ?? 0, b[3] ?? 0, f)];
}
const surfPoint = (prof: Prof, th: number, y: number, off = 0): Vec3 => {
  const [rx, rz, cz] = profAt(prof, y);
  const sp = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), .78);
  return [(rx + off) * sp(Math.sin(th)), y, cz + (rz + off) * sp(Math.cos(th))];
};

export type PolicemanRefs = {
  hips: Group; torso: Group; chest: Group; head: Group;
  lThigh: Group; rThigh: Group; lShin: Group; rShin: Group;
  lShoulder: Group; rShoulder: Group; lElbow: Group; rElbow: Group;
};

export function buildPoliceman(): { group: Group; refs: PolicemanRefs } {
  const m = policeMats();
  const root = new Group();
  root.scale.setScalar(.97);
  const hips = G([0, .99, 0]);
  root.add(hips);

  // ---- Saia do casaco até a coxa, com barra e fenda traseira ----
  hips.add(M(loft([[.14, .256, .204, 0], [.02, .266, .212, 0], [-.12, .282, .226, 0],
    [-.23, .296, .238, 0], [-.285, .302, .243, 0]],
    { seg: 30, power: .8, subdiv: 2, uv: [5, 3], capTop: false, shape: (th, y) =>
      // dobras verticais do tecido abrindo para a barra
      1 + .016 * Math.sin(th * 9 + 1.2) * sstep(.05, -.28, y) + .01 * Math.sin(th * 5) * sstep(0, -.28, y) }), m.coat));
  hips.add(M(loft([[-.27, .304, .245, 0], [-.298, .306, .247, 0], [-.315, .3, .242, 0]],
    { seg: 30, power: .8, capTop: false, capBottom: false }), m.coatDark));
  hips.add(M(patch(6, 10, (u, v) => {
    const th = Math.PI + (u - .5) * .16;
    const y = lerp(-.315, -.1, v);
    const rx = lerp(.3, .278, v), rz = lerp(.242, .224, v);
    return [rx * Math.sin(th), y, rz * Math.cos(th) - .004];
  }), m.coatDark)); // fenda das costas
  for (const sx of [-1, 1]) {
    // costuras verticais da saia e bolsos com tampa
    const seam: Vec3[] = [];
    for (let k = 0; k <= 6; k++) {
      const y = lerp(.08, -.285, k / 6);
      const rx = lerp(.262, .302, k / 6), rz = lerp(.21, .244, k / 6);
      const th = sx * .85;
      seam.push([rx * Math.sin(th) * 1.01, y, rz * Math.cos(th) * 1.01]);
    }
    hips.add(M(tube(seam, .003, { seg: 4, ellipse: [1.3, .5] }), m.stitch));
    const flap = G([sx * .175, -.06, .19], [.08, sx * .62, 0]);
    flap.add(M(ball(.068, .017, .008, undefined, 10, 8), m.coatDark));
    hips.add(flap);
  }

  {
    const seam: Vec3[] = [];
    for (let k = 0; k <= 6; k++) {
      const y = lerp(.1, -.3, k / 6);
      seam.push([0, y, lerp(.212, .248, k / 6)]);
    }
    hips.add(M(tube(seam, .0026, { seg: 4, ellipse: [1.3, .5] }), m.stitch));
    for (const y of [-.02, -.14])
      hips.add(M(latheDisc(.02, .014), m.button, [0, y, lerp(.226, .242, (y + .02) / -.12)], [Math.PI / 2 - .1, 0, 0]));
  }

  // ---- Pernas: calça, bota alta até o joelho, pé e espora ----
  const legs: Record<string, Group> = {};
  for (const side of [-1, 1] as const) {
    const thigh = G([side * .125, -.01, 0]);
    thigh.add(M(loft([[.06, .112, .12, 0], [-.08, .116, .124, .002], [-.22, .106, .114, .002],
      [-.36, .094, .1, 0], [-.47, .086, .09, 0]],
      { seg: 20, power: .9, uv: [3, 3], shape: (th, y) =>
        1 + .05 * gauss(Math.atan2(Math.sin(th), Math.cos(th)), .75) * gauss(y + .18, .17) }), m.pants));
    thigh.add(M(tube([[side * .114, .02, 0], [side * .106, -.22, 0], [side * .09, -.44, 0]],
      .003, { seg: 4, ellipse: [.55, 1.3] }), m.stitch));
    const shin = G([0, -.47, 0]);
    // cano da bota com panturrilha e borda virada no joelho
    shin.add(M(loft([[.03, .09, .095, 0], [-.08, .094, .1, -.004], [-.2, .088, .094, -.006],
      [-.34, .076, .081, -.002], [-.44, .068, .073, .002]],
      { seg: 20, power: .92, subdiv: 2, capTop: false, shape: (th, y) =>
        1 + .08 * gauss(Math.abs(Math.atan2(Math.sin(th), Math.cos(th))) - Math.PI, .8) * gauss(y + .16, .13)
        - .03 * gauss(Math.atan2(Math.sin(th), Math.cos(th)), .6) * gauss(y + .38, .07) }), m.boot));
    // borda virada do cano no joelho, com costura
    shin.add(M(loft([[.05, .102, .107, 0], [.015, .106, .111, 0], [-.025, .098, .103, 0]],
      { seg: 20, power: .92, capTop: false, capBottom: false }), m.bootDark));
    {
      const rim: Vec3[] = [];
      for (let k = 0; k <= 18; k++) {
        const a = k / 18 * Math.PI * 2;
        rim.push([Math.sin(a) * .104, .032, Math.cos(a) * .109]);
      }
      shin.add(M(tube(rim, .0028, { seg: 4, samples: 36, closed: true }), m.strap));
    }
    const foot = loft([[-.105, .058, .048, 0], [-.04, .062, .053, 0], [.04, .061, .047, 0],
      [.12, .057, .038, 0], [.18, .05, .029, 0], [.215, .034, .019, 0]],
      { seg: 18, power: .82, subdiv: 2 });
    {
      const attr = foot.getAttribute('position'); const pp = new Vector3();
      for (let i = 0; i < attr.count; i++) {
        pp.fromBufferAttribute(attr, i);
        attr.setXYZ(i, pp.x, Math.max(-pp.z + .013, -.045), pp.y + .032);
      }
      foot.computeVertexNormals();
    }
    shin.add(M(foot, m.boot, [0, -.462, 0]));
    shin.add(M(ball(.06, .016, .162, (pp, dir) => { if (dir.z > .4) pp.x *= 1 - (dir.z - .4) * .5; }, 14, 8),
      m.bootDark, [0, -.514, .052])); // sola no contorno do pé
    shin.add(M(roundedBox(.104, .05, .078, .013), m.bootDark, [0, -.5, -.06]));
    // tira sobre o peito do pé com fivela
    shin.add(M(tube([[-.062, -.438, .03], [-.03, -.418, .062], [0, -.412, .07], [.03, -.418, .062], [.062, -.438, .03]],
      .011, { seg: 6, ellipse: [1.6, .5] }), m.bootDark));
    // espora: braço curvo + roseta dentada no calcanhar
    shin.add(M(tube([[0, -.458, -.08], [0, -.47, -.145], [0, -.464, -.185]],
      [.01, .0085, .007], { seg: 7 }), m.spur));
    const rowel = G([0, -.462, -.205], [0, 0, .3]);
    rowel.add(M(latheDisc(.026, .008), m.spur, [0, 0, 0], [0, 0, Math.PI / 2]));
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2;
      rowel.add(M(tube([[0, Math.cos(a) * .02, Math.sin(a) * .02],
        [0, Math.cos(a) * .04, Math.sin(a) * .04]], [.004, .0008], { seg: 5 }), m.spur));
    }
    shin.add(rowel);
    thigh.add(shin);
    hips.add(thigh);
    legs[side < 0 ? 'lThigh' : 'rThigh'] = thigh;
    legs[side < 0 ? 'lShin' : 'rShin'] = shin;
  }

  // ---- Tronco: casaco de botões duplos, gola alta, cinto largo ----
  const torso = G([0, .09, 0]);
  hips.add(torso);
  const chest = new Group();
  torso.add(chest);
  {
    const coatGeo = loft(COAT_PROF, { seg: 32, power: .78, subdiv: 2, uv: [5, 4],
      shape: (th, y) => {
        const a = Math.atan2(Math.sin(th), Math.cos(th));
        let mul = 1;
        mul += .03 * (gauss(a - .5, .45) + gauss(a + .5, .45)) * gauss(y - .36, .14); // peitoral
        mul += .03 * gauss(a, .65) * gauss(y - .08, .15); // barriga firme sob o cinto
        mul += .02 * gauss(Math.abs(a) - Math.PI, .75) * gauss(y - .4, .15); // costas largas
        mul -= .02 * gauss(Math.abs(a) - 1.15, .3) * gauss(y - .12, .16); // cintura marcada nas laterais
        mul += .008 * Math.sin(th * 11 + y * 4) * gauss(y - .05, .2); // dobras perto do cinto
        return mul;
      } });
    const attr = coatGeo.getAttribute('position');
    for (let i = 0; i < attr.count; i++) {
      const q = coatDeform([attr.getX(i), attr.getY(i), attr.getZ(i)]);
      attr.setXYZ(i, q[0], q[1], q[2]);
    }
    coatGeo.computeVertexNormals();
    chest.add(M(coatGeo, m.coat));
  }
  // dobras de tecido: sulcos verticais suaves na frente e nas costas
  for (const th of [-.95, -.62, .62, .95, Math.PI - .7, Math.PI + .7]) {
    const fold: Vec3[] = [];
    for (let k = 0; k <= 6; k++) fold.push(coatPoint(th + Math.sin(k * 1.7) * .03, lerp(.4, .02, k / 6), .002));
    chest.add(M(tube(fold, .0045, { seg: 5, ellipse: [1.6, .4] }), m.coatDark));
  }
  // gola alta: sobe atrás e nas laterais, baixa na frente p/ o cavanhaque aparecer
  chest.add(M(patch(28, 6, (u, v) => {
    const th = u * Math.PI * 2;
    const backness = gauss(Math.abs(Math.atan2(Math.sin(th), Math.cos(th))) - Math.PI, 1.2);
    const topY = .528 + .058 * backness;
    const y = lerp(.472, topY, v);
    const r = lerp(.122, .104, v) + .006 * Math.sin(v * Math.PI);
    return [r * Math.sin(th), y, -.004 + r * .9 * Math.cos(th)];
  }), m.coatDark));
  chest.add(M(ball(.04, .034, .012, undefined, 10, 8), m.coatDark, [0, .512, .1], [.1, 0, 0]));
  chest.add(M(latheDisc(.014, .012), m.button, [0, .512, .112], [Math.PI / 2, 0, 0]));
  // botões duplos (3 fileiras) + casas de botão
  for (const y of [.44, .335, .23]) for (const sx of [-1, 1]) {
    const p = coatPoint(sx * .34, y, .01);
    chest.add(M(latheDisc(.024, .016), m.button, p, [Math.PI / 2 - .12, sx * .3, 0]));
    const hp = coatPoint(sx * .14, y, .006);
    chest.add(M(tube([[hp[0] - .016, y, hp[2]], [hp[0] + .016, y, hp[2] + .002]],
      .0032, { seg: 4, ellipse: [1, .5] }), m.coatDark));
  }
  // costura central, pala das costas e bolso de peito
  chest.add(M(tube([coatPoint(0, .5, .005), coatPoint(0, .32, .005),
    coatPoint(0, .14, .005)], .003, { seg: 4, ellipse: [1.3, .5] }), m.stitch));
  {
    const yoke: Vec3[] = [];
    for (let k = 0; k <= 12; k++) yoke.push(coatPoint(lerp(Math.PI - 1.3, Math.PI + 1.3, k / 12), .43, .004));
    chest.add(M(tube(yoke, .003, { seg: 4, ellipse: [1.3, .5] }), m.stitch));
    chest.add(M(tube([coatPoint(Math.PI, .42, .004), coatPoint(Math.PI, .2, .004),
      coatPoint(Math.PI, .02, .004)], .003, { seg: 4, ellipse: [1.3, .5] }), m.stitch));
  }
  {
    const flap = G(coatPoint(.78, .4, .01), [0, .78, 0]);
    flap.add(M(ball(.062, .026, .015, undefined, 10, 8), m.coatDark));
    chest.add(flap);
  }
  // bandoleira diagonal contínua sobre o casaco
  {
    const path: [number, number][] = [
      [-1.0, -.02], [-.58, .12], [-.14, .25], [.3, .37], [.74, .465], [1.28, .51],
      [1.88, .49], [2.48, .4], [3.0, .28], [3.5, .15], [4.0, .02], [4.42, -.03],
    ];
    const pts = path.map(([th, y]) => coatPoint(th, Math.max(-.03, y), .014));
    const nrms = path.map(([th]) => [Math.sin(th), .12, Math.cos(th)] as Vec3);
    chest.add(M(ribbon(pts, nrms, .054, .009), m.strap));
  }

  // cinto largo com fivela retangular clara grande
  torso.add(M(loft([[-.035, .266, .212, 0], [.02, .27, .216, 0], [.075, .264, .211, 0]],
    { seg: 30, power: .8, capTop: false, capBottom: false }), m.belt));
  {
    const pts: Vec3[] = [];
    const w = .16, h = .105, r = .02;
    const corners: [number, number, number][] = [[w / 2 - r, h / 2 - r, 0], [-w / 2 + r, h / 2 - r, Math.PI / 2],
      [-w / 2 + r, -h / 2 + r, Math.PI], [w / 2 - r, -h / 2 + r, Math.PI * 1.5]];
    for (const [cx, cy, a0] of corners) for (let k = 0; k <= 3; k++) {
      const a = a0 + k / 3 * Math.PI / 2;
      pts.push([cx + Math.cos(a) * r, .02 + cy + Math.sin(a) * r, .22]);
    }
    torso.add(M(tube(pts, .0105, { seg: 6, samples: 26, ellipse: [1, .6], closed: true }), m.buckle));
    torso.add(M(tube([[0, .02, .224], [.055, .02, .226]], .0055, { seg: 5 }), m.buckle));
    for (const th of [-2.4, -1.2, 1.2, 2.4]) {
      const p = surfPoint([[.02, .27, .216, 0], [.021, .27, .216, 0]], th, .02, .006);
      torso.add(M(roundedBox(.032, .13, .014, .006), m.belt, [p[0], .02, p[2]], [0, th, 0]));
    }
  }

  // cartucheira no quadril direito, pendurada da bandoleira
  {
    const pouch = G([-.315, -.09, .05], [0, .12, .06]);
    pouch.add(M(roundedBox(.15, .23, .185, .03), m.strap));
    pouch.add(M(ball(.08, .048, .1, (p, dir) => { if (dir.y < 0) p.y *= .4; }, 10, 8), m.glove, [0, .108, 0]));
    const sp: Vec3[] = [];
    for (let k = 0; k <= 12; k++) {
      const a = k / 12 * Math.PI * 2;
      sp.push([-.079, .045 + Math.sin(a) * .036, Math.cos(a) * .076]);
    }
    pouch.add(M(tube(sp, .003, { seg: 4, samples: 20, ellipse: [.5, 1], closed: true }), m.stitch));
    pouch.add(M(roundedBox(.02, .07, .07, .008), m.buckle, [-.08, .01, 0]));
    pouch.add(M(roundedBox(.012, .042, .042, .005), m.strap, [-.088, .01, 0]));
    pouch.add(M(ribbon([[0, .13, -.05], [.01, .24, -.03], [.03, .33, .0]],
      [[-1, 0, 0], [-1, 0, 0], [-.8, 0, .4]], .042, .008), m.strap));
    torso.add(pouch);
  }

  // ---- Braços pesados com luvas de cano largo ----
  const arms: Record<string, Group> = {};
  for (const side of [-1, 1] as const) {
    torso.add(M(ball(.096, .106, .1, (p, dir) => {
      if (dir.y < -.3) p.x *= 1 + (dir.y + .3) * .32;
    }, 10, 8), m.coat, [side * .272, .438, 0], [0, 0, side * .1]));
    // braços bem ao lado do corpo, fora da silhueta do casaco
    const shoulder = G([side * .315, .432, .005]);
    shoulder.rotation.z = side * .08;
    shoulder.add(M(loft([[.05, .088, .092, 0], [-.06, .09, .094, .002], [-.18, .082, .086, .002],
      [-.28, .076, .08, 0], [-.345, .072, .076, 0]],
      { seg: 19, power: .92, uv: [3, 3], shape: (th, y) =>
        1 + .055 * gauss(Math.atan2(Math.sin(th), Math.cos(th)), .85) * gauss(y + .15, .12)
        + .012 * Math.sin(th * 7 + y * 9) * gauss(y + .3, .08) }), m.coat));
    shoulder.add(M(tube([[side * .096, -.02, 0], [side * .09, -.18, 0], [side * .08, -.33, 0]],
      .003, { seg: 4, ellipse: [.55, 1.3] }), m.stitch));
    if (side > 0) { // círculo amarelo liso no braço esquerdo (sem símbolo)
      shoulder.add(M(ball(.014, .068, .068, undefined, 10, 8), m.patch, [.086, -.145, 0]));
      const ring: Vec3[] = [];
      for (let k = 0; k <= 14; k++) {
        const a = k / 14 * Math.PI * 2;
        ring.push([.093, -.145 + Math.cos(a) * .061, Math.sin(a) * .061]);
      }
      shoulder.add(M(tube(ring, .003, { seg: 4, samples: 22, ellipse: [.5, 1], closed: true }), m.stitch));
    }
    // dragonas sobre os ombros
    torso.add(M(ball(.075, .016, .052, undefined, 10, 8), m.coatDark,
      [side * .255, .492, 0], [0, 0, side * -.32]));
    const elbow = G([0, -.34, 0]);
    elbow.add(buildGlove(m, side));
    shoulder.add(elbow);
    torso.add(shoulder);
    arms[side < 0 ? 'lShoulder' : 'rShoulder'] = shoulder;
    arms[side < 0 ? 'lElbow' : 'rElbow'] = elbow;
  }

  const head = buildHead(m);
  head.position.set(0, .595, .004);
  head.scale.setScalar(1.04);
  torso.add(head);

  return {
    group: root,
    refs: {
      hips, torso, chest, head,
      lThigh: legs['lThigh']!, rThigh: legs['rThigh']!, lShin: legs['lShin']!, rShin: legs['rShin']!,
      lShoulder: arms['lShoulder']!, rShoulder: arms['rShoulder']!,
      lElbow: arms['lElbow']!, rElbow: arms['rElbow']!,
    },
  };
}

function PolicemanProcedural() {
  const built = useMemo(() => buildPoliceman(), []);
  const anim = useRef({ walkPhase: 0, walkAmp: 0 });

  useEffect(() => () => {
    built.group.traverse(o => {
      const mesh = o as Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material as Material | Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach(x => x.dispose());
      else if (mat) mat.dispose();
    });
  }, [built]);

  useFrame(({ clock }, rawDelta) => {
    const npc = useGame.getState().sim.policeman;
    const dt = Math.min(rawDelta, .05);
    const t = clock.elapsedTime;
    const a = anim.current;
    const r = built.refs;
    a.walkAmp = damp(a.walkAmp, npc.moving ? 1 : 0, 7, dt);
    if (npc.moving) a.walkPhase += dt * 5.4;
    const swing = Math.sin(a.walkPhase) * a.walkAmp;
    const breathe = Math.sin(t * 1.55);
    built.group.position.set(npc.x, terrainHeight(npc.x, npc.z), npc.z);
    built.group.rotation.y = npc.yaw;
    r.hips.position.y = .99 + Math.abs(Math.cos(a.walkPhase)) * .028 * a.walkAmp + breathe * .004;
    r.hips.rotation.z = swing * .045 + Math.sin(t * .8) * .008 * (1 - a.walkAmp);
    r.hips.rotation.y = swing * .07;
    r.torso.rotation.y = -swing * .09;
    r.torso.rotation.x = .045 * a.walkAmp + breathe * .006;
    const s = 1 + breathe * .014 * (1 - a.walkAmp * .6);
    r.chest.scale.set(s, 1, s);
    r.head.rotation.y = Math.sin(t * .45) * .07 * (1 - a.walkAmp);
    r.head.rotation.x = .05 + Math.sin(a.walkPhase * 2) * .02 * a.walkAmp;
    r.lThigh.rotation.x = swing * .52;
    r.rThigh.rotation.x = -swing * .52;
    r.lShin.rotation.x = Math.max(0, -Math.cos(a.walkPhase)) * .62 * a.walkAmp + .03;
    r.rShin.rotation.x = Math.max(0, Math.cos(a.walkPhase)) * .62 * a.walkAmp + .03;
    r.lShoulder.rotation.x = -swing * .34;
    r.lShoulder.rotation.z = -.2 + breathe * .012;
    r.rShoulder.rotation.x = swing * .34;
    r.rShoulder.rotation.z = .2 + breathe * .012;
    r.lElbow.rotation.x = -.16 - Math.max(0, swing) * .18;
    r.rElbow.rotation.x = -.16 - Math.max(0, -swing) * .18;
  });

  return <primitive object={built.group} />;
}


/**
 * Policial com GLB opcional (glb/models.ts): sem modelo registrado é o
 * procedural acima; com modelo, o mesmo useFrame dirige a pose GLB
 * (patrulha, respiração) e o procedural cobre carregamento/erro.
 */
export function Policeman() {
  const glb = useRef<GlbActorHandle>(null);
  const root = useRef<Group>(null);
  const anim = useRef({ walkPhase: 0, walkAmp: 0 });

  useFrame(({ clock }, rawDelta) => {
    if (!glb.current || !root.current) return; // procedural se dirige sozinho
    const npc = useGame.getState().sim.policeman;
    const dt = Math.min(rawDelta, .05);
    const t = clock.elapsedTime;
    const a = anim.current;
    a.walkAmp = damp(a.walkAmp, npc.moving ? 1 : 0, 7, dt);
    if (npc.moving) a.walkPhase += dt * 5.4;
    root.current.position.set(npc.x, terrainHeight(npc.x, npc.z), npc.z);
    root.current.rotation.y = npc.yaw;
    glb.current.pose({
      phase: a.walkPhase, amp: a.walkAmp * .85,
      lean: .045 * a.walkAmp,
      bob: Math.sin(t * 1.55) * .004,
      headYaw: Math.sin(t * .45) * .07 * (1 - a.walkAmp),
    });
  });

  if (!hasGlbModel('policial')) return <PolicemanProcedural />;
  return <group ref={root}>
    <GlbBoundary label="policial" fallback={<PolicemanProcedural />}>
      <GlbActor ref={glb} actor="policial" />
    </GlbBoundary>
  </group>;
}
