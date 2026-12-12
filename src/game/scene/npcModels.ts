// Moradores NPC — modelos procedurais esculpidos (sem React), um por
// referência do dono, adaptados ao estilo do jogo: proporções normais
// (cabeça ~1/7 da altura, nada de boneco redondo), lofts de seções
// superelípticas, tubos de raio variável e esferas deformadas — o mesmo
// kit de escultura do policial (duplicado aqui p/ o arquivo ser autônomo,
// como manda a convenção dos personagens). Texturas procedurais em canvas
// (tecido, jeans, couro, fios). Sem logos/textos de marca: a camiseta do
// Bento é preta lisa, como pedido.
//
// Convenção: frente = +Z, esquerdo anatômico = +X. Altura da unidade
// ~1,82 m; o root escala para a altura de cada morador (sim/npcs.ts).
// Pivôs animados por scene/Npcs.tsx (andar/parado/sentado/conversar).
// Peças estáticas de cada pivô são fundidas por material (mergeGroup)
// para segurar os draw calls no celular: ~15 meshes por morador.
import {
  BoxGeometry, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color,
  Float32BufferAttribute, Group, LatheGeometry, Matrix4, Mesh,
  MeshStandardMaterial, Object3D, RepeatWrapping, SRGBColorSpace,
  SphereGeometry, TorusGeometry, Vector2, Vector3,
  type Material, type Texture,
} from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec3 } from './rig';
import type { NpcId } from '../sim/npcs';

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
  const seg = Math.max(10, Math.round((o.seg ?? 20) * .72)), power = o.power ?? 1, subdiv = o.subdiv ?? 1;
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
  const seg = Math.max(4, Math.round((o.seg ?? 5) * .8));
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
  const g = new SphereGeometry(1, Math.min(w, 10), Math.min(h, 8));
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
export function patch(nu0: number, nv0: number, fn: (u: number, v: number) => Vec3): BufferGeometry {
  const nu = Math.max(6, Math.round(nu0 * .75)), nv = Math.max(4, Math.round(nv0 * .8));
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
export function procTex(kind: 'leather' | 'denim' | 'cloth' | 'strands' | 'wood' | 'skin' | 'stripes' | 'flannel'): Texture | undefined {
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
        } else if (kind === 'stripes') {
          // listras diagonais claras/escuras (gravata) — multiplica a cor base
          ctx.fillStyle = '#3a3f4a'; ctx.fillRect(0, 0, 256, 256);
          ctx.fillStyle = '#cfd4de';
          for (let i = -256; i < 512; i += 64) {
            ctx.save(); ctx.translate(i, 0); ctx.rotate(.6);
            ctx.fillRect(0, -80, 26, 420); ctx.restore();
          }
        } else if (kind === 'flannel') {
          // xadrez de flanela (multiplica a cor base vermelha/verde)
          ctx.fillStyle = '#b8b8b8'; ctx.fillRect(0, 0, 256, 256);
          ctx.fillStyle = 'rgba(40,40,46,.72)';
          for (let i = 0; i < 256; i += 64) { ctx.fillRect(i, 0, 30, 256); ctx.fillRect(0, i, 256, 30); }
          ctx.fillStyle = 'rgba(245,240,230,.5)';
          for (let i = 30; i < 256; i += 64) { ctx.fillRect(i, 0, 4, 256); ctx.fillRect(0, i, 256, 4); }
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
// Construção dos moradores. Um "look" por referência: proporções do corpo
// (ombro/cintura/quadril/barriga/membros), pele/cabelo, roupa e extras.
// O esqueleto é o mesmo p/ todos (pivôs iguais aos do policial/parceira),
// então a animação em Npcs.tsx serve p/ qualquer um — e p/ o GLB futuro.
export type NpcRig = {
  root: Group; hips: Group; torso: Group; chest: Group; head: Group;
  lThigh: Group; rThigh: Group; lShin: Group; rShin: Group;
  lShoulder: Group; rShoulder: Group; lElbow: Group; rElbow: Group;
  /** Y do pivô do quadril em pé (unidade do modelo, antes da escala). */
  hipsY: number;
};

type Look = {
  skin: number; hair: number; iris: number;
  shoulder: number; waist: number; hip: number; belly: number;
  arm: number; leg: number; jaw: number; bust: number;
  top: number; topDark: number; bottom: number; shoes: number; sole: number;
  sleeve: 'curta' | 'longa' | 'regata' | 'enrolada';
  legs: 'calca' | 'larga' | 'bermuda' | 'saia' | 'cargo' | 'justa';
  shoe: 'tenis' | 'bota' | 'sapato' | 'sandalia';
  hairStyle: 'longo' | 'tranca' | 'cacheado' | 'careca-barba' | 'liso-curva'
    | 'topete' | 'chapeu' | 'ruivo' | 'baguncado' | 'curto' | 'coque' | 'grisalho';
  beard?: number; glasses?: boolean; hat?: number;
  /** Flanela xadrez na blusa (cara de época). */
  flannel?: boolean;
};

const LOOKS: Record<NpcId, Look> = {
  // Moça de cabelo preto longo c/ franja, blusa roxa, casaco na cintura.
  lia: {
    skin: 0xa96a44, hair: 0x14151d, iris: 0x3a2415,
    shoulder: .185, waist: .145, hip: .175, belly: 0, arm: .042, leg: .068,
    jaw: .82, bust: 1, top: 0x7a4fc9, topDark: 0x9a7fe0, bottom: 0x2e4a72,
    shoes: 0xe8e6f2, sole: 0xffffff, sleeve: 'curta', legs: 'larga',
    shoe: 'tenis', hairStyle: 'longo',
  },
  // Moça de trança, gola alta amarela, saia preta, botas.
  nina: {
    skin: 0xe8b48f, hair: 0x4a2c1a, iris: 0x4a2c14,
    shoulder: .175, waist: .135, hip: .165, belly: 0, arm: .04, leg: .058,
    jaw: .8, bust: .8, top: 0xd9a41f, topDark: 0xb9861a, bottom: 0x1c1c20,
    shoes: 0x17171a, sole: 0x0e0e10, sleeve: 'longa', legs: 'saia',
    shoe: 'bota', hairStyle: 'tranca',
  },
  // Rapaz cacheado, moletom cinza, bermuda jeans.
  theo: {
    skin: 0x9c5f38, hair: 0x2e1c12, iris: 0x2a180c,
    shoulder: .2, waist: .175, hip: .17, belly: .15, arm: .052, leg: .064,
    jaw: .9, bust: 0, top: 0x767a7e, topDark: 0x5c6064, bottom: 0x6d93b8,
    shoes: 0xf2f0ea, sole: 0xffffff, sleeve: 'longa', legs: 'bermuda',
    shoe: 'tenis', hairStyle: 'cacheado',
  },
  // Grandão de óculos, camiseta preta lisa, calça azul-marinho justa.
  bento: {
    skin: 0xc98d64, hair: 0x3a3a3c, iris: 0x33241a,
    shoulder: .245, waist: .21, hip: .19, belly: .85, arm: .068, leg: .066,
    jaw: 1.05, bust: 0, top: 0x1a1a1e, topDark: 0x121215, bottom: 0x232a4a,
    shoes: 0x8a8d92, sole: 0xe8e6e0, sleeve: 'curta', legs: 'justa',
    shoe: 'tenis', hairStyle: 'careca-barba', beard: 0x6a6a6e, glasses: true,
  },
  // Magro alto, camisa branca, gravata listrada, calça escura justa.
  otavio: {
    skin: 0xe3b08a, hair: 0x1e1a16, iris: 0x3a2a1a,
    shoulder: .175, waist: .135, hip: .145, belly: 0, arm: .038, leg: .052,
    jaw: .78, bust: 0, top: 0xf0eee8, topDark: 0xd8d4c8, bottom: 0x2a2c30,
    shoes: 0x141210, sole: 0x0c0a08, sleeve: 'curta', legs: 'justa',
    shoe: 'sapato', hairStyle: 'liso-curva',
  },
  // Forte de suspensórios, camisa clara enrolada, botas pesadas.
  rui: {
    skin: 0xd98a68, hair: 0x1c1c20, iris: 0x2a1a10,
    shoulder: .24, waist: .185, hip: .185, belly: .2, arm: .072, leg: .074,
    jaw: 1.08, bust: 0, top: 0xcac2b2, topDark: 0xa89e8a, bottom: 0x35313e,
    shoes: 0x2c2c2a, sole: 0x1a1a18, sleeve: 'enrolada', legs: 'calca',
    shoe: 'bota', hairStyle: 'curto', beard: 0x4a423c,
  },
  // Rapaz de chapéu, regata branca, suspensórios, calça cáqui larga.
  davi: {
    skin: 0xeec39c, hair: 0x6a4a2c, iris: 0x4a3418,
    shoulder: .19, waist: .15, hip: .165, belly: 0, arm: .046, leg: .07,
    jaw: .86, bust: 0, top: 0xf2efe4, topDark: 0xdcd6c4, bottom: 0x8a7a52,
    shoes: 0x5a4230, sole: 0x3a2a1c, sleeve: 'regata', legs: 'larga',
    shoe: 'bota', hairStyle: 'chapeu', hat: 0x8a7a4e,
  },
  // Ruiva ondulada longa, camiseta cinza larga, jeans claro largo.
  marina: {
    skin: 0xf2c49c, hair: 0xc24a16, iris: 0x2e6a9a,
    shoulder: .19, waist: .16, hip: .175, belly: .1, arm: .042, leg: .072,
    jaw: .82, bust: .7, top: 0x5e6064, topDark: 0x4a4c50, bottom: 0xaebfd0,
    shoes: 0x9a6238, sole: 0x7a4a28, sleeve: 'curta', legs: 'larga',
    shoe: 'sandalia', hairStyle: 'ruivo',
  },
  // Rapaz bagunçado, moletom verde c/ capuz, jeans cargo, tênis bege.
  enzo: {
    skin: 0xeeb894, hair: 0x7a5a38, iris: 0x3a2812,
    shoulder: .205, waist: .185, hip: .175, belly: .25, arm: .058, leg: .068,
    jaw: .92, bust: 0, top: 0x71856e, topDark: 0x5c705c, bottom: 0x46648c,
    shoes: 0xd8bc96, sole: 0xf4f0e6, sleeve: 'longa', legs: 'cargo',
    shoe: 'tenis', hairStyle: 'baguncado', beard: 0x8a6a48,
  },
  // Forte de regata branca justa, jeans azul largo, tênis preto.
  andre: {
    skin: 0x6e4226, hair: 0x12100e, iris: 0x1e1208,
    shoulder: .24, waist: .165, hip: .18, belly: 0, arm: .07, leg: .074,
    jaw: 1.02, bust: 0, top: 0xf4f2ec, topDark: 0xdedace, bottom: 0x2e5688,
    shoes: 0x16161a, sole: 0xe8e4da, sleeve: 'regata', legs: 'larga',
    shoe: 'tenis', hairStyle: 'curto', beard: 0x1a1410,
  },
  // Extra: senhor de flanela vermelha, jeans, botas, boné.
  horacio: {
    skin: 0xc98d64, hair: 0x9a9a9c, iris: 0x3a2a1a,
    shoulder: .2, waist: .185, hip: .18, belly: .45, arm: .052, leg: .066,
    jaw: .98, bust: 0, top: 0x9a3a32, topDark: 0x7c2e28, bottom: 0x3a5a84,
    shoes: 0x4a3424, sole: 0x2c1e14, sleeve: 'longa', legs: 'calca',
    shoe: 'bota', hairStyle: 'grisalho', beard: 0xa8a8aa, hat: 0x55604e, flannel: true,
  },
  // Extra: mecânica/fazendeira de macacão jeans e boné, coque.
  vera: {
    skin: 0x8a5636, hair: 0x241610, iris: 0x2a180c,
    shoulder: .195, waist: .16, hip: .185, belly: .1, arm: .05, leg: .068,
    jaw: .88, bust: .75, top: 0xd8d2c2, topDark: 0xb8b09a, bottom: 0x35547e,
    shoes: 0x3a2a1c, sole: 0x241a10, sleeve: 'curta', legs: 'calca',
    shoe: 'bota', hairStyle: 'coque', hat: 0x7c2e28,
  },
  // Extra: viajante de flanela verde, jeans, botas, mochila.
  tomas: {
    skin: 0xe0aa7e, hair: 0x3a2616, iris: 0x33200f,
    shoulder: .205, waist: .16, hip: .17, belly: .05, arm: .052, leg: .066,
    jaw: .94, bust: 0, top: 0x4a6a52, topDark: 0x3a5540, bottom: 0x46648c,
    shoes: 0x5a4230, sole: 0x38281a, sleeve: 'longa', legs: 'calca',
    shoe: 'bota', hairStyle: 'baguncado', beard: 0x4a3420, flannel: true,
  },
};

function npcMats(look: Look) {
  const cloth = procTex('cloth'), denim = procTex('denim');
  const strands = procTex('strands'), skinT = procTex('skin');
  const leather = procTex('leather');
  return {
    skin: std(look.skin, { rough: .58, map: skinT, bump: .12 }),
    skinShadow: std(new Color(look.skin).multiplyScalar(.82), { rough: .65, map: skinT, bump: .12 }),
    hair: std(look.hair, { rough: .82, map: strands, bump: .7, side: 2 }),
    beard: std(look.beard ?? look.hair, { rough: .92, map: strands, bump: 1, side: 2 }),
    top: std(look.top, { rough: .9, map: look.flannel ? procTex('flannel') : cloth, bump: .4 }),
    topDark: std(look.topDark, { rough: .9, map: cloth, bump: .4 }),
    bottom: std(look.bottom, { rough: .92, map: denim, bump: .4 }),
    bottomDark: std(new Color(look.bottom).multiplyScalar(.78), { rough: .92, map: denim, bump: .4 }),
    shoes: std(look.shoes, { rough: .55, map: leather, bump: .3 }),
    sole: std(look.sole, { rough: .8 }),
    leather: std(0x5a3a24, { rough: .6, map: leather, bump: .45 }),
    leatherDark: std(0x3a2618, { rough: .62, map: leather, bump: .45 }),
    metal: std(0xb8b2a2, { rough: .35, metal: .8 }),
    gold: std(0xd9a84a, { rough: .3, metal: .85 }),
    eyeWhite: std(0xf4efe6, { rough: .25 }),
    iris: std(look.iris, { rough: .18 }),
    pupil: std(0x0d0906, { rough: .15 }),
    lips: std(new Color(look.skin).lerp(new Color(0xa04a42), .55), { rough: .55 }),
    tie: std(0xaab4c8, { rough: .7, map: procTex('stripes'), bump: .2 }),
    crochet: std(0x9a743e, { rough: .95, map: cloth, bump: 1.4 }),
    knit: std(0x9fc4cc, { rough: .95, map: cloth, bump: 1.2 }),
    dark: std(0x1c1c20, { rough: .5 }),
  };
}
type Mats = ReturnType<typeof npcMats>;

/** Funde as peças estáticas de um pivô por material (draw calls).
 *  Recursivo: mão/olho/pé (subgrupos) entram; pivôs filhos (stop) não. */
function mergeGroup(group: Group, stop: Group[] = []) {
  group.updateMatrixWorld(true);
  const inv = new Matrix4().copy(group.matrixWorld).invert();
  const byMat = new Map<Material, BufferGeometry[]>();
  const meshes: Mesh[] = [];
  const walk = (obj: Object3D) => {
    for (const child of obj.children) {
      if (stop.includes(child as Group)) continue;
      if (child instanceof Mesh) meshes.push(child);
      walk(child);
    }
  };
  walk(group);
  if (meshes.length < 2) return;
  for (const mesh of meshes) {
    const geo = mesh.geometry.clone()
      .applyMatrix4(new Matrix4().multiplyMatrices(inv, mesh.matrixWorld));
    const mat = mesh.material as Material;
    const list = byMat.get(mat) ?? [];
    list.push(geo); byMat.set(mat, list);
    mesh.removeFromParent();
  }
  for (const [mat, geos] of byMat) {
    const merged = geos.length === 1 ? geos[0]! : mergeGeometries(geos, false);
    if (!merged) {
      geos.forEach(g => group.add(new Mesh(g, mat)));
      continue;
    }
    const mesh = new Mesh(merged, mat);
    mesh.castShadow = true;
    group.add(mesh);
  }
}

/** Boné de posto/estrada (copa + aba), cor por personagem. */
function cap(m: Mats, head: Group, color: number, backwards = false, scale = 1, lift = 0) {
  const mat = std(color, { rough: .9, map: procTex('cloth'), bump: .4, side: 2 });
  head.add(M(loft([[.185, .086, .092, -.004], [.235, .082, .088, -.004], [.275, .062, .068, -.004], [.295, .034, .04, -.004]]
    .map(([y, rx, rz, cz]) => [y! + lift, rx! * scale, rz! * scale, cz] as Prof[number]),
    { seg: 22, power: .94, subdiv: 2 }), mat));
  const dir = backwards ? -1 : 1;
  head.add(M(patch(20, 6, (u, v) => {
    const th = (u - .5) * 2.1 * dir + (backwards ? Math.PI : 0);
    const r = lerp(.05, .155, Math.pow(v, .92));
    return [Math.sin(th) * r * scale, .205 + lift - .03 * v * v, -.002 + Math.cos(th) * r * scale];
  }), mat));
  head.add(M(ball(.012, .008, .012, undefined, 10, 8), mat, [0, .298 + lift, -.004]));
}

function buildHead(id: NpcId, look: Look, m: Mats): Group {
  const head = new Group();
  const jaw = look.jaw;
  // Pescoço + crânio com mandíbula por personagem (magro/ forte/ feminina).
  head.add(M(loft([[-.09, .052, .05, 0], [-.03, .048, .046, .002], [.03, .05, .048, .002]],
    { seg: 16, power: .92 }), m.skin));
  const prof: Prof = [
    [.0, .04 * jaw, .046, .012], [.035, .058 * jaw, .064, .014],
    [.07, .07 * jaw, .076, .009], [.105, .077, .083, .003],
    [.14, .08, .087, -.002], [.175, .079, .087, -.006],
    [.21, .072, .08, -.008], [.24, .056, .066, -.009], [.262, .034, .044, -.01],
  ];
  const skull = loft(prof, { seg: 26, power: .94, subdiv: 2, uv: [2, 2] });
  {
    const attr = skull.getAttribute('position'); const p = new Vector3();
    for (let i = 0; i < attr.count; i++) {
      p.fromBufferAttribute(attr, i);
      const front = sstep(.01, .06, p.z);
      if (p.z > .03 && p.y > .04 && p.y < .2) p.z = .03 + (p.z - .03) * .88;
      for (const sx of [-1, 1]) {
        const d = Math.hypot(p.x - sx * .034, (p.y - .138) * 1.5);
        p.z -= .006 * gauss(d, .02) * front; // órbitas
        const d2 = Math.hypot(p.x - sx * .055, (p.y - .105) * 1.4);
        p.z += .0045 * gauss(d2, .025) * front; // maçãs
      }
      p.z += .005 * gauss(Math.hypot(p.x, (p.y - .026) * 1.6), .026) * front; // queixo
      attr.setXYZ(i, p.x, p.y, p.z);
    }
    skull.computeVertexNormals();
  }
  head.add(M(skull, m.skin));

  // Nariz, olhos, sobrancelhas, boca, orelhas.
  const noseLen = id === 'enzo' ? 1.18 : 1;
  head.add(M(tube([[0, .162, .074], [0, .14, .086], [0, .12, .094 * noseLen], [0, .104, .098 * noseLen], [0, .093, .088]],
    [.0085, .0095, .0115, .014, .009], { seg: 9, ellipse: [1.15, .82], side: [1, 0, 0] }), m.skin));
  for (const sx of [-1, 1]) {
    const eye = G([sx * .034, .137, .078], [0, sx * .14, 0]);
    const big = id === 'lia' || id === 'marina' ? 1.18 : 1;
    eye.add(M(ball(.0165 * big, .0105 * big, .009, (p, dir) => {
      const taper = 1 - .38 * Math.pow(Math.abs(dir.x), 3);
      p.y *= taper; p.z *= .75 + .25 * taper;
    }, 10, 8), m.eyeWhite));
    eye.add(M(ball(.0068 * big, .0068 * big, .0034, undefined, 10, 8), m.iris, [0, .0005, .0072]));
    eye.add(M(ball(.0032, .0032, .002, undefined, 10, 8), m.pupil, [0, .0005, .0098]));
    const lidPts: Vec3[] = [];
    for (let k = 0; k <= 6; k++) {
      const a = (k / 6 - .5) * 2;
      lidPts.push([a * .016, .008 - Math.abs(a) * .0045, .007 - Math.abs(a) * .002]);
    }
    eye.add(M(tube(lidPts, [.0022, .0042, .0046, .0042, .0022], { seg: 6, ellipse: [1, .72] }), m.skinShadow));
    if (look.bust > 0) { // cílios marcados nas moças
      const lashPts = lidPts.map(([x, y, z]) => [x * 1.02, y - .0018, z + .0016] as Vec3);
      eye.add(M(tube(lashPts, [.0009, .0018, .002, .0018, .0009], { seg: 5 }), m.dark));
    }
    head.add(eye);
    const browPts: Vec3[] = [];
    for (let k = 0; k <= 6; k++) {
      const a = k / 6;
      browPts.push([sx * (.013 + a * .04), .156 + Math.sin(a * Math.PI) * .0035 - a * .003,
        .083 - a * .014]);
    }
    head.add(M(tube(browPts, [.003, .0054, .0058, .0046, .0024],
      { seg: 7, ellipse: [1.3, .62], side: [0, 1, 0] }), m.beard));
    const earScale = id === 'enzo' ? 1.35 : 1;
    const ear = G([sx * .078, .128, -.002], [0, sx * .18, sx * .06]);
    ear.add(M(ball(.011 * earScale, .026 * earScale, .02 * earScale, undefined, 10, 8), m.skin));
    ear.add(M(ball(.006, .015, .011, undefined, 10, 8), m.skinShadow, [sx * .005, .002, .001]));
    head.add(ear);
    if (id === 'lia') { // argolas douradas
      head.add(M(new TorusGeometry(.026, .0028, 6, 20), m.gold,
        [sx * .082, .082, .004], [0, sx * .25, 0]));
    }
  }
  const lipArc = (y: number, w: number, bow: number): Vec3[] => {
    const pts: Vec3[] = [];
    for (let k = 0; k <= 8; k++) {
      const a = (k / 8 - .5) * 2;
      pts.push([a * w, y + bow * (1 - a * a) - Math.abs(a) * .002, .081 - a * a * .01]);
    }
    return pts;
  };
  head.add(M(tube(lipArc(.071, .019, .0024), [.0017, .0038, .003, .0038, .0017],
    { seg: 7, ellipse: [1.15, .78], side: [0, 1, 0] }), m.lips));
  head.add(M(tube(lipArc(.0635, .017, -.0018), [.0017, .0044, .005, .0044, .0017],
    { seg: 7, ellipse: [1.15, .82], side: [0, 1, 0] }), m.lips));

  // Barba (cheia no Bento, rala nos outros) aderente à mandíbula.
  if (look.beard !== undefined) {
    const full = id === 'bento' ? 1 : .55;
    head.add(M(patch(28, 9, (u, v) => {
      const th = (u - .5) * Math.PI * 1.7;
      const topY = .07 + .05 * Math.pow(Math.abs(Math.sin(th)), 1.5);
      const y = lerp(topY, .004, Math.pow(v, .92));
      const rx = lerp(.062 * jaw, .08, clamp(y / .14, 0, 1));
      const rz = lerp(.068, .086, clamp(y / .14, 0, 1));
      let off = .0035 + .005 * full * Math.sin(v * Math.PI);
      off -= .009 * gauss(th, .42) * gauss(y - .068, .02); // boca livre
      return [(rx + off) * Math.sin(th), y - .012 * full * v * gauss(th, .6),
        .006 + (rz + off) * Math.cos(th) * .97];
    }), m.beard));
  }

  buildHair(id, look, m, head);
  if (id === 'rui') cap(m, head, 0x9a3226); // boné do posto
  if (id === 'theo') cap(m, head, 0x35547e, true, 1.16, .025); // boné virado sobre os cachos
  if (look.glasses) {
    for (const sx of [-1, 1]) {
      head.add(M(new TorusGeometry(.024, .0032, 6, 22), m.dark,
        [sx * .036, .14, .09], [0, sx * .1, 0], [1.12, .92, 1]));
      head.add(M(tube([[sx * .06, .146, .082], [sx * .08, .142, .03], [sx * .08, .136, -.01]],
        .0028, { seg: 5 }), m.dark));
    }
    head.add(M(tube([[-.014, .148, .092], [0, .151, .094], [.014, .148, .092]], .0028, { seg: 5 }), m.dark));
  }
  return head;
}

/** Calota de cabelo (patch sobre o crânio) com linha de nascimento. */
function hairCap(m: Mats, head: Group, edgeY: (side: number) => number, top = .272, off = .007) {
  head.add(M(patch(34, 10, (u, v) => {
    const th = lerp(.62, Math.PI * 2 - .62, u);
    const side = Math.abs(Math.sin(th));
    const y = lerp(edgeY(side), top, Math.pow(v, .85));
    const rx = lerp(.082, .03, Math.pow(v, 2.4)) + off;
    const rz = lerp(.089, .036, Math.pow(v, 2.4)) + off;
    return [rx * Math.sin(th), y, -.004 - .006 * v + rz * Math.cos(th)];
  }), m.hair));
}

function buildHair(id: NpcId, look: Look, m: Mats, head: Group) {
  switch (look.hairStyle) {
    case 'longo': case 'ruivo': {
      const wavy = look.hairStyle === 'ruivo';
      hairCap(m, head, side => lerp(wavy ? .13 : .16, .2, side), .278, .01);
      // Cortina traseira/lateral até a cintura, com onda (ruiva) ou lisa.
      head.add(M(patch(36, 14, (u, v) => {
        const th = lerp(.55, Math.PI * 2 - .55, u);
        const side = Math.abs(Math.sin(th));
        const len = lerp(.62, .5, side) * (wavy ? .92 : 1);
        const y = lerp(.24, .24 - len, Math.pow(v, .94));
        const wave = wavy ? Math.sin(v * 17 + th * 3) * .016 * v : Math.sin(v * 5 + th * 2) * .004;
        const rx = lerp(.088, .105, v) + wave + (wavy ? .012 : 0);
        const rz = lerp(.095, .1, v) + wave;
        return [rx * Math.sin(th), y, -.012 - .05 * v + rz * Math.cos(th)];
      }), m.hair));
      // Mechas da frente sobre os ombros + franja (Lia) / repartido (Marina).
      for (const sx of [-1, 1]) {
        head.add(M(tube([
          [sx * .07, .22, .045], [sx * .095, .08, .055], [sx * .1, -.12, .06],
          [sx * .095, -.3, .055], [sx * .088, -.44, .045],
        ], [.026, .03, .028, .022, .01], { seg: 9, ellipse: [1, .72] }), m.hair));
      }
      if (!wavy) {
        head.add(M(patch(20, 6, (u, v) => {
          const th = (u - .5) * 1.7;
          const y = lerp(.185, .262, v);
          const rx = lerp(.084, .05, v), rz = lerp(.091, .06, v);
          return [rx * Math.sin(th), y, -.002 + rz * Math.cos(th)];
        }), m.hair));
      } else {
        // Óculos de sol pousados na cabeça.
        for (const sx of [-1, 1]) {
          head.add(M(ball(.027, .02, .008, undefined, 12, 8), m.dark,
            [sx * .034, .272, .052], [-.5, sx * .12, 0]));
          head.add(M(tube([[sx * .058, .27, .04], [sx * .082, .24, -.01], [sx * .08, .2, -.04]],
            .0026, { seg: 5 }), m.dark));
        }
        head.add(M(tube([[-.012, .276, .058], [0, .278, .06], [.012, .276, .058]], .0026, { seg: 5 }), m.dark));
      }
      break;
    }
    case 'tranca': {
      hairCap(m, head, side => lerp(.15, .19, side), .276, .009);
      // Franja lateral + trança grossa sobre o ombro esquerdo (+X).
      head.add(M(patch(18, 6, (u, v) => {
        const th = lerp(-.2, 1.15, u);
        const y = lerp(.19, .268, v);
        const rx = lerp(.084, .048, v), rz = lerp(.091, .058, v);
        return [rx * Math.sin(th), y, -.002 + rz * Math.cos(th)];
      }), m.hair));
      const braidGeos: BufferGeometry[] = [];
      for (let i = 0; i < 11; i++) {
        const t = i / 10;
        const g = ball(.03 - t * .011, .034 - t * .012, .028 - t * .01, undefined, 9, 7);
        const x = .082 + Math.sin(t * 2.2) * .012 + (i % 2 ? .011 : -.011);
        const y = .1 - t * .52;
        const z = .03 + t * .045;
        g.applyMatrix4(new Matrix4().makeRotationZ(i % 2 ? .5 : -.5)
          .setPosition(x, y, z));
        braidGeos.push(g);
      }
      const braid = mergeGeometries(braidGeos, false);
      if (braid) head.add(M(braid, m.hair));
      break;
    }
    case 'cacheado': case 'baguncado': {
      // Cachos/bagunça: aglomerado de esferas fundidas (1 mesh).
      const geos: BufferGeometry[] = [];
      const tall = look.hairStyle === 'baguncado';
      let seed = tall ? 77 : 31;
      const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      const count = tall ? 30 : 42;
      for (let i = 0; i < count; i++) {
        const th = rnd() * Math.PI * 2;
        const up = Math.pow(rnd(), .6);
        const y = .13 + up * (tall ? .17 : .13);
        const r = (tall ? .075 : .082) * (1 - up * .45) + rnd() * .014;
        const x = Math.sin(th) * r, z = -.01 + Math.cos(th) * r * 1.05;
        if (z > .055 && y < .19) continue; // testa livre
        const s = (tall ? .034 : .03) + rnd() * .016;
        const g = ball(s, s * (tall ? 1.25 : .92), s, undefined, 8, 6);
        g.applyMatrix4(new Matrix4().makeRotationY(rnd() * 3).setPosition(x, y, z));
        geos.push(g);
      }
      const merged = mergeGeometries(geos, false);
      if (merged) head.add(M(merged, m.hair));
      hairCap(m, head, side => lerp(.12, .16, side), .24, .004);
      break;
    }
    case 'careca-barba': {
      // Laterais/nuca grisalhas, topo livre.
      head.add(M(patch(30, 8, (u, v) => {
        const th = lerp(1.05, Math.PI * 2 - 1.05, u);
        const side = Math.abs(Math.sin(th));
        const y = lerp(lerp(.1, .15, side), .235, Math.pow(v, .9));
        const rx = lerp(.084, .058, Math.pow(v, 2)) + .005;
        const rz = lerp(.091, .066, Math.pow(v, 2)) + .005;
        return [rx * Math.sin(th), y, -.006 + rz * Math.cos(th)];
      }), m.hair));
      break;
    }
    case 'liso-curva': {
      hairCap(m, head, side => lerp(.17, .15, side), .27, .006);
      // Caracolzinho na testa (assinatura da referência).
      head.add(M(tube([[.01, .255, .055], [.035, .285, .07], [.055, .275, .085], [.04, .25, .088]],
        [.013, .012, .009, .005], { seg: 8 }), m.hair));
      break;
    }
    case 'topete': {
      hairCap(m, head, side => lerp(.16, .13, side), .26, .007);
      head.add(M(loft([[.19, .07, .08, .005], [.25, .066, .082, .02], [.3, .05, .07, .038], [.325, .026, .04, .045]],
        { seg: 20, power: .9, subdiv: 2 }), m.hair));
      break;
    }
    case 'chapeu': {
      hairCap(m, head, side => lerp(.1, .13, side), .24, .005);
      const hatMat = std(look.hat ?? 0x8a7a4e, { rough: .92, map: procTex('cloth'), bump: .5, side: 2 });
      // Aba larga levemente caída + copa + faixa marrom.
      head.add(M(patch(30, 7, (u, v) => {
        const th = u * Math.PI * 2;
        const r = lerp(.055, .165, Math.pow(v, .92));
        return [Math.sin(th) * r, .212 - .028 * v * v, -.004 + Math.cos(th) * r * .96];
      }), hatMat));
      head.add(M(loft([[.2, .088, .094, -.004], [.25, .082, .088, -.004], [.3, .07, .076, -.004], [.325, .05, .056, -.004]],
        { seg: 22, power: .94, subdiv: 2 }), hatMat));
      head.add(M(loft([[.202, .091, .097, -.004], [.232, .089, .095, -.004]],
        { seg: 22, power: .94, capTop: false, capBottom: false }), m.leatherDark));
      break;
    }
    case 'curto': {
      hairCap(m, head, side => lerp(.15, .13, side), .266, .004);
      break;
    }
    case 'coque': {
      hairCap(m, head, side => lerp(.14, .17, side), .272, .008);
      head.add(M(ball(.045, .042, .045, undefined, 12, 9), m.hair, [0, .245, -.085]));
      cap(m, head, look.hat ?? 0x7c2e28);
      break;
    }
    case 'grisalho': {
      hairCap(m, head, side => lerp(.1, .14, side), .25, .006);
      cap(m, head, look.hat ?? 0x4a5a6a);
      break;
    }
  }
}

/** Mão com dedos (palma + 4 dedos + polegar), apontando p/ baixo. */
function buildHand(m: Mats, side: 1 | -1, scale = 1): Group {
  const hand = new Group();
  hand.add(M(ball(.034 * scale, .046 * scale, .02 * scale, (p, dir) => {
    if (dir.y > .4) p.x *= .85;
  }, 10, 8), m.skin, [0, -.03, .002]));
  const fingers: [number, number][] = [[-.024, .052], [-.008, .06], [.008, .057], [.023, .045]];
  for (const [x, len] of fingers) {
    hand.add(M(tube([
      [x * scale, -.068 * scale, .004], [x * 1.04 * scale, (-.068 - len * .55) * scale, .009],
      [x * 1.05 * scale, (-.068 - len) * scale, .006],
    ], [.0088 * scale, .008 * scale, .006 * scale], { seg: 7, ellipse: [.92, 1.05] }), m.skin));
  }
  hand.add(M(tube([
    [-side * .03 * scale, -.02 * scale, .012], [-side * .044 * scale, -.05 * scale, .02],
    [-side * .04 * scale, -.082 * scale, .018],
  ], [.0095 * scale, .0085 * scale, .006 * scale], { seg: 7 }), m.skin));
  return hand;
}

/** Braço: ombro (manga/pele) + cotovelo (antebraço) + mão. */
function buildArm(id: NpcId, look: Look, m: Mats, side: 1 | -1) {
  const a = look.arm;
  const shoulder = G([side * (look.shoulder + .015), .435, .002]);
  // Deltoide: manga curta cobre, regata mostra o ombro.
  const deltoidMat = look.sleeve === 'regata' ? m.skin : m.top;
  shoulder.add(M(ball(a * 1.34, a * 1.5, a * 1.34, undefined, 12, 9), deltoidMat,
    [side * .012, -.015, 0]));
  const upperMat = look.sleeve === 'regata' ? m.skin : m.top;
  shoulder.add(M(loft([[.03, a * 1.28, a * 1.3, 0], [-.1, a * 1.18, a * 1.2, 0],
    [-.2, a * 1.02, a * 1.04, 0], [-.29, a * .92, a * .94, 0]],
    { seg: 16, power: .94, subdiv: 2 }), upperMat));
  if (look.sleeve === 'curta' || look.sleeve === 'enrolada') {
    // Barra da manga curta / manga enrolada até o cotovelo.
    const y = look.sleeve === 'curta' ? -.13 : -.24;
    shoulder.add(M(loft([[y + .035, a * 1.34, a * 1.36, 0], [y, a * 1.38, a * 1.4, 0],
      [y - .03, a * 1.3, a * 1.32, 0]],
      { seg: 16, power: .94, capTop: false, capBottom: false }), m.topDark));
    if (look.sleeve === 'curta') {
      shoulder.add(M(loft([[y - .02, a * 1.05, a * 1.07, 0], [-.29, a * .9, a * .92, 0]],
        { seg: 14, power: .94 }), m.skin));
    }
  }
  const elbow = G([0, -.29, 0]);
  const foreMat = look.sleeve === 'longa' ? m.top : m.skin;
  elbow.add(M(loft([[.02, a * .94, a * .96, 0], [-.1, a * .88, a * .9, 0],
    [-.2, a * .72, a * .74, 0], [-.26, a * .62, a * .64, 0]],
    { seg: 15, power: .94, subdiv: 2 }), foreMat));
  if (look.sleeve === 'longa') { // punho do moletom/blusa
    elbow.add(M(loft([[-.21, a * .78, a * .8, 0], [-.265, a * .74, a * .76, 0]],
      { seg: 15, power: .94, capTop: false, capBottom: false }), m.topDark));
  }
  const hand = buildHand(m, side, look.arm > .06 ? 1.18 : 1);
  hand.position.set(0, -.265, .002);
  elbow.add(hand);
  if (id === 'bento' && side < 0) { // relógio no pulso direito
    elbow.add(M(new TorusGeometry(a * .72, .008, 6, 18), m.dark, [0, -.235, 0], [Math.PI / 2, 0, 0]));
    elbow.add(M(ball(.016, .008, .016, undefined, 10, 8), m.metal, [0, -.235, a * .72]));
  }
  if (id === 'lia' && side > 0) { // relógio dourado no pulso esquerdo
    elbow.add(M(new TorusGeometry(a * .7, .006, 6, 18), m.gold, [0, -.235, 0], [Math.PI / 2, 0, 0]));
    elbow.add(M(ball(.015, .007, .015, undefined, 10, 8), m.gold, [0, -.235, a * .7]));
  }
  shoulder.add(elbow);
  return { shoulder, elbow };
}

/** Perna: coxa + canela + pé, conforme roupa (calça/bermuda/saia/bota…). */
function buildLeg(id: NpcId, look: Look, m: Mats, side: 1 | -1) {
  const l = look.leg;
  const thigh = G([side * (look.hip * .52), -.03, 0]);
  const wide = look.legs === 'larga' ? 1.45 : look.legs === 'cargo' ? 1.25 : 1;
  const thighMat = look.legs === 'saia' ? m.skin : m.bottom;
  thigh.add(M(loft([[.07, l * 1.32 * wide, l * 1.36 * wide, 0],
    [-.12, l * 1.22 * wide, l * 1.26 * wide, .002],
    [-.28, l * 1.05 * wide, l * 1.08 * wide, .002],
    [-.43, l * .92 * wide, l * .95 * wide, 0]],
    { seg: 17, power: .94, subdiv: 2 }), thighMat));
  if (look.legs === 'bermuda') { // barra dobrada da bermuda jeans
    thigh.add(M(loft([[-.3, l * 1.14, l * 1.17, .002], [-.37, l * 1.16, l * 1.19, .002]],
      { seg: 17, power: .94, capTop: false, capBottom: false }), m.bottomDark));
  }
  if (look.legs === 'cargo') { // bolso cargo lateral
    thigh.add(M(roundedBox(.035, .17, .13, .012), m.bottomDark,
      [side * l * 1.32, -.26, .01], [0, 0, side * .04]));
    thigh.add(M(roundedBox(.04, .05, .135, .012), m.bottom,
      [side * l * 1.34, -.16, .01]));
  }
  const shin = G([0, -.43, 0]);
  const shinMat = look.shoe === 'bota' ? m.shoes
    : look.legs === 'bermuda' || look.legs === 'saia' ? m.skin : m.bottom;
  const shinWide = look.legs === 'larga' ? 1.5 : look.legs === 'cargo' ? 1.2 : 1;
  shin.add(M(loft([[.03, l * .95 * shinWide, l * .98 * shinWide, 0],
    [-.14, l * .88 * shinWide, l * .9 * shinWide, -.004],
    [-.3, l * .72 * shinWide, l * .74 * shinWide, -.002],
    [-.42, l * .62 * shinWide, l * .64 * shinWide, 0]],
    { seg: 16, power: .94, subdiv: 2 }), shinMat));
  if (look.legs === 'cargo') { // barra dobrada clara
    shin.add(M(loft([[-.33, l * .86, l * .88, 0], [-.41, l * .88, l * .9, 0]],
      { seg: 16, power: .94, capTop: false, capBottom: false }),
      std(0x8fb0cc, { rough: .92, map: procTex('denim'), bump: .4 })));
  }
  if (look.legs === 'larga' && id !== 'marina') { // barra dobrada (Lia/Davi)
    shin.add(M(loft([[-.34, l * 1.02, l * 1.05, 0], [-.415, l * 1.04, l * 1.07, 0]],
      { seg: 16, power: .94, capTop: false, capBottom: false }), m.bottomDark));
  }
  if (look.shoe === 'bota') { // cano + tira da bota
    shin.add(M(loft([[-.05, l * 1.02, l * 1.05, 0], [-.12, l * 1.04, l * 1.07, 0]],
      { seg: 16, power: .94, capTop: false, capBottom: false }), m.shoes));
    if (id === 'rui') {
      shin.add(M(new TorusGeometry(l * .98, .016, 7, 20), m.leatherDark,
        [0, -.2, 0], [Math.PI / 2, 0, 0], [1, 1, .55]));
    }
  }
  // Pé: tênis/sapato/bota/sandália.
  const foot = new Group();
  foot.position.set(0, -.43, 0);
  if (look.shoe === 'sandalia') {
    foot.add(M(roundedBox(.095, .028, .27, .012), m.sole, [0, -.045, .055]));
    foot.add(M(ball(.042, .03, .1, undefined, 10, 8), m.skin, [0, -.028, .06]));
    foot.add(M(roundedBox(.1, .02, .07, .008), m.shoes, [0, -.012, .1], [.25, 0, 0]));
    foot.add(M(roundedBox(.1, .02, .06, .008), m.shoes, [0, -.014, .02], [.15, 0, 0]));
  } else {
    const pointed = look.shoe === 'sapato' ? 1.22 : 1;
    foot.add(M(ball(.052, .042, .125 * pointed, (p, dir) => {
      if (dir.z > .3) { p.y *= 1 - (dir.z - .3) * .55; p.x *= 1 - (dir.z - .3) * .3; }
      if (dir.y < -.6) p.y = -.042 * .82;
    }, 12, 9), m.shoes, [0, -.028, .045]));
    foot.add(M(roundedBox(.105, .026, .27 * pointed, .011), m.sole, [0, -.058, .048]));
    if (look.shoe === 'tenis') { // biqueira clara + cadarços (sem logo)
      foot.add(M(ball(.048, .03, .05, undefined, 10, 8), m.sole, [0, -.04, .135]));
      for (let i = 0; i < 3; i++) {
        foot.add(M(tube([[-.03, .002 - i * .004, .055 + i * .032],
          [0, .008 - i * .004, .062 + i * .032], [.03, .002 - i * .004, .055 + i * .032]],
          .0045, { seg: 5 }), m.sole));
      }
    }
    if (look.shoe === 'bota') {
      foot.add(M(ball(.056, .05, .07, undefined, 10, 8), m.shoes, [0, -.02, -.01]));
    }
  }
  shin.add(foot);
  thigh.add(shin);
  return { thigh, shin };
}

/** Suspensórios: duas fitas da frente, sobre o ombro, até as costas. */
function suspenders(m: Mats, look: Look, torso: Group, mat: Material, width = .045) {
  for (const sx of [-1, 1]) {
    const x = sx * look.waist * .62;
    const pts: Vec3[] = [
      [x, -.06, look.waist * .78], [x, .14, (look.waist + .02) * .8],
      [x, .34, look.shoulder * .72], [x, .5, .02],
      [x, .34, -look.shoulder * .7], [x, .1, -(look.waist + .01) * .78],
      [x * .4, -.06, -look.waist * .8],
    ];
    const nrms: Vec3[] = pts.map(([, , z]) => [0, 0, z >= 0 ? 1 : -1] as Vec3);
    nrms[3] = [0, 1, 0];
    torso.add(M(ribbon(pts, nrms, width, .008), mat));
    torso.add(M(roundedBox(.035, .045, .012, .005), m.metal, [x, .02, look.waist * .84]));
  }
}

export function buildNpc(id: NpcId, height: number): NpcRig {
  const look = LOOKS[id];
  const m = npcMats(look);
  const root = new Group();
  root.scale.setScalar(height / 1.82);
  const hipsY = .9;
  const hips = G([0, hipsY, 0]);
  root.add(hips);

  // Quadril/roupa de baixo.
  if (look.legs === 'saia') {
    hips.add(M(loft([[.13, look.waist * 1.02, look.waist * .8, 0],
      [.02, look.hip, look.hip * .78, 0],
      [-.16, look.hip * 1.28, look.hip, 0],
      [-.3, look.hip * 1.5, look.hip * 1.18, 0]],
      { seg: 30, power: .9, subdiv: 2, capTop: false, shape: (th, y) =>
        1 + .05 * Math.sin(th * 12) * sstep(.05, -.3, y) }), m.bottom));
    hips.add(M(loft([[.1, look.waist * 1.06, look.waist * .84, 0],
      [.16, look.waist * 1.04, look.waist * .82, 0]],
      { seg: 24, power: .9, capTop: false, capBottom: false }), m.dark)); // cinto da saia
    hips.add(M(new TorusGeometry(.028, .007, 6, 18), m.metal,
      [look.waist * .55, .12, look.waist * .72], [0, .5, 0]));
  } else {
    const wide = look.legs === 'larga' ? 1.18 : 1;
    hips.add(M(loft([[.14, look.waist * 1.04 * wide, look.waist * .82 * wide, 0],
      [.04, look.hip * wide, look.hip * .8 * wide, 0],
      [-.1, look.hip * .96 * wide, look.hip * .78 * wide, 0],
      [-.2, look.hip * .82 * wide, look.hip * .68 * wide, 0]],
      { seg: 26, power: .88, subdiv: 2 }), m.bottom));
    // Bolsos da frente (jeans/calça) — também é onde a mão "entra" no gesto.
    for (const sx of [-1, 1]) {
      hips.add(M(tube([
        [sx * look.hip * .82, .1, look.hip * .52],
        [sx * look.hip * .62, .02, look.hip * .68],
        [sx * look.hip * .3, -.01, look.hip * .76],
      ], .004, { seg: 5, ellipse: [1.4, .5] }), m.bottomDark));
    }
  }

  const legs: Record<string, Group> = {};
  for (const side of [1, -1] as const) {
    const { thigh, shin } = buildLeg(id, look, m, side);
    hips.add(thigh);
    legs[side > 0 ? 'lThigh' : 'rThigh'] = thigh;
    legs[side > 0 ? 'lShin' : 'rShin'] = shin;
  }

  // Tronco: blusa/moletom/camisa/regata com cintura, peito e barriga.
  const torso = G([0, .07, 0]);
  hips.add(torso);
  const chest = new Group();
  torso.add(chest);
  const loose = id === 'theo' || id === 'enzo' || id === 'marina' ? 1.14 : 1;
  const torsoProf: Prof = [
    [-.14, look.waist * 1.05 * loose, look.waist * .84 * loose, 0],
    [-.02, look.waist * loose, (look.waist * .8 + look.belly * .05) * loose, look.belly * .03],
    [.12, look.waist * 1.02 * loose, (look.waist * .82 + look.belly * .055) * loose, look.belly * .035],
    [.26, look.shoulder * .88 * loose, look.shoulder * .68 * loose, look.belly * .015],
    [.4, look.shoulder * loose, look.shoulder * .72 * loose, 0],
    [.5, look.shoulder * .82, look.shoulder * .6, -.004],
    [.56, .085, .07, -.006],
  ];
  chest.add(M(loft(torsoProf, {
    seg: 28, power: .82, subdiv: 2, uv: [4, 3],
    shape: (th, y) => {
      // Busto suave nas moças; ombros caem no topo p/ não virar funil.
      const front = Math.max(0, Math.cos(th));
      const bust = 1 + look.bust * .1 * front * front * gauss(y - .32, .09);
      const top = 1 - .18 * sstep(.46, .56, y);
      return bust * top;
    },
  }), m.top));
  // Barra da blusa/moletom.
  if (id === 'theo' || id === 'enzo' || id === 'marina' || id === 'bento') {
    chest.add(M(loft([[-.16, look.waist * 1.08 * loose, look.waist * .87 * loose, 0],
      [-.09, look.waist * 1.06 * loose, look.waist * .85 * loose, 0]],
      { seg: 26, power: .85, capTop: false, capBottom: false }), m.topDark));
  }

  // Extras por personagem.
  if (id === 'lia') {
    // Gola polo roxa clara + colar + casaco amarrado na cintura.
    chest.add(M(loft([[.5, .105, .09, -.002], [.565, .095, .082, -.002]],
      { seg: 22, power: .9, capTop: false, capBottom: false }), m.topDark));
    chest.add(M(tube([[-.05, .52, .075], [0, .44, .105], [.05, .52, .075]],
      .004, { seg: 6 }), m.gold));
    chest.add(M(ball(.012, .016, .006, undefined, 10, 8), m.gold, [0, .425, .108]));
    hips.add(M(loft([[.1, look.hip * 1.22, look.hip * .98, 0],
      [.02, look.hip * 1.3, look.hip * 1.04, 0],
      [-.06, look.hip * 1.24, look.hip, 0]],
      { seg: 26, power: .88, capTop: false, capBottom: false,
        shape: th => 1 + .03 * Math.sin(th * 7) }), m.knit));
    hips.add(M(ball(.055, .045, .04, undefined, 12, 9), m.knit, [0, .03, look.hip * 1.02]));
    for (const sx of [-1, 1]) { // pontas do casaco penduradas na frente
      hips.add(M(loft([[.02, .052, .026, look.hip * 1.02], [-.22, .058, .028, look.hip * 1.06],
        [-.42, .05, .024, look.hip * 1.02]],
        { seg: 14, power: .8, shape: th => 1 + .04 * Math.sin(th * 5) }),
        m.knit, [sx * .07, 0, 0], [0, 0, sx * .1]));
    }
  }
  if (id === 'nina') { // gola alta amarela
    chest.add(M(loft([[.48, .082, .074, -.002], [.58, .078, .07, -.002]],
      { seg: 20, power: .92, capTop: false, capBottom: false }), m.topDark));
  }
  if (id === 'otavio') {
    // Colarinho + gravata listrada + cinto marrom.
    chest.add(M(loft([[.5, .1, .086, -.002], [.56, .09, .078, -.002]],
      { seg: 22, power: .9, capTop: false, capBottom: false }), m.topDark));
    const tiePts: Vec3[] = [[0, .52, .082], [0, .4, .108], [0, .24, .118], [0, .08, .112], [0, -.02, .104]];
    chest.add(M(ribbon(tiePts, tiePts.map(() => [0, 0, 1] as Vec3), .052, .008), m.tie));
    chest.add(M(ball(.026, .03, .016, undefined, 10, 8), m.tie, [0, .525, .084]));
    hips.add(M(loft([[.12, look.waist * 1.1, look.waist * .88, 0],
      [.17, look.waist * 1.09, look.waist * .87, 0]],
      { seg: 24, power: .88, capTop: false, capBottom: false }), m.leather));
    hips.add(M(roundedBox(.055, .04, .014, .006), m.metal, [0, .145, look.waist * .9]));
  }
  if (id === 'rui') {
    suspenders(m, look, chest, m.leather, .05);
    hips.add(M(loft([[.1, look.waist * 1.14, look.waist * .92, 0],
      [.17, look.waist * 1.13, look.waist * .91, 0]],
      { seg: 24, power: .88, capTop: false, capBottom: false }), m.leatherDark));
    hips.add(M(roundedBox(.07, .05, .016, .007), m.metal, [0, .135, look.waist * .94]));
    // Botões da camisa henley.
    for (const y of [.42, .34, .26]) {
      chest.add(M(ball(.009, .009, .005, undefined, 8, 6), m.leatherDark,
        [0, y, look.shoulder * .7]));
    }
  }
  if (id === 'davi') {
    suspenders(m, look, chest, m.leatherDark, .038);
    hips.add(M(loft([[.11, look.waist * 1.12, look.waist * .9, 0],
      [.16, look.waist * 1.11, look.waist * .89, 0]],
      { seg: 24, power: .88, capTop: false, capBottom: false }), m.leatherDark));
    hips.add(M(roundedBox(.05, .038, .014, .006), m.metal, [0, .135, look.waist * .92]));
  }
  if (id === 'andre') {
    hips.add(M(loft([[.11, look.waist * 1.14, look.waist * .92, 0],
      [.165, look.waist * 1.13, look.waist * .91, 0]],
      { seg: 24, power: .88, capTop: false, capBottom: false }), m.leather));
    hips.add(M(roundedBox(.058, .042, .014, .006), m.metal, [0, .137, look.waist * .94]));
    // Cava da regata: pele do peito/ombro aparece acima da gola.
    chest.add(M(loft([[.44, .1, .082, .01], [.54, .082, .07, .004]],
      { seg: 20, power: .9, capTop: false, capBottom: false }), m.skin));
  }
  if (id === 'enzo') {
    // Capuz caído nas costas + cordões + bolso canguru.
    chest.add(M(loft([[.3, .13, .1, -.1], [.42, .145, .11, -.11], [.54, .12, .095, -.09]],
      { seg: 22, power: .9, subdiv: 2 }), m.topDark));
    chest.add(M(loft([[.46, .105, .092, -.01], [.56, .098, .086, -.008]],
      { seg: 22, power: .9, capTop: false, capBottom: false }), m.topDark));
    for (const sx of [-1, 1]) {
      chest.add(M(tube([[sx * .035, .5, .09], [sx * .042, .36, .125], [sx * .04, .22, .13]],
        .005, { seg: 6 }), m.topDark));
    }
    chest.add(M(ball(.13, .085, .045, (p, dir) => {
      if (dir.y < -.4) p.x *= .82;
    }, 14, 10), m.top, [0, -.02, look.waist * .88]));
  }
  if (id === 'marina') {
    // Bolsa de crochê no ombro direito (-X): alça + corpo com nós.
    const strapPts: Vec3[] = [
      [-look.shoulder * .8, .46, .01], [-look.shoulder - .07, .28, .02],
      [-look.hip - .09, .02, .03], [-look.hip - .1, -.18, .03],
    ];
    chest.add(M(tube(strapPts, .016, { seg: 8, ellipse: [1.5, .6] }), m.crochet));
    const bagGeos: BufferGeometry[] = [];
    const bagBody = ball(.105, .15, .07, undefined, 14, 11);
    bagBody.applyMatrix4(new Matrix4().setPosition(-look.hip - .1, -.3, .03));
    bagGeos.push(bagBody);
    let seed = 913;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 46; i++) { // nós do crochê em relevo
      const th = rnd() * Math.PI * 2, yy = -.3 + (rnd() - .5) * .26;
      const g = ball(.016, .014, .014, undefined, 7, 5);
      g.applyMatrix4(new Matrix4().setPosition(
        -look.hip - .1 + Math.sin(th) * .1, yy, .03 + Math.cos(th) * .066));
      bagGeos.push(g);
    }
    const bag = mergeGeometries(bagGeos, false);
    if (bag) chest.add(M(bag, m.crochet));
  }

  if (id === 'lia') {
    // Avental de diner sobre a blusa roxa (cara de época, referência intacta).
    const apron = std(0xf2ead8, { rough: .92, map: procTex('cloth'), bump: .35, side: 2 });
    chest.add(M(patch(16, 12, (u, v) => {
      const th = (u - .5) * 1.85;
      const y = lerp(.42, -.34, v);
      const rx = lerp(look.shoulder * .92, look.hip * 1.12, v) + .012;
      const rz = lerp(look.shoulder * .72, look.hip * .9, v) + .012;
      return [rx * Math.sin(th), y, rz * Math.cos(th)];
    }), apron));
    chest.add(M(roundedBox(.13, .1, .016, .008), apron, [0, -.16, look.hip * .95], [.06, 0, 0]));
    chest.add(M(tube([[-.06, .46, .1], [0, .54, .055], [.06, .46, .1]], .007, { seg: 6 }), apron));
  }
  if (id === 'bento') {
    // Molho de chaves do motel no cinto.
    hips.add(M(new TorusGeometry(.026, .004, 6, 16), m.metal,
      [look.hip * .92, .06, look.hip * .45], [0, .7, 0]));
    for (let i = 0; i < 3; i++) {
      hips.add(M(roundedBox(.014, .055, .004, .003), m.metal,
        [look.hip * .94 + (i - 1) * .016, -.005, look.hip * .47], [0, .7, (i - 1) * .18]));
    }
  }
  if (id === 'vera') {
    // Macacão jeans: peitilho + alças com fivelas sobre a camiseta.
    chest.add(M(patch(16, 10, (u, v) => {
      const th = (u - .5) * 1.7;
      const y = lerp(.3, -.16, v);
      const rx = lerp(look.shoulder * .86, look.hip * 1.05, v) + .01;
      const rz = lerp(look.shoulder * .68, look.hip * .86, v) + .01;
      return [rx * Math.sin(th), y, rz * Math.cos(th)];
    }), m.bottom));
    for (const sx of [-1, 1]) {
      const x = sx * look.shoulder * .52;
      chest.add(M(ribbon(
        [[x, .28, look.shoulder * .66], [x, .46, look.shoulder * .5], [x, .54, 0],
         [x, .4, -look.shoulder * .58], [x, .05, -look.hip * .8]],
        [[0, 0, 1], [0, 0, 1], [0, 1, 0], [0, 0, -1], [0, 0, -1]] as Vec3[], .045, .008), m.bottom));
      chest.add(M(roundedBox(.04, .045, .014, .005), m.metal, [x, .3, look.shoulder * .7]));
    }
    chest.add(M(roundedBox(.12, .09, .014, .006), m.bottomDark, [0, .12, look.hip * .9], [.05, 0, 0]));
  }
  if (id === 'tomas') {
    // Mochila de viajante nas costas + alças no peito.
    chest.add(M(roundedBox(.34, .46, .2, .07), std(0x6a5a3a, { rough: .92, map: procTex('cloth'), bump: .5 }),
      [0, .14, -look.shoulder * .95], [.06, 0, 0]));
    chest.add(M(roundedBox(.26, .2, .06, .03), std(0x7c4a32, { rough: .9, map: procTex('cloth'), bump: .5 }),
      [0, .02, -look.shoulder * .95 - .12]));
    chest.add(M(loft([[.42, .09, .07, -look.shoulder * .9], [.5, .07, .055, -look.shoulder * .9]],
      { seg: 14, power: .9 }), std(0x8a3a32, { rough: .92, map: procTex('cloth'), bump: .6 })));
    for (const sx of [-1, 1]) {
      const x = sx * look.shoulder * .58;
      chest.add(M(ribbon(
        [[x, .44, -look.shoulder * .6], [x, .52, 0], [x, .36, look.shoulder * .66], [x, .02, look.waist * .86]],
        [[0, 0, -1], [0, 1, 0], [0, 0, 1], [0, 0, 1]] as Vec3[], .05, .01), m.leatherDark));
    }
  }

  const arms: Record<string, Group> = {};
  for (const side of [1, -1] as const) {
    const { shoulder, elbow } = buildArm(id, look, m, side);
    torso.add(shoulder);
    arms[side > 0 ? 'lShoulder' : 'rShoulder'] = shoulder;
    arms[side > 0 ? 'lElbow' : 'rElbow'] = elbow;
  }

  const head = buildHead(id, look, m);
  head.position.set(0, .55, .004);
  torso.add(head);

  // Funde peças estáticas por pivô (menos draw calls no celular).
  mergeGroup(hips, [torso, legs['lThigh']!, legs['rThigh']!]);
  mergeGroup(chest);
  mergeGroup(head);
  mergeGroup(arms['lShoulder']!, [arms['lElbow']!]);
  mergeGroup(arms['rShoulder']!, [arms['rElbow']!]);
  mergeGroup(arms['lElbow']!); mergeGroup(arms['rElbow']!);
  mergeGroup(legs['lThigh']!, [legs['lShin']!]);
  mergeGroup(legs['rThigh']!, [legs['rShin']!]);
  mergeGroup(legs['lShin']!); mergeGroup(legs['rShin']!);

  return {
    root, hips, torso, chest, head, hipsY,
    lThigh: legs['lThigh']!, rThigh: legs['rThigh']!,
    lShin: legs['lShin']!, rShin: legs['rShin']!,
    lShoulder: arms['lShoulder']!, rShoulder: arms['rShoulder']!,
    lElbow: arms['lElbow']!, rElbow: arms['rElbow']!,
  };
}
