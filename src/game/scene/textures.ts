// Fase 3 — texturas procedurais em canvas (geradas uma vez, custo zero por
// quadro): grama/terra, asfalto com remendos e rachaduras, tábuas de
// madeira, tijolo, telha, siding, pedra e trilha de terra.
import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';
import type { Palette } from './palette';
import { seeded } from '../sim/world';

export type TextureSet = Record<'ground' | 'asphalt' | 'wood' | 'brick' | 'shingle' | 'siding' | 'stone' | 'dirt', CanvasTexture>;

function canvasTexture(size: number, repeat: [number, number], draw: (ctx: CanvasRenderingContext2D, size: number) => void) {
  const canvas = document.createElement('canvas'); canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx, size);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(...repeat);
  texture.anisotropy = 4;
  return texture;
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

export function makeTextures(p: Palette): TextureSet {
  return {
    ground: canvasTexture(512, [90, 90], (ctx, s) => {
      ctx.fillStyle = hex(p.ground); ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 90; i++) { // manchas de terra/mato
        ctx.globalAlpha = .08 + seeded(i) * .14;
        ctx.fillStyle = i % 3 ? hex(p.leaves) : hex(p.wood);
        ctx.beginPath(); ctx.ellipse(seeded(i + 3) * s, seeded(i + 6) * s, 18 + seeded(i + 9) * 52, 10 + seeded(i + 12) * 30, seeded(i) * 3, 0, 7); ctx.fill();
      }
      ctx.globalAlpha = 1;
      speckle(ctx, s, 9000, [hex(p.leaves), hex(p.dust), hex(p.pine)], 2.4, 17);
    }),
    asphalt: canvasTexture(512, [1.6, 90], (ctx, s) => {
      ctx.fillStyle = hex(p.asphalt); ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 7; i++) { // remendos escuros
        ctx.globalAlpha = .35 + seeded(i + 2) * .3; ctx.fillStyle = '#101114';
        ctx.fillRect(seeded(i + 5) * s * .8, seeded(i + 8) * s, 60 + seeded(i) * 130, 34 + seeded(i + 3) * 70);
      }
      ctx.globalAlpha = .16; ctx.fillStyle = hex(p.dust); // poeira nas bordas
      ctx.fillRect(0, 0, 26, s); ctx.fillRect(s - 26, 0, 26, s); ctx.globalAlpha = 1;
      speckle(ctx, s, 11000, [hex(p.stone), hex(p.dust), '#000'], 1.8, 41);
      cracks(ctx, s, 9, 71);
    }),
    wood: canvasTexture(512, [2, 2], (ctx, s) => {
      ctx.fillStyle = hex(p.wood); ctx.fillRect(0, 0, s, s);
      const plank = s / 6;
      for (let i = 0; i < 6; i++) {
        ctx.globalAlpha = .12 + seeded(i) * .18; ctx.fillStyle = i % 2 ? '#000' : hex(p.dust);
        ctx.fillRect(0, i * plank, s, plank);
        ctx.globalAlpha = .75; ctx.fillStyle = 'rgba(0,0,0,.65)'; ctx.fillRect(0, i * plank, s, 3);
        ctx.globalAlpha = .3; ctx.strokeStyle = 'rgba(0,0,0,.5)';
        for (let j = 0; j < 7; j++) { // veio da madeira
          const y = i * plank + 6 + seeded(i * 7 + j) * (plank - 12);
          ctx.beginPath(); ctx.moveTo(0, y); ctx.bezierCurveTo(s * .3, y + 4, s * .7, y - 4, s, y + 2); ctx.stroke();
        }
        ctx.globalAlpha = .8; ctx.fillStyle = '#1c1712'; // pregos
        ctx.fillRect(14, i * plank + plank / 2, 4, 4); ctx.fillRect(s - 18, i * plank + plank / 2, 4, 4);
      }
      ctx.globalAlpha = 1; speckle(ctx, s, 1600, [hex(p.dust), '#000'], 2, 97);
    }),
    brick: canvasTexture(512, [3, 2], (ctx, s) => {
      ctx.fillStyle = hex(p.stone); ctx.fillRect(0, 0, s, s); // argamassa
      const bh = s / 12; const bw = s / 4;
      for (let row = 0; row < 12; row++) {
        const offset = row % 2 ? bw / 2 : 0;
        for (let col = -1; col < 5; col++) {
          ctx.globalAlpha = .82 + seeded(row * 5 + col) * .18;
          ctx.fillStyle = (row + col) % 4 === 0 ? hex(p.rust) : hex(p.blood);
          ctx.fillRect(col * bw + offset + 3, row * bh + 3, bw - 6, bh - 6);
        }
      }
      ctx.globalAlpha = 1; speckle(ctx, s, 2400, ['#000', hex(p.dust)], 2, 113);
    }),
    shingle: canvasTexture(512, [4, 3], (ctx, s) => {
      ctx.fillStyle = hex(p.metal); ctx.fillRect(0, 0, s, s);
      const rh = s / 8; const rw = s / 6;
      for (let row = 0; row < 8; row++) {
        const offset = row % 2 ? rw / 2 : 0;
        for (let col = -1; col < 7; col++) {
          ctx.globalAlpha = .75 + seeded(row * 7 + col) * .25;
          ctx.fillStyle = (row + col) % 3 ? hex(p.metal) : hex(p.cloth);
          ctx.fillRect(col * rw + offset + 2, row * rh + 2, rw - 4, rh - 3);
          ctx.globalAlpha = .5; ctx.fillStyle = '#000';
          ctx.fillRect(col * rw + offset + 2, (row + 1) * rh - 5, rw - 4, 4);
        }
      }
      ctx.globalAlpha = 1; speckle(ctx, s, 1500, [hex(p.leaves), hex(p.dust)], 2.4, 131);
    }),
    siding: canvasTexture(512, [3, 2], (ctx, s) => {
      ctx.fillStyle = hex(p.dust); ctx.fillRect(0, 0, s, s);
      const plank = s / 10;
      for (let i = 0; i < 10; i++) {
        ctx.globalAlpha = .1 + seeded(i) * .14; ctx.fillStyle = i % 2 ? '#fff' : '#000';
        ctx.fillRect(0, i * plank, s, plank);
        ctx.globalAlpha = .55; ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(0, (i + 1) * plank - 4, s, 4);
        ctx.globalAlpha = .25; ctx.fillStyle = '#fff'; ctx.fillRect(0, i * plank, s, 3);
      }
      ctx.globalAlpha = 1;
      for (let i = 0; i < 26; i++) { // escorrido de chuva/ferrugem
        ctx.globalAlpha = .05 + seeded(i) * .1; ctx.fillStyle = hex(p.rust);
        ctx.fillRect(seeded(i + 4) * s, seeded(i + 8) * s * .6, 3 + seeded(i) * 5, 50 + seeded(i + 2) * 130);
      }
      ctx.globalAlpha = 1; speckle(ctx, s, 1200, ['#000', hex(p.leaves)], 2, 149);
    }),
    stone: canvasTexture(512, [3, 2], (ctx, s) => {
      ctx.fillStyle = hex(p.stone); ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 42; i++) {
        ctx.globalAlpha = .16 + seeded(i) * .2; ctx.fillStyle = i % 2 ? '#000' : '#fff';
        ctx.beginPath(); ctx.ellipse(seeded(i + 2) * s, seeded(i + 5) * s, 22 + seeded(i) * 46, 14 + seeded(i + 7) * 26, seeded(i) * 3, 0, 7); ctx.fill();
      }
      ctx.globalAlpha = 1; speckle(ctx, s, 5200, ['#000', '#fff', hex(p.leaves)], 2, 167); cracks(ctx, s, 6, 181);
    }),
    dirt: canvasTexture(512, [1, 14], (ctx, s) => {
      ctx.fillStyle = hex(p.wood); ctx.fillRect(0, 0, s, s);
      ctx.globalAlpha = .3; ctx.fillStyle = hex(p.dust);
      ctx.fillRect(s * .18, 0, s * .16, s); ctx.fillRect(s * .66, 0, s * .16, s); // sulcos de roda
      ctx.globalAlpha = .45; ctx.fillStyle = hex(p.leaves);
      ctx.fillRect(0, 0, s * .1, s); ctx.fillRect(s * .9, 0, s * .1, s); ctx.fillRect(s * .46, 0, s * .08, s);
      ctx.globalAlpha = 1; speckle(ctx, s, 7000, [hex(p.dust), '#000', hex(p.stone)], 2.6, 197);
    }),
  };
}
