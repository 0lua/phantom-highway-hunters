import { BESTIARY, CASES, WEAPONS, WEAPON_ORDER, WOLF_VARIANTS, distance, terrainHeight, type MonsterKind, type WeaponId, type WolfVariantId } from './content';
import { pointInObstacle, resolveCollisions, segmentBlocked } from './world';
import { unstickPosition } from './recovery';
import { createPoliceman, nearPoliceman, policemanLine, resolvePolicemanCollision, stepPoliceman, type Policeman } from './policeman';
import { createPartner, nearPartner, partnerLine, stepPartner, type Partner } from './partner';
export const SAVE_KEY = 'estrada-sobrenatural-save-v1';
export const PLAYER_RADIUS = .55;
// Carro: aceleração/drag calibrados p/ velocidade final realista (~30 m/s =
// 108 km/h; antes o drag limitava a ~21,5 m/s e o teto de 36 nunca era
// alcançado). Ré limitada a 8 m/s, freio bem mais forte que o acelerador.
export const FEEL = { WALK: 7, RUN: 12, CAR_ACCEL: 13, CAR_REVERSE_ACCEL: 8.5, CAR_BRAKE: 24, CAR_HANDBRAKE: 26, CAR_DRAG: .42, CAR_MAX: 30, CAR_REVERSE_MAX: 8, STEER: 1.65, GRAVITY: 22, JUMP: 8 };
/** Distância máxima (da carroceria, não do centro) para entrar no carro. */
export const CAR_ENTRY_RANGE = 2.3;
/** Velocidade exibida no velocímetro do HUD. */
export function speedKmh(speed: number) { return Math.round(Math.abs(speed) * 3.6); }
export type Monster = {
  id: number; kind: MonsterKind; x: number; z: number; health: number; maxHealth: number; visible: boolean; phase: number; caseId: number; attack: number;
  yaw: number; recoilX: number; recoilZ: number; lunge: number; dashCooldown: number; dashTime: number; variant: WolfVariantId | null;
  homeX: number; homeZ: number;
};
export type Sim = {
  player: { x: number; y: number; z: number; yaw: number; vy: number; moving: boolean; running: boolean };
  car: { x: number; z: number; yaw: number; speed: number; steer: number }; driving: boolean; health: number;
  hour: number; time: number; weather: 'neblina' | 'chuva'; flashlight: boolean; weapon: WeaponId;
  ammo: Record<WeaponId, number>; reserve: Record<WeaponId, number>; reload: number; shot: number; cooldown: number; action: number; actionDuration: number;
  clues: string[]; completed: number[]; discovered: MonsterKind[]; activeCase: number; monsters: Monster[];
  salt: { x: number; z: number; life: number } | null; saltCount: number; emf: number;
  notice: string; noticeUntil: number; mode: 'menu' | 'playing' | 'paused' | 'dead'; result: number | null;
  policeman: Policeman;
  partner: Partner;
};
export type Input = { forward: number; strafe: number; run: boolean; jump: boolean; yaw: number };
export function spawnMonster(id: number, kind: MonsterKind, x: number, z: number, caseId: number, random: () => number = () => 0): Monster {
  const variantIds = Object.keys(WOLF_VARIANTS) as WolfVariantId[];
  const variant = kind === 'lobisomem' ? variantIds[Math.floor(random() * variantIds.length)] ?? 'cinzento' : null;
  const baseHealth = kind === 'vampiro' ? 7 : kind === 'demonio' ? 140 : kind === 'fantasma' ? 90 : 110;
  const health = baseHealth * (variant ? WOLF_VARIANTS[variant].health : 1);
  return { id, kind, x, z, health, maxHealth: health, visible: true, phase: id * 2, caseId, attack: 0, yaw: 0, recoilX: 0, recoilZ: 0, lunge: 0, dashCooldown: 3, dashTime: 0, variant, homeX: x, homeZ: z };
}
export function createGame(random: () => number = () => 0): Sim {
  return {
    player: { x: 5, y: 0, z: 20, yaw: Math.PI, vy: 0, moving: false, running: false },
    car: { x: -4.8, z: 15, yaw: Math.PI, speed: 0, steer: 0 }, driving: false, health: 100, hour: 19.3, time: 0,
    weather: 'neblina', flashlight: true, weapon: 'sal', ammo: { sal: 6, ferro: 12, prata: 1, estaca: 1, agua: 4 }, reserve: { sal: 36, ferro: 72, prata: 1, estaca: 1, agua: 16 },
    reload: 0, shot: 0, cooldown: 0, action: 0, actionDuration: 0, clues: [], completed: [], discovered: [], activeCase: 0,
    // Nascem fora dos prédios (com colisão, nascer dentro prenderia a criatura):
    // espírito entre as lápides, lobisomem na porta do celeiro, possuído no quintal.
    monsters: CASES.map(c => {
      const spawn = c.id === 1 ? { x: 64, z: 130 } : c.id === 2 ? { x: -65, z: -186 } : { x: c.x + 5, z: c.z - 5 };
      return spawnMonster(c.id, c.kind, spawn.x, spawn.z, c.id, random);
    }).concat([
      spawnMonster(3, 'fantasma', 112, -240, -1, random),
      spawnMonster(4, 'fantasma', 5, 275, -1, random),
      spawnMonster(5, 'vampiro', -14, -112, -1, random),
      spawnMonster(6, 'vampiro', 8, 272, -1, random),
    ]),
    salt: null, saltCount: 3, emf: 0, notice: '', noticeUntil: 0, mode: 'menu', result: null,
    policeman: createPoliceman(),
    // Parceira nasce fresca no diner; fora do save de propósito.
    partner: createPartner(),
  };
}
export function tell(s: Sim, text: string) { s.notice = text; s.noticeUntil = s.time + 5; }

/** Move o monstro em direção ao alvo deslizando/contornando obstáculos:
 * tenta a direção direta e tangentes cada vez mais abertas, ficando com a
 * que mais aproxima do alvo sem entrar em colisor. Sem isso, perseguição
 * de frente para cerca/muro virava estátua (relato do Paulo). */

/** Busca de caminho em grade (2 m) quando a linha reta até o alvo está
 * bloqueada por muro/cerca/prédio: devolve um ponto de passagem ~5 m à
 * frente no caminho. Cache por monstro/alvo para não recalcular todo frame. */
const pathCache = new WeakMap<Monster, { key: string; at: number; points: { x: number; z: number }[] }>();
function pathWaypoint(m: Monster, tx: number, tz: number): { x: number; z: number } | null {
  const key = `${Math.round(tx / 4)},${Math.round(tz / 4)}`;
  let entry = pathCache.get(m);
  if (!entry || entry.key !== key || m.phase - entry.at > 2.5) {
    const cell = 2;
    const minX = Math.min(m.x, tx) - 24; const maxX = Math.max(m.x, tx) + 24;
    const minZ = Math.min(m.z, tz) - 24; const maxZ = Math.max(m.z, tz) + 24;
    const nx = Math.ceil((maxX - minX) / cell); const nz = Math.ceil((maxZ - minZ) / cell);
    if (nx * nz > 9000) return null;
    const radius = monsterRadius(m.kind);
    const blocked = (ix: number, iz: number) =>
      pointInObstacle(minX + ix * cell, minZ + iz * cell, radius * .8) !== null;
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
    entry = { key, at: m.phase, points };
    pathCache.set(m, entry);
  }
  if (!entry.points.length) return null;
  // Ponto ~5 m à frente no caminho (ou o último).
  let acc = 0; let last = entry.points[0]!;
  for (const pt of entry.points) {
    acc += Math.hypot(pt.x - last.x, pt.z - last.z); last = pt;
    if (acc > 5) return pt;
  }
  return last;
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
  // Bateu: contorna tangencialmente (lado fixo por monstro, para não
  // oscilar) até achar a ponta do muro/portão. Escolher sempre o passo
  // mais perto do alvo prendia a criatura no meio da parede.
  const side = m.id % 2 ? 1 : -1;
  for (const turn of [side * 1.35, side * 1.9, -side * 1.35, -side * 1.9, side * .8, -side * .8]) {
    const a = Math.atan2(ux, uz) + turn;
    const cand = { x: m.x + Math.sin(a) * stepLen, z: m.z + Math.cos(a) * stepLen };
    const hit = resolveCollisions(cand, monsterRadius(m.kind));
    if (Math.hypot(cand.x - m.x, cand.z - m.z) < stepLen * .45) continue;
    m.x = cand.x; m.z = cand.z;
    if (!hit) return;
    return;
  }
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
export function interactionTarget(s: Sim): 'car' | 'diner' | 'clue' | 'policeman' | 'partner' | null {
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
    s.player.yaw = s.car.yaw; s.player.moving = false; s.player.running = false;
    s.car.speed = 0; s.car.steer = 0;
    tell(s, 'De volta à estrada.'); return;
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
    tell(s, 'Motor ligado. A estrada é sua.'); return;
  }
  const clue = nearestClue(s);
  if (clue && s.flashlight) {
    s.clues.push(clue.id); const c = CASES.find(c => c.clues.some(p => p.id === clue.id));
    tell(s, `Pista encontrada: ${clue.name}. Diário atualizado.`);
    if (c && caseClues(s, c.id) === 3 && !s.discovered.includes(c.kind)) { s.discovered.push(c.kind); tell(s, `${BESTIARY[c.kind].name} identificado. ${clue.note}`); }
  }
  if (target === 'policeman') {
    tell(s, policemanLine(s.policeman.talks));
    s.policeman.talks++;
  }
  if (target === 'partner') {
    tell(s, partnerLine(s.partner.talks));
    s.partner.talks++;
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
  } else {
    const length = Math.hypot(input.forward, input.strafe) || 1;
    const fx = Math.sin(input.yaw); const fz = Math.cos(input.yaw);
    const dx = (fx * input.forward - fz * input.strafe) / length;
    const dz = (fz * input.forward + fx * input.strafe) / length;
    s.player.moving = Math.hypot(dx, dz) > .1; s.player.running = input.run && s.player.moving;
    const speed = input.run ? FEEL.RUN : FEEL.WALK;
    // Sub-passos curtos com colisão em cada um: desliza em parede/canto/
    // batente de porta em vez de grudar ou atravessar num passo só
    // (correndo a 12 m/s, um frame de 50 ms andava 0,6 m de uma vez).
    const steps = Math.max(1, Math.min(4, Math.ceil(speed * dt / .2)));
    for (let i = 0; i < steps; i++) {
      s.player.x += dx * speed * dt / steps; s.player.z += dz * speed * dt / steps;
      resolveCollisions(s.player, PLAYER_RADIUS);
    }
    if (s.player.moving) s.player.yaw = Math.atan2(dx, dz);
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
  s.player.x = Math.max(-390, Math.min(390, s.player.x)); s.player.z = Math.max(-390, Math.min(390, s.player.z));
  s.car.x = Math.max(-390, Math.min(390, s.car.x)); s.car.z = Math.max(-390, Math.min(390, s.car.z));
  s.emf = 0;
  for (const m of s.monsters) {
    if (m.health <= 0) continue;
    m.phase += dt; m.attack = Math.max(0, m.attack - dt); m.lunge = Math.max(0, m.lunge - dt);
    m.dashCooldown = Math.max(0, m.dashCooldown - dt); m.dashTime = Math.max(0, m.dashTime - dt);
    m.x += m.recoilX * dt; m.z += m.recoilZ * dt;
    resolveCollisions(m, monsterRadius(m.kind));
    const recoilDamping = Math.exp(-10 * dt); m.recoilX *= recoilDamping; m.recoilZ *= recoilDamping;
    m.visible = m.kind === 'fantasma' || m.kind === 'espirito' ? Math.sin(m.phase * 1.3) > -.65 : true;
    const d = distance(s.player, m); s.emf = Math.max(s.emf, Math.max(0, 1 - d / 55));
    if (m.kind === 'vampiro' && d < 44 && m.visible && !s.discovered.includes('vampiro')) {
      s.discovered.push('vampiro'); tell(s, 'Vampiro à vista. Apenas a estaca de madeira é plenamente eficaz.');
    }
    const investigated = m.caseId < 0 || caseClues(s, m.caseId) === 3;
    const chasing = d < (night ? 48 : 30) && investigated && !s.driving;
    if (chasing && d < 60) m.yaw = approachAngle(m.yaw, Math.atan2(s.player.x - m.x, s.player.z - m.z), 1 - Math.exp(-7 * dt));
    if (!chasing && m.visible) {
      // Patrulha: antes o monstro só se mexia investigado e perto — no
      // resto do tempo era estátua (relato do Paulo). Agora ronda o
      // território (órbita lenta ao redor do ponto de origem, raio e
      // ritmo por espécie) e, sem investigação, aproxima-se até ~7 m
      // para assombrar sem atacar.
      const homeX = m.homeX ?? m.x; const homeZ = m.homeZ ?? m.z;
      const orbitR = m.kind === 'lobisomem' ? 16 : m.kind === 'vampiro' ? 13 : m.kind === 'demonio' ? 7 : 10;
      const orbitW = m.kind === 'lobisomem' ? .11 : m.kind === 'vampiro' ? .09 : m.kind === 'demonio' ? .06 : .08;
      const a = m.phase * orbitW + m.id * 2.4;
      let tx = homeX + Math.sin(a) * orbitR;
      let tz = homeZ + Math.cos(a) * orbitR;
      let patrolSpeed = m.kind === 'lobisomem' ? 2.6 : m.kind === 'vampiro' ? 2.1 : m.kind === 'demonio' ? 1.1 : 1.5;
      if (!investigated && d < 26 && !s.driving) {
        // Assombra de perto: para a ~7 m, encarando o jogador.
        if (d > 7) { tx = s.player.x; tz = s.player.z; patrolSpeed = 2.2; }
        else { tx = m.x; tz = m.z; }
        m.yaw = approachAngle(m.yaw, Math.atan2(s.player.x - m.x, s.player.z - m.z), 1 - Math.exp(-5 * dt));
      }
      const pdx = tx - m.x; const pdz = tz - m.z; const pd = Math.hypot(pdx, pdz);
      if (pd > .4) {
        moveMonsterToward(m, tx, tz, patrolSpeed, dt);
        if (investigated || d >= 26 || s.driving)
          m.yaw = approachAngle(m.yaw, Math.atan2(pdx, pdz), 1 - Math.exp(-4 * dt));
      }
    }
    if (chasing) {
      let speed = m.kind === 'lobisomem' ? (night ? 10 : 8) : m.kind === 'vampiro' ? 6.5 : m.kind === 'demonio' ? 3.5 : 4.6;
      if (m.variant) speed *= WOLF_VARIANTS[m.variant].speed;
      if (m.kind === 'demonio') speed *= .45 + Math.abs(Math.sin(m.phase * 5.7)) * 1.1;
      if (m.kind === 'vampiro' && d >= 4 && d <= 16 && m.dashCooldown === 0) { m.dashTime = .6; m.dashCooldown = 3; }
      if (m.kind === 'vampiro' && m.dashTime > 0) speed *= 2.8;
      const blocked = m.kind === 'demonio' && s.salt && distance(s.player, s.salt) < 4.5;
      if (d > 2 && !blocked && m.visible) moveMonsterToward(m, s.player.x, s.player.z, speed, dt);
      if (d < 3 && m.attack === 0 && !blocked && m.visible && !segmentBlocked(m, s.player)) { s.health = Math.max(0, s.health - (night ? 14 : 9)); m.attack = 1.35; m.lunge = .42; }
    }
  }
  for (let i = 0; i < s.monsters.length; i++) {
    const a = s.monsters[i]; if (!a || a.health <= 0) continue;
    for (let j = i + 1; j < s.monsters.length; j++) {
      const b = s.monsters[j]; if (!b || b.health <= 0) continue;
      const dx = b.x - a.x; const dz = b.z - a.z; const d = Math.hypot(dx, dz); const minimum = a.kind === 'lobisomem' || b.kind === 'lobisomem' ? 2.4 : 1.8;
      if (d >= minimum) continue;
      const nx = d > .001 ? dx / d : Math.sin(a.id + b.id + 1); const nz = d > .001 ? dz / d : Math.cos(a.id + b.id + 1); const push = (minimum - d) * .5;
      a.x -= nx * push; a.z -= nz * push; b.x += nx * push; b.z += nz * push;
    }
    resolveCollisions(a, monsterRadius(a.kind));
    a.x = Math.max(-390, Math.min(390, a.x)); a.z = Math.max(-390, Math.min(390, a.z));
  }
  if (s.health <= 0) s.mode = 'dead';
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
