export type MonsterKind = 'fantasma' | 'espirito' | 'lobisomem' | 'demonio' | 'vampiro';
export type WeaponId = 'sal' | 'ferro' | 'prata' | 'estaca' | 'agua';
export type Point = { x: number; z: number };
export const WEAPON_ORDER: WeaponId[] = ['sal', 'ferro', 'prata', 'estaca', 'agua'];
export const WEAPONS: Record<WeaponId, { name: string; short: string; capacity: number; damage: number; range: number; reload: number; cooldown: number; melee: boolean }> = {
  sal: { name: 'Espingarda de sal', short: 'SAL GROSSO', capacity: 6, damage: 55, range: 30, reload: 2.1, cooldown: .6, melee: false },
  ferro: { name: 'Pistola de ferro', short: 'BALAS DE FERRO', capacity: 12, damage: 34, range: 48, reload: 1.5, cooldown: .28, melee: false },
  prata: { name: 'Faca de prata', short: 'PRATA PURA', capacity: 1, damage: 65, range: 4.5, reload: 0, cooldown: .6, melee: true },
  estaca: { name: 'Estaca de madeira', short: 'MADEIRA DE FREIXO', capacity: 1, damage: 1, range: 3, reload: 0, cooldown: .55, melee: true },
  agua: { name: 'Água benta', short: 'FRASCO CONSAGRADO', capacity: 4, damage: 70, range: 15, reload: 1.4, cooldown: .65, melee: false },
};
export const BESTIARY: Record<MonsterKind, { name: string; weakness: WeaponId[]; notes: string; behavior: string }> = {
  fantasma: { name: 'Fantasma errante', weakness: ['sal', 'ferro'], notes: 'O sal rompe sua manifestação. O ferro dispersa a energia que o prende ao mundo.', behavior: 'Desaparece e se manifesta perto da vítima.' },
  espirito: { name: 'Espírito vingativo', weakness: ['sal', 'ferro'], notes: 'Procura o último objeto que o liga à vida. Investigue sua origem antes de enfrentá-lo.', behavior: 'Assombra cemitérios e persegue invasores.' },
  lobisomem: { name: 'Lobisomem', weakness: ['prata'], notes: 'Feridas comuns se fecham. Apenas a prata impede a regeneração.', behavior: 'Bípede e curvado, avança em investidas; a noite fortalece sua caçada.' },
  demonio: { name: 'Possuído de olhos negros', weakness: ['agua'], notes: 'Água benta expulsa o invasor. Um círculo de sal interrompe sua aproximação.', behavior: 'Cambaleia em espasmos e teme barreiras de sal.' },
  vampiro: { name: 'Vampiro da estrada', weakness: ['estaca'], notes: 'A estaca de madeira atravessa sua maldição. Outras armas causam apenas 12% do dano normal.', behavior: 'Desliza inclinado e dispara em corridas curtas quando encontra uma abertura.' },
};
export type WolfVariantId = 'cinzento' | 'marrom' | 'alfa' | 'palido';
export const WOLF_VARIANTS: Record<WolfVariantId, { name: string; fur: number; scale: number; eyes: number; health: number; speed: number }> = {
  cinzento: { name: 'Cinzento', fur: 0x4a4a52, scale: .85, eyes: 0xff7a18, health: 1, speed: 1 },
  marrom: { name: 'Marrom', fur: 0x4a3426, scale: .9, eyes: 0xffb030, health: 1.1, speed: 1 },
  alfa: { name: 'Negro/alfa', fur: 0x15171f, scale: 1.1, eyes: 0xffe34d, health: 1.6, speed: .85 },
  palido: { name: 'Pálido', fur: 0xa8a8b0, scale: .8, eyes: 0xff3030, health: .85, speed: 1.3 },
};
export const LOCATIONS = [
  { id: 'diner', name: 'Diner Última Parada', x: -20, z: 5, radius: 36, icon: 'coffee' },
  { id: 'posto', name: 'Posto Estrela Cadente', x: 22, z: 204, radius: 30, icon: 'fuel' },
  { id: 'mercado', name: 'Mercado Hollow', x: -27, z: -78, radius: 24, icon: 'store' },
  { id: 'capela', name: 'Capela de Santa Cinza', x: 36, z: -162, radius: 14, icon: 'church' },
  { id: 'delegacia', name: 'Delegacia de Ashwood', x: 26, z: -150, radius: 18, icon: 'shield' },
  { id: 'trailer', name: 'Trailer do Viajante', x: -22, z: 232, radius: 22, icon: 'trailer' },
  { id: 'cemiterio', name: 'Cemitério de Santa Cinza', x: 36, z: -88, radius: 35, icon: 'cross' },
  { id: 'cidade', name: 'Cidade de Hollow Creek', x: -30, z: -112, radius: 36, icon: 'town' },
  { id: 'casa', name: 'Casa dos Sussurros', x: -65, z: -195, radius: 38, icon: 'house' },
  { id: 'celeiro', name: 'Celeiro de Red Hollow', x: 64, z: 142, radius: 36, icon: 'barn' },
  { id: 'floresta', name: 'Floresta dos Ecos', x: 110, z: -240, radius: 48, icon: 'tree' },
  { id: 'motel', name: 'Motel Lua Crescente', x: 28, z: 50, radius: 28, icon: 'bed' },
  { id: 'cruzamento', name: 'Cruzamento do Marco 13', x: 0, z: 270, radius: 30, icon: 'road' },
];
export type CaseData = { id: number; title: string; location: string; description: string; kind: MonsterKind; x: number; z: number; clues: { id: string; name: string; note: string; x: number; z: number }[] };
export const CASES: CaseData[] = [
  { id: 0, title: 'O último sino', location: 'Cemitério de Santa Cinza', description: 'Um sino toca à meia-noite. Três viajantes desapareceram entre as lápides. Algo ainda espera por uma despedida.', kind: 'espirito', x: 36, z: -88, clues: [
    { id: 'c0a', name: 'Obituário rasgado', note: 'Elias Vale, sineiro. Enterrado sem o sino de sua família.', x: 27, z: -79 },
    { id: 'c0b', name: 'Marcas de mãos', note: 'As marcas estão frias. O EMF dispara junto à sepultura.', x: 40, z: -83 },
    { id: 'c0c', name: 'Sino enferrujado', note: 'O objeto ancora um espírito vingativo. Sal grosso ou ferro podem dispersá-lo.', x: 37, z: -98 },
  ] },
  { id: 1, title: 'Fome na colheita', location: 'Celeiro de Red Hollow', description: 'O gado foi encontrado intacto, mas sem coração. O fazendeiro deixou pegadas que não parecem humanas.', kind: 'lobisomem', x: 64, z: 142, clues: [
    { id: 'c1a', name: 'Pegadas na lama', note: 'As pegadas humanas se transformam em patas na direção do celeiro.', x: 57, z: 133 },
    { id: 'c1b', name: 'Porta arranhada', note: 'Garras longas e profundas. A criatura é mais rápida que um homem.', x: 64, z: 136 },
    { id: 'c1c', name: 'Medalhão de prata', note: 'Um lobisomem. A prata queima sua pele; use a faca de prata.', x: 74, z: 147 },
  ] },
  { id: 2, title: 'O hóspede sem nome', location: 'Casa dos Sussurros', description: 'A família desapareceu. As luzes continuam acesas, e uma voz oferece acordos pela janela.', kind: 'demonio', x: -65, z: -195, clues: [
    { id: 'c2a', name: 'Fotografia queimada', note: 'Os olhos do homem estão completamente negros.', x: -56, z: -185 },
    { id: 'c2b', name: 'Vestígio de enxofre', note: 'Cheiro de enxofre, queda de temperatura e vozes: possessão demoníaca.', x: -72, z: -187 },
    { id: 'c2c', name: 'Ritual interrompido', note: 'Água benta e um círculo de sal. A casa abriga um possuído.', x: -64, z: -204 },
  ] },
];
export function terrainHeight(x: number, z: number) {
  const roadFade = Math.min(1, Math.max(0, (Math.abs(x) - 12) / 38));
  return (Math.sin(x * .021) * Math.cos(z * .016) * 2.4 + Math.sin(z * .041) * .6) * roadFade;
}
export function distance(a: Point, b: Point) { return Math.hypot(a.x - b.x, a.z - b.z); }
export function locationAt(p: Point) { return LOCATIONS.find(l => distance(p, l) < l.radius)?.name ?? 'Estrada 13 · Condado de Ashwood'; }
