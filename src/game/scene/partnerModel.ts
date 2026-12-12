// Parceira caçadora — modelo esculpido em Three puro (sem React), refeito
// a partir da referência do dono (frente/costas): mulher jovem de cabelo
// castanho escuro longo e ondulado com franja, camisa xadrez vermelho/
// laranja aberta sobre regata marrom, jeans skinny, cinto com fivela
// redonda prateada e botas marrons de cadarço.
//
// Técnica (pensada para celular, sem assets externos):
// - Rosto: superfície paramétrica com perfil oval/mandíbula/queixo +
//   textura procedural pintada em canvas (sobrancelhas, delineado/cílios,
//   sombra, blush, lábios, sombreamento do nariz) alinhada por UV, com
//   relevo por cima (olhos amendoados com íris/pupila/brilho, pálpebras,
//   nariz com ponte/ponta/asas, lábios com volume).
// - Cabelo: massa contínua (calota + cortina lateral/traseira ondulada
//   até a cintura) com textura de fios e mechas largas achatadas e
//   sobrepostas seguindo a onda — nada de placas nem tentáculos.
// - Corpo/roupas: superfícies de perfil elíptico (cintura/quadril/busto),
//   camisa aberta em casca paramétrica com dobras, gola/lapelas, bolso,
//   botões e mangas enroladas; jeans com bolsos/costuras; botas com
//   cadarços, fivelas e sola. Materiais PBR + texturas procedurais.
//
// Convenção: frente = +Z, esquerdo anatômico = +X. Altura ~1,67 m com a
// escala do root. Pivôs animados por Partner.tsx (andar/correr/parada,
// balanço do cabelo) — interface PartnerRig inalterada.
import {
  BufferGeometry, CanvasTexture, CatmullRomCurve3, DoubleSide,
  Float32BufferAttribute, Group, LatheGeometry, Mesh, MeshStandardMaterial,
  RepeatWrapping, SRGBColorSpace, SphereGeometry, SplineCurve,
  TorusGeometry, Vector2, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type V3 = [number, number, number];
const v3 = (p: V3) => new Vector3(p[0], p[1], p[2]);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Interpola uma tabela de chaves [x, y] com suavização cossenoidal. */
function keys(table: [number, number][], x: number) {
  const first = table[0]!;
  if (x <= first[0]) return first[1];
  for (let i = 1; i < table.length; i++) {
    const cur = table[i]!;
    if (x <= cur[0]) {
      const [x0, y0] = table[i - 1]!; const [x1, y1] = cur;
      const t = (x - x0) / (x1 - x0);
      return lerp(y0, y1, .5 - .5 * Math.cos(t * Math.PI));
    }
  }
  return table[table.length - 1]![1];
}
const gauss = (x: number, s: number) => Math.exp(-(x * x) / (s * s));

// ---------------------------------------------------------------- texturas
function canvasTexture(
  w: number, h: number, repeat: [number, number],
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx, w, h);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(repeat[0], repeat[1]);
  texture.anisotropy = 4;
  return texture;
}

/**
 * Rosto pintado alinhado ao UV da cabeça: u=0,5 é o centro da frente,
 * v=0 o topo do crânio e v=1 sob o queixo (ver buildHead). Olhos,
 * sobrancelhas e lábios pintados ficam sob o relevo geométrico e dão
 * delineado, sombra, blush e sombreamento que a geometria sozinha não dá.
 */
function faceTexture() {
  return canvasTexture(1024, 1024, [1, 1], (ctx, w, h) => {
    const X = (u: number) => u * w;
    const Y = (v: number) => v * h;
    // Pele: base quente com luz no centro do rosto e sombra nas laterais.
    const base = ctx.createLinearGradient(0, 0, w, 0);
    base.addColorStop(0, '#8a5c40');
    base.addColorStop(.32, '#a97654');
    base.addColorStop(.5, '#b07a56');
    base.addColorStop(.68, '#a97654');
    base.addColorStop(1, '#8a5c40');
    ctx.fillStyle = base; ctx.fillRect(0, 0, w, h);
    const vert = ctx.createLinearGradient(0, 0, 0, h);
    vert.addColorStop(0, 'rgba(70,40,24,.35)');
    vert.addColorStop(.22, 'rgba(255,225,195,.10)');
    vert.addColorStop(.62, 'rgba(0,0,0,0)');
    vert.addColorStop(.92, 'rgba(90,50,30,.28)');
    ctx.fillStyle = vert; ctx.fillRect(0, 0, w, h);
    const blob = (u: number, v: number, ru: number, rv: number, color: string, alpha: number) => {
      const g = ctx.createRadialGradient(X(u), Y(v), 0, X(u), Y(v), X(ru));
      g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.save();
      ctx.translate(X(u), Y(v)); ctx.scale(1, rv / ru); ctx.translate(-X(u), -Y(v));
      ctx.globalAlpha = alpha; ctx.fillStyle = g;
      ctx.fillRect(X(u - ru), Y(v - ru), X(ru * 2), Y(ru * 2));
      ctx.restore(); ctx.globalAlpha = 1;
    };
    // Testa, ponte do nariz, maçãs e queixo iluminados.
    blob(.5, .24, .13, .1, '#ffd9b4', .18);
    blob(.5, .48, .035, .13, '#ffdcbc', .32);
    blob(.5, .79, .07, .055, '#ffd2ac', .26);
    for (const s of [-1, 1]) {
      blob(.5 + s * .105, .52, .075, .065, '#ffcf9f', .24); // maçã
      blob(.5 + s * .115, .56, .07, .05, '#c96a52', .3); // blush
      blob(.5 + s * .16, .66, .06, .11, '#8a5638', .28); // sombra da mandíbula
      blob(.5 + s * .066, .388, .055, .032, '#7c4a34', .34); // sombra dos olhos
      blob(.5 + s * .066, .468, .05, .022, '#a06a4a', .22); // olheira suave
    }
    // Nariz: laterais sombreadas, ponta e narinas.
    ctx.strokeStyle = 'rgba(120,72,46,.3)'; ctx.lineCap = 'round';
    for (const s of [-1, 1]) {
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(X(.5 + s * .02), Y(.41));
      ctx.quadraticCurveTo(X(.5 + s * .026), Y(.5), X(.5 + s * .03), Y(.558));
      ctx.stroke();
      blob(.5 + s * .02, .588, .015, .011, '#6e3f28', .6); // narina
    }
    blob(.5, .555, .028, .026, '#ffe0c0', .42); // ponta
    blob(.5, .612, .045, .016, '#9a5f40', .36); // sombra sob o nariz
    // Sobrancelhas arqueadas, cheias e afuniladas.
    for (const s of [-1, 1]) {
      const brow = (dy: number, width: number, alpha: number) => {
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = '#33200f'; ctx.lineWidth = width; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(X(.5 + s * .018), Y(.338 + dy));
        ctx.quadraticCurveTo(X(.5 + s * .062), Y(.31 + dy), X(.5 + s * .112), Y(.332 + dy));
        ctx.stroke(); ctx.globalAlpha = 1;
      };
      brow(0, 11, .88); brow(.006, 7, .75);
      // Fios da sobrancelha.
      ctx.strokeStyle = 'rgba(20,12,6,.55)'; ctx.lineWidth = 2;
      for (let i = 0; i < 9; i++) {
        const t = i / 8;
        const u = .5 + s * lerp(.022, .108, t);
        const v = .337 - .024 * Math.sin(t * Math.PI * .85);
        ctx.beginPath(); ctx.moveTo(X(u), Y(v + .008));
        ctx.lineTo(X(u + s * .006), Y(v - .006)); ctx.stroke();
      }
    }
    // Delineado e cílios pintados (o olho em relevo entra no meio).
    for (const s of [-1, 1]) {
      const cu = .5 + s * .066; const cv = .43;
      ctx.strokeStyle = '#241207'; ctx.lineCap = 'round';
      ctx.lineWidth = 6.5;
      ctx.beginPath();
      ctx.moveTo(X(cu - s * .038), Y(cv + .004));
      ctx.quadraticCurveTo(X(cu), Y(cv - .034), X(cu + s * .04), Y(cv - .002));
      ctx.stroke();
      // Rabinho do delineado no canto externo.
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(X(cu + s * .036), Y(cv - .004));
      ctx.quadraticCurveTo(X(cu + s * .052), Y(cv - .016), X(cu + s * .058), Y(cv - .026));
      ctx.stroke();
      // Cílios superiores.
      ctx.lineWidth = 3.4;
      for (let i = 0; i < 7; i++) {
        const t = i / 6;
        const u = cu + s * lerp(-.03, .038, t);
        const v = cv - .026 * Math.sin(Math.PI * clamp01(t * .92 + .04)) - .004;
        ctx.beginPath(); ctx.moveTo(X(u), Y(v));
        ctx.lineTo(X(u + s * .004 * t), Y(v - .016 - .008 * t)); ctx.stroke();
      }
      // Linha inferior suave.
      ctx.strokeStyle = 'rgba(90,52,34,.65)'; ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(X(cu - s * .032), Y(cv + .012));
      ctx.quadraticCurveTo(X(cu), Y(cv + .03), X(cu + s * .034), Y(cv + .008));
      ctx.stroke();
    }
    // Lábios pintados sob o volume: arco de cupido, cor natural, brilho.
    const lipPath = (top: boolean) => {
      ctx.beginPath();
      ctx.moveTo(X(.442), Y(.682));
      if (top) {
        ctx.bezierCurveTo(X(.466), Y(.66), X(.486), Y(.664), X(.5), Y(.674));
        ctx.bezierCurveTo(X(.514), Y(.664), X(.534), Y(.66), X(.558), Y(.682));
        ctx.bezierCurveTo(X(.53), Y(.692), X(.47), Y(.692), X(.442), Y(.682));
      } else {
        ctx.bezierCurveTo(X(.47), Y(.69), X(.53), Y(.69), X(.558), Y(.682));
        ctx.bezierCurveTo(X(.545), Y(.718), X(.522), Y(.728), X(.5), Y(.728));
        ctx.bezierCurveTo(X(.478), Y(.728), X(.455), Y(.718), X(.442), Y(.682));
      }
      ctx.closePath();
    };
    ctx.fillStyle = '#9c5142'; lipPath(true); ctx.fill();
    const lower = ctx.createLinearGradient(0, Y(.685), 0, Y(.73));
    lower.addColorStop(0, '#8f4638'); lower.addColorStop(.55, '#b26655'); lower.addColorStop(1, '#96503f');
    ctx.fillStyle = lower; lipPath(false); ctx.fill();
    ctx.strokeStyle = 'rgba(80,34,28,.8)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(X(.444), Y(.683));
    ctx.quadraticCurveTo(X(.5), Y(.691), X(.556), Y(.683)); ctx.stroke();
    blob(.5, .71, .035, .011, '#ffc9b0', .5); // brilho do lábio inferior
    blob(.5, .75, .05, .018, '#8a5638', .28); // sombra sob o lábio
    // Sardas leves no nariz e nas maçãs.
    ctx.fillStyle = 'rgba(110,62,38,.5)';
    for (let i = 0; i < 0; i++) {
      const u = .5 + Math.sin(i * 12.9898) * .11;
      const v = .53 + Math.abs(Math.cos(i * 7.13)) * .045;
      ctx.beginPath(); ctx.arc(X(u), Y(v), 1.6 + (i % 3) * .5, 0, Math.PI * 2); ctx.fill();
    }
    // Textura fina da pele.
    for (let i = 0; i < 2600; i++) {
      ctx.globalAlpha = .028;
      ctx.fillStyle = i % 2 ? '#7c4a30' : '#ffd9ba';
      ctx.fillRect((i * 61.7) % w, (i * 97.3) % h, 2, 2);
    }
    ctx.globalAlpha = 1;
  });
}

function skinTexture() {
  return canvasTexture(256, 256, [2, 2], (ctx, s) => {
    ctx.fillStyle = '#a97654'; ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 3200; i++) {
      ctx.globalAlpha = .04 + ((i * 7) % 10) / 220;
      ctx.fillStyle = i % 2 ? '#96684a' : '#d9a87e';
      ctx.fillRect((i * 53.3) % s, (i * 91.7) % s, 2, 2);
    }
    ctx.globalAlpha = 1;
  });
}

function hairTexture() {
  return canvasTexture(512, 512, [1, 1], (ctx, s) => {
    ctx.fillStyle = '#201106'; ctx.fillRect(0, 0, s, s);
    // Fios verticais ondulados em tons de castanho com reflexo quente.
    for (let i = 0; i < 620; i++) {
      const x = (i * 29.7) % s;
      const tone = i % 11;
      ctx.strokeStyle = tone === 0 ? '#6e4526' : tone < 4 ? '#422812' : tone < 8 ? '#2c1a0c' : '#150a04';
      ctx.globalAlpha = .1 + ((i * 13) % 10) / 60;
      ctx.lineWidth = 1 + (i % 3);
      ctx.beginPath();
      ctx.moveTo(x, -12);
      ctx.bezierCurveTo(x + 13, s * .3, x - 13, s * .62, x + 7, s + 12);
      ctx.stroke();
    }
    // Faixas de brilho seguindo a onda (luz nas cristas).
    for (let i = 0; i < 5; i++) {
      const y = s * (.14 + i * .2);
      const g = ctx.createLinearGradient(0, y - 34, 0, y + 34);
      g.addColorStop(0, 'rgba(255,190,130,0)');
      g.addColorStop(.5, 'rgba(255,190,130,.08)');
      g.addColorStop(1, 'rgba(255,190,130,0)');
      ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.fillRect(0, y - 34, s, 68);
    }
    ctx.globalAlpha = 1;
  });
}

function plaidTexture() {
  return canvasTexture(256, 256, [1, 1], (ctx, s) => {
    ctx.fillStyle = '#7e2c0e'; ctx.fillRect(0, 0, s, s);
    const bands: [number, number, string, number][] = [
      [0, 52, '#701c0e', .78], [64, 30, '#cf621c', .8], [108, 44, '#7e2210', .72],
      [164, 34, '#d97a24', .78], [212, 28, '#8a2a12', .75],
      [56, 5, '#d99a3c', .92], [100, 4, '#cf8c34', .88], [156, 5, '#dda244', .92],
      [204, 4, '#cf8c34', .88], [246, 5, '#d99a3c', .9],
      [30, 3, '#420f06', .8], [132, 3, '#420f06', .8], [228, 3, '#420f06', .8],
    ];
    for (const [pos, width, color, alpha] of bands) {
      ctx.globalAlpha = alpha; ctx.fillStyle = color;
      ctx.fillRect(pos, 0, width, s);
    }
    for (const [pos, width, color, alpha] of bands) {
      ctx.globalAlpha = alpha * .72; ctx.fillStyle = color;
      ctx.fillRect(0, pos, s, width);
    }
    // Trama do tecido.
    ctx.globalAlpha = .06; ctx.fillStyle = '#000';
    for (let i = 0; i < s; i += 2) { ctx.fillRect(i, 0, 1, s); ctx.fillRect(0, i, s, 1); }
    ctx.globalAlpha = .05; ctx.fillStyle = '#fff';
    for (let i = 1; i < s; i += 4) ctx.fillRect(i, 0, 1, s);
    ctx.globalAlpha = 1;
  });
}

function denimTexture() {
  return canvasTexture(256, 256, [1, 1], (ctx, s) => {
    ctx.fillStyle = '#1e344e'; ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < s; i += 2) {
      ctx.globalAlpha = .09; ctx.fillStyle = i % 4 ? '#182c44' : '#385476';
      ctx.fillRect(i, 0, 1, s);
      ctx.globalAlpha = .07; ctx.fillRect(0, i, s, 1);
    }
    // Desbotado no centro da frente (u=0,5) e sombra nas laterais.
    const fade = ctx.createLinearGradient(0, 0, s, 0);
    fade.addColorStop(0, 'rgba(8,16,30,.5)');
    fade.addColorStop(.3, 'rgba(120,150,185,.05)');
    fade.addColorStop(.5, 'rgba(150,175,205,.08)');
    fade.addColorStop(.7, 'rgba(120,150,185,.05)');
    fade.addColorStop(1, 'rgba(8,16,30,.5)');
    ctx.globalAlpha = 1; ctx.fillStyle = fade; ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 1400; i++) {
      ctx.globalAlpha = .05;
      ctx.fillStyle = i % 2 ? '#16283e' : '#5a7ca2';
      ctx.fillRect((i * 47.3) % s, (i * 83.9) % s, 2, 1);
    }
    ctx.globalAlpha = 1;
  });
}

function tankTexture() {
  return canvasTexture(256, 256, [1, 1], (ctx, s) => {
    const g = ctx.createLinearGradient(0, 0, s, 0);
    g.addColorStop(0, '#3a2210'); g.addColorStop(.5, '#5f3c20'); g.addColorStop(1, '#3a2210');
    ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
    const bustShade = ctx.createLinearGradient(0, s * .16, 0, s * .42);
    bustShade.addColorStop(0, 'rgba(255,215,170,.08)');
    bustShade.addColorStop(.45, 'rgba(0,0,0,0)');
    bustShade.addColorStop(.72, 'rgba(20,10,4,.2)');
    bustShade.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = bustShade; ctx.fillRect(0, s * .16, s, s * .26);
    // Dobrinhas horizontais do tecido justo.
    for (let i = 0; i < 26; i++) {
      const y = (i * 37.7) % s;
      ctx.globalAlpha = .1; ctx.strokeStyle = i % 2 ? '#33200e' : '#96703f';
      ctx.lineWidth = 2 + (i % 3);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(s * .3, y + 5, s * .7, y - 5, s, y + 2);
      ctx.stroke();
    }
    for (let i = 0; i < 1800; i++) {
      ctx.globalAlpha = .045;
      ctx.fillStyle = i % 2 ? '#3a2412' : '#8a6238';
      ctx.fillRect((i * 43.7) % s, (i * 79.3) % s, 2, 1);
    }
    ctx.globalAlpha = 1;
  });
}

function leatherTexture() {
  return canvasTexture(256, 256, [2, 2], (ctx, s) => {
    ctx.fillStyle = '#3c2312'; ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 5200; i++) {
      ctx.globalAlpha = .05 + ((i * 7) % 10) / 100;
      ctx.fillStyle = i % 2 ? '#2e1a0c' : '#8f5f36';
      ctx.fillRect((i * 53.3) % s, (i * 91.7) % s, 2, 1);
    }
    ctx.strokeStyle = 'rgba(40,22,10,.35)';
    for (let i = 0; i < 40; i++) {
      ctx.globalAlpha = .25; ctx.lineWidth = 1;
      const x = (i * 67.7) % s; const y = (i * 41.3) % s;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 14 - (i % 5) * 6, y + 9); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  });
}

type MatKind = 'plaid' | 'denim' | 'hair' | 'leather' | '';
function makeMaterials() {
  const std = (kind: MatKind, params: ConstructorParameters<typeof MeshStandardMaterial>[0]) => {
    const m = new MeshStandardMaterial(params);
    m.userData['kind'] = kind;
    return m;
  };
  const hairMap = hairTexture();
  const leatherMap = leatherTexture();
  return {
    face: std('', { map: faceTexture() ?? null, roughness: .5, envMapIntensity: .55 }),
    skin: std('', { map: skinTexture() ?? null, roughness: .62, envMapIntensity: .55 }),
    skinShade: std('', { color: 0xa87452, roughness: .58, envMapIntensity: .5 }),
    hair: std('hair', { map: hairMap ?? null, roughness: .4, envMapIntensity: .95, side: DoubleSide }),
    hairSolid: std('hair', { map: hairMap ?? null, roughness: .42, envMapIntensity: .95 }),
    brow: std('', { color: 0x2e1c0e, roughness: .72 }),
    eyeWhite: std('', { color: 0xf4ede0, roughness: .16, envMapIntensity: .9 }),
    iris: std('', { color: 0x4a2a14, roughness: .12, envMapIntensity: 1.1 }),
    pupil: std('', { color: 0x0d0603, roughness: .1, envMapIntensity: 1 }),
    sparkle: std('', { color: 0xffffff, roughness: .05, emissive: 0xffffff, emissiveIntensity: .85 }),
    lips: std('', { color: 0x9a5a4c, roughness: .34, envMapIntensity: .7 }),
    lipLine: std('', { color: 0x6e352c, roughness: .5 }),
    plaid: std('plaid', { map: plaidTexture() ?? null, roughness: .88, side: DoubleSide }),
    plaidSolid: std('plaid', { map: plaidTexture() ?? null, roughness: .88 }),
    tank: std('', { map: tankTexture() ?? null, roughness: .86 }),
    tankDark: std('', { color: 0x4a2c16, roughness: .88 }),
    denim: std('denim', { map: denimTexture() ?? null, roughness: .9 }),
    denimDark: std('', { color: 0x223a56, roughness: .92 }),
    stitch: std('', { color: 0xa87f4c, roughness: .85 }),
    leather: std('leather', { map: leatherMap ?? null, roughness: .48, metalness: .04, envMapIntensity: .75 }),
    leatherDark: std('', { color: 0x4a2c16, roughness: .42, metalness: .04, envMapIntensity: .85 }),
    belt: std('leather', { color: 0xa87c5c, map: leatherMap ?? null, roughness: .38, metalness: .04, envMapIntensity: .9 }),
    sole: std('', { color: 0x20130a, roughness: .82 }),
    silver: std('', { color: 0xd8dbe0, roughness: .22, metalness: 1, envMapIntensity: 1.35 }),
    silverDark: std('', { color: 0x878e98, roughness: .34, metalness: 1, envMapIntensity: 1.1 }),
    gold: std('', { color: 0xe2cda2, roughness: .26, metalness: 1, envMapIntensity: 1.25 }),
    button: std('', { color: 0x38220f, roughness: .42 }),
    lace: std('', { color: 0x3a2412, roughness: .8 }),
  };
}
type Mats = ReturnType<typeof makeMaterials>;

// ------------------------------------------------------------- geometrias
/**
 * Tubo afunilado ao longo de curva suave (membros, dedos, costuras).
 * radius(t) = [raio no eixo ref, raio no eixo perpendicular]; para mechas
 * achatadas o eixo largo deve ser o ref (ex.: ref X = largura em X).
 */
function taperedTube(
  points: V3[], radius: (t: number) => [number, number],
  opts: { segs?: number; radial?: number; ref?: V3; uvScale?: [number, number]; uvOffset?: [number, number] } = {},
) {
  const curve = new CatmullRomCurve3(points.map(v3), false, 'catmullrom', .5);
  const segs = opts.segs ?? 18;
  const radial = opts.radial ?? 12;
  const ref = v3(opts.ref ?? [0, 0, 1]);
  const pos: number[] = []; const uv: number[] = []; const idx: number[] = [];
  const center = new Vector3(); const tangent = new Vector3();
  const normal = new Vector3(); const binormal = new Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, center);
    curve.getTangentAt(t, tangent);
    normal.copy(ref).addScaledVector(tangent, -ref.dot(tangent));
    if (normal.lengthSq() < 1e-6) normal.set(1, 0, 0).addScaledVector(tangent, -tangent.x);
    normal.normalize();
    binormal.crossVectors(tangent, normal);
    const [rn, rb] = radius(t);
    for (let j = 0; j <= radial; j++) {
      const a = j / radial * Math.PI * 2;
      const ca = Math.cos(a); const sa = Math.sin(a);
      pos.push(
        center.x + normal.x * ca * rn + binormal.x * sa * rb,
        center.y + normal.y * ca * rn + binormal.y * sa * rb,
        center.z + normal.z * ca * rn + binormal.z * sa * rb,
      );
      uv.push(
        (opts.uvOffset?.[0] ?? 0) + j / radial * (opts.uvScale?.[0] ?? 1),
        (opts.uvOffset?.[1] ?? 0) + t * (opts.uvScale?.[1] ?? 1),
      );
    }
  }
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j; const b = a + radial + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Fita larga com centro abaulado (mecha de cabelo, alça, lapela): três
 * fileiras de vértices ao longo da curva, largura dada por width(t),
 * facing definido pela normal aproximada de cada ponto.
 */
function ribbon(
  points: V3[], width: (t: number) => number,
  opts: { segs?: number; bulge?: number; normal?: (t: number) => V3; uvScale?: [number, number] } = {},
) {
  const curve = new CatmullRomCurve3(points.map(v3), false, 'catmullrom', .5);
  const segs = opts.segs ?? 22;
  const pos: number[] = []; const uv: number[] = []; const idx: number[] = [];
  const center = new Vector3(); const tangent = new Vector3();
  const nrm = new Vector3(); const side = new Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, center);
    curve.getTangentAt(t, tangent);
    nrm.copy(v3(opts.normal ? opts.normal(t) : [0, 0, 1]));
    nrm.addScaledVector(tangent, -nrm.dot(tangent)).normalize();
    side.crossVectors(tangent, nrm).normalize();
    const w = width(t) / 2;
    const bulge = (opts.bulge ?? .006) * Math.sin(Math.PI * clamp01(t * 1.06));
    for (const [off, lift, u] of [[-w, 0, 0], [0, bulge, .5], [w, 0, 1]] as const) {
      pos.push(
        center.x + side.x * off + nrm.x * lift,
        center.y + side.y * off + nrm.y * lift,
        center.z + side.z * off + nrm.z * lift,
      );
      uv.push(u * (opts.uvScale?.[0] ?? 1), t * (opts.uvScale?.[1] ?? 1));
    }
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 3; const b = a + 3;
    idx.push(a, b, a + 1, b, b + 1, a + 1, a + 1, b + 1, a + 2, b + 1, b + 2, a + 2);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Perfil lathe suavizado (cano da bota, punho, pingente, botões). */
function lathe(profile: [number, number][], opts: { segs?: number; scaleZ?: number; uvScale?: [number, number] } = {}) {
  const spline = new SplineCurve(profile.map(p => new Vector2(Math.max(.001, p[0]), p[1])));
  const points = spline.getPoints(14).map(p => new Vector2(Math.max(.001, p.x), p.y));
  const geo = new LatheGeometry(points, opts.segs ?? 32);
  if (opts.scaleZ) geo.scale(1, 1, opts.scaleZ);
  const uvAttr = geo.getAttribute('uv');
  const [su, sv] = opts.uvScale ?? [1, 1];
  for (let i = 0; i < uvAttr.count; i++) uvAttr.setXY(i, uvAttr.getX(i) * su, uvAttr.getY(i) * sv);
  geo.computeVertexNormals();
  return geo;
}

/** Esfera deformada (olho, lábio, mão, fivela) — forma esculpida. */
function sculpted(scale: V3, deform: (p: Vector3) => void, segs = 14) {
  const geo = new SphereGeometry(1, segs, Math.round(segs * .72));
  const attr = geo.getAttribute('position');
  const p = new Vector3();
  for (let i = 0; i < attr.count; i++) {
    p.fromBufferAttribute(attr, i);
    deform(p);
    attr.setXYZ(i, p.x * scale[0], p.y * scale[1], p.z * scale[2]);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Superfície paramétrica suave (camisa, cortina do cabelo, bolsos). */
function shell(
  uSegs: number, vSegs: number,
  fn: (u: number, v: number) => V3, uvScale: [number, number] = [1, 1],
) {
  const pos: number[] = []; const uv: number[] = []; const idx: number[] = [];
  for (let i = 0; i <= vSegs; i++) {
    for (let j = 0; j <= uSegs; j++) {
      const u = j / uSegs; const v = i / vSegs;
      const p = fn(u, v);
      pos.push(p[0], p[1], p[2]);
      uv.push(u * uvScale[0], v * uvScale[1]);
    }
  }
  for (let i = 0; i < vSegs; i++) {
    for (let j = 0; j < uSegs; j++) {
      const a = i * (uSegs + 1) + j; const b = a + uSegs + 1;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

type Ring = [y: number, rx: number, rz: number, zc?: number];
/**
 * Superfície de perfil elíptico fechada (cabeça, tronco, quadril):
 * anéis [y, raioX, raioZ, centroZ] interpolados com suavização;
 * deform(a, y, v, p) esculpe detalhes (busto, bumbum, maçãs...).
 * UV: u=0,5 na frente (+Z), v=0 no primeiro anel.
 */
function profileSurface(
  rings: Ring[],
  opts: {
    segs?: number; vSegs?: number; uvScale?: [number, number];
    deform?: (a: number, y: number, v: number, p: Vector3) => void;
  } = {},
) {
  const segs = opts.segs ?? 36;
  const vSegs = opts.vSegs ?? 28;
  const pos: number[] = []; const uv: number[] = []; const idx: number[] = [];
  const p = new Vector3();
  for (let i = 0; i <= vSegs; i++) {
    const v = i / vSegs;
    const ft = v * (rings.length - 1);
    const ri = Math.min(rings.length - 2, Math.floor(ft));
    const rt = ft - ri;
    const smooth = .5 - .5 * Math.cos(rt * Math.PI);
    const [y0, rx0, rz0, zc0 = 0] = rings[ri]!;
    const [y1, rx1, rz1, zc1 = 0] = rings[ri + 1]!;
    const y = lerp(y0, y1, rt);
    const rx = lerp(rx0, rx1, smooth);
    const rz = lerp(rz0, rz1, smooth);
    const zc = lerp(zc0, zc1, smooth);
    for (let j = 0; j <= segs; j++) {
      const a = j / segs * Math.PI * 2 - Math.PI; // -π..π, 0 = frente
      p.set(Math.sin(a) * rx, y, Math.cos(a) * rz + zc);
      if (opts.deform) opts.deform(a, y, v, p);
      pos.push(p.x, p.y, p.z);
      const vLin = (y - rings[0]![0]) / (rings[rings.length - 1]![0] - rings[0]![0]);
      uv.push((a / (Math.PI * 2) + .5) * (opts.uvScale?.[0] ?? 1), (1 - vLin) * (opts.uvScale?.[1] ?? 1));
    }
  }
  for (let i = 0; i < vSegs; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * (segs + 1) + j; const b = a + segs + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function mesh(geo: BufferGeometry, mat: MeshStandardMaterial, pos: V3 = [0, 0, 0], rot: V3 = [0, 0, 0], shadow = true) {
  const m = new Mesh(geo, mat);
  m.position.set(pos[0], pos[1], pos[2]);
  m.rotation.set(rot[0], rot[1], rot[2]);
  m.castShadow = shadow;
  return m;
}

// ------------------------------------------------------------------- pernas
function buildLeg(mats: Mats, side: 1 | -1) {
  const thigh = new Group();
  thigh.position.set(side * .082, -.05, 0);
  // Coxa skinny: quadríceps na frente, afunila ao joelho, leve ângulo p/ dentro.
  thigh.add(mesh(taperedTube(
    [[0, .11, 0], [side * -.002, -.06, .006], [side * -.008, -.26, .008], [side * -.012, -.42, .002]],
    t => {
      const r = lerp(.088, .05, Math.pow(t, .75)) + Math.sin(t * Math.PI) * .004;
      return [r * .94, r * 1.02];
    },
    { segs: 22, radial: 16, uvOffset: [.5, 0], uvScale: [1, 1.7] },
  ), mats.denim));
  const shin = new Group();
  shin.position.set(side * -.012, -.45, 0);
  thigh.add(shin);
  // Panturrilha com bojo atrás, tornozelo fino.
  shin.add(mesh(taperedTube(
    [[0, .03, 0], [0, -.1, -.008], [0, -.24, -.006], [0, -.38, 0]],
    t => {
      const r = lerp(.05, .03, Math.pow(t, .85)) + Math.sin(Math.min(1, t * 1.7) * Math.PI) * .007;
      return [r * .92, r];
    },
    { segs: 22, radial: 16, uvOffset: [.5, 0], uvScale: [1, 1.5] },
  ), mats.denim));
  // Costura lateral com pesponto.
  shin.add(mesh(taperedTube(
    [[side * .048, .0, -.002], [side * .046, -.16, -.004], [side * .032, -.34, 0]],
    () => [.0016, .0016], { radial: 5, segs: 14 },
  ), mats.stitch, [0, 0, 0], [0, 0, 0], false));
  // Barra do jeans sobre a bota.
  shin.add(mesh(lathe([[.034, -.375], [.038, -.355], [.037, -.335]], { segs: 22, scaleZ: .95, uvScale: [2, .3] }),
    mats.denimDark));

  // Bota marrom de cano curto: couro com brilho, cadarços, fivelas, sola.
  const boot = new Group();
  boot.position.set(0, -.4, 0); // tornozelo ~5 cm do chão
  shin.add(boot);
  boot.add(mesh(lathe(
    [[.046, -.025], [.05, .02], [.052, .08], [.054, .13], [.057, .16]],
    { segs: 22, scaleZ: .94, uvScale: [2, 1] },
  ), mats.leather));
  // Borda superior do cano.
  const rim = mesh(new TorusGeometry(.056, .006, 10, 30), mats.leatherDark, [0, .158, 0], [Math.PI / 2, 0, 0]);
  rim.scale.set(1, .94, 1);
  boot.add(rim);
  // Língua sob os cadarços.
  boot.add(mesh(ribbon(
    [[0, .0, .052], [0, .07, .056], [0, .15, .052]],
    t => lerp(.05, .042, t), { segs: 12, bulge: .005, uvScale: [1.4, 1] },
  ), mats.leatherDark, [0, 0, 0], [0, 0, 0], false));
  // Pé: calcanhar à biqueira amendoada.
  boot.add(mesh(taperedTube(
    [[0, .02, -.068], [0, .0, -.01], [0, -.008, .07], [0, -.014, .135], [0, -.018, .172]],
    t => [lerp(.04, .019, Math.pow(t, 2)), lerp(.046, .027, Math.pow(t, 1.7))],
    { ref: [0, 1, 0], segs: 20, radial: 16, uvScale: [2, 1] },
  ), mats.leather));
  // Sola grossa + salto bloco.
  const sole = mesh(lathe([[.001, 0], [.05, 0], [.056, .01], [.054, .02], [.001, .022]], { segs: 24 }),
    mats.sole, [0, -.052, .042]);
  sole.scale.set(.94, 1, 2.25);
  boot.add(sole);
  const heel = mesh(lathe([[.001, 0], [.044, 0], [.048, .032], [.001, .042]], { segs: 22 }),
    mats.sole, [0, -.052, -.058]);
  heel.scale.set(1, 1, 1.1);
  boot.add(heel);
  // Cadarços cruzados com ilhoses.
  for (let i = 0; i < 5; i++) {
    const y = .018 + i * .03;
    for (const d of [-1, 1]) {
      boot.add(mesh(taperedTube(
        [[-d * .026, y, .05], [0, y + .013, .06], [d * .026, y + .026, .05]],
        () => [.0038, .0038], { radial: 6, segs: 8 },
      ), mats.lace, [0, 0, 0], [0, 0, 0], false));
      boot.add(mesh(sculpted([.004, .004, .0025], () => {}, 8), mats.silverDark,
        [d * .028, y + .026, .048], [0, 0, 0], false));
    }
  }
  // Tira com fivela retangular no tornozelo.
  const strap = mesh(new TorusGeometry(.053, .008, 10, 30), mats.leatherDark, [0, .045, 0], [Math.PI / 2, 0, 0]);
  strap.scale.set(1, .94, 1);
  boot.add(strap);
  const buckle = mesh(new TorusGeometry(.017, .0045, 8, 4), mats.silver, [side * .058, .045, 0], [0, Math.PI / 2, Math.PI / 4], false);
  buckle.scale.set(1, 1.3, 1);
  boot.add(buckle);
  return { thigh, shin };
}

// ------------------------------------------------------------------- braços
function buildArm(mats: Mats, side: 1 | -1) {
  const shoulder = new Group();
  shoulder.position.set(side * .168, .418, 0);
  // Manga xadrez: ombro arredondado descendo até o cotovelo.
  shoulder.add(mesh(taperedTube(
    [[side * -.07, .055, 0], [side * -.02, .005, .002], [side * .012, -.1, .006], [side * .03, -.22, .012]],
    t => {
      const r = lerp(.06, .043, Math.pow(t, .6)) + Math.sin(Math.min(1, t * 2.4) * Math.PI) * .007;
      return [r, r * .95];
    },
    { segs: 20, radial: 14, uvScale: [2.2, 1.5] },
  ), mats.plaidSolid));
  // Dobra do ombro (costura da cava).
  shoulder.add(mesh(taperedTube(
    [[side * -.028, .052, .04], [side * -.01, .01, .056], [side * .004, -.05, .05]],
    () => [.0022, .0022], { radial: 5, segs: 10 },
  ), mats.stitch, [0, 0, 0], [0, 0, 0], false));

  const elbow = new Group();
  elbow.position.set(side * .033, -.238, .013);
  shoulder.add(elbow);
  // Manga enrolada: punho grosso com duas dobras e interior mais escuro.
  elbow.add(mesh(lathe(
    [[.04, .045], [.052, .02], [.055, -.008], [.05, -.034], [.043, -.05]],
    { segs: 26, uvScale: [2.6, .55] },
  ), mats.plaidSolid));
  const fold = mesh(new TorusGeometry(.051, .006, 10, 28), mats.plaidSolid, [0, -.012, 0], [Math.PI / 2, 0, 0]);
  elbow.add(fold);
  elbow.add(mesh(lathe([[.041, -.048], [.038, -.062]], { segs: 22 }), mats.tankDark));
  // Cotovelo + antebraço com bojo, afunilando ao pulso fino.
  elbow.add(mesh(sculpted([.033, .038, .035], () => {}), mats.skin, [0, -.052, -.01]));
  elbow.add(mesh(taperedTube(
    [[0, -.035, 0], [side * -.002, -.115, .014], [side * -.005, -.185, .028], [side * -.007, -.232, .038]],
    t => {
      const r = lerp(.04, .023, Math.pow(t, .8)) + Math.sin(Math.min(1, t * 1.7) * Math.PI) * .0045;
      return [r * .9, r];
    },
    { segs: 20, radial: 14, uvScale: [1.4, 1.4] },
  ), mats.skin));
  // Mão proporcional: palma esculpida, dedos afunilados e polegar.
  const hand = new Group();
  hand.position.set(side * -.007, -.24, .04);
  hand.rotation.x = .12;
  elbow.add(hand);
  hand.add(mesh(sculpted([.024, .046, .013], p => {
    p.x *= 1 - .2 * smoothstep(.1, 1, -p.y);
    p.z += .14 * smoothstep(0, 1, -p.y);
  }), mats.skin, [0, -.032, 0]));
  const fingerLen = [.04, .047, .043, .034];
  fingerLen.forEach((len, i) => {
    const x = (i - 1.5) * .0145;
    hand.add(mesh(taperedTube(
      [[x, -.072, .005], [x * 1.04, -.072 - len * .55, .011], [x * 1.08, -.072 - len, .02]],
      t => { const r = lerp(.0088, .0046, t) * (1 + .12 * Math.sin(t * Math.PI)); return [r, r * .92]; },
      { radial: 9, segs: 12 },
    ), mats.skin, [0, 0, 0], [0, 0, 0], false));
  });
  hand.add(mesh(taperedTube(
    [[side * -.024, -.036, .012], [side * -.04, -.066, .026], [side * -.043, -.096, .038]],
    t => { const r = lerp(.0084, .004, t); return [r, r * .92]; },
    { radial: 9, segs: 12 },
  ), mats.skin, [0, 0, 0], [0, 0, 0], false));
  return { shoulder, elbow };
}

// ------------------------------------------------------------------- cabeça
function buildHead(mats: Mats) {
  const head = new Group();
  head.position.set(0, .5, .004);
  // Rosto oval: testa suave, maçãs, mandíbula afunilada, queixo definido.
  // Anéis de cima (v=0) para baixo (v=1); textura do rosto acompanha.
  const face = profileSurface([
    [.245, .001, .001, -.006],
    [.238, .04, .044, -.007],
    [.222, .064, .07, -.007],
    [.2, .076, .083, -.006],
    [.176, .081, .088, -.004],
    [.154, .082, .089, -.002],
    [.132, .081, .087, 0],
    [.116, .079, .085, .001],
    [.098, .077, .082, .001],
    [.08, .072, .077, .002],
    [.062, .065, .071, .003],
    [.046, .059, .065, .004],
    [.03, .05, .056, .005],
    [.016, .038, .045, .006],
    [.002, .021, .032, .005],
    [-.018, .018, .027, .002],
    [-.04, .02, .028, 0],
  ], {
    segs: 44, vSegs: 40,
    deform: (a, y, _v, p) => {
      const front = Math.max(0, Math.cos(a));
      const sideA = Math.abs(a);
      // Maçãs do rosto.
      const cheek = gauss(y - .094, .026) * gauss(sideA - .78, .42);
      p.x *= 1 + .045 * cheek;
      p.z += .004 * cheek * front;
      // Cavidade suave dos olhos e sobrancelha levemente projetada.
      p.z -= .0032 * gauss(y - .124, .02) * gauss(sideA - .42, .3) * front;
      p.z += .0022 * gauss(y - .152, .014) * gauss(sideA - .45, .45) * front;
      // Têmporas estreitam, mandíbula marca antes do queixo.
      p.x *= 1 - .03 * gauss(y - .168, .03) * gauss(sideA - 1.25, .5);
      p.x *= 1 + .05 * gauss(y - .045, .02) * gauss(sideA - 1.05, .45);
      // Queixo projetado e frente do rosto levemente achatada.
      p.z += .006 * gauss(y - .018, .02) * gauss(a, .5);
      if (front > 0) p.z *= 1 - .035 * front * gauss(y - .1, .09);
    },
  });
  head.add(mesh(face, mats.face));

  for (const side of [1, -1] as const) {
    // Olho grande amendoado: branco, íris castanha, pupila e brilho.
    const eye = new Group();
    eye.position.set(side * .0325, .123, .0745);
    eye.rotation.y = side * .24;
    head.add(eye);
    eye.add(mesh(sculpted([.0175, .0105, .0075], p => {
      p.y *= 1 - .38 * Math.pow(Math.abs(p.x), 1.6);
      p.z *= 1 - .3 * Math.abs(p.x);
    }, 28), mats.eyeWhite, [0, 0, 0], [0, 0, 0], false));
    eye.add(mesh(sculpted([.0078, .0078, .0038], () => {}, 22), mats.iris, [0, .0005, .0058], [0, 0, 0], false));
    eye.add(mesh(sculpted([.0036, .0036, .0022], () => {}, 16), mats.pupil, [0, .0005, .009], [0, 0, 0], false));
    eye.add(mesh(sculpted([.002, .002, .0012], () => {}, 10), mats.sparkle, [-.003, .0035, .0112], [0, 0, 0], false));
    eye.add(mesh(sculpted([.0011, .0011, .0008], () => {}, 8), mats.sparkle, [.0035, -.0028, .0108], [0, 0, 0], false));
    // Pálpebra superior com delineado e cílios no canto externo.
    eye.add(mesh(taperedTube(
      [[-side * .016, .002, .004], [-side * .006, .0095, .007], [side * .007, .009, .0065], [side * .017, .001, .003]],
      t => { const r = .0026 * Math.sin(Math.PI * clamp01(.1 + t * .85)); return [r, r * 1.25]; },
      { radial: 7, segs: 16 },
    ), mats.brow, [0, 0, 0], [0, 0, 0], false));
    for (let i = 0; i < 5; i++) {
      const t = i / 4;
      const lx = side * lerp(.004, .016, t);
      const ly = .0085 - .005 * t;
      eye.add(mesh(taperedTube(
        [[lx, ly, .006], [lx + side * .0035, ly + .0055, .0045]],
        tt => { const r = lerp(.0015, .0005, tt); return [r, r]; },
        { radial: 5, segs: 5 },
      ), mats.brow, [0, 0, 0], [0, 0, 0], false));
    }
    // Pálpebra inferior delicada.
    eye.add(mesh(taperedTube(
      [[-side * .014, -.003, .004], [0, -.009, .006], [side * .015, -.0025, .003]],
      t => { const r = .0017 * Math.sin(Math.PI * clamp01(.12 + t * .8)); return [r, r]; },
      { radial: 6, segs: 14 },
    ), mats.skinShade, [0, 0, 0], [0, 0, 0], false));
    // Sobrancelha arqueada em relevo sobre a pintada.
    head.add(mesh(taperedTube(
      [[side * .011, .145, .083], [side * .033, .152, .085], [side * .056, .148, .075], [side * .068, .141, .063]],
      t => {
        const r = lerp(.003, .0011, t) * (.55 + .45 * Math.sin(Math.PI * clamp01(t * 1.2)));
        return [r * .65, r * 1.45];
      },
      { radial: 8, segs: 18 },
    ), mats.brow, [0, 0, 0], [0, 0, 0], false));
    // Orelha (quase toda sob o cabelo).
    head.add(mesh(sculpted([.009, .021, .015], p => { p.x *= .75 + .25 * p.y; }, 20),
      mats.skin, [side * .079, .108, -.004], [0, 0, side * -.08], false));
  }

  // Nariz pequeno: ponte, ponta arredondada e asas.
  head.add(mesh(taperedTube(
    [[0, .142, .072], [0, .118, .078], [0, .098, .083], [0, .084, .081], [0, .077, .077]],
    t => [lerp(.003, .005, Math.pow(t, 1.4)), lerp(.0022, .0038, t)],
    { ref: [1, 0, 0], radial: 12, segs: 18 },
  ), mats.skinShade, [0, 0, 0], [0, 0, 0], false));
  for (const side of [1, -1] as const) {
    head.add(mesh(sculpted([.006, .004, .0045], () => {}, 12), mats.skinShade,
      [side * .008, .078, .076], [0, side * .3, 0], false));
  }
  // Lábios com volume e cor natural + linha da boca.
  head.add(mesh(sculpted([.0225, .007, .006], p => {
    p.y += .22 * Math.abs(p.x) - .1 * gauss(p.x, .25);
    p.z *= 1 - .35 * Math.pow(Math.abs(p.x), 2);
  }, 24), mats.lips, [0, .0565, .064], [0, 0, 0], false));
  head.add(mesh(sculpted([.019, .0055, .0058], p => {
    p.y -= .14 * Math.abs(p.x);
    p.z *= 1 - .3 * Math.pow(Math.abs(p.x), 2);
  }, 24), mats.lips, [0, .045, .0645], [0, 0, 0], false));
  head.add(mesh(taperedTube(
    [[-.021, .0515, .067], [0, .0505, .0705], [.021, .0515, .067]],
    t => { const r = .0016 * Math.sin(Math.PI * clamp01(.08 + t * .84)); return [r, r]; },
    { radial: 6, segs: 16 },
  ), mats.lipLine, [0, 0, 0], [0, 0, 0], false));

  // Cabelo sobre o crânio: calota contínua com franja reta de fios
  // sobre a testa (sem cobrir os olhos), laterais cobrindo as orelhas
  // e descendo até os ombros, onde a cortina do torso continua a massa.
  const capBottom = (absA: number) => keys([
    [0, .18], [.5, .176], [.72, .1], [.95, -.01], [1.3, -.055], [2.2, -.075], [Math.PI, -.085],
  ], absA);
  const cap = shell(48, 26, (u, v) => {
    const a = u * Math.PI * 2 - Math.PI;
    const absA = Math.abs(a);
    const yTop = .258;
    const yBot = capBottom(absA) + (absA < .6 ? .006 * Math.sin(a * 21 + 1.2) : .01 * Math.sin(a * 9));
    const y = lerp(yTop, yBot, Math.pow(v, .88));
    const rx = keys([[-.09, .116], [0, .102], [.08, .097], [.15, .094], [.2, .088], [.23, .073], [.26, .02]], y);
    const rz = keys([[-.09, .116], [0, .108], [.08, .104], [.15, .101], [.2, .095], [.23, .079], [.26, .022]], y);
    const wave = 1 + .018 * Math.sin(a * 15 + v * 7) * v + .01 * Math.sin(v * 16 - absA * 4) * smoothstep(.3, .8, v);
    return [
      Math.sin(a) * rx * wave,
      y,
      -.008 + Math.cos(a) * rz * wave,
    ];
  }, [3, 1.5]);
  head.add(mesh(cap, mats.hair));
  // Coroa do cabelo fechando o topo da calota.
  head.add(mesh(sculpted([.068, .026, .074], p => { p.y *= 1 - .25 * Math.abs(p.x); }, 22),
    mats.hairSolid, [0, .23, -.01]));
  // Fios largos e sobrepostos da franja, pontas em alturas naturais.
  for (let i = 0; i < 8; i++) {
    const fx = -.049 + i * .014;
    const tipY = .158 + Math.abs(Math.sin(i * 2.7 + .6)) * .012;
    head.add(mesh(ribbon(
      [[fx * .72, .24, .052], [fx * .95, .208, .086], [fx, tipY + .02, .094], [fx * 1.04, tipY, .092]],
      t => lerp(.03, .021, Math.pow(t, 1.6)),
      { segs: 18, bulge: .004, uvScale: [.5, .8] },
    ), mats.hair, [0, 0, 0], [0, 0, 0], false));
  }
  // Mechas laterais emoldurando o rosto até os ombros.
  for (const side of [1, -1] as const) {
    for (const [inset, len, wid] of [[0, 1, .054], [.032, .82, .044]] as const) {
      const pts: V3[] = [];
      for (let i = 0; i <= 5; i++) {
        const t = i / 5;
        pts.push([
          side * (lerp(.062 - inset, .096 - inset * .6, Math.sin(Math.min(1, t * 1.25) * Math.PI * .52))
            + .008 * Math.sin(t * 9 + side)),
          lerp(.2, .2 - .27 * len, t),
          lerp(.045, .038, t) + .008 * Math.cos(t * 8),
        ]);
      }
      head.add(mesh(ribbon(pts, t => wid * (1 - .55 * Math.pow(t, 1.7)),
        { segs: 24, bulge: .012, uvScale: [.7, 1.4], normal: () => [side * .55, 0, .85] }), mats.hair));
    }
  }
  return head;
}

// ------------------------------------------------------------------- corpo
/** Funde meshes diretos de cada grupo por material (animação intacta). */
function mergeStatic(group: Group) {
  for (const child of [...group.children]) {
    if ((child as Group).isGroup) mergeStatic(child as Group);
  }
  const byMaterial = new Map<MeshStandardMaterial, Mesh[]>();
  for (const child of group.children) {
    const m = child as Mesh;
    if (m.isMesh) {
      const list = byMaterial.get(m.material as MeshStandardMaterial) ?? [];
      list.push(m);
      byMaterial.set(m.material as MeshStandardMaterial, list);
    }
  }
  for (const [material, meshes] of byMaterial) {
    if (meshes.length < 2) continue;
    const geos = meshes.map(m => {
      m.updateMatrix();
      return m.geometry.clone().applyMatrix4(m.matrix);
    });
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    const combined = new Mesh(merged, material);
    combined.castShadow = meshes.some(m => m.castShadow);
    for (const m of meshes) group.remove(m);
    group.add(combined);
  }
}

export type PartnerRig = {
  root: Group; hips: Group; torso: Group; head: Group;
  hairBack: Group; locks: Group;
  thighL: Group; thighR: Group; shinL: Group; shinR: Group;
  shoulderL: Group; shoulderR: Group; elbowL: Group; elbowR: Group;
};

export function buildPartner(): PartnerRig {
  const mats = makeMaterials();
  const root = new Group();
  root.scale.setScalar(.97);

  const hips = new Group();
  hips.position.y = .94;
  root.add(hips);
  // Quadril de jeans: cintura fina, quadril curvo, bumbum e virilha.
  hips.add(mesh(profileSurface([
    [.145, .128, .094, 0],
    [.1, .14, .1, 0],
    [.04, .156, .11, -.002],
    [-.03, .161, .114, -.004],
    [-.085, .15, .106, -.002],
    [-.125, .138, .1, 0],
    [-.17, .115, .088, 0],
  ], {
    segs: 44, vSegs: 32, uvScale: [1, 1.1],
    deform: (a, y, _v, p) => {
      const back = Math.max(0, -Math.cos(a));
      const front = Math.max(0, Math.cos(a));
      p.z -= .008 * back * gauss(y + .045, .075) * gauss(Math.abs(Math.abs(a) - 2.55), .8); // bumbum
      p.z *= 1 - .07 * front * gauss(y, .12); // frente mais plana
      p.y += .038 * smoothstep(-.08, -.18, y) * gauss(a, .6); // separação das pernas
      p.y += .038 * smoothstep(-.08, -.18, y) * gauss(Math.PI - Math.abs(a), .55);
    },
  }), mats.denim));
  // Bolsos dianteiros: abertura curva com pesponto.
  for (const side of [1, -1] as const) {
    hips.add(mesh(taperedTube(
      [[side * .048, .082, .1], [side * .095, .062, .093], [side * .132, .018, .07]],
      () => [.0024, .0024], { radial: 6, segs: 14 },
    ), mats.stitch, [0, 0, 0], [0, 0, 0], false));
  }
  // Braguilha e botão do jeans.
  hips.add(mesh(taperedTube(
    [[0, .085, .104], [0, .04, .107], [0, -.005, .104]],
    () => [.0022, .0022], { radial: 6, segs: 12 },
  ), mats.stitch, [0, 0, 0], [0, 0, 0], false));
  hips.add(mesh(lathe([[.001, 0], [.009, .002], [.009, .006], [.001, .008]], { segs: 16 }),
    mats.silverDark, [0, .098, .102], [Math.PI / 2, 0, 0], false));

  // Cinto de couro marrom com fivela grande redonda prateada trabalhada.
  hips.add(mesh(profileSurface([
    [.152, .134, .098, 0],
    [.128, .143, .104, 0],
    [.1, .145, .106, 0],
    [.078, .14, .102, 0],
  ], { segs: 40, vSegs: 10, uvScale: [3, .5] }), mats.belt));
  for (const x of [-.104, -.05, .05, .104]) {
    const z = Math.abs(x) > .1 ? .052 : .098;
    hips.add(mesh(taperedTube(
      [[x, .07, z], [x, .115, z + .008], [x, .158, z]],
      () => [.009, .004], { radial: 8, segs: 8 },
    ), mats.denimDark, [0, 0, 0], [0, 0, 0], false));
  }
  const buckle = new Group();
  buckle.position.set(0, .115, .104);
  hips.add(buckle);
  buckle.add(mesh(sculpted([.041, .038, .009], p => {
    p.z *= 1 - .5 * Math.pow(Math.abs(p.x), 2) - .5 * Math.pow(Math.abs(p.y), 2);
  }, 36), mats.silverDark, [0, 0, .002]));
  const buckleRing = mesh(new TorusGeometry(.042, .0075, 12, 44), mats.silver, [0, 0, .007]);
  buckleRing.scale.set(1, .92, 1);
  buckle.add(buckleRing);
  const buckleInner = mesh(new TorusGeometry(.027, .003, 8, 38), mats.silver, [0, 0, .011], [0, 0, 0], false);
  buckleInner.scale.set(1, .92, 1);
  buckle.add(buckleInner);
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2;
    buckle.add(mesh(sculpted([.0038, .0038, .003], () => {}, 8), mats.silver,
      [Math.cos(a) * .0345, Math.sin(a) * .0315, .011], [0, 0, 0], false));
  }
  buckle.add(mesh(sculpted([.0105, .0105, .0065], () => {}, 20), mats.silver, [0, 0, .011], [0, 0, 0], false));

  const legL = buildLeg(mats, 1); hips.add(legL.thigh);
  const legR = buildLeg(mats, -1); hips.add(legR.thigh);

  const torso = new Group();
  torso.position.y = .05;
  hips.add(torso);
  // Regata marrom justa: cintura, busto com bojo e sombra sob o busto.
  torso.add(mesh(profileSurface([
    [.415, .096, .07, .002],
    [.38, .116, .084, .002],
    [.335, .126, .09, .002],
    [.295, .132, .094, .003],
    [.24, .12, .086, .002],
    [.16, .11, .08, .001],
    [.08, .109, .079, 0],
    [0, .116, .084, 0],
    [-.07, .122, .088, 0],
  ], {
    segs: 44, vSegs: 36, uvScale: [1, 1.2],
    deform: (a, y, _v, p) => {
      const front = Math.max(0, Math.cos(a));
      // Dois bojos com vale central suave.
      const bust = gauss(y - .288, .064) * gauss(Math.abs(Math.abs(a) - .48), .56);
      p.z += .033 * bust * front;
      p.z -= .006 * gauss(y - .3, .05) * gauss(a, .22) * front;
      p.z -= .008 * gauss(y - .225, .03) * front; // sob o busto
      p.x *= 1 + .03 * gauss(y - .29, .07);
    },
  }), mats.tank));
  // Pele do colo acima do decote.
  torso.add(mesh(profileSurface([
    [.505, .04, .036, .004],
    [.475, .062, .052, .004],
    [.44, .084, .066, .003],
    [.4, .098, .074, .002],
    [.36, .104, .078, .002],
  ], { segs: 36, vSegs: 22, uvScale: [1.6, 1] }), mats.skin));
  // Decote em V com acabamento e alças largas sobre os ombros.
  for (const side of [1, -1] as const) {
    torso.add(mesh(taperedTube(
      [[side * .088, .442, .052], [side * .052, .398, .09], [0, .358, .104]],
      t => { const r = lerp(.0075, .0055, t); return [r * .6, r * 1.5]; },
      { radial: 8, segs: 16 },
    ), mats.tankDark, [0, 0, 0], [0, 0, 0], false));
    torso.add(mesh(ribbon(
      [[side * .09, .44, .054], [side * .104, .482, .012], [side * .098, .455, -.048]],
      () => .04, { segs: 16, bulge: .004, normal: () => [0, 1, .25], uvScale: [.8, .8] },
    ), mats.tank, [0, 0, 0], [0, 0, 0], false));
  }
  // Bainha da regata sobre o cinto.
  torso.add(mesh(profileSurface([
    [-.012, .119, .086, 0],
    [-.045, .124, .09, 0],
    [-.072, .123, .089, 0],
  ], { segs: 36, vSegs: 8, uvScale: [2, .4] }), mats.tankDark));
  // Colar delicado com pingente em gota.
  torso.add(mesh(taperedTube(
    [[-.042, .478, .038], [-.04, .44, .072], [0, .408, .094], [.04, .44, .072], [.042, .478, .038]],
    () => [.0018, .0018], { radial: 6, segs: 28 },
  ), mats.gold, [0, 0, 0], [0, 0, 0], false));
  torso.add(mesh(lathe([[.001, -.011], [.0048, -.005], [.0058, .002], [.0024, .008], [.001, .01]], { segs: 14 }),
    mats.gold, [0, .4, .095], [0, 0, 0], false));

  // Camisa xadrez aberta: casca com caimento, dobras verticais, bainha
  // sobre o quadril, frentes soltas e ombros inclinados fechando no colo.
  const shirtPoint = (u: number, v: number): V3 => {
    const open = lerp(.72, .52, Math.pow(v, .8)); // abertura frontal
    const a = lerp(open, Math.PI * 2 - open, u);
    const y = lerp(-.165, .462, Math.pow(v, .96))
      + .008 * Math.sin(a * 6 + 1.1) * (1 - smoothstep(0, .14, v)) // bainha ondulada
      - .052 * smoothstep(.84, 1, v) * Math.pow(Math.abs(Math.sin(a)), 1.7); // ombro
    const rx = keys([[0, .174], [.18, .166], [.42, .152], [.62, .157], [.8, .158], [1, .138]], v);
    const rz = keys([[0, .14], [.18, .132], [.42, .114], [.62, .117], [.8, .118], [1, .105]], v);
    const edge = Math.min(u, 1 - u);
    const flare = (1 - smoothstep(0, .13, edge)) * Math.pow(1 - v, 1.4);
    const fold = .004 * Math.sin(a * 9 + v * 3.5) * (1 - v * .45)
      + .0035 * Math.sin(a * 19 - v * 7) * (1 - v * .6)
      + .004 * Math.sin(a * 5 - 1.2) * smoothstep(.55, .95, v);
    const r = 1 + fold / .15 + flare * .16;
    return [
      Math.sin(a) * rx * r,
      y + flare * .03,
      Math.cos(a) * rz * r + flare * .045,
    ];
  };
  torso.add(mesh(shell(48, 30, shirtPoint, [6.5, 3.4]), mats.plaid));
  // Vistas das frentes (placket) e botões.
  for (const side of [1, -1] as const) {
    const edgePts: V3[] = [];
    for (let i = 0; i <= 10; i++) {
      const v = i / 10;
      edgePts.push(shirtPoint(side > 0 ? .004 : .996, v));
    }
    torso.add(mesh(ribbon(edgePts, () => .026,
      { segs: 36, bulge: .004, normal: () => [side * .45, 0, 1], uvScale: [.8, 2.6] }),
      mats.plaid, [0, 0, 0], [0, 0, 0], false));
    if (side < 0) {
      for (const v of [.16, .36, .56, .76]) {
        const p = shirtPoint(.996, v);
        torso.add(mesh(lathe([[.001, 0], [.0095, .002], [.0095, .006], [.001, .008]], { segs: 14 }),
          mats.button, [p[0] - .004, p[1], p[2] + .008], [Math.PI / 2, 0, 0], false));
      }
    }
  }
  // Bolso no peito esquerdo com tampa e botão, seguindo a curva.
  torso.add(mesh(shell(12, 12, (u, v) => {
    const a = lerp(.72, 1.22, u);
    const y = lerp(.335, .238, v) - .012 * Math.sin(u * Math.PI) * v;
    const r = .151 + .003 * Math.sin(u * Math.PI) * Math.sin(v * Math.PI);
    return [Math.sin(a) * r, y, Math.cos(a) * r * .74 + .007];
  }, [.7, .7]), mats.plaid, [0, 0, 0], [0, 0, 0], false));
  torso.add(mesh(shell(12, 5, (u, v) => {
    const a = lerp(.7, 1.24, u);
    const y = lerp(.362, .332, v);
    return [Math.sin(a) * .153, y, Math.cos(a) * .153 * .74 + .009];
  }, [.7, .25]), mats.plaid, [0, 0, 0], [0, 0, 0], false));
  torso.add(mesh(lathe([[.001, 0], [.008, .002], [.008, .005], [.001, .007]], { segs: 12 }),
    mats.button, [.121, .344, .082], [Math.PI / 2 - .3, .5, 0], false));
  // Gola: faixa atrás/lados e lapelas dobradas na frente.
  torso.add(mesh(shell(44, 8, (u, v) => {
    const a = lerp(.46, Math.PI * 2 - .46, u);
    const r = lerp(.1, .12, v) + .003 * Math.sin(a * 8);
    return [Math.sin(a) * r, lerp(.448, .502, v) - .028 * Math.max(0, Math.cos(a)), Math.cos(a) * r * .8];
  }, [2.2, .35]), mats.plaid, [0, 0, 0], [0, 0, 0], false));
  for (const side of [1, -1] as const) {
    torso.add(mesh(shell(9, 9, (u, v) => {
      const x = side * lerp(.042, .096, u);
      const y = lerp(.488, .42, v) - .02 * u * v;
      const z = lerp(.056, .08, u) + .01 * Math.sin(v * Math.PI);
      return [x, y, z];
    }, [.5, .5]), mats.plaid, [0, 0, 0], [0, 0, 0], false));
  }

  const armL = buildArm(mats, 1); torso.add(armL.shoulder);
  const armR = buildArm(mats, -1); torso.add(armR.shoulder);

  // Pescoço contínuo com o colo.
  torso.add(mesh(taperedTube(
    [[0, .445, .006], [0, .5, .008], [0, .548, .01]],
    t => { const r = lerp(.044, .037, t); return [r * .92, r]; },
    { segs: 14, radial: 18, uvScale: [1.4, 1] },
  ), mats.skin));

  const head = buildHead(mats);
  torso.add(head);

  // Cortina de cabelo das costas/laterais: massa ondulada contínua da
  // cabeça até a cintura, com mechas largas sobrepostas na superfície.
  const hairBack = new Group();
  hairBack.position.set(0, .56, -.01);
  torso.add(hairBack);
  const curtainPoint = (u: number, v: number, lift = 0): V3 => {
    const a = lerp(.78, Math.PI * 2 - .78, u); // laterais + costas
    const absA = Math.min(a, Math.PI * 2 - a);
    const yBot = keys([[.78, -.27], [1.3, -.38], [2.0, -.47], [Math.PI, -.5]], absA)
      + .03 * Math.sin(a * 7 + 1.6);
    const y = lerp(.145, yBot, Math.pow(v, .92));
    const rx = keys([[-.58, .152], [-.4, .168], [-.22, .163], [-.08, .138], [.05, .1], [.16, .088]], y) + lift;
    const rz = keys([[-.58, .126], [-.4, .138], [-.22, .136], [-.08, .122], [.05, .104], [.16, .094]], y) + lift;
    const wave = .009 * Math.sin(v * 13 - absA * 3.2) * smoothstep(.12, .45, v)
      + .0035 * Math.sin(a * 34 + v * 9) * v;
    const sway = .012 * Math.sin(y * 16 + absA * 2.4) * smoothstep(.25, .7, v);
    return [
      Math.sin(a) * (rx + wave) + sway * Math.cos(a),
      y,
      -.012 + Math.cos(a) * (rz + wave),
    ];
  };
  hairBack.add(mesh(shell(44, 30, (u, v) => curtainPoint(u, v), [3.2, 2.4]), mats.hair));
  // Camada interna mais escura nas pontas (profundidade entre mechas).
  hairBack.add(mesh(shell(48, 20, (u, v) => curtainPoint(u, lerp(.55, 1.015, v), -.012), [3.2, 1.2]),
    mats.hair));
  // Mechas largas seguindo a onda sobre a cortina.
  for (let i = 0; i < 13; i++) {
    const u0 = .04 + i * .077;
    const pts: V3[] = [];
    for (let j = 0; j <= 6; j++) {
      const v = j / 6;
      const p = curtainPoint(u0 + .012 * Math.sin(v * 9 + i * 2.1), v * .995, .004);
      pts.push(p);
    }
    const aMid = lerp(.78, Math.PI * 2 - .78, u0);
    hairBack.add(mesh(ribbon(pts,
      t => .072 * (1 - .6 * Math.pow(t, 1.8)) * (.55 + .45 * smoothstep(0, .16, t)),
      {
        segs: 28, bulge: .01, uvScale: [.55, 2.2],
        normal: () => [Math.sin(aMid), 0, Math.cos(aMid)],
      }), mats.hair));
  }
  // Mechas da frente sobre ombros e peito: largas, onduladas e
  // sobrepostas, com pontas afuniladas naturais (sem tentáculos).
  const locks = new Group();
  torso.add(locks);
  for (const side of [1, -1] as const) {
    const strands: [number, number, number, number][] = side > 0
      // [deslocamento lateral, comprimento, largura, avanço frontal]
      ? [[0, .48, .074, .092], [.045, .41, .06, .1], [.082, .32, .047, .094]]
      : [[0, .4, .07, .082], [.045, .34, .056, .088], [.082, .27, .044, .084]];
    strands.forEach(([inset, len, wid, front], si) => {
      const pts: V3[] = [];
      for (let i = 0; i <= 6; i++) {
        const t = i / 6;
        const sway = .009 * Math.sin(t * 8.2 + side * 1.6 + si * 1.9);
        pts.push([
          side * (lerp(.092 - inset, .17 - inset, Math.sin(Math.min(1, t * 1.3) * Math.PI * .54)) + sway),
          lerp(.585, .585 - len, t),
          lerp(.03, front, Math.sin(Math.min(1, t * 1.5) * Math.PI * .5)) + .009 * Math.cos(t * 9 + si),
        ]);
      }
      locks.add(mesh(ribbon(pts,
        t => wid * (1 - .45 * Math.pow(t, 1.6)) * (1 - .5 * smoothstep(.78, 1, t)) * (.6 + .4 * smoothstep(0, .14, t)),
        { segs: 26, bulge: .005, uvScale: [.55, 2.2] }), mats.hair));
    });
  }

  mergeStatic(root);
  return {
    root, hips, torso, head, hairBack, locks,
    thighL: legL.thigh, thighR: legR.thigh, shinL: legL.shin, shinR: legR.shin,
    shoulderL: armL.shoulder, shoulderR: armR.shoulder, elbowL: armL.elbow, elbowR: armR.elbow,
  };
}
