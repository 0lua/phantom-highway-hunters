// Texturas procedurais em canvas (geradas uma vez, custo zero por quadro):
// grama/terra, asfalto com remendos e rachaduras, tábuas de madeira, tijolo,
// telha, siding, pedra e trilha de terra.
//
// Cada textura de cor ganha um mapa de rugosidade derivado da luminância
// (guardado em userData.roughnessMap) e é reusada como bumpMap pelos
// materiais do mundo: a lanterna/lua rasante revela relevo e variação de
// brilho em vez de superfícies chapadas de cor única.
import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';
import type { Palette } from './palette';
import { seeded } from '../sim/world';

export type TextureSet = Record<'ground' | 'asphalt' | 'wood' | 'brick' | 'shingle' | 'siding' | 'stone' | 'dirt' | 'gravel', CanvasTexture>;

/** Rugosidade a partir da luminância: áreas claras (poeira, argamassa,
 *  pedra exposta) mais ásperas; áreas escuras (alcatrão, veio, sombra de
 *  junta) um pouco mais lisas e com leve sheen sob luz rasante. */
function deriveRoughness(source: HTMLCanvasElement, repeat: [number, number]) {
  const size = 256;
  const canvas = document.createElement('canvas'); canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.drawImage(source, 0, 0, size, size);
    const image = ctx.getImageData(0, 0, size, size);
    const data = image.data;
    for (let i = 0; i < data.length; i += 4) {
      const lum = ((data[i] ?? 0) * .2126 + (data[i + 1] ?? 0) * .7152 + (data[i + 2] ?? 0) * .0722) / 255;
      const rough = Math.round(150 + lum * 100); // .59 .. .98
      data[i] = rough; data[i + 1] = rough; data[i + 2] = rough; data[i + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
  }
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(...repeat);
  texture.anisotropy = 4;
  return texture;
}

function canvasTexture(size: number, repeat: [number, number], draw: (ctx: CanvasRenderingContext2D, size: number) => void) {
  const canvas = document.createElement('canvas'); canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx, size);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(...repeat);
  texture.anisotropy = 8; // estrada/chão em ângulo rasante sem borrar (clampado pelo hardware)
  texture.userData['roughnessMap'] = deriveRoughness(canvas, repeat);
  return texture;
}

/** Mapa de rugosidade derivado de uma textura do conjunto (se houver). */
export function roughnessOf(map?: CanvasTexture): CanvasTexture | undefined {
  return map?.userData['roughnessMap'] as CanvasTexture | undefined;
}

/** Mesma imagem, outra repetição/rotação (estrada cruzada, estacionamento):
 *  sem isso o asfalto estica/borra conforme o formato do plano. */
const retileCache = new WeakMap<CanvasTexture, Map<string, CanvasTexture>>();
export function retile(map: CanvasTexture, repeat: [number, number], rotate = false): CanvasTexture {
  const key = `${repeat[0]},${repeat[1]},${rotate ? 1 : 0}`;
  let byKey = retileCache.get(map);
  if (!byKey) { byKey = new Map(); retileCache.set(map, byKey); }
  const cached = byKey.get(key);
  if (cached) return cached;
  const clone = map.clone();
  clone.wrapS = clone.wrapT = RepeatWrapping;
  clone.repeat.set(...repeat);
  if (rotate) { clone.center.set(.5, .5); clone.rotation = Math.PI / 2; }
  clone.needsUpdate = true;
  const rough = roughnessOf(map);
  if (rough) {
    const roughClone = rough.clone();
    roughClone.wrapS = roughClone.wrapT = RepeatWrapping;
    roughClone.repeat.set(...repeat);
    if (rotate) { roughClone.center.set(.5, .5); roughClone.rotation = Math.PI / 2; }
    roughClone.needsUpdate = true;
    clone.userData['roughnessMap'] = roughClone;
  }
  byKey.set(key, clone);
  return clone;
}

let glowCache: CanvasTexture | null = null;
/** Gradiente radial suave p/ glow fake barato (neon, lua, névoa, postes):
 *  sprite/plano aditivo em vez de bloom de verdade. */
export function glowTexture(): CanvasTexture {
  if (glowCache) return glowCache;
  const size = 128;
  const canvas = document.createElement('canvas'); canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(.25, 'rgba(255,255,255,.55)');
    gradient.addColorStop(.6, 'rgba(255,255,255,.16)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, size, size);
  }
  glowCache = new CanvasTexture(canvas);
  return glowCache;
}

const hex = (c: { getHexString: () => string }) => `#${c.getHexString()}`;
function speckle(ctx: CanvasRenderingContext2D, size: number, count: number, colors: string[], max = 3, seed = 0) {
  for (let i = 0; i < count; i++) {
    ctx.globalAlpha = .05 + seeded(i + seed) * .2;
    ctx.fillStyle = colors[i % colors.length] ?? '#000';
    ctx.fillRect(seeded(i + seed + 400) * size, seeded(i + seed + 800) * size, 1 + seeded(i + seed + 9) * max, 1 + seeded(i + seed + 31) * max);
  }
  ctx.globalAlpha = 1;
}
function cracks(ctx: CanvasRenderingContext2D, size: number, count: number, seed = 0) {
  ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 1.4;
  for (let i = 0; i < count; i++) {
    let x = seeded(i + seed) * size; let y = seeded(i + seed + 50) * size;
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let j = 0; j < 7; j++) { x += (seeded(i * 7 + j + seed) - .5) * 46; y += (seeded(i * 11 + j + seed) - .5) * 46; ctx.lineTo(x, y); }
    ctx.stroke();
  }
}
/** Manchas grandes e suaves (umidade, óleo, terra exposta) p/ quebrar a repetição. */
function blotches(ctx: CanvasRenderingContext2D, size: number, count: number, colors: string[], seed = 0, alpha = .16) {
  for (let i = 0; i < count; i++) {
    ctx.globalAlpha = alpha * (.5 + seeded(i + seed));
    ctx.fillStyle = colors[i % colors.length] ?? '#000';
    ctx.beginPath();
    ctx.ellipse(seeded(i + seed + 3) * size, seeded(i + seed + 6) * size,
      20 + seeded(i + seed + 9) * 70, 12 + seeded(i + seed + 12) * 42, seeded(i + seed) * 3, 0, 7);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

export function makeTextures(p: Palette): TextureSet {
  return {
    ground: canvasTexture(512, [110, 110], (ctx, s) => {
      // base de terra escura esverdeada; a grama vem das manchas/tufos
      ctx.fillStyle = hex(p.ground); ctx.fillRect(0, 0, s, s);
      blotches(ctx, s, 70, [hex(p.leaves), hex(p.pine)], 0, .26); // capim vivo (noturno)
      blotches(ctx, s, 34, [hex(p.wood), '#141210'], 300, .2); // terra exposta/úmida
      blotches(ctx, s, 22, [hex(p.dust)], 340, .13); // capim seco
      // lâminas de grama: milhares de traços curtos em 3 tons
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 5200; i++) {
        const x = seeded(i + 500) * s; const y = seeded(i + 900) * s;
        ctx.globalAlpha = .14 + seeded(i) * .34;
        ctx.strokeStyle = i % 5 === 0 ? hex(p.dust) : i % 3 ? hex(p.leaves) : hex(p.pine);
        ctx.beginPath(); ctx.moveTo(x, y);
        ctx.lineTo(x + (seeded(i + 7) - .5) * 8, y - 5 - seeded(i + 11) * 9); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // pedrinhas e torrões de terra
      for (let i = 0; i < 420; i++) {
        ctx.globalAlpha = .25 + seeded(i + 1300) * .45;
        ctx.fillStyle = i % 3 ? hex(p.stone) : hex(p.wood);
        ctx.beginPath();
        ctx.ellipse(seeded(i + 1310) * s, seeded(i + 1320) * s, 1.5 + seeded(i) * 3.5, 1 + seeded(i + 3) * 2.4, seeded(i) * 3, 0, 7);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      speckle(ctx, s, 11000, [hex(p.leaves), hex(p.dust), hex(p.pine), hex(p.stone), '#0d0f0a'], 2.4, 17);
    }),
    asphalt: canvasTexture(512, [1, 110], (ctx, s) => {
      ctx.fillStyle = hex(p.asphalt); ctx.fillRect(0, 0, s, s);
      blotches(ctx, s, 22, ['#0a0b0d', hex(p.stone)], 600, .14); // desgaste/óleo
      for (let i = 0; i < 7; i++) { // remendos de alcatrão com borda selada
        const x = seeded(i + 5) * s * .8; const y = seeded(i + 8) * s;
        const w = 60 + seeded(i) * 130; const h = 34 + seeded(i + 3) * 70;
        ctx.globalAlpha = .4 + seeded(i + 2) * .3; ctx.fillStyle = '#0d0e10';
        ctx.fillRect(x, y, w, h);
        ctx.globalAlpha = .5; ctx.strokeStyle = '#000'; ctx.lineWidth = 3;
        ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
        ctx.globalAlpha = .18; ctx.strokeStyle = hex(p.dust); ctx.lineWidth = 1;
        ctx.strokeRect(x + 4, y + 4, w - 8, h - 8);
      }
      // juntas de dilatação transversais
      ctx.globalAlpha = .55; ctx.fillStyle = '#08090a';
      ctx.fillRect(0, s * .33, s, 4); ctx.fillRect(0, s * .78, s, 4);
      // sulcos onde os pneus passam (duas faixas escuras polidas por mão)
      for (const fx of [.2, .36, .64, .8]) {
        const grad = ctx.createLinearGradient(s * (fx - .07), 0, s * (fx + .07), 0);
        grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(.5, 'rgba(0,0,0,.34)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad; ctx.fillRect(s * (fx - .07), 0, s * .14, s);
      }
      ctx.globalAlpha = .2; ctx.fillStyle = hex(p.dust); // poeira/cascalho nas bordas
      ctx.fillRect(0, 0, 34, s); ctx.fillRect(s - 34, 0, 34, s);
      ctx.globalAlpha = .3; ctx.fillStyle = hex(p.stone);
      for (let i = 0; i < 260; i++) { // pedrinhas jogadas no acostamento
        const edge = seeded(i + 1500) > .5 ? seeded(i + 1510) * 40 : s - seeded(i + 1510) * 40;
        ctx.fillRect(edge, seeded(i + 1520) * s, 2 + seeded(i) * 3, 2 + seeded(i + 2) * 3);
      }
      ctx.globalAlpha = 1;
      speckle(ctx, s, 13000, [hex(p.stone), hex(p.dust), '#000', hex(p.paper)], 1.8, 41);
      cracks(ctx, s, 11, 71);
    }),
    wood: canvasTexture(512, [2, 2], (ctx, s) => {
      ctx.fillStyle = hex(p.wood); ctx.fillRect(0, 0, s, s);
      const plank = s / 6;
      for (let i = 0; i < 6; i++) {
        ctx.globalAlpha = .12 + seeded(i) * .2; ctx.fillStyle = i % 2 ? '#000' : hex(p.dust);
        ctx.fillRect(0, i * plank, s, plank);
        ctx.globalAlpha = .8; ctx.fillStyle = 'rgba(0,0,0,.7)'; ctx.fillRect(0, i * plank, s, 3);
        ctx.globalAlpha = .22; ctx.fillStyle = '#fff'; ctx.fillRect(0, i * plank + 3, s, 2); // chanfro pegando luz
        for (let j = 0; j < 9; j++) { // veio da madeira
          const y = i * plank + 6 + seeded(i * 7 + j) * (plank - 12);
          ctx.globalAlpha = .18 + seeded(i * 13 + j) * .3;
          ctx.strokeStyle = j % 3 ? 'rgba(0,0,0,.55)' : hex(p.dust);
          ctx.lineWidth = 1 + seeded(i + j) * 1.6;
          ctx.beginPath(); ctx.moveTo(0, y); ctx.bezierCurveTo(s * .3, y + 4, s * .7, y - 4, s, y + 2); ctx.stroke();
        }
        // nó da madeira
        const kx = seeded(i + 40) * s; const ky = i * plank + plank * (.3 + seeded(i + 41) * .4);
        for (let r = 7; r > 1; r -= 2) {
          ctx.globalAlpha = .3; ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 1.4;
          ctx.beginPath(); ctx.ellipse(kx, ky, r * 1.5, r, 0, 0, 7); ctx.stroke();
        }
        // emenda de tábua + pregos
        const joint = seeded(i + 60) * s;
        ctx.globalAlpha = .7; ctx.fillStyle = 'rgba(0,0,0,.65)'; ctx.fillRect(joint, i * plank, 3, plank);
        ctx.globalAlpha = .85; ctx.fillStyle = '#14100c';
        ctx.fillRect(14, i * plank + plank / 2, 4, 4); ctx.fillRect(s - 18, i * plank + plank / 2, 4, 4);
        ctx.fillRect(joint + 10, i * plank + plank / 2, 4, 4);
      }
      ctx.globalAlpha = 1;
      blotches(ctx, s, 14, ['#000', hex(p.leaves)], 700, .08); // umidade/musgo
      speckle(ctx, s, 1600, [hex(p.dust), '#000'], 2, 97);
    }),
    brick: canvasTexture(512, [3, 2], (ctx, s) => {
      ctx.fillStyle = hex(p.stone); ctx.fillRect(0, 0, s, s); // argamassa
      blotches(ctx, s, 18, ['#000', hex(p.dust)], 800, .1);
      const bh = s / 12; const bw = s / 4;
      for (let row = 0; row < 12; row++) {
        const offset = row % 2 ? bw / 2 : 0;
        for (let col = -1; col < 5; col++) {
          const x = col * bw + offset + 3; const y = row * bh + 3;
          ctx.globalAlpha = .8 + seeded(row * 5 + col) * .2;
          ctx.fillStyle = (row + col) % 4 === 0 ? hex(p.rust) : (row * 3 + col) % 5 === 0 ? hex(p.wood) : hex(p.blood);
          ctx.fillRect(x, y, bw - 6, bh - 6);
          ctx.globalAlpha = .2; ctx.fillStyle = '#fff'; ctx.fillRect(x, y, bw - 6, 3); // topo do tijolo
          ctx.globalAlpha = .3; ctx.fillStyle = '#000'; ctx.fillRect(x, y + bh - 9, bw - 6, 3);
          if (seeded(row * 9 + col) > .82) { // tijolo lascado
            ctx.globalAlpha = .5; ctx.fillStyle = hex(p.stone);
            ctx.beginPath(); ctx.ellipse(x + bw * seeded(col + row), y + bh / 2, 9, 5, 0, 0, 7); ctx.fill();
          }
        }
      }
      ctx.globalAlpha = 1; speckle(ctx, s, 3000, ['#000', hex(p.dust), hex(p.rust)], 2, 113);
    }),
    shingle: canvasTexture(512, [4, 3], (ctx, s) => {
      ctx.fillStyle = hex(p.metal); ctx.fillRect(0, 0, s, s);
      const rh = s / 8; const rw = s / 6;
      for (let row = 0; row < 8; row++) {
        const offset = row % 2 ? rw / 2 : 0;
        for (let col = -1; col < 7; col++) {
          const x = col * rw + offset + 2; const y = row * rh + 2;
          ctx.globalAlpha = .72 + seeded(row * 7 + col) * .28;
          ctx.fillStyle = (row + col) % 3 ? hex(p.metal) : (row + col) % 5 ? hex(p.cloth) : hex(p.rust);
          ctx.fillRect(x, y, rw - 4, rh - 3);
          ctx.globalAlpha = .16; ctx.fillStyle = '#fff'; ctx.fillRect(x, y, rw - 4, 3);
          ctx.globalAlpha = .55; ctx.fillStyle = '#000';
          ctx.fillRect(x, (row + 1) * rh - 6, rw - 4, 5); // sombra da fileira de cima
          ctx.globalAlpha = .4; ctx.fillRect(x + rw / 2 - 1, y, 2, rh - 8); // junta vertical
        }
      }
      ctx.globalAlpha = 1;
      blotches(ctx, s, 16, [hex(p.leaves), '#000'], 900, .1); // musgo
      speckle(ctx, s, 2600, [hex(p.leaves), hex(p.dust), hex(p.stone)], 2.2, 131);
    }),
    siding: canvasTexture(512, [3, 2], (ctx, s) => {
      ctx.fillStyle = hex(p.dust); ctx.fillRect(0, 0, s, s);
      const plank = s / 10;
      for (let i = 0; i < 10; i++) {
        ctx.globalAlpha = .1 + seeded(i) * .16; ctx.fillStyle = i % 2 ? '#fff' : '#000';
        ctx.fillRect(0, i * plank, s, plank);
        ctx.globalAlpha = .6; ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(0, (i + 1) * plank - 5, s, 5);
        ctx.globalAlpha = .3; ctx.fillStyle = '#fff'; ctx.fillRect(0, i * plank, s, 3);
        ctx.globalAlpha = .5; ctx.fillStyle = '#1a1512'; // pregos
        ctx.fillRect(20, i * plank + plank - 12, 3, 3); ctx.fillRect(s / 2, i * plank + plank - 12, 3, 3);
        ctx.fillRect(s - 24, i * plank + plank - 12, 3, 3);
        if (seeded(i + 80) > .6) { // tinta descascando
          ctx.globalAlpha = .35; ctx.fillStyle = hex(p.wood);
          ctx.beginPath(); ctx.ellipse(seeded(i + 81) * s, i * plank + plank / 2, 16 + seeded(i) * 22, 6, 0, 0, 7); ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      for (let i = 0; i < 30; i++) { // escorrido de chuva/ferrugem
        ctx.globalAlpha = .05 + seeded(i) * .11; ctx.fillStyle = i % 3 ? hex(p.rust) : '#000';
        ctx.fillRect(seeded(i + 4) * s, seeded(i + 8) * s * .6, 3 + seeded(i) * 5, 50 + seeded(i + 2) * 130);
      }
      ctx.globalAlpha = 1; speckle(ctx, s, 1400, ['#000', hex(p.leaves)], 2, 149);
    }),
    stone: canvasTexture(512, [3, 2], (ctx, s) => {
      ctx.fillStyle = hex(p.stone); ctx.fillRect(0, 0, s, s);
      // blocos assentados com junta escura
      const bh = s / 5; const bw = s / 3;
      for (let row = 0; row < 5; row++) {
        const offset = row % 2 ? bw / 2 : 0;
        for (let col = -1; col < 4; col++) {
          const x = col * bw + offset; const y = row * bh;
          ctx.globalAlpha = .14 + seeded(row * 4 + col) * .2;
          ctx.fillStyle = (row + col) % 2 ? '#000' : '#fff';
          ctx.fillRect(x + 3, y + 3, bw - 6, bh - 6);
          ctx.globalAlpha = .65; ctx.strokeStyle = 'rgba(0,0,0,.65)'; ctx.lineWidth = 4;
          ctx.strokeRect(x + 2, y + 2, bw - 4, bh - 4);
          ctx.globalAlpha = .18; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(x + 4, y + bh - 5); ctx.lineTo(x + bw - 4, y + bh - 5); ctx.stroke();
        }
      }
      blotches(ctx, s, 30, ['#000', '#fff', hex(p.leaves)], 1000, .12);
      ctx.globalAlpha = 1; speckle(ctx, s, 6000, ['#000', '#fff', hex(p.leaves)], 2, 167); cracks(ctx, s, 7, 181);
    }),
    dirt: canvasTexture(512, [1, 14], (ctx, s) => {
      ctx.fillStyle = hex(p.wood); ctx.fillRect(0, 0, s, s);
      blotches(ctx, s, 30, ['#000', hex(p.dust), hex(p.leaves)], 1100, .14);
      ctx.globalAlpha = .34; ctx.fillStyle = hex(p.dust);
      ctx.fillRect(s * .18, 0, s * .16, s); ctx.fillRect(s * .66, 0, s * .16, s); // sulcos de roda
      ctx.globalAlpha = .3; ctx.fillStyle = '#000';
      ctx.fillRect(s * .24, 0, s * .04, s); ctx.fillRect(s * .72, 0, s * .04, s); // fundo do sulco
      ctx.globalAlpha = .45; ctx.fillStyle = hex(p.leaves);
      ctx.fillRect(0, 0, s * .1, s); ctx.fillRect(s * .9, 0, s * .1, s); ctx.fillRect(s * .46, 0, s * .08, s);
      ctx.globalAlpha = 1;
      for (let i = 0; i < 240; i++) { // pedrinhas
        ctx.globalAlpha = .3 + seeded(i) * .5; ctx.fillStyle = i % 2 ? hex(p.stone) : hex(p.dust);
        ctx.beginPath(); ctx.ellipse(seeded(i + 1200) * s, seeded(i + 1400) * s, 2 + seeded(i) * 4, 1.5 + seeded(i + 3) * 3, seeded(i) * 3, 0, 7); ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.lineWidth = 1.6; // capim invadindo as bordas e o meio da trilha
      for (let i = 0; i < 1500; i++) {
        const zone = seeded(i + 1600);
        const x = (zone < .4 ? seeded(i + 1610) * .16 : zone < .8 ? .84 + seeded(i + 1610) * .16 : .44 + seeded(i + 1610) * .12) * s;
        const y = seeded(i + 1620) * s;
        ctx.globalAlpha = .2 + seeded(i) * .35;
        ctx.strokeStyle = i % 4 ? hex(p.leaves) : hex(p.dust);
        ctx.beginPath(); ctx.moveTo(x, y);
        ctx.lineTo(x + (seeded(i + 7) - .5) * 7, y - 4 - seeded(i + 11) * 8); ctx.stroke();
      }
      ctx.globalAlpha = 1; speckle(ctx, s, 9000, [hex(p.dust), '#000', hex(p.stone), hex(p.leaves)], 2.6, 197);
    }),
    gravel: canvasTexture(512, [1.4, 160], (ctx, s) => {
      // acostamento de cascalho: pedra miúda sobre terra batida
      ctx.fillStyle = hex(p.wood); ctx.fillRect(0, 0, s, s);
      blotches(ctx, s, 26, ['#000', hex(p.dust), hex(p.leaves)], 1700, .16);
      for (let i = 0; i < 2600; i++) {
        ctx.globalAlpha = .35 + seeded(i + 1800) * .55;
        ctx.fillStyle = [hex(p.stone), hex(p.dust), hex(p.paper), '#1c1a17'][i % 4] ?? hex(p.stone);
        ctx.beginPath();
        ctx.ellipse(seeded(i + 1810) * s, seeded(i + 1820) * s,
          2 + seeded(i) * 5, 1.6 + seeded(i + 3) * 3.6, seeded(i + 5) * 3, 0, 7);
        ctx.fill();
        ctx.globalAlpha = .25; ctx.fillStyle = '#fff'; // topo da pedra pegando luz
        ctx.fillRect(seeded(i + 1810) * s - 1, seeded(i + 1820) * s - 2, 2.5, 1.4);
      }
      ctx.globalAlpha = 1;
      ctx.lineWidth = 1.5; // matinho ralo entre as pedras
      for (let i = 0; i < 700; i++) {
        const x = seeded(i + 1900) * s; const y = seeded(i + 1910) * s;
        ctx.globalAlpha = .15 + seeded(i) * .3;
        ctx.strokeStyle = i % 3 ? hex(p.leaves) : hex(p.dust);
        ctx.beginPath(); ctx.moveTo(x, y);
        ctx.lineTo(x + (seeded(i + 7) - .5) * 6, y - 4 - seeded(i + 11) * 7); ctx.stroke();
      }
      ctx.globalAlpha = 1; speckle(ctx, s, 6000, [hex(p.stone), '#000', hex(p.dust)], 2.2, 211);
    }),
  };
}
