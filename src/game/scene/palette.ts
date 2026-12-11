import { Color, SRGBColorSpace } from 'three';
const roles = ['sky', 'day', 'fog', 'ground', 'dust', 'asphalt', 'stripe', 'blood', 'paper', 'amber', 'jacket', 'denim', 'shirt', 'skin', 'metal', 'glass', 'chrome', 'wood', 'pine', 'leaves', 'stone', 'ghost', 'moon', 'water', 'hair', 'bone', 'cloth', 'rust'] as const;
export type Palette = Record<typeof roles[number], Color>;
export function readPalette(): Palette {
  const css = getComputedStyle(document.documentElement); const canvas = document.createElement('canvas'); canvas.width = 1; canvas.height = 1;
  const ctx = canvas.getContext('2d');
  return Object.fromEntries(roles.map(role => {
    if (!ctx) return [role, new Color()];
    ctx.fillStyle = css.getPropertyValue(`--scene-${role}`).trim(); ctx.fillRect(0, 0, 1, 1);
    const p = ctx.getImageData(0, 0, 1, 1).data;
    return [role, new Color().setRGB((p[0] ?? 0) / 255, (p[1] ?? 0) / 255, (p[2] ?? 0) / 255, SRGBColorSpace)];
  })) as Palette;
}
