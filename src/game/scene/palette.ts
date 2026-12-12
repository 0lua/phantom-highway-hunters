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
  palette.moon.lerp(srgb(.58, .7, 1), .68); // luar azul, não esverdeado
  // Fog/ céu bem escuros: a névoa antiga (clara, esverdeada) lavava a
  // cena e matava o contraste da noite nos prints do Paulo. A névoa
  // visível agora é localizada e baixa (GroundMist na Scene); o fog
  // global só fecha o horizonte em azul-marinho profundo.
  palette.fog.lerp(srgb(.028, .045, .09), .86);
  palette.sky.lerp(srgb(.014, .028, .068), .82);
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
