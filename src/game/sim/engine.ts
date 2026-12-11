import { BESTIARY, CASES, WEAPONS, WEAPON_ORDER, WOLF_VARIANTS, distance, terrainHeight, type MonsterKind, type WeaponId, type WolfVariantId } from './content';
import { resolveCollisions, segmentBlocked } from './world';
export const SAVE_KEY = 'estrada-sobrenatural-save-v1';
export const PLAYER_RADIUS = .55;
export const FEEL = { WALK: 7, RUN: 12, CAR_ACCEL: 14, CAR_DRAG: .65, CAR_MAX: 36, STEER: 1.7, GRAVITY: 22, JUMP: 8 };
export type Monster = {
  id: number; kind: MonsterKind; x: number; z: number; health: number; maxHealth: number; visible: boolean; phase: number; caseId: number; attack: number;
  yaw: number; recoilX: number; recoilZ: number; lunge: number; dashCooldown: number; dashTime: number; variant: WolfVariantId | null;
};
export type Sim = {
  player: { x: number; y: number; z: number; yaw: number; vy: number; moving: boolean; running: boolean };
  car: { x: number; z: number; yaw: number; speed: number }; driving: boolean; health: number;
  hour: number; time: number; weather: 'neblina' | 'chuva'; flashlight: boolean; weapon: WeaponId;
  ammo: Record<WeaponId, number>; reserve: Record<WeaponId, number>; reload: number; shot: number; cooldown: number; action: number; actionDuration: number;
  clues: string[]; completed: number[]; discovered: MonsterKind[]; activeCase: number; monsters: Monster[];
  salt: { x: number; z: number; life: number } | null; saltCount: number; emf: number;
  notice: string; noticeUntil: number; mode: 'menu' | 'playing' | 'paused' | 'dead'; result: number | null;
};
export type Input = { forward: number; strafe: number; run: boolean; jump: boolean; yaw: number };
export function spawnMonster(id: number, kind: MonsterKind, x: number, z: number, caseId: number, random: () => number = () => 0): Monster {
  const variantIds = Object.keys(WOLF_VARIANTS) as WolfVariantId[];
  const variant = kind === 'lobisomem' ? variantIds[Math.floor(random() * variantIds.length)] ?? 'cinzento' : null;
  const baseHealth = kind === 'vampiro' ? 7 : kind === 'demonio' ? 140 : kind === 'fantasma' ? 90 : 110;
  const health = baseHealth * (variant ? WOLF_VARIANTS[variant].health : 1);
  return { id, kind, x, z, health, maxHealth: health, visible: true, phase: id * 2, caseId, attack: 0, yaw: 0, recoilX: 0, recoilZ: 0, lunge: 0, dashCooldown: 3, dashTime: 0, variant };
}
export function createGame(random: () => number = () => 0): Sim {
  return {
    player: { x: 5, y: 0, z: 20, yaw: Math.PI, vy: 0, moving: false, running: false },
    car: { x: -4.8, z: 15, yaw: Math.PI, speed: 0 }, driving: false, health: 100, hour: 19.3, time: 0,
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
  };
}
export function tell(s: Sim, text: string) { s.notice = text; s.noticeUntil = s.time + 5; }
export function weaponDamage(kind: MonsterKind, weapon: WeaponId) {
  if (kind === 'vampiro') return weapon === 'estaca' ? WEAPONS.estaca.damage : WEAPONS[weapon].damage * .12;
  return BESTIARY[kind].weakness.includes(weapon) ? WEAPONS[weapon].damage : 0;
}
export function caseClues(s: Sim, id: number) { return CASES[id]?.clues.filter(c => s.clues.includes(c.id)).length ?? 0; }
export function nearestClue(s: Sim) { return CASES.flatMap(c => c.clues).find(c => !s.clues.includes(c.id) && distance(s.player, c) < 4.8); }
export function nearbyInteraction(s: Sim): string | null {
  if (s.driving) return 'Sair do carro';
  if (distance(s.player, { x: -15, z: 12 }) < 8) return 'Salvar no diner · recuperar suprimentos';
  if (distance(s.player, s.car) < 5) return 'Entrar no carro';
  const clue = nearestClue(s);
  if (clue) return s.flashlight ? `Investigar ${clue.name.toLowerCase()}` : 'Ligar a lanterna para investigar';
  return null;
}
export function interact(s: Sim): 'save' | undefined {
  if (s.mode !== 'playing' || s.result !== null) return;
  if (s.driving) { s.driving = false; s.player.x = s.car.x + 3; s.player.z = s.car.z; resolveCollisions(s.player, PLAYER_RADIUS); s.car.speed = 0; tell(s, 'De volta à estrada.'); return; }
  if (distance(s.player, { x: -15, z: 12 }) < 8) {
    s.health = 100; s.saltCount = 3;
    for (const w of WEAPON_ORDER) { s.ammo[w] = WEAPONS[w].capacity; s.reserve[w] = w === 'agua' ? 16 : 48; }
    tell(s, 'Progresso salvo. Café quente, munição e uma nova chance.'); return 'save';
  }
  if (distance(s.player, s.car) < 5) { s.driving = true; tell(s, 'Motor ligado. A estrada é sua.'); return; }
  const clue = nearestClue(s);
  if (clue && s.flashlight) {
    s.clues.push(clue.id); const c = CASES.find(c => c.clues.some(p => p.id === clue.id));
    tell(s, `Pista encontrada: ${clue.name}. Diário atualizado.`);
    if (c && caseClues(s, c.id) === 3 && !s.discovered.includes(c.kind)) { s.discovered.push(c.kind); tell(s, `${BESTIARY[c.kind].name} identificado. ${clue.note}`); }
  }
  return undefined;
}
/**
 * Equipa uma arma (único caminho usado por toque, HUD, diário e teclado).
 * Trocar no meio da recarga cancela a recarga — antes o botão Arma ficava
 * desabilitado durante a recarga e parecia quebrado no celular.
 */
export function equipWeapon(s: Sim, weapon: WeaponId): boolean {
  if (s.weapon === weapon) return false;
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
export function reloadWeapon(s: Sim) {
  if (WEAPONS[s.weapon].melee || s.reload > 0 || s.ammo[s.weapon] >= WEAPONS[s.weapon].capacity || s.reserve[s.weapon] <= 0) return;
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
  if (s.saltCount <= 0 || s.driving) { tell(s, 'Sem sal disponível. Reabasteça no diner.'); return; }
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
    s.car.speed += input.forward * FEEL.CAR_ACCEL * dt;
    s.car.speed *= Math.exp(-FEEL.CAR_DRAG * dt);
    s.car.speed = Math.max(-12, Math.min(FEEL.CAR_MAX, s.car.speed));
    s.car.yaw -= input.strafe * FEEL.STEER * Math.min(1, Math.abs(s.car.speed) / 8) * Math.sign(s.car.speed) * dt;
    s.car.x += Math.sin(s.car.yaw) * s.car.speed * dt; s.car.z += Math.cos(s.car.yaw) * s.car.speed * dt;
    // Colisão do carro: dois círculos (frente/traseira) aproximam a carroceria.
    const fx = Math.sin(s.car.yaw); const fz = Math.cos(s.car.yaw);
    let carHit = false;
    for (const offset of [1.55, -1.55]) {
      const probe = { x: s.car.x + fx * offset, z: s.car.z + fz * offset };
      if (resolveCollisions(probe, 1.28)) {
        carHit = true;
        s.car.x += probe.x - (s.car.x + fx * offset);
        s.car.z += probe.z - (s.car.z + fz * offset);
      }
    }
    if (carHit) s.car.speed *= .3;
    s.player.x = s.car.x; s.player.z = s.car.z;
  } else {
    const length = Math.hypot(input.forward, input.strafe) || 1;
    const fx = Math.sin(input.yaw); const fz = Math.cos(input.yaw);
    const dx = (fx * input.forward - fz * input.strafe) / length;
    const dz = (fz * input.forward + fx * input.strafe) / length;
    s.player.moving = Math.hypot(dx, dz) > .1; s.player.running = input.run && s.player.moving;
    const speed = input.run ? FEEL.RUN : FEEL.WALK;
    s.player.x += dx * speed * dt; s.player.z += dz * speed * dt;
    resolveCollisions(s.player, PLAYER_RADIUS);
    if (s.player.moving) s.player.yaw = Math.atan2(dx, dz);
    if (input.jump && s.player.y <= .01) s.player.vy = FEEL.JUMP;
    s.player.vy -= FEEL.GRAVITY * dt; s.player.y = Math.max(0, s.player.y + s.player.vy * dt);
    if (s.player.y === 0) s.player.vy = 0;
  }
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
    if (d < 60) m.yaw = approachAngle(m.yaw, Math.atan2(s.player.x - m.x, s.player.z - m.z), 1 - Math.exp(-7 * dt));
    if (d < (night ? 48 : 30) && investigated && !s.driving) {
      let speed = m.kind === 'lobisomem' ? (night ? 10 : 8) : m.kind === 'vampiro' ? 6.5 : 3.5;
      if (m.variant) speed *= WOLF_VARIANTS[m.variant].speed;
      if (m.kind === 'demonio') speed *= .45 + Math.abs(Math.sin(m.phase * 5.7)) * 1.1;
      if (m.kind === 'vampiro' && d >= 4 && d <= 16 && m.dashCooldown === 0) { m.dashTime = .6; m.dashCooldown = 3; }
      if (m.kind === 'vampiro' && m.dashTime > 0) speed *= 2.8;
      const blocked = m.kind === 'demonio' && s.salt && distance(s.player, s.salt) < 4.5;
      if (d > 2 && !blocked && m.visible) {
        const dirX = (s.player.x - m.x) / d; const dirZ = (s.player.z - m.z) / d;
        m.x += dirX * speed * dt; m.z += dirZ * speed * dt;
        // Desliza ao redor do obstáculo em vez de ficar preso de frente para a parede.
        if (resolveCollisions(m, monsterRadius(m.kind))) {
          const side = m.id % 2 ? 1 : -1;
          m.x += -dirZ * side * speed * dt * .8; m.z += dirX * side * speed * dt * .8;
          resolveCollisions(m, monsterRadius(m.kind));
        }
      }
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
    if (car && typeof car === 'object' && 'x' in car && 'z' in car && typeof car.x === 'number' && typeof car.z === 'number' && Number.isFinite(car.x) && Number.isFinite(car.z)) { base.car.x = car.x; base.car.z = car.z; }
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
    resolveCollisions(base.player, PLAYER_RADIUS);
    base.mode = 'playing'; tell(base, 'Bem-vindo de volta, Mercer. A estrada ainda espera.'); return base;
  } catch { return null; }
}
export function groundY(s: Sim) { return terrainHeight(s.player.x, s.player.z) + s.player.y; }
