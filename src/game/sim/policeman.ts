// Policial NPC da Delegacia de Ashwood (lógica pura, sem React/Three).
//
// Ele patrulha o quintal da frente da delegacia — entre a cerca (x=17,5) e
// a fachada (x=21, porta em z=-150) — de um lado a outro da porta, com pausa
// nas pontas olhando para a estrada. Quando o jogador chega perto ele para
// e encara o jogador (a conversa é pelo E/botão Ação, via engine.interact).
// Não bloqueia nada: a colisão é só um empurrão suave para o jogador não
// atravessar o corpo dele, e ele nunca sai do quintal.
import { POLICE } from './world';

/** Linha de patrulha: 1,6 m à frente da fachada, dentro do quintal cercado. */
export const POLICEMAN_X = POLICE.x - POLICE.hd - 1.6;
export const POLICEMAN_Z_MIN = POLICE.z - 3.6;
export const POLICEMAN_Z_MAX = POLICE.z + 3.6;
export const POLICEMAN_RADIUS = .48;
/** Distância em que ele para a patrulha e encara o jogador. */
export const POLICEMAN_NOTICE_RANGE = 4.6;
/** Distância em que o E/botão Ação oferece a conversa (alcança da cerca). */
export const POLICEMAN_TALK_RANGE = 3.4;
const PATROL_SPEED = 1.15;
const END_PAUSE = 1.8;

export type Policeman = {
  x: number; z: number; yaw: number;
  dir: 1 | -1; moving: boolean; phase: number; pause: number; talks: number;
};

export function createPoliceman(): Policeman {
  return {
    x: POLICEMAN_X, z: POLICE.z - 2, yaw: 0,
    dir: 1, moving: true, phase: 0, pause: 0, talks: 0,
  };
}

function dampAngle(current: number, target: number, rate: number, dt: number) {
  const delta = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return current + delta * (1 - Math.exp(-rate * dt));
}

/** Volta devagar para a linha de patrulha depois de dar passagem. */
function returnToLine(npc: Policeman, dt: number) {
  const off = POLICEMAN_X - npc.x;
  const step = Math.max(-1.2 * dt, Math.min(1.2 * dt, off));
  npc.x += step;
}

/** Avança a patrulha; perto do jogador, para e encara. Muta `npc`. */
export function stepPoliceman(npc: Policeman, player: { x: number; z: number }, dt: number) {
  if (!Number.isFinite(dt) || dt <= 0) return;
  npc.phase += dt;
  const dx = player.x - npc.x; const dz = player.z - npc.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 1.35) {
    // Jogador encostado: ele dá passagem em vez de espremer o jogador
    // contra a cerca/fachada do quintal estreito.
    npc.moving = true;
    const awayX = dist > .01 ? -dx / dist : 1;
    const awayZ = dist > .01 ? -dz / dist : npc.dir;
    npc.x = Math.max(POLICEMAN_X - .65, Math.min(POLICEMAN_X + .6, npc.x + awayX * 1.6 * dt));
    npc.z = Math.max(POLICEMAN_Z_MIN - .6, Math.min(POLICEMAN_Z_MAX + .6, npc.z + awayZ * 1.6 * dt));
    npc.yaw = dampAngle(npc.yaw, Math.atan2(dx, dz), 5, dt);
    return;
  }
  if (dist < POLICEMAN_NOTICE_RANGE) {
    npc.moving = false;
    returnToLine(npc, dt);
    npc.yaw = dampAngle(npc.yaw, Math.atan2(dx, dz), 5, dt);
    return;
  }
  returnToLine(npc, dt);
  if (npc.pause > 0) {
    npc.pause = Math.max(0, npc.pause - dt);
    npc.moving = false;
    // Na pausa das pontas ele vigia a estrada (oeste, -X).
    npc.yaw = dampAngle(npc.yaw, -Math.PI / 2, 3.5, dt);
    return;
  }
  npc.moving = true;
  npc.z += npc.dir * PATROL_SPEED * dt;
  if (npc.z >= POLICEMAN_Z_MAX) { npc.z = POLICEMAN_Z_MAX; npc.dir = -1; npc.pause = END_PAUSE; }
  else if (npc.z <= POLICEMAN_Z_MIN) { npc.z = POLICEMAN_Z_MIN; npc.dir = 1; npc.pause = END_PAUSE; }
  npc.yaw = dampAngle(npc.yaw, npc.dir > 0 ? 0 : Math.PI, 6, dt);
}

export function nearPoliceman(npc: Policeman, player: { x: number; z: number }) {
  return Math.hypot(player.x - npc.x, player.z - npc.z) < POLICEMAN_TALK_RANGE;
}

/**
 * Empurra o jogador para fora do corpo do policial (círculo no plano XZ).
 * Muta `player`; retorna true se houve contato. Quem chama resolve a
 * colisão com o mundo depois, para o empurrão não enfiar ninguém na cerca.
 */
export function resolvePolicemanCollision(
  npc: Policeman, player: { x: number; z: number }, playerRadius: number,
): boolean {
  const dx = player.x - npc.x; const dz = player.z - npc.z;
  const min = POLICEMAN_RADIUS + playerRadius;
  const d = Math.hypot(dx, dz);
  if (d >= min) return false;
  if (d < .0001) { player.x = npc.x - min; return true; }
  player.x = npc.x + dx / d * min;
  player.z = npc.z + dz / d * min;
  return true;
}

/** Falas curtas, rotativas, no clima da estrada — conversa opcional. */
export const POLICEMAN_LINES = [
  'Policial de Ashwood: "Noite estranha pra estar na estrada, filho. Se ouvir um sino no cemitério... não segue."',
  'Policial de Ashwood: "A delegacia fecha à meia-noite. O que anda por aí depois disso não assina ocorrência."',
  'Policial de Ashwood: "Se o rádio do carro começar a chiar sozinho, mantém as mãos no volante e não para."',
  'Policial de Ashwood: "Já vi muita coisa nesta rota. A pior é a que finge ser gente conhecida."',
];

export function policemanLine(talks: number) {
  return POLICEMAN_LINES[((talks % POLICEMAN_LINES.length) + POLICEMAN_LINES.length) % POLICEMAN_LINES.length] as string;
}
