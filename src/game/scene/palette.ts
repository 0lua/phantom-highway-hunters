import { Color, SRGBColorSpace } from 'three';
const roles = ['sky', 'day', 'fog', 'ground', 'dust', 'asphalt', 'stripe', 'blood', 'paper', 'amber', 'jacket', 'denim', 'shirt', 'skin', 'metal', 'glass', 'chrome', 'wood', 'pine', 'leaves', 'stone', 'ghost', 'moon', 'water', 'hair', 'bone', 'cloth', 'rust'] as const;
export type Palette = Record<typeof roles[number], Color>;

// Noite cinematográfica: as variáveis CSS do tema puxam para o verde-azulado
// (lua/fog em hue ~160-170). Aqui a atmosfera é empurrada para o azul-slate
// frio, para a lua ler como luar azul e o âmbar dos lugares quentes
// (diner/postes/motel) contrastar com ela. Só céu/fog/lua/dia mudam; os
// papéis de material/personagem ficam como o tema define.
const srgb = (r: number, g: number, b: number) => new Color().setRGB(r, g, b, SRGBColorSpace);
function gradeNight(palette: Palette): Palette {
  palette.moon.lerp(srgb(.48, .60, .92), .68); // luar azul profundo, não esverdeado nem claro
  // Céu/fog de azul-noite profundo (v13, meio-termo): a v12 deixou a
  // noite clara demais; aqui o horizonte fecha escuro e a névoa visível
  // é a localizada e baixa (GroundMist na Scene). Nada de azul claro.
  palette.fog.lerp(srgb(.055, .09, .20), .92);
  palette.sky.lerp(srgb(.022, .045, .13), .9);
  palette.day.lerp(srgb(.55, .64, .72), .55); // dia pálido azul-acinzentado
  palette.ghost.lerp(srgb(.55, .78, .82), .35); // fantasma ciano frio
  return palette;
}

export function readPalette(): Palette {
  const css = getComputedStyle(document.documentElement); const canvas = document.createElement('canvas'); canvas.width = 1; canvas.height = 1;
  const ctx = canvas.getContext('2d');
  const palette = Object.fromEntries(roles.map(role => {
    if (!ctx) return [role, new Color()];
    ctx.fillStyle = css.getPropertyValue(`--scene-${role}`).trim(); ctx.fillRect(0, 0, 1, 1);
    const p = ctx.getImageData(0, 0, 1, 1).data;
    return [role, new Color().setRGB((p[0] ?? 0) / 255, (p[1] ?? 0) / 255, (p[2] ?? 0) / 255, SRGBColorSpace)];
  })) as Palette;
  return gradeNight(palette);
}
