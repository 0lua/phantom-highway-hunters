import { pointInObstacle, resolveCollisions } from './world';

// Recuperação de movimento preso ("às vezes para e não consegue se mexer,
// às vezes volta"). Nenhum estado transitório pode prender o jogador para
// sempre: posição dentro de colisor (spawn/save/saída do carro/canto entre
// móveis), NaN/Infinity (dt ou input inválido) e timers envenenados são
// detectados e corrigidos para um ponto válido. Quem chama periodicamente
// é o guardião (ui/Orientation.tsx via store.recover); engine também usa
// unstickPosition ao carregar save e ao descer do carro.
export const WORLD_LIMIT = 390;
// Mesmos pontos de nascimento de createGame (engine.ts): destino seguro
// quando a posição está irrecuperável (NaN/fora do mapa).
const PLAYER_SPAWN = { x: 5, z: 20 };
const CAR_SPAWN = { x: -4.8, z: 15 };

/**
 * Se `pos` está penetrando um colisor além do encostar normal (encurralado
 * em canto, dentro de parede/móvel), empurra para fora e, se a resolução
 * comum não bastar (colisores sobrepostos se empurrando em loop), procura
 * em espiral o ponto livre mais próximo. Retorna true se moveu.
 * Quem só está encostado na parede deslizando não é tocado.
 */
export function unstickPosition(pos: { x: number; z: number }, radius: number): boolean {
  if (!Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return false;
  const pad = Math.max(0, radius - .02);
  if (!pointInObstacle(pos.x, pos.z, pad)) return false;
  const startX = pos.x; const startZ = pos.z;
  resolveCollisions(pos, radius);
  if (!pointInObstacle(pos.x, pos.z, pad)) return pos.x !== startX || pos.z !== startZ;
  // Encurralado: espiral de anéis crescentes até achar chão livre.
  for (let ring = .3; ring <= 6; ring += .3) {
    for (let i = 0; i < 16; i++) {
      const angle = (i / 16 + ring) * Math.PI * 2;
      const candidate = {
        x: Math.max(-WORLD_LIMIT, Math.min(WORLD_LIMIT, startX + Math.sin(angle) * ring)),
        z: Math.max(-WORLD_LIMIT, Math.min(WORLD_LIMIT, startZ + Math.cos(angle) * ring)),
      };
      if (pointInObstacle(candidate.x, candidate.z, pad)) continue;
      resolveCollisions(candidate, radius);
      if (pointInObstacle(candidate.x, candidate.z, pad)) continue;
      pos.x = candidate.x; pos.z = candidate.z;
      return true;
    }
  }
  return pos.x !== startX || pos.z !== startZ;
}

export type SanitizableSim = {
  player: { x: number; y: number; z: number; yaw: number; vy: number; velX: number; velZ: number; speed: number };
  car: { x: number; z: number; yaw: number; speed: number; steer: number };
  health: number; hour: number; time: number;
  reload: number; cooldown: number; shot: number; action: number; actionDuration: number;
  emf: number; noticeUntil: number;
};

const finite = (v: number, fallback: number) => (Number.isFinite(v) ? v : fallback);
const clampWorld = (v: number) => Math.max(-WORLD_LIMIT, Math.min(WORLD_LIMIT, v));

/**
 * Sanitiza valores que, se NaN/Infinity/fora dos limites, prendem o
 * movimento para sempre (posição NaN nunca mais colide nem anda; timer
 * NaN nunca expira). Retorna true se algo foi corrigido.
 */
export function sanitizeSim(s: SanitizableSim): boolean {
  let changed = false;
  const fix = <K extends keyof SanitizableSim>(key: K, value: SanitizableSim[K]) => {
    if (s[key] !== value) { s[key] = value; changed = true; }
  };
  const fixPos = (pos: { x: number; z: number }, spawn: { x: number; z: number }) => {
    const x = clampWorld(finite(pos.x, spawn.x));
    const z = clampWorld(finite(pos.z, spawn.z));
    if (pos.x !== x) { pos.x = x; changed = true; }
    if (pos.z !== z) { pos.z = z; changed = true; }
  };
  fixPos(s.player, PLAYER_SPAWN);
  fixPos(s.car, CAR_SPAWN);
  if (!Number.isFinite(s.player.y) || s.player.y < 0) { s.player.y = 0; changed = true; }
  if (!Number.isFinite(s.player.vy)) { s.player.vy = 0; changed = true; }
  if (!Number.isFinite(s.player.yaw)) { s.player.yaw = Math.PI; changed = true; }
  if (!Number.isFinite(s.player.velX)) { s.player.velX = 0; changed = true; }
  if (!Number.isFinite(s.player.velZ)) { s.player.velZ = 0; changed = true; }
  if (!Number.isFinite(s.player.speed) || s.player.speed < 0) { s.player.speed = 0; changed = true; }
  if (!Number.isFinite(s.car.yaw)) { s.car.yaw = Math.PI; changed = true; }
  if (!Number.isFinite(s.car.speed)) { s.car.speed = 0; changed = true; }
  if (!Number.isFinite(s.car.steer)) { s.car.steer = 0; changed = true; }
  fix('health', Math.max(0, Math.min(100, finite(s.health, 100))));
  fix('hour', ((finite(s.hour, 19.3) % 24) + 24) % 24);
  fix('time', Math.max(0, finite(s.time, 0)));
  // Timers de arma: NaN/negativo nunca pode bloquear tiro/recarga p/ sempre.
  for (const key of ['reload', 'cooldown', 'shot', 'action', 'actionDuration'] as const) {
    fix(key, Math.max(0, finite(s[key], 0)));
  }
  fix('emf', Math.max(0, Math.min(1, finite(s.emf, 0))));
  fix('noticeUntil', finite(s.noticeUntil, 0));
  return changed;
}
