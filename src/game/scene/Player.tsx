// Protagonista remodelado a partir da imagem de referência do dono
// (frente e costas): jovem de cabelo preto curto cacheado, óculos
// retangulares escuros, barba curta + bigode, jaqueta de couro
// marrom-escuro desgastada de gola larga levantada sobre camiseta preta,
// colar com pingente, bandoleira diagonal (ombro esquerdo -> quadril
// direito) com espingarda nas costas, cinto marrom com fivela, adaga no
// quadril direito, pochetes de couro no esquerdo, jeans azul escuro,
// botas marrons e tatuagem no dorso da mão direita.
//
// Acabamento esculpido (sem primitivas aparentes): os corpos são lofts
// de seções elípticas/superelípticas com perfil Catmull-Rom (torso,
// membros, cabeça, cascas de roupa), tubos de raio variável ao longo de
// curvas (nariz, dedos, sobrancelhas, costuras, armações), esferas de
// muitos segmentos deformadas por vértice (rosto, deltoides, palmas,
// pés) e patches de grade aderentes (couro cabeludo, barba, camiseta,
// lapelas). Smooth shading em tudo; texturas procedurais em canvas
// (couro, jeans, tecido, fios) multiplicando a cor base. O modelo é
// construído imperativamente (buildHunter) e montado via <primitive>,
// o que também permite renderizar prévias fora do navegador a partir
// da malha real. Convenção: frente = +Z, direito anatômico = -X,
// mão da arma em +X. ~1,84 m, cabeça ~1/7,3 do corpo.
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import {
  BoxGeometry, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, Float32BufferAttribute,
  Group, InstancedMesh, LatheGeometry, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, PointLight, Quaternion, RepeatWrapping,
  Euler, Shape, ShapeGeometry, SphereGeometry, SRGBColorSpace, TorusGeometry,
  Vector2, Vector3, type Material, type Texture,
} from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Palette } from './palette';
import { groundY, type Sim } from '../sim/engine';
import { WEAPONS, type WeaponId } from '../sim/content';
import { controls } from '../controls';
import { damp, dampAngle, type Vec3 } from './rig';
import { GlbActor, type GlbActorHandle } from './glb/GlbActor';
import { gaitAmp, gaitPhaseRate } from './glb/skin';
import { useGame } from '../store';
import { useFrame } from '@react-three/fiber';
import { GlbBoundary } from './glb/GlbBoundary';
import { hasGlbModel } from './glb/models';

export type PlayerHandle = { draw: (s: Sim) => void };

type Pose = { rSh: number; rShZ: number; rEl: number; lSh: number; lShZ: number; lEl: number; twist: number; hand: Vec3 };
// Poses por arma em dois registros (pedido do Paulo: arma na mão de
// verdade, sem deformação): CARRY = porte baixo andando, POSES = mira
// ao atirar/travado. Amplitudes LEVES de propósito (ombro <= .6,
// cotovelo <= .45): o GLB gerado tem braço/pochete/cinto fundidos ao
// tronco e giro grande puxa tudo em folha — "braços segurando as
// armas tudo bugado" (Paulo). Quem orienta a arma para a frente é a
// rotação da mão/socket (hand), não o braço erguido: porte baixo
// natural, conferido em render offline nas 5 armas
// (modelos-3d/render_armas_corrida.py). Sinais: rShZ>0 afasta o braço
// direito, lShZ<0 afasta o esquerdo, lShZ>0 traz a mão esquerda p/ a
// empunhadura (duas mãos).
const POSES: Record<WeaponId, Pose> = {
  sal:    { rSh: -.46, rShZ: .05, rEl: -.26, lSh: -.52, lShZ: .20,  lEl: -.24, twist: -.15, hand: [.62, 0, 0] },
  ferro:  { rSh: -.60, rShZ: .05, rEl: -.16, lSh: -.44, lShZ: .16,  lEl: -.30, twist: -.12, hand: [.68, 0, 0] },
  prata:  { rSh: -.42, rShZ: .04, rEl: -.42, lSh: -.30, lShZ: -.10, lEl: -.32, twist: -.11, hand: [.58, 0, -.20] },
  estaca: { rSh: -.56, rShZ: .10, rEl: -.36, lSh: -.32, lShZ: -.10, lEl: -.32, twist: -.08, hand: [.66, 0, -.10] },
  agua:   { rSh: -.50, rShZ: .05, rEl: -.44, lSh: -.30, lShZ: -.10, lEl: -.32, twist: -.08, hand: [.78, 0, -.06] },
};
const CARRY: Record<WeaponId, Pose> = {
  sal:    { rSh: -.30, rShZ: .08, rEl: -.32, lSh: -.36, lShZ: .14,  lEl: -.30, twist: -.08, hand: [.52, 0, 0] },
  ferro:  { rSh: -.34, rShZ: .08, rEl: -.30, lSh: -.26, lShZ: -.08, lEl: -.26, twist: -.06, hand: [.55, 0, 0] },
  prata:  { rSh: -.30, rShZ: .08, rEl: -.36, lSh: -.24, lShZ: -.12, lEl: -.26, twist: -.06, hand: [.42, 0, -.16] },
  estaca: { rSh: -.32, rShZ: .10, rEl: -.38, lSh: -.24, lShZ: -.12, lEl: -.26, twist: -.05, hand: [.46, 0, -.08] },
  agua:   { rSh: -.30, rShZ: .08, rEl: -.40, lSh: -.24, lShZ: -.12, lEl: -.26, twist: -.05, hand: [.58, 0, -.05] },
};
const lerpPose = (a: Pose, b: Pose, t: number): Pose => ({
  rSh: a.rSh + (b.rSh - a.rSh) * t, rShZ: a.rShZ + (b.rShZ - a.rShZ) * t,
  rEl: a.rEl + (b.rEl - a.rEl) * t, lSh: a.lSh + (b.lSh - a.lSh) * t,
  lShZ: a.lShZ + (b.lShZ - a.lShZ) * t, lEl: a.lEl + (b.lEl - a.lEl) * t,
  twist: a.twist + (b.twist - a.twist) * t,
  hand: [a.hand[0] + (b.hand[0] - a.hand[0]) * t, 0, a.hand[2] + (b.hand[2] - a.hand[2]) * t],
});

const C = {
  skin: 0xb57f57, skinShadow: 0xa06c4c, hair: 0x16100c, beard: 0x2e2015,
  jacket: 0x2e1e12, jacketDark: 0x20150c,
  stitch: 0x9a7444, tee: 0x0c0c0e, strap: 0x3a2513, belt: 0x4a3220,
  pouch: 0x6b4426, pouchDark: 0x54331d, denim: 0x1e3049, denimDark: 0x16253a,
  boot: 0x5f4028, bootDark: 0x3d2917, wood: 0x5f3820, woodLight: 0x74482a,
  gunMetal: 0x2e3033, silver: 0xc3c9d1, brass: 0x9a7a42, frame: 0x1c1c1e,
  tattoo: 0x23272c, lips: 0x96604e, iris: 0x3a2415,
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
// Materiais do caçador (PBR, texturas procedurais multiplicando a cor).
function hunterMats(p: Palette) {
  const leather = procTex('leather'), denim = procTex('denim'), cloth = procTex('cloth');
  const strands = procTex('strands'), wood = procTex('wood'), skinT = procTex('skin');
  return {
    skin: std(C.skin, { rough: .58, map: skinT, bump: .15 }),
    skinShadow: std(C.skinShadow, { rough: .65, map: skinT, bump: .15 }),
    hair: std(C.hair, { rough: .82, map: strands, bump: .8 }),
    beard: std(C.beard, { rough: .92, map: strands, bump: 1.2, side: 2 }),
    beardFade: std(C.beard, { rough: .95, map: strands, bump: .6, side: 2, opacity: .2 }),
    jacket: std(C.jacket, { rough: .55, metal: .06, map: leather, bump: .5 }),
    jacketShell: std(C.jacket, { rough: .55, metal: .06, map: leather, bump: .5, side: 2 }),
    jacketDark: std(C.jacketDark, { rough: .5, metal: .05, map: leather, bump: .5 }),
    stitch: std(C.stitch, { rough: .95 }),
    tee: std(C.tee, { rough: .96, map: cloth, bump: .3, side: 2 }),
    strap: std(C.strap, { rough: .62, map: leather, bump: .5 }),
    belt: std(C.belt, { rough: .55, map: leather, bump: .5 }),
    pouch: std(C.pouch, { rough: .66, map: leather, bump: .6 }),
    pouchDark: std(C.pouchDark, { rough: .66, map: leather, bump: .6 }),
    denim: std(C.denim, { rough: .93, map: denim, bump: .5 }),
    denimDark: std(C.denimDark, { rough: .93, map: denim, bump: .5 }),
    boot: std(C.boot, { rough: .46, metal: .04, map: leather, bump: .45 }),
    bootDark: std(C.bootDark, { rough: .72, map: leather, bump: .4 }),
    wood: std(C.wood, { rough: .62, map: wood, bump: .4 }),
    woodLight: std(C.woodLight, { rough: .58, map: wood, bump: .4 }),
    gunMetal: std(C.gunMetal, { rough: .34, metal: .82 }),
    silver: std(C.silver, { rough: .24, metal: .95 }),
    brass: std(C.brass, { rough: .38, metal: .85 }),
    frame: std(C.frame, { rough: .32, metal: .55 }),
    lens: std(0xbfd4dd, { rough: .08, metal: .1, opacity: .14, side: 2 }),
    lips: std(C.lips, { rough: .55 }),
    eyeWhite: std(0xf2ece2, { rough: .25 }),
    iris: std(C.iris, { rough: .18 }),
    pupil: std(0x0d0906, { rough: .15 }),
    tattoo: std(C.tattoo, { rough: .9 }),
    // armas na mão usam a palette do mundo (identidade visual da cena)
    pMetal: std(p.metal, { rough: .35, metal: .75 }),
    pChrome: std(p.chrome, { rough: .16, metal: .95 }),
    pWood: std(p.wood, { rough: .8, map: wood, bump: .4 }),
    pHair: std(p.hair, { rough: .7 }),
    pAmber: std(p.amber, { rough: .4, metal: .7 }),
    pPaper: std(p.paper, { rough: .92, map: cloth }),
    pDust: std(p.dust, { rough: .95 }),
    pBlood: std(p.blood, { rough: .6 }),
    pWater: std(p.water, { rough: .12, metal: .05, opacity: .8 }),
  };
}
type Mats = ReturnType<typeof hunterMats>;

// Perfil da cabeça (y local do grupo da cabeça): queixo -> coroa.
// rx = meia-largura, rz = meia-profundidade, cz desloca frente/trás.
const HEAD_PROF: Prof = [
  [.012, .038, .046, .012], [.04, .058, .066, .014], [.072, .068, .076, .01],
  [.104, .073, .082, .004], [.136, .075, .086, 0], [.168, .076, .088, -.004],
  [.2, .073, .086, -.008], [.228, .064, .077, -.01], [.248, .046, .058, -.011],
];
function headRadiusAt(y: number): [number, number, number] {
  const ys = HEAD_PROF.map(r => r[0]);
  const t = clamp((y - ys[0]!) / (ys[ys.length - 1]! - ys[0]!), 0, 1);
  // interpola por índice ponderado pela altura real dos pontos
  let i = 0;
  while (i < HEAD_PROF.length - 2 && HEAD_PROF[i + 1]![0] < y) i++;
  const a = HEAD_PROF[i]!, b = HEAD_PROF[i + 1]!;
  const f = clamp((y - a[0]) / Math.max(1e-5, b[0] - a[0]), 0, 1);
  void t;
  return [lerp(a[1], b[1], f), lerp(a[2], b[2], f), lerp(a[3] ?? 0, b[3] ?? 0, f)];
}

/** Cabeça esculpida: crânio/mandíbula em loft deformado + feições. */
function buildHead(m: Mats): Group {
  const head = new Group();
  // Pescoço com trapézio suave até a gola.
  head.add(M(loft([[-.06, .062, .058, -.004], [-.02, .052, .05, 0], [.03, .047, .046, .002], [.075, .05, .048, .004]],
    { seg: 24, power: .92 }), m.skin));
  // Crânio/rosto: loft deformado — plano do rosto, órbitas, maçãs,
  // arco superciliar, queixo e nuca achatada.
  const skull = loft(HEAD_PROF, { seg: 26, power: .94, subdiv: 2, uv: [2, 2] });
  {
    const attr = skull.getAttribute('position'); const p = new Vector3();
    for (let i = 0; i < attr.count; i++) {
      p.fromBufferAttribute(attr, i);
      const front = sstep(.015, .06, p.z);
      // achata o plano facial sem perder a curva das bochechas
      if (p.z > .03 && p.y > .045 && p.y < .2) p.z = .03 + (p.z - .03) * .86;
      // órbitas levemente escavadas
      for (const sx of [-1, 1]) {
        const d = Math.hypot(p.x - sx * .033, (p.y - .143) * 1.5);
        p.z -= .006 * gauss(d, .02) * front;
        // maçãs do rosto
        const d2 = Math.hypot(p.x - sx * .052, (p.y - .112) * 1.4);
        p.z += .0045 * gauss(d2, .024) * front;
        p.x += sx * .003 * gauss(d2, .026);
      }
      // arco superciliar + glabela
      p.z += .004 * gauss(p.y - .163, .014) * gauss(p.x, .045) * front;
      // queixo projetado e sulco abaixo do lábio
      p.z += .006 * gauss(Math.hypot(p.x, (p.y - .03) * 1.6), .026) * front;
      p.z -= .003 * gauss(Math.hypot(p.x, (p.y - .058) * 2), .02) * front;
      // nuca mais reta, topo do crânio levemente alongado para trás
      if (p.z < -.05 && p.y > .09 && p.y < .21) p.z += .006 * sstep(-.05, -.085, p.z);
      attr.setXYZ(i, p.x, p.y, p.z);
    }
    skull.computeVertexNormals();
  }
  head.add(M(skull, m.skin));

  // Nariz: tubo de raio variável (ponte -> ponta -> base) + asas.
  head.add(M(tube([[0, .168, .072], [0, .148, .082], [0, .126, .09], [0, .11, .096], [0, .098, .089], [0, .09, .078]],
    [.0085, .0095, .011, .0145, .013, .009], { seg: 10, ellipse: [1.12, .82], side: [1, 0, 0] }), m.skin));
  for (const sx of [-1, 1]) {
    head.add(M(ball(.0115, .0085, .0105, (p) => { p.y -= Math.abs(p.x) * .25; }, 10, 8), m.skin,
      [sx * .0135, .096, .084], [0, sx * .3, sx * -.2]));
    head.add(M(ball(.0042, .003, .0035, undefined, 10, 8), m.skinShadow, [sx * .0085, .0895, .0885]));
  }

  // Olhos: globo amendoado, íris, pupila, brilho, pálpebra e cílios.
  for (const sx of [-1, 1]) {
    const eye = G([sx * .033, .143, .0765], [0, sx * .14, 0]);
    eye.add(M(ball(.0165, .0098, .009, (p, dir) => {
      const taper = 1 - .38 * Math.pow(Math.abs(dir.x), 3);
      p.y *= taper; p.z *= .75 + .25 * taper;
    }, 10, 8), m.eyeWhite));
    eye.add(M(ball(.0064, .0064, .0032, undefined, 10, 8), m.iris, [0, .0005, .0072]));
    eye.add(M(ball(.003, .003, .002, undefined, 10, 8), m.pupil, [0, .0005, .0096]));
    eye.add(M(ball(.0016, .0016, .0012, undefined, 8, 6),
      new MeshBasicMaterial({ color: 0xffffff }), [.0028, .0032, .0108], [0, 0, 0], [1, 1, 1], false));
    // pálpebra superior como arco aderente + linha de cílios
    const lidPts: Vec3[] = [], lashPts: Vec3[] = [];
    for (let k = 0; k <= 6; k++) {
      const a = (k / 6 - .5) * 2;
      lidPts.push([a * .0155, .0078 - Math.abs(a) * .0045, .0068 - Math.abs(a) * .0022]);
      lashPts.push([a * .0158, .0062 - Math.abs(a) * .005, .0082 - Math.abs(a) * .0024]);
    }
    eye.add(M(tube(lidPts, [.0022, .0042, .0046, .0042, .0022], { seg: 6, ellipse: [1, .72] }), m.skinShadow));
    eye.add(M(tube(lashPts, [.0009, .0018, .002, .0018, .0009], { seg: 6 }), m.hair));
    head.add(eye);
    // sobrancelha marcada, afunilando nas pontas
    const browPts: Vec3[] = [];
    for (let k = 0; k <= 6; k++) {
      const a = k / 6;
      browPts.push([sx * (.013 + a * .037), .1615 + Math.sin(a * Math.PI) * .0045 - a * .0025,
        .0805 - a * .013]);
    }
    head.add(M(tube(browPts, [.0028, .0048, .0052, .0042, .0022],
      { seg: 6, ellipse: [1.25, .62], side: [0, 1, 0] }), m.hair));
    // orelha com hélice e concha
    const ear = G([sx * .0745, .133, -.002], [0, sx * .18, sx * .06]);
    ear.add(M(ball(.011, .026, .019, (p, dir) => {
      p.x *= .72 + .28 * Math.abs(dir.y);
      if (dir.y < -.55) p.z += .004; // lóbulo
    }, 10, 8), m.skin));
    ear.add(M(ball(.006, .015, .011, undefined, 10, 8), m.skinShadow, [sx * .005, .002, .001]));
    head.add(ear);
  }

  // Boca: lábios como arcos achatados, linha da boca, cantos.
  const lipArc = (y: number, w: number, bow: number): Vec3[] => {
    const pts: Vec3[] = [];
    for (let k = 0; k <= 8; k++) {
      const a = (k / 8 - .5) * 2;
      pts.push([a * w, y + bow * (1 - a * a) - Math.abs(a) * .0018, .0795 - a * a * .009]);
    }
    return pts;
  };
  head.add(M(tube(lipArc(.0765, .019, .0028), [.0018, .0042, .0034, .0042, .0018],
    { seg: 7, ellipse: [1.15, .78], side: [0, 1, 0] }), m.lips));
  head.add(M(tube(lipArc(.0685, .017, -.0022), [.0018, .0048, .0054, .0048, .0018],
    { seg: 7, ellipse: [1.15, .82], side: [0, 1, 0] }), m.lips));
  head.add(M(tube(lipArc(.0728, .0195, .0006), [.0007, .0013, .0015, .0013, .0007],
    { seg: 4, ellipse: [1.3, .6], side: [0, 1, 0] }), m.skinShadow));

  // Barba curta aderente: patch sobre mandíbula/queixo com ruído de
  // fios, recuando ao redor da boca; bigode em dois tubos afunilados.
  // camada de transição translúcida acima da linha da barba (sem recorte duro)
  head.add(M(patch(24, 5, (u, v) => {
    const th = (u - .5) * Math.PI * 1.72;
    const topY = .09 + .042 * Math.pow(Math.abs(Math.sin(th)), 1.6)
      + (hash(Math.floor((th + 3) * 22)) - .5) * .007;
    const y = lerp(topY, .052, v);
    const [rx, rz, cz] = headRadiusAt(Math.max(.014, y));
    const off = .0014 - .009 * gauss(th, .52) * gauss(y - .072, .025);
    return [(rx + off) * Math.sin(th), y, cz + (rz + off) * Math.cos(th) * .97];
  }), m.beardFade));
  const beard = patch(24, 8, (u, v) => {
    const th = (u - .5) * Math.PI * 1.72; // frente e laterais, sem nuca
    const topY = .078 + .04 * Math.pow(Math.abs(Math.sin(th)), 1.6)
      + (hash(Math.floor((th + 3) * 26)) - .5) * .005; // borda irregular de fios
    const y = lerp(topY, .006, Math.pow(v, .92));
    const [rx, rz, cz] = headRadiusAt(Math.max(.014, y));
    let off = .003 + .0016 * Math.sin(v * Math.PI);
    // abre espaço para a boca
    const mouth = gauss(th, .52) * gauss(y - .072, .025);
    off -= .011 * mouth;
    const n = (hash(Math.floor(u * 90) * 7 + Math.floor(v * 22)) - .5) * .0016;
    const r = off + n;
    return [(rx + r) * Math.sin(th), y, cz + (rz + r) * Math.cos(th) * .97];
  });
  head.add(M(beard, m.beard));
  for (const sx of [-1, 1]) {
    head.add(M(tube([[sx * .003, .0845, .0835], [sx * .013, .0835, .0845], [sx * .023, .08, .079], [sx * .028, .074, .07]],
      [.0032, .0046, .0042, .002], { seg: 6, ellipse: [1.2, .7], side: [0, 1, 0] }), m.beard));
    // costeleta ligando cabelo e barba
    head.add(M(ball(.006, .02, .011, undefined, 10, 8), m.beard, [sx * .0705, .118, .016], [0, 0, sx * .08]));
  }

  // Cabelo: couro cabeludo esculpido + mechas cacheadas instanciadas
  // (tubos curvos afunilados seguindo o fluxo, não bolinhas soltas).
  const scalpY = (th: number) => {
    const front = Math.cos(th); // 1 frente, -1 nuca
    return front > 0 ? lerp(.155, .206, Math.pow(front, 1.4)) : lerp(.155, .072, Math.pow(-front, 1.2));
  };
  const scalpPoint = (th: number, v: number, off: number): Vec3 => {
    const yEdge = scalpY(th);
    const y = lerp(yEdge, .28, Math.pow(v, .8));
    const [rx, rz, cz] = headRadiusAt(Math.min(.248, y));
    const dome = Math.sin(Math.min(1, v * 1.15) * Math.PI * .5);
    const shrink = 1 - .9 * Math.pow(v, 4);
    return [(rx + off) * shrink * Math.sin(th), y + .012 * dome,
      cz - .006 * v + (rz + off) * shrink * Math.cos(th)];
  };
  head.add(M(patch(36, 10, (u, v) => scalpPoint(u * Math.PI * 2, v, .005 + .0022 * Math.sin(u * 88 + v * 21))), m.hair));
  {
    // cachos curtos e densos rente à cabeça: tufos achatados instanciados
    // sobre o couro cabeludo (volume no topo, laterais curtas), sem mechas soltas
    const lockGeo = ball(.0165, .0115, .0165, (pp, dir) => {
      pp.y *= 1 - .25 * Math.abs(dir.x);
    }, 8, 6);
    const COUNT = 260;
    const locks = new InstancedMesh(lockGeo, m.hair, COUNT);
    const dummy = new Object3D(); const col = new Color();
    let placed = 0;
    for (let i = 0; i < COUNT * 3 && placed < COUNT; i++) {
      const th = hash(i * 3 + 1) * Math.PI * 2;
      const v = Math.pow(hash(i * 3 + 2), .8);
      const side = Math.abs(Math.sin(th));
      const p = scalpPoint(th, v, .0025);
      dummy.position.set(p[0], p[1], p[2]);
      dummy.quaternion.setFromEuler(new Euler(
        hash(i * 5) * .9 - .45, hash(i * 7) * Math.PI, hash(i * 11) * .9 - .45));
      // laterais e borda mais curtas; topo com volume
      const s = (.62 + hash(i * 13) * .5) * (.58 + .42 * v) * (1 - .22 * side * (1 - v));
      dummy.scale.set(s * (1.05 + hash(i * 17) * .4), s * .66, s * (1.05 + hash(i * 19) * .4));
      dummy.updateMatrix();
      locks.setMatrixAt(placed, dummy.matrix);
      col.setHSL(.07, .32, .02 + hash(i * 23) * .035);
      locks.setColorAt(placed, col);
      placed++;
    }
    locks.count = placed;
    locks.castShadow = true;
    if (locks.instanceColor) locks.instanceColor.needsUpdate = true;
    head.add(locks);
  }

  // Óculos retangulares: armação em tubo contínuo, hastes e lentes.
  const roundedRectPts = (w: number, h: number, r: number): Vec3[] => {
    const pts: Vec3[] = [];
    const corners: [number, number, number][] = [
      [w / 2 - r, h / 2 - r, 0], [-w / 2 + r, h / 2 - r, Math.PI / 2],
      [-w / 2 + r, -h / 2 + r, Math.PI], [w / 2 - r, -h / 2 + r, Math.PI * 1.5]];
    for (const [cx, cy, a0] of corners)
      for (let k = 0; k <= 3; k++) {
        const a = a0 + (k / 3) * Math.PI / 2;
        pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0]);
      }
    return pts;
  };
  for (const sx of [-1, 1]) {
    const frame = G([sx * .0345, .1445, .0895], [-.04, sx * .1, 0]);
    const loop = tube(roundedRectPts(.054, .037, .009), .0027, { seg: 5, samples: 30, closed: true });
    frame.add(M(loop, m.frame));
    const shape = new Shape();
    const w = .05, h = .033, r = .008;
    shape.moveTo(-w / 2 + r, -h / 2);
    shape.lineTo(w / 2 - r, -h / 2); shape.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
    shape.lineTo(w / 2, h / 2 - r); shape.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
    shape.lineTo(-w / 2 + r, h / 2); shape.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
    shape.lineTo(-w / 2, -h / 2 + r); shape.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
    frame.add(M(new ShapeGeometry(shape, 6), m.lens, [0, 0, -.001], [0, 0, 0], [1, 1, 1], false));
    head.add(frame);
    head.add(M(tube([[sx * .061, .152, .086], [sx * .074, .15, .045], [sx * .077, .146, .002], [sx * .075, .138, -.016]],
      [.0026, .0024, .0022, .0018], { seg: 7 }), m.frame));
    head.add(M(ball(.0035, .005, .002, undefined, 10, 8), m.frame, [sx * .0095, .14, .086]));
  }
  head.add(M(tube([[-.009, .152, .09], [0, .155, .092], [.009, .152, .09]], .0024, { seg: 7 }), m.frame));
  return head;
}

/** Mão esculpida: palma, dedos tubulares articulados e polegar. */
function buildHand(m: Mats, side: 1 | -1, grip: boolean): Group {
  const hand = new Group();
  hand.add(M(ball(.033, .044, .017, (p, dir) => {
    p.z *= 1 - .18 * Math.max(0, dir.z); // dorso mais plano
    if (dir.y > .4) p.x *= .8; // estreita no pulso
    if (dir.y < -.5) p.x *= .92;
  }, 10, 8), m.skin, [0, -.01, 0]));
  hand.add(M(ball(.017, .027, .014, undefined, 10, 8), m.skin, [-side * .02, -.024, .007], [0, 0, side * .3]));
  const fingers: [number, number][] = [[-.023, .054], [-.008, .063], [.008, .059], [.022, .045]];
  fingers.forEach(([x, len], i) => {
    const curl = grip ? 1 : .42;
    const pts: Vec3[] = [
      [x, -.058, .004],
      [x * 1.04, -.058 - len * .42, .006 + .012 * curl],
      [x * 1.05, -.058 - len * (.42 + .3 * (1 - curl * .55)), .008 + .026 * curl],
      [x * 1.03, -.058 - len * (.78 - .18 * curl), .002 + .02 * curl - .026 * curl * curl],
    ];
    hand.add(M(tube(pts,  [.0095, .009, .008, .0058], { seg: 7, ellipse: [.92, 1.05] }), m.skin));
    void i;
  });
  hand.add(M(tube([[-side * .03, -.018, .01], [-side * .042, -.042, .021], [-side * .037, -.068, .026], [-side * .025, -.086, .022]],
    [.0105, .0098, .0084, .006], { seg: 10 }), m.skin));
  if (side < 0) { // tatuagem no dorso da mão direita
    const tat = G([0, -.012, -.0175], [0, Math.PI, 0]);
    tat.add(M(tube([[-.016, -.014, 0], [0, 0, .001], [.016, .014, 0]], .0032, { seg: 4, ellipse: [1, .4] }), m.tattoo));
    tat.add(M(tube([[-.016, .014, 0], [0, 0, .001], [.016, -.014, 0]], .0032, { seg: 4, ellipse: [1, .4] }), m.tattoo));
    tat.add(M(tube([[.004, .02, 0], [.014, .03, 0]], .0026, { seg: 4, ellipse: [1, .4] }), m.tattoo));
    hand.add(tat);
  }
  return hand;
}

// ---------------------------------------------------------------------
// Armas esculpidas. Convenção: empunhadura na origem, cano para +Z.
function buildShotgun(m: Mats, barrelLen = .78): Group {
  const g = new Group();
  g.add(M(roundedBox(.052, .078, .2, .018), m.gunMetal, [0, .005, .03]));
  g.add(M(tube([[0, .032, .1], [0, .032, barrelLen * .55], [0, .032, barrelLen]],
    [.0175, .016, .0148] , { seg: 12 }), m.gunMetal));
  g.add(M(roundedBox(.014, .008, barrelLen * .8, .003), m.gunMetal, [0, .05, barrelLen * .52]));
  g.add(M(ball(.006, .006, .006, undefined, 10, 8), m.brass, [0, .058, barrelLen - .03]));
  g.add(M(tube([[0, -.004, .12], [0, -.004, barrelLen * .82]], [.0135, .0125], { seg: 10 }), m.gunMetal));
  // guarda-mão de madeira com sulcos (perfil ondulado em lathe/loft)
  const pumpProf: Prof = [];
  for (let i = 0; i <= 10; i++) pumpProf.push([i * .026, .027 + (i % 2 ? .0024 : -.001), .029 + (i % 2 ? .0024 : -.001), 0]);
  g.add(M(loft(pumpProf, { seg: 14, power: .9 }), m.wood, [0, -.002, .17], [Math.PI / 2, 0, 0]));
  // coronha curva de madeira + soleira
  g.add(M(tube([[0, -.005, -.06], [0, -.032, -.15], [0, -.068, -.24], [0, -.095, -.32]],
    [.026, .03, .036, .04], { seg: 9, ellipse: [.55, 1.02], side: [1, 0, 0] }), m.woodLight));
  g.add(M(ball(.03, .075, .016, undefined, 10, 8), m.bootDark, [0, -.112, -.385], [.32, 0, 0]));
  g.add(M(tube([[0, -.045, .055], [0, -.075, .01], [0, -.07, -.045], [0, -.04, -.07]],
    .005, { seg: 6, ellipse: [.7, 1] }), m.gunMetal));
  g.add(M(tube([[0, -.04, -.005], [0, -.062, -.018]], .004, { seg: 7 }), m.gunMetal));
  return g;
}
// Tamanhos reais (metros, conferidos em render): espingarda ~1,02,
// revólver ~.30, faca ~.36, estaca .40 x Ø.04, frasco ~.21 x Ø.075.
// Antes: estaca de .74 x Ø.08 ("prancha" no print), revólver de .47,
// faca de .65 e frasco de .39 x Ø.18.
function buildRevolver(m: Mats): Group {
  const g = new Group();
  g.add(M(roundedBox(.038, .056, .11, .012), m.pMetal, [0, .008, -.01]));
  g.add(M(tube([[0, .03, 0], [0, .03, .20]], [.015, .013], { seg: 14, ellipse: [.82, 1] }), m.pChrome));
  g.add(M(roundedBox(.010, .008, .18, .003), m.pChrome, [0, .047, .10]));
  g.add(M(roundedBox(.009, .020, .012, .003), m.pMetal, [0, .058, .19]));
  const cyl = M(loft([[-.032, .034, .034], [0, .036, .036], [.032, .034, .034]], { seg: 22 }),
    m.pMetal, [0, .008, -.005], [Math.PI / 2, 0, 0]);
  g.add(cyl);
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2;
    g.add(M(ball(.008, .008, .005, undefined, 10, 8), m.pupil,
      [Math.cos(a) * .020, .008 + Math.sin(a) * .020, .030]));
  }
  g.add(M(tube([[0, -.01, -.04], [0, -.06, -.065], [0, -.11, -.075], [0, -.14, -.06]],
    [.026, .028, .026, .022], { seg: 13, ellipse: [.72, 1.15], side: [1, 0, 0] }), m.pWood));
  g.add(M(tube([[0, .035, -.055], [0, .055, -.08]], [.008, .006], { seg: 6, ellipse: [.6, 1] }), m.pMetal));
  g.add(M(tube([[0, -.02, .02], [0, -.045, -.01], [0, -.04, -.04]], .004, { seg: 6, ellipse: [.7, 1] }), m.pMetal));
  return g;
}
function buildBlade(m: Mats, len: number, gripMat: Material, guardMat: Material): Group {
  const g = new Group();
  // Lâmina vertical (rz do loft vira altura após a rotação): larga no
  // fio, fina de lado — antes era uma folha horizontal.
  const blade = loft([[0, .0045, .021], [len * .55, .004, .019], [len * .85, .003, .012], [len, .001, .0015]],
    { seg: 18, power: .55, capBottom: false });
  g.add(M(blade, m.silver, [0, 0, .045], [Math.PI / 2, 0, 0]));
  g.add(M(tube([[0, 0, .07], [0, 0, len * .62]], .002, { seg: 4, ellipse: [.5, 1.6] }), m.gunMetal));
  g.add(M(tube([[-.055, -.010, .035], [-.03, .003, .045], [0, .006, .048], [.03, .003, .045], [.055, -.010, .035]],
    [.005, .008, .009, .008, .005], { seg: 7, ellipse: [1, .75] }), guardMat));
  const gripProf: Prof = [];
  for (let i = 0; i <= 8; i++) gripProf.push([i * .014, .016 + (i % 2 ? .002 : -.001), .016 + (i % 2 ? .002 : -.001), 0]);
  g.add(M(loft(gripProf, { seg: 16 }), gripMat, [0, 0, .03], [-Math.PI / 2, 0, 0]));
  g.add(M(latheDisc(.020, .022), guardMat, [0, 0, -.095], [Math.PI / 2, 0, 0]));
  return g;
}
function buildStake(m: Mats): Group {
  const g = new Group();
  // .40 m de ponta a ponta, Ø ~4 cm na empunhadura (antes .74 x Ø8).
  g.add(M(tube([[0, 0, -.07], [0, 0, .12], [0, 0, .26], [0, 0, .33]],
    [.020, .018, .012, .002], { seg: 13 }), m.pWood));
  for (const z of [-.045, .005, .055])
    g.add(M(new TorusGeometry(.0205, .0045, 8, 18), m.pPaper, [0, 0, z]));
  return g;
}
function buildBottle(m: Mats): Group {
  const g = new Group();
  const prof: [number, number][] = [[.001, -.125], [.030, -.122], [.037, -.10], [.038, -.05],
    [.034, -.015], [.020, .008], [.015, .03], [.014, .055], [.017, .065], [.017, .075], [.001, .077]];
  g.add(M(new LatheGeometry(prof.map(([x, y]) => new Vector2(x, y)), 26), m.pWater));
  g.add(M(loft([[.055, .013, .013], [.085, .015, .015]] , { seg: 12 }), m.pDust));
  g.add(M(patch(14, 8, (u, v) => {
    const th = (u - .5) * 1.7;
    return [Math.sin(th) * .0385, lerp(-.095, -.03, v), Math.cos(th) * .0385];
  }), std(0xe8dcc0, { rough: .92, map: procTex('cloth'), side: 2 })));
  g.add(M(roundedBox(.008, .034, .004, .002), m.pBlood, [0, -.062, .0395]));
  g.add(M(roundedBox(.022, .008, .004, .002), m.pBlood, [0, -.056, .0395]));
  return g;
}

// ---------------------------------------------------------------------
export type HunterRefs = {
  hips: Group; torso: Group; head: Group;
  lThigh: Group; rThigh: Group; lShin: Group; rShin: Group;
  lShoulder: Group; rShoulder: Group; lElbow: Group; rElbow: Group;
  rHand: Group; backGun: Group;
  weapons: Partial<Record<WeaponId, Group>>;
  flashes: Partial<Record<WeaponId, Mesh>>;
  flashLight: PointLight; slash: Mesh;
};

const JACKET_PROF: Prof = [
  [-.008, .206, .15, 0], [.03, .2, .147, 0], [.12, .198, .145, .002],
  [.22, .212, .153, .002], [.32, .233, .163, 0], [.4, .239, .164, -.002],
  [.46, .224, .153, -.004], [.51, .186, .133, -.006], [.545, .132, .107, -.008],
];
function profAt(prof: Prof, y: number): [number, number, number] {
  let i = 0;
  while (i < prof.length - 2 && prof[i + 1]![0] < y) i++;
  const a = prof[i]!, b = prof[i + 1]!;
  const f = clamp((y - a[0]) / Math.max(1e-5, b[0] - a[0]), 0, 1);
  return [lerp(a[1], b[1], f), lerp(a[2], b[2], f), lerp(a[3] ?? 0, b[3] ?? 0, f)];
}
const surfPoint = (prof: Prof, th: number, y: number, off = 0): Vec3 => {
  const [rx, rz, cz] = profAt(prof, y);
  const p = .78;
  const sp = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), p);
  return [(rx + off) * sp(Math.sin(th)), y, cz + (rz + off) * sp(Math.cos(th))];
};

// Deformação do topo da jaqueta: o loft fecha no pescoço sem virar funil —
// frente baixa (abertura), ombros em linha suave, costas sob a gola levantada.
function jacketDeform(pt: Vec3): Vec3 {
  const [x, y, z] = pt;
  if (y <= .4) return pt;
  const f = sstep(.4, .545, y), f2 = f * f;
  const ang = Math.atan2(x, z);
  const shrinkX = 1 - .36 * f2, shrinkZ = 1 - .3 * f2;
  const drop = f2 * (.016 + .056 * Math.max(0, Math.cos(ang)) + .012 * Math.abs(Math.sin(ang)));
  return [x * shrinkX, y - drop, z * shrinkZ];
}
const jacketPoint = (th: number, y: number, off = 0): Vec3 =>
  jacketDeform(surfPoint(JACKET_PROF, th, y, off));

export function buildHunter(p: Palette): { group: Group; refs: HunterRefs } {
  const m = hunterMats(p);
  const root = new Group();
  root.position.set(5, 0, 20); root.rotation.y = Math.PI;
  const hips = new Group(); root.add(hips);

  // ---- Quadril em jeans, cinto, bolsos ----
  hips.add(M(loft([[.845, .158, .118, 0], [.9, .188, .138, 0], [.96, .196, .145, 0],
    [1.015, .19, .141, 0], [1.055, .176, .132, 0]], { seg: 22, power: .8, uv: [4, 3], capScale: .18 }), m.denim));
  hips.add(M(loft([[1.018, .194, .145, 0], [1.045, .196, .146, 0], [1.072, .19, .142, 0]],
    { seg: 22, power: .8, capTop: false, capBottom: false }), m.belt));
  { // fivela retangular de metal com pino
    const pts: Vec3[] = [];
    const w = .104, h = .066, r = .014;
    const corners: [number, number, number][] = [[w / 2 - r, h / 2 - r, 0], [-w / 2 + r, h / 2 - r, Math.PI / 2],
      [-w / 2 + r, -h / 2 + r, Math.PI], [w / 2 - r, -h / 2 + r, Math.PI * 1.5]];
    for (const [cx, cy, a0] of corners) for (let k = 0; k <= 3; k++) {
      const a = a0 + k / 3 * Math.PI / 2;
      pts.push([cx + Math.cos(a) * r, 1.045 + cy + Math.sin(a) * r, .148]);
    }
    hips.add(M(tube(pts, .0075, { seg: 6, samples: 30, ellipse: [1, .62], closed: true }), m.silver));
    hips.add(M(tube([[0, 1.045, .15], [.038, 1.045, .152]], .004, { seg: 7 }), m.silver));
  }
  for (const th of [-2.5, -1.15, -.55, .55, 1.15, 2.5]) {
    const [x, , z] = surfPoint([[1.045, .196, .146, 0], [1.046, .196, .146, 0]], th, 1.045, .004);
    hips.add(M(roundedBox(.026, .082, .012, .005), m.belt, [x, 1.045, z], [0, th, 0]));
  }
  // braguilha e bolsos dianteiros/traseiros com costura
  hips.add(M(tube([[0, 1.01, .147], [0, .95, .15], [0, .9, .142]], .0028, { seg: 4, ellipse: [1.4, .5] }), m.stitch));
  for (const sx of [-1, 1]) {
    const pocketPts: Vec3[] = [];
    for (let k = 0; k <= 6; k++) {
      const th = sx * lerp(.28, 1.05, k / 6);
      pocketPts.push(surfPoint([[.98, .194, .144, 0], [.981, .194, .144, 0]], th, .985 - Math.sin(k / 6 * Math.PI) * .045, .005));
    }
    hips.add(M(tube(pocketPts, .003, { seg: 4, ellipse: [1.3, .55] }), m.stitch));
    const back = G([sx * .096, .93, -.133], [.06, sx * -.14, 0]);
    back.add(M(ball(.058, .066, .016, (pp, dir) => { if (dir.y < -.5) pp.x *= .8; }, 10, 8), m.denimDark));
    const bp: Vec3[] = [];
    for (let k = 0; k <= 10; k++) {
      const a = k / 10 * Math.PI * 2;
      bp.push([Math.cos(a) * .052, Math.sin(a) * .06 - Math.max(0, -Math.sin(a)) * .008, -.014]);
    }
    back.add(M(tube(bp, .0021, { seg: 4, samples: 20, ellipse: [1, .5], closed: true }), m.stitch));
    hips.add(back);
  }

  // ---- Adaga no quadril direito (-X) ----
  {
    const dagger = G([-.222, 1.005, .105], [-.06, .18, .13]);
    dagger.add(M(latheDisc(.026, .03), m.gunMetal, [0, .105, 0]));
    const gripProf: Prof = [];
    for (let i = 0; i <= 8; i++) gripProf.push([-.045 + i * .016, .021 + (i % 2 ? .0024 : -.001), .021 + (i % 2 ? .0024 : -.001), 0]);
    dagger.add(M(loft(gripProf, { seg: 12 }), std(0x2a2019, { rough: .55, map: procTex('leather') })));
    for (const y of [.0, .045]) dagger.add(M(new TorusGeometry(.0235, .004, 7, 18), m.silver, [0, y, 0], [Math.PI / 2, 0, 0]));
    dagger.add(M(tube([[-.052, -.06, 0], [-.028, -.047, .004], [0, -.044, .005], [.028, -.047, .004], [.052, -.06, 0]],
      [.0055, .0085, .0095, .0085, .0055], { seg: 7, ellipse: [1, .8] }), m.gunMetal));
    dagger.add(M(loft([[-.055, .018, .007, 0], [-.16, .0165, .006, 0], [-.24, .01, .004, 0], [-.29, .0015, .0015, 0]],
      { seg: 14, power: .55, capTop: false }), m.silver));
    dagger.add(M(tube([[0, -.09, .007], [0, -.22, .005]], .0024, { seg: 4, ellipse: [1.7, .45] }), m.gunMetal));
    hips.add(dagger);
  }

  // ---- Pochetes de couro no quadril esquerdo (+X) ----
  for (const [pos, rotY] of [[[.192, .958, .1], .5], [[.248, .952, -.005], 1.08]] as [Vec3, number][]) {
    const bag = G(pos, [0, rotY, 0]);
    bag.add(M(roundedBox(.108, .14, .058, .022), m.pouch));
    bag.add(M(ball(.056, .04, .033, (pp, dir) => { if (dir.y < 0) pp.y *= .45; }, 10, 8), m.pouchDark, [0, .052, .004]));
    bag.add(M(tube([[-.044, .018, .031], [0, .008, .034], [.044, .018, .031]],
      .0022, { seg: 4, ellipse: [1, .5] }), m.stitch));
    bag.add(M(latheDisc(.013, .012), m.silver, [0, .012, .032], [Math.PI / 2, 0, 0]));
    hips.add(bag);
  }

  // ---- Pernas: jeans justo, botas marrons ----
  const legs: Record<string, Group> = {};
  for (const side of [-1, 1] as const) {
    const thigh = G([side * .104, .94, 0]);
    thigh.add(M(loft([[.05, .094, .102, 0], [-.06, .097, .104, .002], [-.18, .088, .094, .002],
      [-.3, .076, .082, 0], [-.4, .068, .073, 0], [-.455, .065, .069, 0], [-.51, .06, .064, 0]],
      { seg: 17, power: .9, uv: [3, 3], capBottom: false, shape: (th, y) =>
        1 + .05 * gauss(Math.atan2(Math.sin(th), Math.cos(th)), .7) * gauss(y + .16, .16) }), m.denim));
    // costuras externa e interna + desbotado/whiskers na frente da coxa
    thigh.add(M(tube([[side * .098, .02, 0], [side * .092, -.18, 0], [side * .07, -.44, 0]],
      .0026, { seg: 4, ellipse: [.55, 1.3] }), m.stitch));
    thigh.add(M(tube([[-side * .088, -.02, .01], [-side * .08, -.2, .008], [-side * .064, -.44, .004]],
      .0024, { seg: 4, ellipse: [.55, 1.3] }), m.stitch));
    for (const wy of [-.07, -.115, -.16])
      thigh.add(M(tube([[-.052, wy, .084], [0, wy - .014, .1], [.052, wy, .084]],
        .0021, { seg: 4, ellipse: [1.3, .5] }), m.stitch));
    const shin = G([0, -.45, 0]);
    // perna contínua pelo joelho: mesmo raio da coxa, panturrilha e tornozelo afunilando
    // mesmo perfil da coxa na sobreposição: perna contínua, sem degrau no joelho
    shin.add(M(loft([[.07, .068, .072, 0], [-.02, .064, .068, -.002], [-.12, .065, .07, -.005],
      [-.22, .057, .061, -.003], [-.31, .05, .053, 0], [-.355, .047, .05, 0]],
      { seg: 17, power: .92, uv: [3, 3], capTop: false }), m.denim));
    shin.add(M(tube([[side * .066, .03, 0], [side * .068, -.12, -.002], [side * .053, -.36, 0]],
      .0024, { seg: 4, ellipse: [.55, 1.3] }), m.stitch));
    shin.add(M(tube([[0, -.01, .07], [0, -.18, .064], [0, -.33, .055]],
      .003, { seg: 4, ellipse: [1.5, .45] }), m.denimDark)); // vinco frontal
    {
      const hem: Vec3[] = [];
      for (let k = 0; k <= 16; k++) {
        const a = k / 16 * Math.PI * 2;
        hem.push([Math.sin(a) * .049, -.34, Math.cos(a) * .052]);
      }
      shin.add(M(tube(hem, .0022, { seg: 4, samples: 32, closed: true }), m.stitch)); // barra do jeans
    }
    // bota: cano, pé esculpido, sola, salto, cadarços
    shin.add(M(loft([[-.295, .056, .059, 0], [-.35, .054, .057, .001], [-.41, .051, .054, .003], [-.445, .05, .053, .004]],
      { seg: 18, power: .92, capTop: false }), m.boot));
    shin.add(M(loft([[-.288, .058, .061, 0], [-.305, .059, .062, 0], [-.32, .057, .06, 0]],
      { seg: 18, power: .92, capTop: false, capBottom: false }), m.bootDark)); // borda do cano
    shin.add(M(ball(.026, .055, .012, undefined, 10, 8), m.bootDark, [0, -.375, .05], [.18, 0, 0])); // língua
    const foot = loft([[-.095, .05, .042, 0], [-.04, .054, .047, 0], [.03, .053, .042, 0],
      [.1, .05, .034, 0], [.155, .044, .026, 0], [.185, .03, .017, 0]],
      { seg: 18, power: .82, subdiv: 2 });
    {
      const attr = foot.getAttribute('position'); const pp = new Vector3();
      for (let i = 0; i < attr.count; i++) {
        pp.fromBufferAttribute(attr, i);
        // gira o loft (eixo Y) para o comprimento do pé (eixo Z) e achata a sola
        const y = -pp.z + .012, z = pp.y + .03;
        attr.setXYZ(i, pp.x, Math.max(y, -.04), z);
      }
      foot.computeVertexNormals();
    }
    shin.add(M(foot, m.boot, [0, -.432, 0]));
    // sola seguindo o contorno do pé (sem prancha) + salto baixo
    shin.add(M(ball(.052, .0145, .14, (pp, dir) => { if (dir.z > .4) pp.x *= 1 - (dir.z - .4) * .55; }, 14, 8),
      m.bootDark, [0, -.481, .042]));
    shin.add(M(roundedBox(.088, .04, .068, .012), m.bootDark, [0, -.472, -.052]));
    {
      const welt: Vec3[] = [];
      for (let k = 0; k <= 16; k++) {
        const a = k / 16 * Math.PI * 2;
        welt.push([Math.sin(a) * .052, -.467, .042 + Math.cos(a) * .138]);
      }
      shin.add(M(tube(welt, .0024, { seg: 4, samples: 36, closed: true }), m.bootDark));
    }
    for (let i = 0; i < 4; i++) {
      const y0 = -.332 - i * .025;
      shin.add(M(tube([[-.023, y0, .061], [.023, y0 - .019, .063]], .0034, { seg: 6 }), m.bootDark));
      shin.add(M(tube([[.023, y0, .061], [-.023, y0 - .019, .063]], .0034, { seg: 6 }), m.bootDark));
      for (const sx of [-1, 1])
        shin.add(M(ball(.004, .004, .003, undefined, 8, 6), m.gunMetal, [sx * .027, y0 - .009, .058]));
    }
    shin.add(M(tube([[0, -.305, -.058], [0, -.275, -.07], [0, -.305, -.062]], .004, { seg: 7 }), m.bootDark));
    thigh.add(shin);
    hips.add(thigh);
    legs[side < 0 ? 'lThigh' : 'rThigh'] = thigh;
    legs[side < 0 ? 'lShin' : 'rShin'] = shin;
  }

  // ---- Tronco: jaqueta de couro aberta sobre camiseta ----
  const torso = G([0, 1.04, 0]);
  hips.add(torso);
  {
    const jacketGeo = loft(JACKET_PROF, { seg: 26, power: .78, subdiv: 2, uv: [5, 4],
      shape: (th, y) => {
        const a = Math.atan2(Math.sin(th), Math.cos(th));
        let mul = 1;
        mul += .032 * (gauss(a - .52, .42) + gauss(a + .52, .42)) * gauss(y - .34, .13); // peitorais
        mul += .02 * gauss(Math.abs(a) - Math.PI, .7) * gauss(y - .38, .14); // omoplatas
        mul -= .018 * gauss(a, .3) * gauss(y - .16, .12); // abdômen
        return mul;
      } });
    const attr = jacketGeo.getAttribute('position');
    for (let i = 0; i < attr.count; i++) {
      const q = jacketDeform([attr.getX(i), attr.getY(i), attr.getZ(i)]);
      attr.setXYZ(i, q[0], q[1], q[2]);
    }
    jacketGeo.computeVertexNormals();
    torso.add(M(jacketGeo, m.jacket));
  }
  torso.add(M(loft([[-.018, .21, .154, 0], [.008, .212, .155, 0], [.03, .208, .152, 0]],
    { seg: 24, power: .78, capTop: false, capBottom: false }), m.jacketDark)); // barra
  // camiseta preta visível na abertura, com gola careca
  const teeHalf = (y: number) => lerp(.19, .63, sstep(.02, .5, y));
  // pele do pescoço/colo visível na abertura, acima da gola da camiseta
  torso.add(M(patch(12, 8, (u, v) => {
    const th = (u - .5) * 1.24;
    return [Math.sin(th) * lerp(.112, .06, v), lerp(.425, .562, v) - .018 * Math.abs(Math.sin(th)) * v,
      Math.cos(th) * lerp(.148, .056, v) + .004];
  }), m.skin));
  torso.add(M(patch(14, 9, (u, v) => {
    const yTop = .5;
    const y = lerp(.015, yTop, v);
    const th = (u - .5) * 2 * teeHalf(y);
    const dip = .068 * gauss(th, .42) * sstep(.78, 1, v);
    return jacketPoint(th, y - dip, .0095);
  }), m.tee));
  torso.add(M(tube([[-.075, .492, .112], [-.042, .45, .142], [0, .436, .152], [.042, .45, .142], [.075, .492, .112]],
    .0085, { seg: 7, ellipse: [1, .62] }), m.tee)); // gola careca da camiseta
  // zíperes abertos + costuras das bordas + lapelas dobradas
  for (const sx of [-1, 1]) {
    const zipPts: Vec3[] = [], stitchPts: Vec3[] = [];
    for (let k = 0; k <= 10; k++) {
      const y = lerp(.02, .5, k / 10);
      zipPts.push(jacketPoint(sx * teeHalf(y), y, .0125));
      stitchPts.push(jacketPoint(sx * (teeHalf(y) + .1), y, .0105));
    }
    torso.add(M(tube(zipPts, .0042, { seg: 5, ellipse: [1.25, .6] }), m.gunMetal));
    torso.add(M(tube(stitchPts, .0024, { seg: 4, ellipse: [1.3, .5] }), m.stitch));
    // lapela dobrada para fora, aberta na frente
    torso.add(M(patch(7, 9, (u, v) => {
      const y = lerp(.24, .505, v);
      const th = sx * (teeHalf(y) + .035 + u * (.09 + .24 * sstep(.15, .8, v)));
      const p = jacketPoint(th, y, .011 + .03 * u * u * sstep(.08, .85, v));
      return [p[0] + sx * .012 * u * v, p[1] - .028 * u * (1 - v), p[2] + .008 * u * v];
    }), m.jacketShell));
    // bolso inferior com tampa e bolso de zíper no peito (esquerdo)
    const flap = G(jacketPoint(sx * 1.05, .1, .002), [0, sx * 1.05, 0]);
    flap.add(M(ball(.05, .016, .007, undefined, 10, 8), m.jacket));
    torso.add(flap);
    if (sx > 0) {
      const zp: Vec3[] = [];
      for (let k = 0; k <= 6; k++) zp.push(jacketPoint(lerp(.78, 1.3, k / 6), lerp(.34, .405, k / 6), .006));
      torso.add(M(tube(zp, .0036, { seg: 5, ellipse: [1.3, .55] }), m.gunMetal));
    }
  }
  // costuras das costas: pala, centro e barra
  {
    const yoke: Vec3[] = [];
    for (let k = 0; k <= 12; k++) yoke.push(jacketPoint(lerp(Math.PI - 1.25, Math.PI + 1.25, k / 12), .405, .004));
    torso.add(M(tube(yoke, .0026, { seg: 4, ellipse: [1.3, .5] }), m.stitch));
    torso.add(M(tube([jacketPoint(Math.PI, .4, .004), jacketPoint(Math.PI, .2, .004),
      jacketPoint(Math.PI, .02, .004)], .0026, { seg: 4, ellipse: [1.3, .5] }), m.stitch));
  }
  // gola levantada atrás e nas laterais (frente aberta: pescoço à vista)
  {
    const collarPt = (th: number, v: number): Vec3 => {
      const backness = gauss(Math.abs(Math.atan2(Math.sin(th), Math.cos(th))) - Math.PI, 1.05);
      const h = .038 + .068 * backness;
      const flare = .004 + .02 * v * v;
      return [(0.096 + flare) * Math.sin(th), .478 + h * v, -.006 + (0.086 + flare) * Math.cos(th)];
    };
    torso.add(M(patch(22, 5, (u, v) => collarPt(lerp(1.02, Math.PI * 2 - 1.02, u), v)), m.jacketShell));
    const edge: Vec3[] = [];
    for (let k = 0; k <= 22; k++) edge.push(collarPt(lerp(1.02, Math.PI * 2 - 1.02, k / 22), 1));
    torso.add(M(tube(edge, .0024, { seg: 4, samples: 60, ellipse: [1.3, .5] }), m.stitch));
    for (const sx of [-1, 1]) { // pontas da gola descendo para as lapelas
      const tip: Vec3[] = [];
      for (let k = 0; k <= 4; k++) tip.push(collarPt(sx * lerp(1.02, .68, k / 4), 1 - k / 4 * .85));
      torso.add(M(tube(tip, [.009, .007, .004], { seg: 6, ellipse: [1.4, .55] }), m.jacket));
    }
  }
  // colar com pingente
  torso.add(M(tube([[-.052, .548, .072], [-.048, .49, .122], [0, .452, .152], [.048, .49, .122], [.052, .548, .072]],
    .0028, { seg: 7 }), m.gunMetal));
  torso.add(M(ball(.013, .02, .008, (pp, dir) => { if (dir.y < 0) pp.x *= 1 + dir.y * .55; }, 10, 8),
    std(C.silver, { rough: .2, metal: .95, emissive: C.silver, ei: .18 }), [0, .426, .158], [.15, 0, 0]));

  // bandoleira diagonal contínua: quadril direito -> peito -> ombro
  // esquerdo -> costas -> quadril direito
  {
    const path: [number, number][] = [ // [theta, y] sobre a jaqueta
      [-.95, .0], [-.55, .13], [-.12, .26], [.3, .38], [.72, .47], [1.25, .515],
      [1.85, .5], [2.45, .42], [2.95, .3], [3.45, .17], [3.95, .05], [4.35, -.01],
    ];
    const pts = path.map(([th, y]) => jacketPoint(th, Math.max(-.01, y), .012));
    const nrms = path.map(([th]) => [Math.sin(th), .12, Math.cos(th)] as Vec3);
    torso.add(M(ribbon(pts, nrms, .048, .008), m.strap));
    const buckleAt = jacketPoint(.16, .335, .02);
    torso.add(M(roundedBox(.048, .034, .012, .005), m.brass, buckleAt, [0, .16, -.85]));
    torso.add(M(roundedBox(.037, .025, .014, .004), m.strap,
      [buckleAt[0], buckleAt[1], buckleAt[2] + .002], [0, .16, -.85]));
  }

  // espingarda nas costas sobre a bandoleira (some quando equipada)
  const backGun = G([-.005, .25, -.195], [0, 0, -.55]);
  const backGunInner = G([0, 0, 0], [Math.PI / 2, 0, 0]);
  backGunInner.scale.setScalar(.82);
  backGunInner.add(buildShotgun(m, .66));
  backGun.add(backGunInner);
  torso.add(backGun);

  // ---- Cabeça ----
  const head = buildHead(m);
  head.position.set(0, .545, .004);
  head.scale.setScalar(1.05);
  torso.add(head);

  // ---- Braços: manga da jaqueta, punho, mãos e armas ----
  const arms: Record<string, Group> = {};
  const weapons: Partial<Record<WeaponId, Group>> = {};
  const flashes: Partial<Record<WeaponId, Mesh>> = {};
  let rHand!: Group;
  for (const side of [-1, 1] as const) {
    torso.add(M(ball(.07, .082, .078, (pp, dir) => {
      if (dir.y < -.3) pp.x *= 1 + (dir.y + .3) * .35; // deltoide afunila para o braço
    }, 10, 8), m.jacket, [side * .208, .436, 0], [0, 0, side * .12]));
    const shoulder = G([side * .222, .446, 0]);
    shoulder.add(M(loft([[.045, .068, .072, 0], [-.05, .07, .074, .002], [-.16, .061, .065, .002],
      [-.25, .054, .057, 0], [-.305, .05, .052, 0]],
      { seg: 17, power: .92, uv: [3, 3], shape: (th, y) =>
        1 + .06 * gauss(Math.atan2(Math.sin(th), Math.cos(th)), .8) * gauss(y + .13, .11) }), m.jacket));
    shoulder.add(M(tube([[side * .074, -.02, 0], [side * .068, -.16, 0], [side * .057, -.29, 0]],
      .0026, { seg: 4, ellipse: [.55, 1.3] }), m.stitch));
    const elbow = G([0, -.3, 0]);
    elbow.add(M(loft([[.03, .052, .055, 0], [-.07, .053, .055, -.002], [-.16, .046, .048, 0],
      [-.23, .041, .043, 0], [-.265, .038, .04, 0]], { seg: 15, power: .92, uv: [3, 3] }), m.jacket));
    elbow.add(M(loft([[-.225, .047, .049, 0], [-.255, .049, .051, 0], [-.278, .046, .048, 0]],
      { seg: 15, power: .92, capTop: false, capBottom: false }), m.jacketDark)); // punho
    elbow.add(M(tube([[side * .048, -.23, 0], [side * .048, -.27, 0]], .0032, { seg: 4, ellipse: [.6, 1.2] }), m.gunMetal));
    const hand = buildHand(m, side, side > 0);
    hand.position.set(0, -.295, .006);
    elbow.add(hand);
    if (side > 0) {
      rHand = hand;
      const mkFlash = (pos: Vec3, r: number) => {
        const f = M(ball(r, r * .8, r * 1.5, (pp, dir) => {
          const spike = 1 + .55 * Math.pow(Math.abs(Math.sin(Math.atan2(dir.y, dir.x) * 3)), 2);
          pp.x *= spike; pp.y *= spike;
        }, 10, 8), new MeshBasicMaterial({ color: p.amber, transparent: true, opacity: .92 }),
        pos, [0, 0, 0], [1, 1, 1], false);
        f.visible = false;
        return f;
      };
      const sal = G([0, -.035, .01]); sal.add(buildShotgun(m, .66));
      flashes.sal = mkFlash([0, .0, .72], .11); sal.add(flashes.sal);
      const ferro = G([0, -.03, .01]); ferro.add(buildRevolver(m));
      flashes.ferro = mkFlash([0, .01, .26], .07); ferro.add(flashes.ferro);
      const prata = G([0, -.03, .01]); prata.add(buildBlade(m, .19, m.pHair, m.pAmber));
      const estaca = G([0, -.03, .01]); estaca.add(buildStake(m));
      const agua = G([0, -.02, .03]); agua.add(buildBottle(m));
      weapons.sal = sal; weapons.ferro = ferro; weapons.prata = prata;
      weapons.estaca = estaca; weapons.agua = agua;
      // Reforma v12: armas legíveis em terceira pessoa no celular —
      // escala maior e materiais claros (Paulo: "as armas nem aparecem").
      for (const w of [sal, ferro, prata, estaca, agua]) w.scale.setScalar(1.38);
      hand.add(sal, ferro, prata, estaca, agua);
    }
    shoulder.add(elbow);
    torso.add(shoulder);
    arms[side < 0 ? 'lShoulder' : 'rShoulder'] = shoulder;
    arms[side < 0 ? 'lElbow' : 'rElbow'] = elbow;
  }

  const slash = M(new TorusGeometry(.62, .02, 6, 30, Math.PI * 1.25),
    new MeshBasicMaterial({ color: p.chrome, transparent: true, opacity: .55 }),
    [.3, 1.3, .8], [0, .3, 0], [1, 1, 1], false);
  slash.visible = false;
  root.add(slash);
  const flashLight = new PointLight(p.amber, 0, 6);
  flashLight.position.set(.4, 1.45, 1.1);
  root.add(flashLight);

  return {
    group: root,
    refs: {
      hips, torso, head,
      lThigh: legs['lThigh']!, rThigh: legs['rThigh']!, lShin: legs['lShin']!, rShin: legs['rShin']!,
      lShoulder: arms['lShoulder']!, rShoulder: arms['rShoulder']!,
      lElbow: arms['lElbow']!, rElbow: arms['rElbow']!,
      rHand, backGun, weapons, flashes, flashLight, slash,
    },
  };
}


// ---------------------------------------------------------------------
// Animação viva do caçador (GLB e procedural compartilham): velocidade
// medida do deslocamento real (andar 1,7 / correr 4,3 m/s) casa a
// cadência da passada sem deslizar; pose mistura porte baixo -> mira;
// braço livre balança contralateral, armas de duas mãos bobam com o
// passo; idle respira (applyPose time / torso procedural).
type HunterAnim = {
  last: number; phase: number; yaw: number; air: number;
  prevX: number; prevZ: number; speed: number; amp: number; pose: Pose;
};
const newHunterAnim = (): HunterAnim => ({
  last: 0, phase: 0, yaw: Math.PI, air: 0, prevX: 0, prevZ: 0,
  speed: 0, amp: 0, pose: { ...CARRY.sal, hand: [...CARRY.sal.hand] as Vec3 },
});
function stepHunterAnim(a: HunterAnim, s: Sim, dt: number, now: number) {
  const walking = s.player.moving && s.mode === 'playing' && !s.driving;
  const dist = Math.hypot(s.player.x - a.prevX, s.player.z - a.prevZ);
  a.prevX = s.player.x; a.prevZ = s.player.z;
  const measured = walking && dist < 2 ? dist / Math.max(dt, .001) : 0;
  a.speed = damp(a.speed, Math.min(measured, 6), 7, dt);
  a.amp = damp(a.amp, walking ? gaitAmp(a.speed) : 0, 7, dt);
  if (walking) a.phase += dt * gaitPhaseRate(a.speed, 1.86, Math.max(a.amp, .3));
  a.air = damp(a.air, s.player.y > .03 ? 1 : 0, 10, dt);
  const aiming = s.action > 0 || s.shot > 0 || controls.aimHeld || controls.aimLocked;
  const ready = aiming ? 1 : walking ? (s.player.running ? .18 : .3) : .62;
  const target = lerpPose(CARRY[s.weapon], POSES[s.weapon], ready);
  const pose = a.pose;
  pose.rSh = damp(pose.rSh, target.rSh, 11, dt);
  pose.rShZ = damp(pose.rShZ, target.rShZ, 11, dt);
  pose.rEl = damp(pose.rEl, target.rEl, 11, dt);
  pose.lSh = damp(pose.lSh, target.lSh, 11, dt);
  pose.lShZ = damp(pose.lShZ, target.lShZ, 11, dt);
  pose.lEl = damp(pose.lEl, target.lEl, 11, dt);
  pose.twist = damp(pose.twist, target.twist, 10, dt);
  pose.hand = [damp(pose.hand[0], target.hand[0], 13, dt), 0,
    damp(pose.hand[2], target.hand[2], 13, dt)];

  const progress = s.action > 0 && s.actionDuration > 0 ? 1 - s.action / s.actionDuration : 0;
  const strike = Math.sin(progress * Math.PI);
  const recoil = s.shot > 0 ? Math.min(1, s.shot / .22) : 0;
  const swing = Math.sin(a.phase) * a.amp;
  let rSh = pose.rSh + recoil * .18 + swing * .05 * (1 - ready);
  let rEl = pose.rEl + recoil * .24;
  let rShZ = pose.rShZ + recoil * .04;
  let lSh = pose.lSh - swing * .05 * (1 - ready);
  let lEl = pose.lEl;
  // Braço esquerdo livre (faca/estaca/água) balança de verdade ao andar.
  if (s.weapon === 'prata' || s.weapon === 'estaca' || s.weapon === 'agua') {
    lSh += swing * .62 * (1 - ready * .55);
    lEl -= Math.max(0, -swing) * .18;
  }
  // Golpes contidos: amplitude grande torce/estica o braço fundido do
  // GLB (ver POSES). O gesto lê pelo tronco/slash, não pelo braço.
  if (s.weapon === 'prata' && s.action > 0) { rSh -= strike * .4; rEl += strike * .28; rShZ -= strike * .3; }
  if (s.weapon === 'estaca' && s.action > 0) { rSh = -1.0 + progress * .7; rEl = -.6 + progress * .35; }
  if (s.weapon === 'agua' && s.action > 0) { rSh = -.92 + progress * .65; rEl = -.68 + progress * .4; }
  const reloadTotal = WEAPONS[s.weapon].reload;
  const reloading = s.reload > 0 && reloadTotal > 0;
  if (reloading) {
    const pump = Math.sin((1 - s.reload / reloadTotal) * Math.PI * 3);
    lSh = -.68; lEl = -.45 + pump * .26; rEl = -.42; rSh = -.5;
  }
  const breathe = Math.sin(now * 1.55);
  return {
    walking, aiming, ready, phase: a.phase, amp: a.amp, air: a.air,
    swing, pose, rSh, rShZ, rEl, lSh, lEl, progress, recoil, reloading,
    breathe, lean: (reloading ? .14 : 0) - recoil * .05
      + a.amp * .13 + a.air * .1,
    headYaw: aiming ? -pose.twist * .85 : walking ? swing * .05 : 0,
  };
}
const firstPerson = (s: Sim) =>
  controls.cameraMode === 'first' && !s.driving && s.mode !== 'menu';

const PlayerProcedural = forwardRef<PlayerHandle, { palette: Palette }>(function PlayerProcedural({ palette: p }, ref) {
  const built = useMemo(() => buildHunter(p), [p]);
  const anim = useRef(newHunterAnim());

  useEffect(() => () => {
    built.group.traverse(o => {
      const mesh = o as Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material as Material | Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach(x => x.dispose());
      else if (mat) mat.dispose();
    });
  }, [built]);

  useImperativeHandle(ref, () => ({ draw(s) {
    const { group: b, refs: r } = built;
    const now = performance.now() / 1000;
    const dt = Math.min(.05, Math.max(.001, now - (anim.current.last || now)));
    anim.current.last = now;
    b.visible = !s.driving && !firstPerson(s);
    b.position.set(s.player.x, groundY(s), s.player.z);
    const st = stepHunterAnim(anim.current, s, dt, now);
    anim.current.yaw = dampAngle(anim.current.yaw,
      st.aiming ? controls.yaw : s.player.yaw, 11, dt);
    b.rotation.y = anim.current.yaw;
    for (const w of Object.keys(r.weapons) as WeaponId[]) {
      const model = r.weapons[w]; if (model) model.visible = s.weapon === w;
    }
    r.backGun.visible = s.weapon !== 'sal';
    const { phase, amp, air, swing, pose } = st;
    const thighSwing = swing * .52; // mesma curva do GLB (skin.ts)
    r.lThigh.rotation.x = thighSwing * (1 - air) - .55 * air;
    r.rThigh.rotation.x = -thighSwing * (1 - air) + .3 * air;
    r.lThigh.rotation.z = .035; r.rThigh.rotation.z = -.035;
    r.lShin.rotation.x = (Math.pow(Math.max(0, Math.sin(phase - .3)), 1.6) * .62 * amp + .03) * (1 - air) + .95 * air;
    r.rShin.rotation.x = (Math.pow(Math.max(0, Math.sin(phase + Math.PI - .3)), 1.6) * .62 * amp + .03) * (1 - air) + .45 * air;
    r.rShoulder.rotation.x = st.rSh; r.rShoulder.rotation.z = st.rShZ;
    r.rElbow.rotation.x = st.rEl;
    r.lShoulder.rotation.x = st.lSh + st.breathe * .012 * (1 - amp);
    r.lShoulder.rotation.z = pose.lShZ;
    r.lElbow.rotation.x = st.lEl;
    r.rHand.rotation.set(pose.hand[0] + (st.reloading ? .45 : 0), 0, pose.hand[2]);
    r.hips.position.y = Math.abs(Math.cos(phase)) * .045 * amp
      + st.breathe * .006 * (1 - amp);
    r.hips.position.x = swing * .02 + Math.sin(now * .45) * .012 * (1 - amp);
    r.hips.rotation.z = swing * .055 + Math.sin(now * .45) * .03 * (1 - amp);
    r.hips.rotation.y = swing * .09;
    r.hips.rotation.x = amp * .06 + air * .08;
    r.torso.rotation.y = pose.twist - swing * .11;
    r.torso.rotation.x = st.lean + st.breathe * .012 * (1 - amp);
    r.torso.position.y = 1.04 + st.breathe * .007 * (1 - amp * .6);
    r.head.rotation.x = st.reloading ? .32 : st.aiming ? -.04
      : Math.sin(now * .61) * .03 * (1 - amp) + Math.sin(phase * 2) * .02 * amp;
    r.head.rotation.y = st.headYaw + (st.walking ? 0 : Math.sin(now * .37) * .1);
    r.head.rotation.z = Math.sin(now * .53) * .025 * (1 - amp) + swing * .03;
    const progress = st.progress;
    const gunFlash = s.shot > .12 && (s.weapon === 'sal' || s.weapon === 'ferro');
    for (const w of ['sal', 'ferro'] as WeaponId[]) {
      const flash = r.flashes[w];
      if (flash) { flash.visible = gunFlash && s.weapon === w; flash.rotation.z = now * 31; }
    }
    r.flashLight.intensity = gunFlash ? 26 : 0;
    r.slash.visible = s.action > 0 && (s.weapon === 'prata' || s.weapon === 'estaca');
    r.slash.rotation.z = progress * Math.PI * 1.35;
  } }), [built]);

  return <primitive object={built.group} />;
});

/**
 * Caçador com modelo GLB real (glb/models.ts): corpo do GLB gerado a
 * partir da referência do Paulo, armas/flash/slash procedurais de
 * buildHunter pendurados no socket da mão direita. A espingarda nas
 * costas já vem modelada no GLB, então o backGun procedural não entra.
 * Sem modelo registrado (ou se o GLB falhar), o procedural assume.
 */
const PlayerGlb = forwardRef<PlayerHandle, { palette: Palette }>(function PlayerGlb({ palette: p }, ref) {
  const built = useMemo(() => buildHunter(p), [p]);
  const glb = useRef<GlbActorHandle>(null);
  const fallback = useRef<PlayerHandle>(null);
  const root = useRef<Group>(null);
  const anim = useRef(newHunterAnim());

  // Extrai armas, slash e luz do flash do hunter procedural; o corpo
  // procedural é descartado (quem aparece é o GLB).
  const gear = useMemo(() => {
    const hand = new Group();
    for (const w of Object.values(built.refs.weapons)) {
      if (w) hand.add(w); // reparenta para fora do corpo procedural
    }
    const extras = new Group();
    extras.add(built.refs.slash, built.refs.flashLight);
    return { hand, extras };
  }, [built]);

  useEffect(() => () => {
    built.group.traverse(o => {
      const mesh = o as Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material as Material | Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach(x => x.dispose());
      else if (mat) mat.dispose();
    });
  }, [built]);

  useImperativeHandle(ref, () => ({ draw(s) {
    fallback.current?.draw(s); // procedural cobre carregamento/erro do GLB
    const r = built.refs;
    const now = performance.now() / 1000;
    const dt = Math.min(.05, Math.max(.001, now - (anim.current.last || now)));
    anim.current.last = now;
    if (root.current) {
      root.current.visible = !s.driving && !firstPerson(s);
      root.current.position.set(s.player.x, groundY(s), s.player.z);
    }
    const st = stepHunterAnim(anim.current, s, dt, now);
    anim.current.yaw = dampAngle(anim.current.yaw,
      st.aiming ? controls.yaw : s.player.yaw, 11, dt);
    if (root.current) root.current.rotation.y = anim.current.yaw;
    for (const w of Object.keys(r.weapons) as WeaponId[]) {
      const model = r.weapons[w]; if (model) model.visible = s.weapon === w;
    }
    gear.hand.rotation.set(st.pose.hand[0] + (st.reloading ? .45 : 0), 0, st.pose.hand[2]);
    glb.current?.pose({
      phase: st.phase, amp: st.amp, soft: .92, legSoft: 1, armSwing: 1.15,
      time: now,
      lean: st.lean,
      airborne: st.air,
      twist: st.pose.twist,
      bob: st.breathe * .004 * (1 - st.amp),
      headYaw: st.headYaw,
      armR: [st.rSh, st.rShZ, st.rEl],
      armL: [st.lSh, st.pose.lShZ, st.lEl],
    });
    const progress = st.progress;
    const gunFlash = s.shot > .12 && (s.weapon === 'sal' || s.weapon === 'ferro');
    for (const w of ['sal', 'ferro'] as WeaponId[]) {
      const flash = r.flashes[w];
      if (flash) { flash.visible = gunFlash && s.weapon === w; flash.rotation.z = now * 31; }
    }
    r.flashLight.intensity = gunFlash ? 26 : 0;
    r.slash.visible = s.action > 0 && (s.weapon === 'prata' || s.weapon === 'estaca');
    r.slash.rotation.z = progress * Math.PI * 1.35;
  } }), [built, gear]);

  return <GlbBoundary label="cacador" fallback={<PlayerProcedural ref={fallback} palette={p} />}>
    <group ref={root}>
      <GlbActor ref={glb} actor="cacador">
        {{ maoDireita: <primitive object={gear.hand} /> }}
      </GlbActor>
      <primitive object={gear.extras} />
    </group>
  </GlbBoundary>;
});


/**
 * Viewmodel de primeira pessoa: braços/mãos do caçador segurando a arma
 * equipada (espingarda/revólver duas mãos, faca em guarda, estaca
 * erguida, frasco de água benta), com balanço ao andar e recuo ao
 * atirar. Espaço local: +Z p/ frente da mira, mão da arma em -X
 * (direita da tela sob rotation.y=yaw). O corpo GLB some neste modo
 * (firstPerson nos draws) e dirigindo volta a terceira pessoa.
 */
const VM_WEAPON: Record<WeaponId, { pos: Vec3; rot: Vec3; leftHand: Vec3 }> = {
  sal:    { pos: [-.15, -.24, .46], rot: [.05, .05, 0],    leftHand: [-.08, -.29, .80] },
  ferro:  { pos: [-.19, -.25, .52], rot: [.03, .03, 0],    leftHand: [-.14, -.30, .62] },
  prata:  { pos: [-.23, -.27, .48], rot: [-.28, .06, -.15], leftHand: [.26, -.36, .38] },
  estaca: { pos: [-.25, -.20, .48], rot: [-.75, .05, -.10], leftHand: [.26, -.36, .38] },
  agua:   { pos: [-.21, -.18, .52], rot: [.12, .03, .08],  leftHand: [.26, -.36, .38] },
};
export function Viewmodel({ palette: p }: { palette: Palette }) {
  const built = useMemo(() => {
    const m = hunterMats(p);
    const hunter = buildHunter(p);
    const root = new Group();
    root.visible = false;
    const weaponGroup = new Group();
    const weapons: Partial<Record<WeaponId, Group>> = {};
    const flashes: Partial<Record<WeaponId, Mesh>> = {};
    for (const w of Object.keys(hunter.refs.weapons) as WeaponId[]) {
      const model = hunter.refs.weapons[w];
      if (!model) continue;
      model.position.set(0, 0, 0); model.rotation.set(0, 0, 0);
      weapons[w] = model; weaponGroup.add(model);
      const flash = hunter.refs.flashes[w];
      if (flash) flashes[w] = flash;
    }
    root.add(weaponGroup);
    // Braços: manga de couro em tubo até a mão; mão direita na
    // empunhadura, esquerda muda por arma (bomba/apoio/guarda).
    const arm = (from: Vec3, to: Vec3, side: 1 | -1) => {
      const g = new Group();
      const mid: Vec3 = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2 - .07,
        (from[2] + to[2]) / 2];
      g.add(M(tube([from, mid, to], [.066, .058, .047], { seg: 10 }), m.jacket));
      const cuffAt: Vec3 = [to[0] + (from[0] - to[0]) * .16,
        to[1] + (from[1] - to[1]) * .16, to[2] + (from[2] - to[2]) * .16];
      g.add(M(tube([cuffAt, to], [.052, .049], { seg: 10 }), m.jacketDark));
      const hand = buildHand(m, side, true);
      hand.position.set(to[0], to[1] + .015, to[2]);
      hand.rotation.set(-.7, side * .25, side * .5);
      hand.scale.setScalar(1.08);
      g.add(hand);
      g.traverse(o => { o.frustumCulled = false; });
      return g;
    };
    const rightArm = arm([-.46, -.60, .0], [-.17, -.27, .44], 1);
    root.add(rightArm);
    const leftArms = {} as Record<WeaponId, Group>;
    (Object.keys(VM_WEAPON) as WeaponId[]).forEach(w => {
      const g = arm([.46, -.60, .0], VM_WEAPON[w].leftHand, -1);
      leftArms[w] = g; root.add(g);
    });
    root.traverse(o => { o.frustumCulled = false; });
    return { root, weaponGroup, weapons, flashes, leftArms };
  }, [p]);
  const anim = useRef({ phase: 0, speed: 0, amp: 0, prevX: 0, prevZ: 0 });
  useEffect(() => () => {
    built.root.traverse(o => {
      const mesh = o as Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material as Material | Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach(x => x.dispose());
      else if (mat) mat.dispose();
    });
  }, [built]);
  useFrame((_, rawDelta) => {
    const s = useGame.getState().sim;
    const dt = Math.min(rawDelta, .05);
    const on = firstPerson(s) && s.mode === 'playing';
    built.root.visible = on;
    if (!on) return;
    const a = anim.current;
    const dist = Math.hypot(s.player.x - a.prevX, s.player.z - a.prevZ);
    a.prevX = s.player.x; a.prevZ = s.player.z;
    const walking = s.player.moving;
    a.speed = damp(a.speed, walking && dist < 2 ? Math.min(dist / Math.max(dt, .001), 6) : 0, 7, dt);
    a.amp = damp(a.amp, walking ? gaitAmp(a.speed) : 0, 7, dt);
    if (walking) a.phase += dt * gaitPhaseRate(a.speed, 1.86, Math.max(a.amp, .3));
    const now = performance.now() / 1000;
    const recoil = s.shot > 0 ? Math.min(1, s.shot / .22) : 0;
    const progress = s.action > 0 && s.actionDuration > 0 ? 1 - s.action / s.actionDuration : 0;
    const strike = Math.sin(progress * Math.PI);
    const bobY = Math.sin(a.phase * 2) * .014 * a.amp + Math.sin(now * 1.55) * .004 * (1 - a.amp);
    const bobX = Math.sin(a.phase) * .011 * a.amp;
    const aimPitch = (controls.pitch - .12) * .92 + .03;
    built.root.position.set(
      s.player.x + Math.sin(controls.yaw) * .06,
      groundY(s) + 1.62 + bobY,
      s.player.z + Math.cos(controls.yaw) * .06);
    built.root.rotation.order = 'YXZ';
    built.root.rotation.set(
      aimPitch + Math.sin(a.phase * 2) * .012 * a.amp - recoil * .13
        + (s.weapon === 'prata' || s.weapon === 'estaca' ? strike * .35 : 0),
      controls.yaw,
      Math.sin(a.phase) * .014 * a.amp
        + (s.weapon === 'prata' ? -strike * .55 : s.weapon === 'estaca' ? -strike * .3 : 0));
    const vm = VM_WEAPON[s.weapon];
    const reloading = s.reload > 0;
    built.weaponGroup.position.set(
      vm.pos[0] + bobX, vm.pos[1] - (reloading ? .07 : 0) + recoil * .025,
      vm.pos[2] - recoil * .085);
    built.weaponGroup.rotation.set(
      vm.rot[0] + (reloading ? .38 : 0) - recoil * .1, vm.rot[1], vm.rot[2]);
    for (const w of Object.keys(built.weapons) as WeaponId[]) {
      const model = built.weapons[w]; if (model) model.visible = s.weapon === w;
      const armG = built.leftArms[w]; if (armG) armG.visible = s.weapon === w;
      const flash = built.flashes[w];
      if (flash) { flash.visible = s.shot > .12 && s.weapon === w; flash.rotation.z = now * 31; }
    }
  });
  return <primitive object={built.root} />;
}

export const Player = forwardRef<PlayerHandle, { palette: Palette }>(function Player(props, ref) {
  if (!hasGlbModel('cacador')) return <PlayerProcedural ref={ref} {...props} />;
  return <PlayerGlb ref={ref} {...props} />;
});
