import { BESTIARY, CASES, WEAPONS, WEAPON_ORDER, WOLF_VARIANTS, distance, terrainHeight, type MonsterKind, type WeaponId, type WolfVariantId } from './content';
import { OBSTACLES, interiorAt, pointInObstacle, resolveCollisions, segmentBlocked } from './world';
import { unstickPosition } from './recovery';
import { createPoliceman, nearPoliceman, policemanLine, resolvePolicemanCollision, stepPoliceman, type Policeman } from './policeman';
import {
  createNpcs, nearestNpc, npcSpeechDuration, resolveNpcPlayerCollisions,
  stepNpcs, talkToNpc, type Npc,
} from './npcs';
import {
  createPartner, nearPartner, partnerSpeechDuration, partnerTalkLine, stepPartner,
  tryPartnerEventLine, PARTNER_RADIUS, type Partner, type PartnerEvent,
} from './partner';
export const SAVE_KEY = 'estrada-sobrenatural-save-v1';
export const PLAYER_RADIUS = .55;
// Carro: aceleração/drag calibrados p/ velocidade final realista (~30 m/s =
// 108 km/h; antes o drag limitava a ~21,5 m/s e o teto de 36 nunca era
// alcançado). Ré limitada a 8 m/s, freio bem mais forte que o acelerador.
// A pé em escala humana (pedido do Paulo: antes 7/12 m/s era rápido demais
// e a animação deslizava): andar 1,7 m/s, correr 4,3 m/s. MOVE_ACCEL/
// MOVE_DECEL são taxas exponenciais (1/s) de aproximação da velocidade-alvo:
// arranca e freia suave em ~0,3 s, sem tranco nem deslize longo ao soltar.
export const FEEL = { WALK: 1.7, RUN: 4.3, MOVE_ACCEL: 8.5, MOVE_DECEL: 10.5, CAR_ACCEL: 13, CAR_REVERSE_ACCEL: 8.5, CAR_BRAKE: 24, CAR_HANDBRAKE: 26, CAR_DRAG: .42, CAR_MAX: 30, CAR_REVERSE_MAX: 8, STEER: 1.65, GRAVITY: 22, JUMP: 8 };
/** Distância máxima (da carroceria, não do centro) para entrar no carro. */
export const CAR_ENTRY_RANGE = 2.3;
/** Velocidade exibida no velocímetro do HUD. */
export function speedKmh(speed: number) { return Math.round(Math.abs(speed) * 3.6); }
export type Monster = {
  id: number; kind: MonsterKind; x: number; z: number; health: number; maxHealth: number; visible: boolean; phase: number; caseId: number; attack: number;
  yaw: number; recoilX: number; recoilZ: number; lunge: number; dashCooldown: number; dashTime: number; variant: WolfVariantId | null;
  homeX: number; homeZ: number;
  /** Rota de patrulha do território (vazia = órbita ao redor de casa). */
  route: { x: number; z: number }[]; routeLoop: boolean; routeIndex: number; routeDir: 1 | -1; routeAt: number;
};
/**
 * Ritmo das criaturas calibrado p/ o jogador atual (andar ~1,7 m/s, correr
 * ~4,3 m/s): patrulha visível sem enxame e perseguição ameaçadora mas
 * escapável correndo — só o lobisomem à noite (4,75, teto 5,0 na variante
 * rápida) e o arranque curto do vampiro passam da corrida, e a coleira de
 * território + o refúgio do diner dão a saída.
 */
export const MONSTER_PATROL_SPEED: Record<MonsterKind, number> = {
  lobisomem: 2, vampiro: 1.7, demonio: .95, fantasma: 1.35, espirito: 1.5,
};
export const MONSTER_CHASE_SPEED: Record<MonsterKind, number> = {
  lobisomem: 4.75, vampiro: 3.7, demonio: 2.75, fantasma: 3.55, espirito: 3.55,
};
export const VAMPIRE_DASH_MULTIPLIER = 1.5;
/**
 * Territórios de presença: cada criatura mora perto de uma rota/lugar que o
 * jogador visita (estrada, motel, casas, cemitério, celeiro, posto,
 * cruzamento) e patrulha cruzando a estrada por pontos visíveis, em vez de
 * orbitar longe de tudo (relato do Paulo: "quase não vi nenhum bicho" — o
 * fantasma morava na floresta a 112,-240 e dois bichos dividiam o
 * cruzamento). Nenhuma casa fica a menos de ~55 m do spawn (5,20) e todos
 * os pontos da rota estão dentro da coleira de 55 m de casa.
 */
export type MonsterTerritory = {
  id: number; kind: MonsterKind; caseId: number;
  home: { x: number; z: number }; route: { x: number; z: number }[]; loop: boolean;
};
const pt = (x: number, z: number) => ({ x, z });
export const MONSTER_TERRITORIES: MonsterTerritory[] = [
  // Espírito: cemitério → portão → cruza a estrada até o mercado e volta.
  { id: 0, kind: 'espirito', caseId: 0, home: pt(41, -93), loop: false,
    route: [pt(41, -93), pt(36, -78), pt(14, -76), pt(4, -80), pt(-10, -88), pt(-2, -99), pt(14, -105)] },
  // Lobisomem: cerca do celeiro → abertura da cerca → cruza a estrada.
  { id: 1, kind: 'lobisomem', caseId: 1, home: pt(44, 132), loop: true,
    route: [pt(44, 132), pt(42, 142), pt(28, 138), pt(10, 132), pt(-4, 126), pt(-10, 134), pt(-4, 146), pt(10, 152), pt(26, 148), pt(42, 142)] },
  // Possuído: ronda o quintal da Casa dos Sussurros (varanda e laterais).
  { id: 2, kind: 'demonio', caseId: 2, home: pt(-65, -186), loop: true,
    route: [pt(-65, -186), pt(-55, -185.2), pt(-54, -196), pt(-58, -204), pt(-72, -204), pt(-76, -196), pt(-72, -185.2)] },
  // Fantasma do motel/casas: entre o motel e a casa leste, cruzando a estrada.
  { id: 3, kind: 'fantasma', caseId: -1, home: pt(16, 82), loop: true,
    route: [pt(16, 82), pt(8, 72), pt(-4, 76), pt(-16, 84), pt(-14, 98), pt(2, 100), pt(12, 94)] },
  // Fantasma do Marco 13: ronda o cruzamento sul.
  { id: 4, kind: 'fantasma', caseId: -1, home: pt(5, 275), loop: true,
    route: [pt(5, 275), pt(-12, 264), pt(-20, 278), pt(-8, 290), pt(10, 292), pt(20, 280), pt(16, 266)] },
  // Vampiro da cidade: Hollow Creek, cruzando a estrada entre as casas.
  { id: 5, kind: 'vampiro', caseId: -1, home: pt(-14, -112), loop: true,
    route: [pt(-14, -112), pt(-6, -101), pt(6, -106), pt(12, -118), pt(2, -130), pt(-12, -136), pt(-20, -120)] },
  // Vampiro do posto: posto/trailer, cruzando a estrada.
  { id: 6, kind: 'vampiro', caseId: -1, home: pt(16, 196), loop: true,
    route: [pt(16, 196), pt(8, 206), pt(-6, 212), pt(-12, 222), pt(-6, 236), pt(6, 240), pt(12, 218)] },
];
export type Sim = {
  player: { x: number; y: number; z: number; yaw: number; vy: number; velX: number; velZ: number; speed: number; moving: boolean; running: boolean };
  car: { x: number; z: number; yaw: number; speed: number; steer: number }; driving: boolean; health: number;
  hour: number; time: number; weather: 'neblina' | 'chuva'; flashlight: boolean; weapon: WeaponId;
  ammo: Record<WeaponId, number>; reserve: Record<WeaponId, number>; reload: number; shot: number; cooldown: number; action: number; actionDuration: number;
  clues: string[]; completed: number[]; discovered: MonsterKind[]; activeCase: number; monsters: Monster[];
  salt: { x: number; z: number; life: number } | null; saltCount: number; emf: number;
  notice: string; noticeUntil: number; mode: 'menu' | 'playing' | 'paused' | 'dead'; result: number | null;
  policeman: Policeman;
  partner: Partner;
  /** Legenda da parceira (canal próprio: nunca rouba nem é roubada pelo aviso). */
  partnerSpeech: string; partnerSpeechUntil: number;
  /** Moradores NPC (sim/npcs.ts); fora do save, como policial/parceira. */
  npcs: Npc[];
  /** Legenda do morador falando (canal próprio, como a da parceira). */
  npcSpeech: string; npcSpeechUntil: number;
};
export type Input = {
  forward: number; strafe: number; run: boolean; jump: boolean; yaw: number;
  /**
   * Modo travado/mira: o corpo encara `yaw` (câmera) o tempo todo e o
   * movimento vira strafe (lados/trás sem virar as costas). Sem isto, o
   * corpo vira para a direção do movimento (modo GTA livre).
   */
  aimLocked?: boolean;
};
export function spawnMonster(
  id: number, kind: MonsterKind, x: number, z: number, caseId: number,
  random: () => number = () => 0,
  route: { points: readonly { x: number; z: number }[]; loop: boolean } = { points: [], loop: true },
): Monster {
  const variantIds = Object.keys(WOLF_VARIANTS) as WolfVariantId[];
  const variant = kind === 'lobisomem' ? variantIds[Math.floor(random() * variantIds.length)] ?? 'cinzento' : null;
  const baseHealth = kind === 'vampiro' ? 7 : kind === 'demonio' ? 140 : kind === 'fantasma' ? 90 : 110;
  const health = baseHealth * (variant ? WOLF_VARIANTS[variant].health : 1);
  return {
    id, kind, x, z, health, maxHealth: health, visible: true, phase: id * 2, caseId, attack: 0,
    yaw: 0, recoilX: 0, recoilZ: 0, lunge: 0, dashCooldown: 3, dashTime: 0, variant, homeX: x, homeZ: z,
    route: route.points.map(p => ({ ...p })), routeLoop: route.loop,
    routeIndex: route.points.length > 1 ? 1 : 0, routeDir: 1, routeAt: id * 2,
  };
}
export function createGame(random: () => number = () => 0): Sim {
  return {
    player: { x: 5, y: 0, z: 20, yaw: Math.PI, vy: 0, velX: 0, velZ: 0, speed: 0, moving: false, running: false },
    car: { x: -4.8, z: 15, yaw: Math.PI, speed: 0, steer: 0 }, driving: false, health: 100, hour: 19.3, time: 0,
    weather: 'neblina', flashlight: true, weapon: 'sal', ammo: { sal: 6, ferro: 12, prata: 1, estaca: 1, agua: 4 }, reserve: { sal: 36, ferro: 72, prata: 1, estaca: 1, agua: 16 },
    reload: 0, shot: 0, cooldown: 0, action: 0, actionDuration: 0, clues: [], completed: [], discovered: [], activeCase: 0,
    // Nascem em casa, fora dos prédios (com colisão, nascer dentro prenderia
    // a criatura), cada uma no seu território de presença (ver acima).
    monsters: MONSTER_TERRITORIES.map(t =>
      spawnMonster(t.id, t.kind, t.home.x, t.home.z, t.caseId, random, { points: t.route, loop: t.loop })),
    salt: null, saltCount: 3, emf: 0, notice: '', noticeUntil: 0, mode: 'menu', result: null,
    policeman: createPoliceman(),
    // Parceira nasce fresca, lado a lado no ponto inicial; fora do save.
    partner: createPartner(), partnerSpeech: '', partnerSpeechUntil: 0,
    npcs: createNpcs(), npcSpeech: '', npcSpeechUntil: 0,
  };
}
export function tell(s: Sim, text: string) { s.notice = text; s.noticeUntil = s.time + 5; }

/**
 * Fala contextual da parceira na legenda própria. O diretor de voz
 * (sim/partner.ts) decide se ela fala agora — cooldowns evitam spam e o
 * aviso do jogo (pista, dano, save) continua dono do canal dele.
 */
export function partnerSay(s: Sim, event: PartnerEvent, focus?: { x: number; z: number }) {
  const line = tryPartnerEventLine(s.partner, event, s.time, focus);
  if (line) { s.partnerSpeech = line; s.partnerSpeechUntil = s.time + partnerSpeechDuration(line); }
  return line;
}

/** Move o monstro em direção ao alvo deslizando/contornando obstáculos:
 * tenta a direção direta e tangentes cada vez mais abertas, ficando com a
 * que mais aproxima do alvo sem entrar em colisor. Sem isso, perseguição
 * de frente para cerca/muro virava estátua (relato do Paulo). */

/** Busca de caminho em grade (1,25 m) quando a linha reta até o alvo está
 * bloqueada por muro/cerca/prédio: devolve o ponto de passagem mais longe
 * do caminho que ainda é visível daqui (mirar num ponto depois da esquina
 * fazia a criatura vibrar encostada na parede). Colisores pré-filtrados
 * pela caixa da busca — varrer os ~770 por célula era o custo dominante.
 * Cache por monstro/alvo/posição para não recalcular todo frame. */
const pathCache = new WeakMap<Monster, { key: string; at: number; fromX: number; fromZ: number; wp: { x: number; z: number } | null }>();
function pathWaypoint(m: Monster, tx: number, tz: number): { x: number; z: number } | null {
  const key = `${Math.round(tx / 4)},${Math.round(tz / 4)}`;
  const cached = pathCache.get(m);
  if (cached && cached.key === key && m.phase - cached.at < 1.2 &&
      Math.hypot(m.x - cached.fromX, m.z - cached.fromZ) < 2.5) return cached.wp;
  const cell = 1.25;
  const minX = Math.min(m.x, tx) - 20; const maxX = Math.max(m.x, tx) + 20;
  const minZ = Math.min(m.z, tz) - 20; const maxZ = Math.max(m.z, tz) + 20;
  const nx = Math.ceil((maxX - minX) / cell); const nz = Math.ceil((maxZ - minZ) / cell);
  let wp: { x: number; z: number } | null = null;
  if (nx * nz <= 16000) {
    const radius = monsterRadius(m.kind);
    const near = OBSTACLES.filter(o => o.x > minX - 16 && o.x < maxX + 16 && o.z > minZ - 16 && o.z < maxZ + 16);
    const blocked = (ix: number, iz: number) =>
      pointInObstacle(minX + ix * cell, minZ + iz * cell, radius * .6, near) !== null;
    const start = { ix: Math.round((m.x - minX) / cell), iz: Math.round((m.z - minZ) / cell) };
    const goal = { ix: Math.round((tx - minX) / cell), iz: Math.round((tz - minZ) / cell) };
    const prev = new Int32Array(nx * nz).fill(-2);
    const queue = [start.iz * nx + start.ix]; prev[queue[0]!] = -1;
    for (let qi = 0; qi < queue.length; qi++) {
      const cur = queue[qi]!; const cx = cur % nx; const cz = Math.floor(cur / nx);
      if (cx === goal.ix && cz === goal.iz) break;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const ix = cx + dx; const iz = cz + dz;
        if (ix < 0 || iz < 0 || ix >= nx || iz >= nz) continue;
        const id = iz * nx + ix;
        if (prev[id] !== -2) continue;
        if (blocked(ix, iz) && !(ix === goal.ix && iz === goal.iz)) { prev[id] = -3; continue; }
        prev[id] = cur; queue.push(id);
      }
    }
    const points: { x: number; z: number }[] = [];
    let cur = goal.iz * nx + goal.ix;
    if (prev[cur] !== -2 && prev[cur] !== -3) {
      while (cur !== -1) {
        points.push({ x: minX + (cur % nx) * cell, z: minZ + Math.floor(cur / nx) * cell });
        cur = prev[cur]!;
      }
      points.reverse();
    }
    // Ponto visível mais longe ao longo do caminho (até ~7 m de percurso).
    let acc = 0; let last = points[0];
    for (const pt of points) {
      if (last) acc += Math.hypot(pt.x - last.x, pt.z - last.z);
      last = pt;
      if (acc > 7) break;
      if (Math.hypot(pt.x - m.x, pt.z - m.z) > .6 && !segmentBlocked(m, pt, .1)) wp = pt;
    }
    if (!wp && points.length) wp = points[Math.min(points.length - 1, 3)] ?? null;
  }
  pathCache.set(m, { key, at: m.phase, fromX: m.x, fromZ: m.z, wp });
  return wp;
}

function moveMonsterToward(m: Monster, tx: number, tz: number, speed: number, dt: number) {
  if (segmentBlocked(m, { x: tx, z: tz })) {
    const wp = pathWaypoint(m, tx, tz);
    if (wp && Math.hypot(wp.x - m.x, wp.z - m.z) > .6) { tx = wp.x; tz = wp.z; }
  }
  const dx = tx - m.x; const dz = tz - m.z; const d = Math.hypot(dx, dz);
  if (d < .05) return;
  const ux = dx / d; const uz = dz / d;
  const stepLen = Math.min(d, speed * dt);
  const direct = { x: m.x + ux * stepLen, z: m.z + uz * stepLen };
  if (!resolveCollisions(direct, monsterRadius(m.kind))) { m.x = direct.x; m.z = direct.z; return; }
  // Bateu: avalia leque de desvios (lado preferido fixo por monstro, para
  // não oscilar) e fica com o passo que de fato anda e mais aproxima do
  // alvo. Antes o primeiro desvio "aceitável" era tomado mesmo encostado
  // no muro — a criatura deslizava no mesmo trecho e parecia travada.
  const side = m.id % 2 ? 1 : -1;
  const heading = Math.atan2(ux, uz);
  let best: { x: number; z: number } | null = null; let bestScore = -Infinity;
  for (const turn of [.55, 1.05, 1.57, 2.15, 2.7, Math.PI]) {
    for (const sgn of [side, -side]) {
      const a = heading + sgn * turn;
      const cand = { x: m.x + Math.sin(a) * stepLen, z: m.z + Math.cos(a) * stepLen };
      resolveCollisions(cand, monsterRadius(m.kind));
      const moved = Math.hypot(cand.x - m.x, cand.z - m.z);
      if (moved < stepLen * .3) continue;
      const progress = d - Math.hypot(tx - cand.x, tz - cand.z);
      const score = progress + moved * .35 + (sgn === side ? stepLen * .2 : 0);
      if (score > bestScore) { bestScore = score; best = cand; }
    }
  }
  if (best) { m.x = best.x; m.z = best.z; }
}

/** Território: além disto do ponto de origem a criatura desiste de
 * assombrar/perseguir e volta para casa — ninguém é atraído até o diner
 * (print do Paulo: lobisomem empilhado na parceira na estrada do diner). */
export const MONSTER_HOME_LEASH = 55;
/** Raio do anel em que a criatura não investigada circula assombrando. */
export const MONSTER_HAUNT_RING = 7.5;
/** Distância mínima centro-a-centro entre monstro e outro corpo. */
export function monsterSeparation(kind: MonsterKind, otherRadius: number) {
  return monsterRadius(kind) + otherRadius + .35;
}

/** Ponto num anel ao redor de (cx,cz), adiantado no sentido de giro da
 * criatura: ela circula em vez de congelar encarando o jogador. */
function ringTarget(m: Monster, cx: number, cz: number, ring: number, lead: number) {
  const dir = m.id % 2 ? 1 : -1;
  const a = Math.atan2(m.x - cx, m.z - cz) + dir * lead;
  return { x: cx + Math.sin(a) * ring, z: cz + Math.cos(a) * ring };
}

/** Alvo do assombrar: ponto do anel alcançável daqui (livre e com linha
 * de visão), girando a partir do ângulo desejado. Sem isso, jogador do
 * outro lado de cerca/parede fazia a criatura vibrar encostada no muro
 * tentando circular por dentro dele. O ponto escolhido fica valendo por
 * ~1,6 s (ou até chegar nele): sem esse compromisso, dois candidatos do
 * anel alternavam a cada frame na quina da parede e a criatura tremia
 * no lugar (provado: 70 m "percorridos" numa caixa de 0,1×0,2 m).
 * Se nenhum ponto do anel é visível, mantém o desejado e a busca de
 * caminho a leva pela porta/portão. */
const hauntCache = new WeakMap<Monster, { at: number; x: number; z: number; playerX: number; playerZ: number }>();
function hauntTarget(m: Monster, cx: number, cz: number, d: number) {
  const cached = hauntCache.get(m);
  if (cached && m.phase - cached.at < 1.6 &&
      Math.hypot(cx - cached.playerX, cz - cached.playerZ) < 2.5 &&
      Math.hypot(m.x - cached.x, m.z - cached.z) > 1) return cached;
  const dir = m.id % 2 ? 1 : -1;
  const desired = Math.atan2(m.x - cx, m.z - cz) +
    dir * .55 * Math.min(1, MONSTER_HAUNT_RING / Math.max(3, d));
  let target = { x: cx + Math.sin(desired) * MONSTER_HAUNT_RING, z: cz + Math.cos(desired) * MONSTER_HAUNT_RING };
  for (const turn of [0, .45, -.45, .9, -.9, 1.35, -1.35, 1.8, -1.8, 2.3, -2.3, Math.PI]) {
    const a = desired + turn;
    const cand = { x: cx + Math.sin(a) * MONSTER_HAUNT_RING, z: cz + Math.cos(a) * MONSTER_HAUNT_RING };
    if (pointInObstacle(cand.x, cand.z, monsterRadius(m.kind) * .8)) continue;
    if (segmentBlocked(m, cand, .1)) continue;
    target = cand; break;
  }
  hauntCache.set(m, { at: m.phase, ...target, playerX: cx, playerZ: cz });
  return target;
}

/** Alvo de patrulha: ponto da órbita que não esteja dentro de prédio/
 * cerca (órbita do lobisomem cruza o celeiro; mirar dentro dele fazia a
 * criatura pacer encostada na parede). Gira o ângulo até achar chão livre. */
const patrolCache = new WeakMap<Monster, { at: number; x: number; z: number }>();
function patrolTarget(m: Monster, orbitR: number, orbitW: number) {
  // Cache curto: pointInObstacle varre ~770 colisores; alvo de órbita não
  // precisa ser recalculado todo frame.
  const cached = patrolCache.get(m);
  if (cached && m.phase - cached.at < .3) return cached;
  const base = m.phase * orbitW + m.id * 2.4;
  let target = { x: m.homeX, z: m.homeZ };
  for (let k = 0; k < 16; k++) {
    const a = base + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * .4;
    const x = m.homeX + Math.sin(a) * orbitR;
    const z = m.homeZ + Math.cos(a) * orbitR;
    if (!pointInObstacle(x, z, monsterRadius(m.kind))) { target = { x, z }; break; }
  }
  patrolCache.set(m, { at: m.phase, ...target });
  return target;
}

/** Alvo da rota de patrulha do território: avança ao chegar perto do ponto
 * (ou se demorar demais — ponto inalcançável atrás de cerca não congela a
 * criatura). Rota em loop gira; rota aberta vai e volta (espírito sai do
 * cemitério, cruza a estrada e retorna pelo mesmo caminho). */
function routeTarget(m: Monster): { x: number; z: number } | null {
  const pts = m.route;
  if (pts.length < 2) return null;
  let target = pts[m.routeIndex % pts.length]!;
  if (Math.hypot(m.x - target.x, m.z - target.z) < 2.2 || m.phase - m.routeAt > 28) {
    if (m.routeLoop) {
      m.routeIndex = (m.routeIndex + 1) % pts.length;
    } else {
      m.routeIndex += m.routeDir;
      if (m.routeIndex >= pts.length) { m.routeDir = -1; m.routeIndex = pts.length - 2; }
      else if (m.routeIndex < 0) { m.routeDir = 1; m.routeIndex = 1; }
    }
    m.routeAt = m.phase;
    target = pts[m.routeIndex % pts.length]!;
  }
  return target;
}

/** Empurra o monstro para fora de outro corpo (jogador/parceira): ninguém
 * dentro de ninguém. Só o monstro se move — jogador e parceira nunca são
 * empurrados. Se o empurrão radial cai em colisor, gira ao redor do corpo
 * até achar ponto livre na distância mínima. */
function separateMonsterFrom(m: Monster, cx: number, cz: number, minimum: number): boolean {
  const dx = m.x - cx; const dz = m.z - cz; const d = Math.hypot(dx, dz);
  if (d >= minimum) return false;
  const base = d > .001 ? Math.atan2(dx, dz) : m.id * 2.4;
  for (const turn of [0, .45, -.45, .9, -.9, 1.4, -1.4, 1.95, -1.95, 2.5, -2.5, Math.PI]) {
    const a = base + turn;
    const cand = { x: cx + Math.sin(a) * minimum, z: cz + Math.cos(a) * minimum };
    if (pointInObstacle(cand.x, cand.z, monsterRadius(m.kind) * .85)) continue;
    m.x = cand.x; m.z = cand.z; return true;
  }
  m.x = cx + Math.sin(base) * minimum; m.z = cz + Math.cos(base) * minimum;
  resolveCollisions(m, monsterRadius(m.kind));
  return true;
}

export function weaponDamage(kind: MonsterKind, weapon: WeaponId) {
  if (kind === 'vampiro') return weapon === 'estaca' ? WEAPONS.estaca.damage : WEAPONS[weapon].damage * .12;
  return BESTIARY[kind].weakness.includes(weapon) ? WEAPONS[weapon].damage : 0;
}
export function caseClues(s: Sim, id: number) { return CASES[id]?.clues.filter(c => s.clues.includes(c.id)).length ?? 0; }
export function nearestClue(s: Sim) { return CASES.flatMap(c => c.clues).find(c => !s.clues.includes(c.id) && distance(s.player, c) < 4.8); }
/**
 * Distância de um ponto à carroceria: mede até o segmento central do carro
 * (frente–traseira), então entrar pela porta, pela frente ou pela traseira
 * exige estar perto do carro de verdade — antes eram 5 m do centro e dava
 * para "entrar" de longe, no meio da estrada.
 */
export function carBodyDistance(car: Sim['car'], p: { x: number; z: number }) {
  const fx = Math.sin(car.yaw); const fz = Math.cos(car.yaw);
  const along = Math.max(-1.9, Math.min(1.9, (p.x - car.x) * fx + (p.z - car.z) * fz));
  return Math.hypot(p.x - (car.x + fx * along), p.z - (car.z + fz * along));
}
/**
 * Colisão do carro: cinco círculos ao longo da carroceria (5,5 m × ~2,1 m)
 * aproximam o retângulo sem deixar o meio da lateral atravessar postes e
 * árvores, como acontecia com só dois círculos. Retorna o empurrão total
 * aplicado, para a resposta distinguir batida de frente de raspão lateral.
 */
export function resolveCarCollisions(car: { x: number; z: number; yaw: number }) {
  const fx = Math.sin(car.yaw); const fz = Math.cos(car.yaw);
  const startX = car.x; const startZ = car.z; let hit = false;
  for (const offset of [-1.85, -.92, 0, .92, 1.85]) {
    const probe = { x: car.x + fx * offset, z: car.z + fz * offset };
    if (resolveCollisions(probe, 1.05)) {
      hit = true;
      car.x += probe.x - (car.x + fx * offset);
      car.z += probe.z - (car.z + fz * offset);
    }
  }
  return { hit, pushX: car.x - startX, pushZ: car.z - startZ };
}
/**
 * Onde o jogador desce: porta do motorista, porta do passageiro, traseira,
 * frente — sempre no referencial do carro (antes era sempre +3 m em X do
 * mundo, o que jogava o jogador dentro de parede/prédio dependendo do rumo).
 * Escolhe o primeiro ponto livre de colisão.
 */
export function carExitPosition(s: Sim) {
  const fx = Math.sin(s.car.yaw); const fz = Math.cos(s.car.yaw);
  // Eixo lateral local +x do carro (lado do motorista): (cos yaw, -sin yaw).
  const rx = fz; const rz = -fx;
  const candidates: [number, number][] = [[1.9, .2], [-1.9, .2], [1.9, -1.3], [-1.9, -1.3], [0, -3.7], [0, 3.7], [2.7, 0], [-2.7, 0]];
  for (const [side, along] of candidates) {
    const x = s.car.x + rx * side + fx * along;
    const z = s.car.z + rz * side + fz * along;
    if (!pointInObstacle(x, z, PLAYER_RADIUS)) return { x, z };
  }
  const fallback = { x: s.car.x + rx * 1.9 + fx * .2, z: s.car.z + rz * 1.9 + fz * .2 };
  // Carro encurralado: descer nunca pode deixar o jogador dentro de parede.
  unstickPosition(fallback, PLAYER_RADIUS);
  return fallback;
}
const DINER_SAVE_POINT = { x: -15, z: 12 };
/**
 * Alvo do botão Ação/tecla E. Carro e diner disputam pela proximidade:
 * estacionar no diner não pode impedir de entrar no carro (antes o diner
 * tinha prioridade absoluta num raio de 8 m), nem o carro pode bloquear o
 * salvamento de quem está na porta do diner.
 */
export function interactionTarget(s: Sim): 'car' | 'diner' | 'clue' | 'policeman' | 'partner' | 'npc' | null {
  if (s.driving) return 'car';
  const nearCar = carBodyDistance(s.car, s.player) < CAR_ENTRY_RANGE;
  const nearDiner = distance(s.player, DINER_SAVE_POINT) < 8;
  if (nearCar && (!nearDiner || distance(s.player, s.car) <= distance(s.player, DINER_SAVE_POINT))) return 'car';
  if (nearDiner) return 'diner';
  if (nearCar) return 'car';
  if (nearestClue(s)) return 'clue';
  // Conversas opcionais: prioridade mais baixa, nunca bloqueiam carro,
  // save no diner nem pista. A parceira acompanha o jogador, então fica
  // abaixo do policial — senão ela roubaria a conversa na delegacia.
  if (nearPoliceman(s.policeman, s.player)) return 'policeman';
  // Morador antes da parceira: ela acompanha o jogador e roubaria a
  // conversa em qualquer lugar com morador perto.
  if (nearestNpc(s.npcs, s.player)) return 'npc';
  return nearPartner(s.partner, s.player) ? 'partner' : null;
}
export function nearbyInteraction(s: Sim): string | null {
  const target = interactionTarget(s);
  if (target === 'car') return s.driving ? 'Sair do carro' : 'Entrar no carro';
  if (target === 'diner') return 'Salvar no diner · recuperar suprimentos';
  if (target === 'clue') {
    const clue = nearestClue(s);
    if (clue) return s.flashlight ? `Investigar ${clue.name.toLowerCase()}` : 'Ligar a lanterna para investigar';
  }
  if (target === 'policeman') return 'Falar com o policial de Ashwood';
  if (target === 'npc') {
    const npc = nearestNpc(s.npcs, s.player);
    if (npc) return `Falar com ${npc.def.name}`;
  }
  if (target === 'partner') return 'Falar com a parceira';
  return null;
}
export function interact(s: Sim): 'save' | undefined {
  if (s.mode !== 'playing' || s.result !== null) return;
  if (s.driving) {
    // Nada de pular do carro a 100 km/h e parar instantaneamente.
    if (Math.abs(s.car.speed) > 4) { tell(s, 'Pare o carro para sair.'); return; }
    s.driving = false;
    const exit = carExitPosition(s);
    s.player.x = exit.x; s.player.z = exit.z; s.player.y = 0; s.player.vy = 0;
    s.player.yaw = s.car.yaw; s.player.moving = false; s.player.running = false; s.player.velX = 0; s.player.velZ = 0; s.player.speed = 0;
    s.car.speed = 0; s.car.steer = 0;
    tell(s, 'De volta à estrada.');
    partnerSay(s, 'sair-carro', s.car); return;
  }
  const target = interactionTarget(s);
  if (target === 'diner') {
    s.health = 100; s.saltCount = 3;
    for (const w of WEAPON_ORDER) { s.ammo[w] = WEAPONS[w].capacity; s.reserve[w] = w === 'agua' ? 16 : 48; }
    tell(s, 'Progresso salvo. Café quente, munição e uma nova chance.'); return 'save';
  }
  if (target === 'car') {
    s.driving = true; s.car.speed = 0; s.car.steer = 0;
    s.player.x = s.car.x; s.player.z = s.car.z; s.player.y = 0; s.player.vy = 0;
    s.player.velX = 0; s.player.velZ = 0; s.player.speed = 0; s.player.moving = false; s.player.running = false;
    tell(s, 'Motor ligado. A estrada é sua.');
    partnerSay(s, 'entrar-carro', s.car); return;
  }
  const clue = nearestClue(s);
  if (clue && s.flashlight) {
    s.clues.push(clue.id); const c = CASES.find(c => c.clues.some(p => p.id === clue.id));
    tell(s, `Pista encontrada: ${clue.name}. Diário atualizado.`);
    partnerSay(s, 'pista', clue);
    if (c && caseClues(s, c.id) === 3 && !s.discovered.includes(c.kind)) { s.discovered.push(c.kind); tell(s, `${BESTIARY[c.kind].name} identificado. ${clue.note}`); }
  }
  if (target === 'policeman') {
    tell(s, policemanLine(s.policeman.talks));
    s.policeman.talks++;
  }
  if (target === 'npc') {
    const npc = nearestNpc(s.npcs, s.player);
    if (npc) {
      const line = talkToNpc(npc, s.player, s.time);
      s.npcSpeech = line; s.npcSpeechUntil = s.time + npcSpeechDuration(line);
    }
  }
  if (target === 'partner') {
    // Conversa na legenda dela (antes disputava o aviso do jogo).
    const line = partnerTalkLine(s.partner, s.time);
    s.partnerSpeech = line; s.partnerSpeechUntil = s.time + partnerSpeechDuration(line);
  }
  return undefined;
}
/**
 * Equipa uma arma (único caminho usado por toque, HUD, diário e teclado).
 * Trocar no meio da recarga cancela a recarga — antes o botão Arma ficava
 * desabilitado durante a recarga e parecia quebrado no celular.
 */
export function equipWeapon(s: Sim, weapon: WeaponId): boolean {
  // Dirigindo, arma fica guardada (vale p/ toque, HUD, diário e teclado —
  // antes só o botão de toque era desabilitado e o resto trocava no volante).
  if (s.driving || s.weapon === weapon) return false;
  s.weapon = weapon;
  if (s.reload > 0) s.reload = 0;
  tell(s, `${WEAPONS[weapon].name} equipada.`);
  return true;
}
/** Botão Arma: cicla as 5 armas na ordem do inventário. */
export function cycleWeapon(s: Sim, direction: 1 | -1 = 1): WeaponId {
  const index = WEAPON_ORDER.indexOf(s.weapon);
  const next = WEAPON_ORDER[(index + direction + WEAPON_ORDER.length) % WEAPON_ORDER.length] ?? 'sal';
  equipWeapon(s, next);
  return s.weapon;
}
/** Lanterna apaga ao dirigir (faróis assumem); alternar no volante não muda o estado p/ quando descer. */
export function toggleFlashlight(s: Sim): boolean {
  if (s.driving) return false;
  s.flashlight = !s.flashlight;
  return true;
}
export function reloadWeapon(s: Sim) {
  if (s.driving || WEAPONS[s.weapon].melee || s.reload > 0 || s.ammo[s.weapon] >= WEAPONS[s.weapon].capacity || s.reserve[s.weapon] <= 0) return;
  s.reload = WEAPONS[s.weapon].reload; tell(s, 'Recarregando…');
}
export function fire(s: Sim, aimYaw: number) {
  if (s.mode !== 'playing' || s.driving || s.reload > 0 || s.cooldown > 0 || s.result !== null) return false;
  if (s.ammo[s.weapon] <= 0) { tell(s, 'Sem munição. Pressione R para recarregar.'); return false; }
  const w = WEAPONS[s.weapon];
  if (!w.melee) s.ammo[s.weapon]--;
  s.shot = .22; s.cooldown = w.cooldown; s.action = w.cooldown; s.actionDuration = w.cooldown;
  const inSight = s.monsters.filter(m => {
    const d = distance(s.player, m);
    const dot = ((m.x - s.player.x) * Math.sin(aimYaw) + (m.z - s.player.z) * Math.cos(aimYaw)) / Math.max(.01, d);
    return m.health > 0 && m.visible && d < w.range && dot > (w.melee ? -.15 : .82);
  }).sort((a, b) => distance(s.player, a) - distance(s.player, b));
  // Fase 3: parede/casa/árvore entre o Mercer e a criatura bloqueia o tiro.
  const candidates = inSight.filter(m => !segmentBlocked(s.player, m));
  const target = candidates[0];
  if (!target && inSight.length > 0) tell(s, 'O tiro bateu num obstáculo. Mude de posição.');
  if (target) {
    const damage = weaponDamage(target.kind, s.weapon);
    if (target.caseId >= 0 && caseClues(s, target.caseId) < 3) { tell(s, 'A entidade está ancorada. Encontre as três pistas primeiro.'); return true; }
    target.health -= damage;
    if (damage > 0) {
      const d = Math.max(.01, distance(s.player, target));
      target.recoilX = (target.x - s.player.x) / d * (w.melee ? 4.2 : 2.4);
      target.recoilZ = (target.z - s.player.z) / d * (w.melee ? 4.2 : 2.4);
    }
    tell(s, damage ? `${BESTIARY[target.kind].name}: ${Number(damage.toFixed(2))} de dano.` : 'Arma ineficaz. Consulte as fraquezas no diário.');
    if (!s.discovered.includes(target.kind)) s.discovered.push(target.kind);
    if (target.health <= 0 && target.caseId >= 0 && !s.completed.includes(target.caseId)) {
      s.completed.push(target.caseId); s.result = target.caseId; s.activeCase = CASES.find(c => !s.completed.includes(c.id))?.id ?? target.caseId;
      tell(s, 'Caso encerrado. Mais uma alma encontrou descanso.');
      // A legenda espera atrás da tela de resultado (o tempo congela nela)
      // e aparece quando o jogador volta para a estrada ao lado dela.
      partnerSay(s, 'caso', target);
    }
  }
  return true;
}
export function laySalt(s: Sim) {
  if (s.driving) { tell(s, 'Desça do carro para traçar o círculo de sal.'); return; }
  if (s.saltCount <= 0) { tell(s, 'Sem sal disponível. Reabasteça no diner.'); return; }
  s.saltCount--; s.salt = { x: s.player.x, z: s.player.z, life: 35 }; tell(s, 'Círculo de sal traçado. Demônios não atravessam a barreira.');
}
export function monsterRadius(kind: MonsterKind) {
  return kind === 'lobisomem' ? 1 : kind === 'demonio' ? .72 : .62;
}
function approachAngle(current: number, target: number, amount: number) {
  const delta = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return current + delta * amount;
}
export function step(s: Sim, input: Input, dt: number) {
  if (s.mode !== 'playing' || s.result !== null) return;
  // dt/input inválidos (aba suspensa, NaN) nunca envenenam a simulação:
  // posição NaN não colide, não anda e não se recupera sozinha.
  if (!Number.isFinite(dt) || dt <= 0) return;
  const axis = (v: number) => (Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);
  input = { ...input, forward: axis(input.forward), strafe: axis(input.strafe), yaw: Number.isFinite(input.yaw) ? input.yaw : s.player.yaw };
  dt = Math.min(dt, .05); s.time += dt; s.hour = (s.hour + dt / 30) % 24;
  s.weather = Math.floor(s.time / 90) % 3 === 2 ? 'chuva' : 'neblina';
  const night = s.hour >= 18 || s.hour < 6;
  s.shot = Math.max(0, s.shot - dt); s.cooldown = Math.max(0, s.cooldown - dt); s.action = Math.max(0, s.action - dt);
  if (s.reload > 0) {
    s.reload = Math.max(0, s.reload - dt);
    if (s.reload === 0) { const n = Math.min(WEAPONS[s.weapon].capacity - s.ammo[s.weapon], s.reserve[s.weapon]); s.ammo[s.weapon] += n; s.reserve[s.weapon] -= n; }
  }
  if (s.salt) { s.salt.life -= dt; if (s.salt.life <= 0) s.salt = null; }
  if (s.driving) {
    const throttle = Math.max(-1, Math.min(1, input.forward));
    const steerTarget = Math.max(-1, Math.min(1, input.strafe));
    // Direção suavizada: o volante (e as rodas dianteiras) gira progressivo,
    // sem tranco ao tocar/soltar o joystick ou a tecla.
    s.car.steer += (steerTarget - s.car.steer) * (1 - Math.exp(-7 * dt));
    if (Math.abs(s.car.steer) < .001) s.car.steer = 0;
    if (input.jump) {
      // Espaço/botão Freio dirigindo = freio de mão: para rápido, sem ré.
      const decel = FEEL.CAR_HANDBRAKE * dt;
      s.car.speed = Math.abs(s.car.speed) <= decel ? 0 : s.car.speed - Math.sign(s.car.speed) * decel;
    } else if (throttle !== 0) {
      // Pedal contrário ao movimento é freio (forte); só depois vira ré.
      const braking = Math.abs(s.car.speed) > .5 && Math.sign(throttle) !== Math.sign(s.car.speed);
      const accel = braking ? FEEL.CAR_BRAKE : throttle > 0 ? FEEL.CAR_ACCEL : FEEL.CAR_REVERSE_ACCEL;
      s.car.speed += throttle * accel * dt;
    } else {
      // Sem pedal: freio-motor/rolamento, o carro não desliza para sempre.
      const decel = 2.2 * dt;
      s.car.speed = Math.abs(s.car.speed) <= decel ? 0 : s.car.speed - Math.sign(s.car.speed) * decel;
    }
    s.car.speed *= Math.exp(-FEEL.CAR_DRAG * dt);
    s.car.speed = Math.max(-FEEL.CAR_REVERSE_MAX, Math.min(FEEL.CAR_MAX, s.car.speed));
    if (throttle === 0 && Math.abs(s.car.speed) < .02) s.car.speed = 0;
    // Virar: sem velocidade não gira no lugar; em alta velocidade a direção
    // fica mais pesada (antes 1,7 rad/s a qualquer velocidade = giro louco
    // na estrada). Na ré, o sinal inverte como num carro de verdade.
    // Subpassos: a 30 m/s com dt grande (fps baixo no celular) um passo só
    // anda 1,5 m e tunela parede fina/cerca/porta. Cada subpasso anda no
    // máximo ~0,35 m e resolve a colisão antes de seguir.
    const subSteps = Math.max(1, Math.min(8, Math.ceil(Math.abs(s.car.speed) * dt / .35)));
    const subDt = dt / subSteps;
    for (let i = 0; i < subSteps; i++) {
      const speedFactor = Math.min(1, Math.abs(s.car.speed) / 7);
      const stability = 1 / (1 + Math.max(0, Math.abs(s.car.speed) - 11) * .05);
      s.car.yaw -= s.car.steer * FEEL.STEER * speedFactor * stability * Math.sign(s.car.speed) * subDt;
      s.car.x += Math.sin(s.car.yaw) * s.car.speed * subDt; s.car.z += Math.cos(s.car.yaw) * s.car.speed * subDt;
      const impact = resolveCarCollisions(s.car);
      if (impact.hit && s.car.speed !== 0) {
        const fx = Math.sin(s.car.yaw); const fz = Math.cos(s.car.yaw);
        const pushLength = Math.hypot(impact.pushX, impact.pushZ);
        // Quanto do movimento era "para dentro" do obstáculo: batida de frente
        // perde quase toda a velocidade; raspão lateral só arrasta um pouco
        // (antes qualquer toque multiplicava a velocidade por .3 a cada frame
        // e o carro ficava grudado, sem conseguir manobrar encostado).
        const into = pushLength > .0001
          ? -(impact.pushX * fx + impact.pushZ * fz) / pushLength * Math.sign(s.car.speed)
          : 0;
        if (into > .35) s.car.speed *= Math.max(.12, 1 - .8 * into);
        else if (into > -.2) s.car.speed *= Math.exp(-.7 * subDt);
        // into <= -.2: já está saindo do obstáculo (ré p/ desencostar) — não pune.
      }
    }
    // Criatura no caminho é empurrada/derrubada pelo carro, sem dano (a
    // fraqueza de cada caso continua valendo) e sem atravessar a carroceria.
    for (const m of s.monsters) {
      if (m.health <= 0) continue;
      const fx = Math.sin(s.car.yaw); const fz = Math.cos(s.car.yaw);
      const along = Math.max(-1.9, Math.min(1.9, (m.x - s.car.x) * fx + (m.z - s.car.z) * fz));
      const nearX = s.car.x + fx * along; const nearZ = s.car.z + fz * along;
      const dx = m.x - nearX; const dz = m.z - nearZ;
      const d = Math.hypot(dx, dz); const min = 1.15 + monsterRadius(m.kind) * .6;
      if (d >= min) continue;
      const nx = d > .001 ? dx / d : fz; const nz = d > .001 ? dz / d : -fx;
      m.x = nearX + nx * min; m.z = nearZ + nz * min;
      if (Math.abs(s.car.speed) > 2) {
        m.recoilX = fx * s.car.speed * .45 + nx * 3;
        m.recoilZ = fz * s.car.speed * .45 + nz * 3;
        m.lunge = Math.max(m.lunge, .3);
      }
      resolveCollisions(m, monsterRadius(m.kind));
    }
    s.player.x = s.car.x; s.player.z = s.car.z;
    s.player.velX = 0; s.player.velZ = 0; s.player.speed = 0; s.player.moving = false; s.player.running = false;
  } else {
    // Analógico de verdade: a magnitude do input (joystick empurrado só um
    // pouco = andar devagar) escala a velocidade-alvo; teclado é magnitude 1.
    const rawLength = Math.hypot(input.forward, input.strafe);
    const magnitude = Math.min(1, rawLength);
    const fx = Math.sin(input.yaw); const fz = Math.cos(input.yaw);
    const dx = rawLength > 0 ? (fx * input.forward - fz * input.strafe) / rawLength : 0;
    const dz = rawLength > 0 ? (fz * input.forward + fx * input.strafe) / rawLength : 0;
    const targetSpeed = magnitude * (input.run ? FEEL.RUN : FEEL.WALK);
    // Aceleração/desaceleração suave: a velocidade real persegue a alvo com
    // taxa exponencial (independente do fps). Virar de direção também passa
    // pela suavização, então não há tranco nem parada instantânea.
    if (!Number.isFinite(s.player.velX) || !Number.isFinite(s.player.velZ)) { s.player.velX = 0; s.player.velZ = 0; }
    const currentSpeed = Math.hypot(s.player.velX, s.player.velZ);
    const rate = targetSpeed >= currentSpeed ? FEEL.MOVE_ACCEL : FEEL.MOVE_DECEL;
    const blend = 1 - Math.exp(-rate * dt);
    s.player.velX += (dx * targetSpeed - s.player.velX) * blend;
    s.player.velZ += (dz * targetSpeed - s.player.velZ) * blend;
    if (targetSpeed === 0 && Math.hypot(s.player.velX, s.player.velZ) < .03) { s.player.velX = 0; s.player.velZ = 0; }
    const speed = Math.hypot(s.player.velX, s.player.velZ);
    // Sub-passos curtos com colisão em cada um: desliza em parede/canto/
    // batente de porta em vez de grudar ou atravessar num passo só.
    const startX = s.player.x; const startZ = s.player.z;
    const steps = Math.max(1, Math.min(4, Math.ceil(speed * dt / .2)));
    for (let i = 0; i < steps; i++) {
      s.player.x += s.player.velX * dt / steps; s.player.z += s.player.velZ * dt / steps;
      resolveCollisions(s.player, PLAYER_RADIUS);
    }
    // speed/moving/running refletem o deslocamento REAL (pós-colisão): a
    // animação casa com o chão, sem deslizar encostado na parede.
    s.player.speed = Math.hypot(s.player.x - startX, s.player.z - startZ) / dt;
    s.player.moving = s.player.speed > .12;
    s.player.running = s.player.speed > (FEEL.WALK + FEEL.RUN) / 2;
    // Travado: corpo sempre de frente p/ a mira (strafe de shooter, inclusive
    // parado e andando de costas). Livre: corpo vira p/ onde anda.
    if (input.aimLocked) s.player.yaw = input.yaw;
    else if (magnitude > .12) s.player.yaw = Math.atan2(dx, dz);
    if (input.jump && s.player.y <= .01) s.player.vy = FEEL.JUMP;
    s.player.vy -= FEEL.GRAVITY * dt; s.player.y = Math.max(0, s.player.y + s.player.vy * dt);
    if (s.player.y === 0) s.player.vy = 0;
  }
  // Policial da delegacia: patrulha/encara o jogador; a pé, o corpo dele
  // empurra de leve (depois o mundo resolve, p/ não enfiar na cerca).
  stepPoliceman(s.policeman, s.player, dt);
  if (!s.driving && resolvePolicemanCollision(s.policeman, s.player, PLAYER_RADIUS)) {
    resolveCollisions(s.player, PLAYER_RADIUS);
  }
  // Parceira: acompanha a pé, vai de carona dirigindo, nunca empurra o
  // jogador (quem sai da frente é ela) e não entra no save.
  stepPartner(s.partner, { player: s.player, driving: s.driving, car: s.car, monsters: s.monsters }, dt);
  // Moradores: rotina, separação de jogador/parceira/monstros/carro e
  // colisão suave com o jogador a pé (mundo resolve depois do empurrão).
  stepNpcs(s.npcs, {
    player: s.player, partner: s.partner, monsters: s.monsters,
    driving: s.driving, car: s.car, time: s.time,
  }, dt);
  if (!s.driving && resolveNpcPlayerCollisions(s.npcs, s.player, PLAYER_RADIUS)) {
    resolveCollisions(s.player, PLAYER_RADIUS);
  }
  s.player.x = Math.max(-390, Math.min(390, s.player.x)); s.player.z = Math.max(-390, Math.min(390, s.player.z));
  s.car.x = Math.max(-390, Math.min(390, s.car.x)); s.car.z = Math.max(-390, Math.min(390, s.car.z));
  s.emf = 0;
  // Contexto do jogador p/ presença: interior assombrado e refúgio do diner
  // (perto do diner nenhuma criatura persegue/assombra — é o porto seguro;
  // o EMF continua reagindo, só o ataque não entra).
  const playerInterior = s.driving ? null : interiorAt(s.player.x, s.player.z);
  const playerInHauntedInterior = !!playerInterior &&
    (HAUNTED_INTERIORS.has(playerInterior.id) || playerInterior.light === 'vela');
  const playerSafeAtDiner = Math.hypot(s.player.x + 20, s.player.z - 5) < 24;
  for (const m of s.monsters) {
    if (m.health <= 0) continue;
    m.phase += dt; m.attack = Math.max(0, m.attack - dt); m.lunge = Math.max(0, m.lunge - dt);
    m.dashCooldown = Math.max(0, m.dashCooldown - dt); m.dashTime = Math.max(0, m.dashTime - dt);
    m.x += m.recoilX * dt; m.z += m.recoilZ * dt;
    resolveCollisions(m, monsterRadius(m.kind));
    const recoilDamping = Math.exp(-10 * dt); m.recoilX *= recoilDamping; m.recoilZ *= recoilDamping;
    const d = distance(s.player, m);
    // Manifestação: fantasma/espírito some e volta, mas perto do jogador
    // fica visível por mais tempo (encontro de verdade, não só EMF).
    m.visible = m.kind === 'fantasma' || m.kind === 'espirito'
      ? Math.sin(m.phase * 1.3) > (d < 24 ? -.9 : -.65) : true;
    // EMF reage mesmo com a criatura invisível; espírito/fantasma "grita"
    // de mais longe (60 m) que os corpóreos (50 m) — o bip do mixer e o
    // medidor do HUD acompanham, e os postes piscam com fantasma a <30 m.
    const emfRange = m.kind === 'fantasma' || m.kind === 'espirito' ? 60 : 50;
    s.emf = Math.max(s.emf, Math.max(0, 1 - d / emfRange));
    if (m.kind === 'vampiro' && d < 36 && m.visible && !s.discovered.includes('vampiro')) {
      s.discovered.push('vampiro'); tell(s, 'Vampiro à vista. Apenas a estaca de madeira é plenamente eficaz.');
    }
    const investigated = m.caseId < 0 || caseClues(s, m.caseId) === 3;
    // Jogador no lugar assombrado DESTA criatura (interior assombrado ou
    // perto do local do caso): ela se manifesta — assombra de qualquer
    // ponto do território e, investigada, persegue de mais longe.
    const casePlace = m.caseId >= 0 ? CASES[m.caseId] : undefined;
    const inHauntPlace = !!casePlace && (playerInHauntedInterior ||
      Math.hypot(s.player.x - casePlace.x, s.player.z - casePlace.z) < 34);
    // Território: longe demais de casa (atraída pelo jogador) ou jogador
    // longe demais do território dela, a criatura desiste e volta — nunca
    // segue/assombra até o diner nem fica empilhada na parceira lá.
    const homeDist = Math.hypot(m.x - m.homeX, m.z - m.homeZ);
    const playerHomeDist = Math.hypot(s.player.x - m.homeX, s.player.z - m.homeZ);
    const returning = homeDist > MONSTER_HOME_LEASH;
    const chaseRange = (night ? 34 : 24) + (inHauntPlace ? 18 : 0);
    const chasing = d < chaseRange && investigated && !s.driving && !returning &&
      playerHomeDist < MONSTER_HOME_LEASH + 7 && !playerSafeAtDiner;
    if (chasing && d < 60) m.yaw = approachAngle(m.yaw, Math.atan2(s.player.x - m.x, s.player.z - m.z), 1 - Math.exp(-7 * dt));
    if (!chasing) {
      // Patrulha contínua (também invisível: fantasma some da vista, não
      // congela no lugar): segue a rota do território cruzando a estrada
      // (sem rota, órbita ao redor de casa) e, sem investigação, assombra
      // circulando num anel ao redor do jogador — antes parava a ~7 m e
      // congelava ali para sempre (provado em simulação: 0,00 m no segundo
      // minuto), e o jogador/parceira atravessavam/empilhavam nela.
      const orbitR = m.kind === 'lobisomem' ? 16 : m.kind === 'vampiro' ? 13 : m.kind === 'demonio' ? 8 : 10;
      const orbitW = m.kind === 'lobisomem' ? .11 : m.kind === 'vampiro' ? .09 : m.kind === 'demonio' ? .1 : .08;
      let { x: tx, z: tz } = routeTarget(m) ?? patrolTarget(m, orbitR, orbitW);
      let patrolSpeed = MONSTER_PATROL_SPEED[m.kind];
      let facePlayer = false;
      if (returning) {
        tx = m.homeX; tz = m.homeZ; patrolSpeed = Math.max(patrolSpeed, 3.1);
      } else if (!investigated && !s.driving && !playerSafeAtDiner &&
          playerHomeDist < MONSTER_HOME_LEASH + 7 && (d < 30 || inHauntPlace)) {
        // Assombra circulando: alvo adiantado no anel de ~7,5 m; se o
        // jogador avança, o alvo do anel recua de lado — ela nunca para
        // sobre o jogador/parceira nem vira estátua encarando. No lugar
        // assombrado dela, vem de qualquer ponto do território.
        const ring = hauntTarget(m, s.player.x, s.player.z, d);
        tx = ring.x; tz = ring.z;
        patrolSpeed = Math.min(inHauntPlace ? 3 : 2.7,
          (inHauntPlace ? 2.3 : 2) + Math.abs(d - MONSTER_HAUNT_RING) * .3);
        facePlayer = true;
      }
      const pdx = tx - m.x; const pdz = tz - m.z; const pd = Math.hypot(pdx, pdz);
      // Sem limiar de parada: ao alcançar o alvo da órbita ela acompanha o
      // deslocamento dele em vez de parar e arrancar (stop-start).
      if (pd > .05) moveMonsterToward(m, tx, tz, patrolSpeed, dt);
      m.yaw = approachAngle(m.yaw,
        facePlayer ? Math.atan2(s.player.x - m.x, s.player.z - m.z) : Math.atan2(pdx, pdz),
        1 - Math.exp(-4 * dt));
    }
    if (chasing) {
      // Perseguição no ritmo do jogador atual: correr (4,3) escapa de quase
      // tudo; lobisomem à noite é a exceção que obriga a usar a coleira, o
      // carro ou o refúgio do diner (variante rápida tem teto).
      let speed = MONSTER_CHASE_SPEED[m.kind];
      if (m.kind === 'lobisomem' && !night) speed *= .85;
      if (m.variant) speed = Math.min(speed * WOLF_VARIANTS[m.variant].speed, night ? 5 : 4.6);
      if (m.kind === 'demonio') speed *= .55 + Math.abs(Math.sin(m.phase * 5.7)) * .9;
      if (m.kind === 'vampiro' && d >= 4 && d <= 16 && m.dashCooldown === 0) { m.dashTime = .6; m.dashCooldown = 3; }
      if (m.kind === 'vampiro' && m.dashTime > 0) speed *= VAMPIRE_DASH_MULTIPLIER;
      const blocked = m.kind === 'demonio' && s.salt && distance(s.player, s.salt) < 4.5;
      if (blocked || d <= 2.15) {
        // No alcance do ataque (ou barrada pelo sal): circula o jogador
        // em vez de congelar colada nele/na parceira entre um golpe e outro.
        const ring = ringTarget(m, s.player.x, s.player.z, blocked ? 4.9 : 2.15, .8);
        moveMonsterToward(m, ring.x, ring.z, m.kind === 'demonio' ? 1.2 : 1.5, dt);
      } else {
        moveMonsterToward(m, s.player.x, s.player.z, speed, dt);
      }
      if (d < 3 && m.attack === 0 && !blocked && m.visible && !segmentBlocked(m, s.player)) { s.health = Math.max(0, s.health - (night ? 14 : 9)); m.attack = 1.35; m.lunge = .42; }
    }
  }
  // Separação física final (2 passadas: a colisão com o mundo pode empurrar
  // de volta para dentro de alguém): monstro×monstro, monstro×jogador e
  // monstro×parceira — ninguém dentro de ninguém, distância mínima sempre.
  // Antes só havia monstro×monstro: perseguição parava a ~1,8 m do jogador
  // exatamente onde a parceira fica (provado: 0,33 m dela) e o assombrar
  // congelado era atravessado pelo jogador (0,12 m).
  for (let pass = 0; pass < 2; pass++) {
    const moved = new Set<Monster>();
    for (const m of s.monsters) {
      if (m.health <= 0) continue;
      m.x = Math.max(-390, Math.min(390, m.x)); m.z = Math.max(-390, Math.min(390, m.z));
      if (!s.driving && separateMonsterFrom(m, s.player.x, s.player.z, monsterSeparation(m.kind, PLAYER_RADIUS))) moved.add(m);
      if (!s.partner.riding && separateMonsterFrom(m, s.partner.x, s.partner.z, monsterSeparation(m.kind, PARTNER_RADIUS))) moved.add(m);
    }
    for (let i = 0; i < s.monsters.length; i++) {
      const a = s.monsters[i]; if (!a || a.health <= 0) continue;
      for (let j = i + 1; j < s.monsters.length; j++) {
        const b = s.monsters[j]; if (!b || b.health <= 0) continue;
        const dx = b.x - a.x; const dz = b.z - a.z; const d = Math.hypot(dx, dz); const minimum = a.kind === 'lobisomem' || b.kind === 'lobisomem' ? 2.4 : 1.8;
        if (d >= minimum) continue;
        const nx = d > .001 ? dx / d : Math.sin(a.id + b.id + 1); const nz = d > .001 ? dz / d : Math.cos(a.id + b.id + 1); const push = (minimum - d) * .5;
        a.x -= nx * push; a.z -= nz * push; b.x += nx * push; b.z += nz * push;
        moved.add(a); moved.add(b);
      }
    }
    // Só quem a separação moveu precisa re-resolver contra o mundo
    // (resolveCollisions varre ~770 colisores × 3 passadas).
    for (const m of moved) {
      resolveCollisions(m, monsterRadius(m.kind));
      m.x = Math.max(-390, Math.min(390, m.x)); m.z = Math.max(-390, Math.min(390, m.z));
    }
    if (!moved.size) break;
  }
  watchPartnerContext(s, night);
  if (s.health <= 0) s.mode = 'dead';
}

/** Interiores que pesam no peito: entrar neles rende um sussurro da dupla. */
const HAUNTED_INTERIORS = new Set(['casa-assombrada', 'celeiro', 'capela', 'capela-torre', 'mercado']);
/**
 * Bordas de contexto p/ as falas da parceira, com histerese p/ não repetir:
 * monstro visível a <16 m (rearma só a >26 m — piscar de fantasma não
 * repete), entrada em interior assombrado/casa sem luz (rearma ao sair) e
 * virada de amanhecer/anoitecer (a primeira leitura só calibra, sem falar
 * no spawn das 19h30). Os cooldowns do diretor de voz seguram o resto.
 */
function watchPartnerContext(s: Sim, night: boolean) {
  const voice = s.partner.voice;
  let nearest: Monster | null = null; let nearestDist = Infinity;
  for (const m of s.monsters) {
    if (m.health <= 0 || !m.visible) continue;
    const d = distance(s.player, m);
    if (d < nearestDist) { nearestDist = d; nearest = m; }
  }
  if (nearest && nearestDist < 16 && voice.monsterArmed) {
    voice.monsterArmed = false;
    partnerSay(s, 'monstro', nearest);
  } else if (nearestDist > 26) {
    voice.monsterArmed = true;
  }
  const interior = s.driving ? null : interiorAt(s.player.x, s.player.z);
  const hauntedId = interior && (HAUNTED_INTERIORS.has(interior.id) || interior.light === 'vela')
    ? interior.id : null;
  if (hauntedId && hauntedId !== voice.hauntedId) {
    partnerSay(s, 'assombrado', interior ?? undefined);
  }
  voice.hauntedId = hauntedId;
  if (voice.wasNight === null) voice.wasNight = night;
  else if (night !== voice.wasNight) {
    voice.wasNight = night;
    partnerSay(s, night ? 'anoitecer' : 'amanhecer');
  }
}
export function saveSnapshot(s: Sim) { return JSON.stringify({ version: 1, player: s.player, car: s.car, hour: s.hour, clues: s.clues, completed: s.completed, discovered: s.discovered, monsters: s.monsters, activeCase: s.activeCase, weapon: s.weapon }); }
export function loadSnapshot(raw: string | null): Sim | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || !('version' in value) || value.version !== 1) return null;
    const v = value as Record<string, unknown>; const base = createGame();
    if (!Array.isArray(v['clues']) || !v['clues'].every(x => typeof x === 'string') || !Array.isArray(v['completed']) || !v['completed'].every(x => Number.isInteger(x) && Number(x) >= 0 && Number(x) < 3)) return null;
    const p = v['player']; const car = v['car'];
    if (!p || typeof p !== 'object' || !('x' in p) || !('z' in p) || typeof p.x !== 'number' || typeof p.z !== 'number' || !Number.isFinite(p.x) || !Number.isFinite(p.z)) return null;
    base.player.x = Math.max(-390, Math.min(390, p.x)); base.player.z = Math.max(-390, Math.min(390, p.z));
    if (car && typeof car === 'object' && 'x' in car && 'z' in car && typeof car.x === 'number' && typeof car.z === 'number' && Number.isFinite(car.x) && Number.isFinite(car.z)) {
      // Restaura posição E rumo (antes o carro "girava" p/ o norte ao carregar),
      // sempre parado, dentro do mundo e fora de paredes.
      base.car.x = Math.max(-390, Math.min(390, car.x));
      base.car.z = Math.max(-390, Math.min(390, car.z));
      if ('yaw' in car && typeof car.yaw === 'number' && Number.isFinite(car.yaw)) base.car.yaw = car.yaw;
      base.car.speed = 0; base.car.steer = 0;
      resolveCarCollisions(base.car);
    }
    base.clues = v['clues'] as string[]; base.completed = v['completed'] as number[];
    const kinds = Object.keys(BESTIARY) as MonsterKind[];
    const savedKinds = Array.isArray(v['discovered']) ? v['discovered'].filter((x): x is MonsterKind => typeof x === 'string' && kinds.includes(x as MonsterKind)) : [];
    base.discovered = [...new Set([...savedKinds, ...CASES.filter(c => caseClues(base, c.id) === 3).map(c => c.kind)])];
    if (Array.isArray(v['monsters'])) for (const saved of v['monsters']) {
      if (!saved || typeof saved !== 'object' || !('id' in saved) || typeof saved.id !== 'number') continue;
      const monster = base.monsters.find(m => m.id === saved.id); if (!monster) continue;
      if (monster.kind === 'lobisomem' && 'variant' in saved && typeof saved.variant === 'string' && saved.variant in WOLF_VARIANTS) {
        monster.variant = saved.variant as WolfVariantId; monster.maxHealth = 110 * WOLF_VARIANTS[monster.variant].health;
      }
      if ('health' in saved && typeof saved.health === 'number' && Number.isFinite(saved.health)) monster.health = Math.max(0, Math.min(monster.maxHealth, saved.health));
    }
    for (const m of base.monsters) if (base.completed.includes(m.caseId)) m.health = 0;
    base.activeCase = CASES.find(c => !base.completed.includes(c.id))?.id ?? 0;
    if (typeof v['hour'] === 'number' && Number.isFinite(v['hour'])) base.hour = v['hour'] % 24;
    if (typeof v['weapon'] === 'string' && WEAPON_ORDER.includes(v['weapon'] as WeaponId)) base.weapon = v['weapon'] as WeaponId;
    // Save antigo pode ter posição dentro de colisor novo: desencalha.
    unstickPosition(base.player, PLAYER_RADIUS);
    base.mode = 'playing'; tell(base, 'Bem-vindo de volta, Mercer. A estrada ainda espera.'); return base;
  } catch { return null; }
}
export function groundY(s: Sim) { return terrainHeight(s.player.x, s.player.z) + s.player.y; }
