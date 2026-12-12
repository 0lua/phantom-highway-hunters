// Segunda caçadora / parceira do Mercer (lógica pura, sem React/Three).
//
// Ela nasce no diner, perto do ponto de save, e acompanha o jogador a pé:
// segue a ~3 m (atrás e ao lado), corre para alcançar quando ele corre,
// para e encara o jogador — ou o monstro próximo — quando ele para.
// Nunca bloqueia nada: quem sai da frente é ela (o jogador nunca é
// empurrado), a conversa pelo E/botão Ação tem a prioridade mais baixa de
// todas e ela não entra no save (nasce fresca a cada jogo/carregamento).
//
// Colisão: resolveCollisions/unstickPosition existentes, em subpassos
// curtos como o jogador, então ela desliza em parede/canto e não atravessa
// prédio. Se ficar presa longe demais (parede entre os dois, interior) ou
// o jogador teleportar/dirigir para longe, ela reaparece perto dele de
// forma discreta (atrás dele, em ponto livre).
//
// Dirigindo: a posição dela acompanha o banco do carona (calculada do
// carro aqui, sem tocar no Vehicle). Os vidros do carro são opacos, então
// a cena a esconde enquanto dirige — igual ao jogador — e ao descer ela
// aparece ao lado da porta do passageiro.
import { pointInObstacle, resolveCollisions } from './world';
import { unstickPosition } from './recovery';

/** Nascimento: estacionamento do diner, perto do save (-15, 12) e fora da porta. */
export const PARTNER_SPAWN = { x: -16.6, z: 10.4 };
export const PARTNER_RADIUS = .42;
/** Distância em que ela para de seguir e fica encarando o jogador. */
export const PARTNER_FOLLOW_DISTANCE = 3.1;
/** Distância em que o E/botão Ação oferece a conversa. */
export const PARTNER_TALK_RANGE = 3.6;
/** Além disso (teleporte/save longe) ela reaparece perto do jogador. */
export const PARTNER_TELEPORT_DISTANCE = 30;
const MAX_SPEED = 14.2; // um pouco acima da corrida do jogador (12)
const RUN_SPEED = 8.6;
const ACCEL = 30;
const STUCK_TELEPORT_AFTER = 1.4;
const MONSTER_FACE_RANGE = 13;

export type Partner = {
  x: number; z: number; yaw: number;
  moving: boolean; running: boolean; speed: number; phase: number; talks: number;
  /** true enquanto o jogador dirige: posição = banco do carona (cena esconde). */
  riding: boolean;
  // Estado interno do acompanhamento (não vai para o save nem para a cena).
  velX: number; velZ: number; heading: number;
  prevPlayerX: number; prevPlayerZ: number; playerVelX: number; playerVelZ: number;
  stuckTime: number;
};

export type PartnerContext = {
  player: { x: number; z: number; yaw: number };
  driving: boolean;
  car: { x: number; z: number; yaw: number };
  monsters: readonly { x: number; z: number; health: number; visible: boolean }[];
};

export function createPartner(): Partner {
  return {
    x: PARTNER_SPAWN.x, z: PARTNER_SPAWN.z,
    // Olhando para o estacionamento/estrada, de onde o Mercer chega.
    yaw: Math.atan2(5 - PARTNER_SPAWN.x, 20 - PARTNER_SPAWN.z),
    moving: false, running: false, speed: 0, phase: 0, talks: 0, riding: false,
    velX: 0, velZ: 0, heading: Math.PI,
    prevPlayerX: PARTNER_SPAWN.x, prevPlayerZ: PARTNER_SPAWN.z,
    playerVelX: 0, playerVelZ: 0, stuckTime: 0,
  };
}

function dampAngle(current: number, target: number, rate: number, dt: number) {
  const delta = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return current + delta * (1 - Math.exp(-rate * dt));
}

/** Ponto do referencial do carro → mundo. Local +x = lado do motorista. */
function carLocal(car: PartnerContext['car'], side: number, along: number) {
  const fx = Math.sin(car.yaw); const fz = Math.cos(car.yaw);
  const rx = fz; const rz = -fx;
  return { x: car.x + rx * side + fx * along, z: car.z + rz * side + fz * along };
}

/** Banco do carona (passageiro, lado -x local), na altura da cabine. */
export function partnerSeatPosition(car: PartnerContext['car']) {
  return carLocal(car, -.45, .1);
}

/**
 * Onde ela desce: porta do passageiro primeiro, depois as outras saídas —
 * sempre ponto livre de colisão (mesmo espírito de carExitPosition).
 */
export function partnerExitPosition(car: PartnerContext['car']) {
  const candidates: [number, number][] = [[-1.95, .2], [-1.95, -1.3], [1.95, .2], [1.95, -1.3], [0, -3.7], [0, 3.7], [-2.7, 0], [2.7, 0]];
  for (const [side, along] of candidates) {
    const p = carLocal(car, side, along);
    if (!pointInObstacle(p.x, p.z, PARTNER_RADIUS)) return p;
  }
  const fallback = carLocal(car, -1.95, .2);
  unstickPosition(fallback, PARTNER_RADIUS);
  return fallback;
}

/**
 * Reaparece perto do jogador, de forma discreta: atrás dele primeiro
 * (fora do centro da tela), depois lados/frente, sempre em ponto livre.
 */
function reappearNear(npc: Partner, player: PartnerContext['player']) {
  const fx = Math.sin(player.yaw); const fz = Math.cos(player.yaw);
  const rx = fz; const rz = -fx;
  const candidates: [number, number][] = [
    [-2.9, 1.05], [-2.9, -1.05], [0, 3.1], [0, -3.1], [2.9, 1.05], [2.9, -1.05],
  ];
  for (const [along, side] of candidates) {
    const x = player.x + fx * along + rx * side;
    const z = player.z + fz * along + rz * side;
    if (!pointInObstacle(x, z, PARTNER_RADIUS)) {
      npc.x = x; npc.z = z;
      npc.velX = 0; npc.velZ = 0; npc.speed = 0; npc.moving = false; npc.running = false;
      npc.stuckTime = 0;
      npc.yaw = Math.atan2(player.x - x, player.z - z);
      return;
    }
  }
  // Encurralado (interior apertado): cai no ponto do jogador e desencalha.
  npc.x = player.x - fx * 2; npc.z = player.z - fz * 2;
  unstickPosition(npc, PARTNER_RADIUS);
  npc.velX = 0; npc.velZ = 0; npc.speed = 0; npc.moving = false; npc.running = false;
  npc.stuckTime = 0;
}

/** Empurra ela para fora da carroceria (não atravessa o carro a pé). */
function avoidCar(npc: Partner, car: PartnerContext['car']) {
  const fx = Math.sin(car.yaw); const fz = Math.cos(car.yaw);
  const along = Math.max(-1.9, Math.min(1.9, (npc.x - car.x) * fx + (npc.z - car.z) * fz));
  const nearX = car.x + fx * along; const nearZ = car.z + fz * along;
  const dx = npc.x - nearX; const dz = npc.z - nearZ;
  const d = Math.hypot(dx, dz); const min = 1.45;
  if (d >= min) return;
  const nx = d > .001 ? dx / d : fz; const nz = d > .001 ? dz / d : -fx;
  npc.x = nearX + nx * min; npc.z = nearZ + nz * min;
}

/** Avança o acompanhamento. Muta `npc`; nunca muta jogador/carro/monstros. */
export function stepPartner(npc: Partner, ctx: PartnerContext, dt: number) {
  if (!Number.isFinite(dt) || dt <= 0) return;
  dt = Math.min(dt, .05);
  npc.phase += dt;
  const { player, car } = ctx;

  if (ctx.driving) {
    // Passageira: acompanha o banco do carona (a cena esconde, vidro opaco).
    npc.riding = true;
    const seat = partnerSeatPosition(car);
    npc.x = seat.x; npc.z = seat.z; npc.yaw = car.yaw;
    npc.velX = 0; npc.velZ = 0; npc.speed = 0; npc.moving = false; npc.running = false;
    npc.stuckTime = 0;
    npc.prevPlayerX = player.x; npc.prevPlayerZ = player.z;
    npc.playerVelX = 0; npc.playerVelZ = 0;
    return;
  }
  if (npc.riding) {
    // Desceu junto: aparece ao lado da porta do passageiro.
    npc.riding = false;
    const exit = partnerExitPosition(car);
    npc.x = exit.x; npc.z = exit.z; npc.yaw = car.yaw;
    npc.velX = 0; npc.velZ = 0; npc.speed = 0; npc.moving = false; npc.running = false;
    npc.prevPlayerX = player.x; npc.prevPlayerZ = player.z;
    npc.playerVelX = 0; npc.playerVelZ = 0;
    return;
  }

  // Velocidade do jogador (suavizada) p/ acompanhar sem ficar para trás;
  // salto grande = teleporte, não velocidade.
  const rawVelX = (player.x - npc.prevPlayerX) / dt;
  const rawVelZ = (player.z - npc.prevPlayerZ) / dt;
  const rawSpeed = Math.hypot(rawVelX, rawVelZ);
  const blend = 1 - Math.exp(-9 * dt);
  if (rawSpeed < 22) {
    npc.playerVelX += (rawVelX - npc.playerVelX) * blend;
    npc.playerVelZ += (rawVelZ - npc.playerVelZ) * blend;
  } else {
    npc.playerVelX = 0; npc.playerVelZ = 0;
  }
  npc.prevPlayerX = player.x; npc.prevPlayerZ = player.z;
  const playerSpeed = Math.hypot(npc.playerVelX, npc.playerVelZ);
  if (playerSpeed > 1.4) {
    npc.heading = dampAngle(npc.heading, Math.atan2(npc.playerVelX, npc.playerVelZ), 4.5, dt);
  }

  const toPlayerX = player.x - npc.x; const toPlayerZ = player.z - npc.z;
  const distPlayer = Math.hypot(toPlayerX, toPlayerZ);
  if (distPlayer > PARTNER_TELEPORT_DISTANCE) {
    reappearNear(npc, player);
    return;
  }

  // Ponto de acompanhamento: atrás e ao lado enquanto ele anda; parado,
  // ela fica onde está (se já estiver na distância certa) encarando ele.
  let slotX: number; let slotZ: number;
  if (playerSpeed > 1.4) {
    const fx = Math.sin(npc.heading); const fz = Math.cos(npc.heading);
    slotX = player.x - fx * 2.9 + fz * 1.05;
    slotZ = player.z - fz * 2.9 - fx * 1.05;
  } else if (distPlayer >= 2.1 && distPlayer <= 3.3) {
    slotX = npc.x; slotZ = npc.z;
  } else {
    const d = Math.max(.001, distPlayer);
    slotX = player.x - toPlayerX / d * PARTNER_FOLLOW_DISTANCE;
    slotZ = player.z - toPlayerZ / d * PARTNER_FOLLOW_DISTANCE;
  }
  const toSlotX = slotX - npc.x; const toSlotZ = slotZ - npc.z;
  const distSlot = Math.hypot(toSlotX, toSlotZ);

  // Velocidade desejada: acompanha o ritmo dele + correção p/ o ponto.
  // Parado e já no lugar: zero (sem tremedeira em volta do jogador).
  let desiredX = 0; let desiredZ = 0;
  if (distSlot > .28 || playerSpeed > 1.4) {
    desiredX = npc.playerVelX + toSlotX * 2.1;
    desiredZ = npc.playerVelZ + toSlotZ * 2.1;
    const desiredSpeed = Math.hypot(desiredX, desiredZ);
    if (desiredSpeed > MAX_SPEED) {
      desiredX *= MAX_SPEED / desiredSpeed;
      desiredZ *= MAX_SPEED / desiredSpeed;
    }
  }
  // Monstro encostando: ela desvia dele (não bloqueia a criatura nem o tiro).
  let nearestMonster: { x: number; z: number } | null = null;
  let nearestMonsterDist = Infinity;
  for (const m of ctx.monsters) {
    if (m.health <= 0 || !m.visible) continue;
    const d = Math.hypot(m.x - npc.x, m.z - npc.z);
    if (d < nearestMonsterDist) { nearestMonsterDist = d; nearestMonster = m; }
  }
  if (nearestMonster && nearestMonsterDist < 2.4 && nearestMonsterDist > .001) {
    const push = (2.4 - nearestMonsterDist) * 3.2;
    desiredX += (npc.x - nearestMonster.x) / nearestMonsterDist * push;
    desiredZ += (npc.z - nearestMonster.z) / nearestMonsterDist * push;
  }

  // Aceleração limitada: arranca e freia sem tranco.
  const dvx = desiredX - npc.velX; const dvz = desiredZ - npc.velZ;
  const dv = Math.hypot(dvx, dvz); const maxDv = ACCEL * dt;
  if (dv > maxDv) { npc.velX += dvx / dv * maxDv; npc.velZ += dvz / dv * maxDv; }
  else { npc.velX = desiredX; npc.velZ = desiredZ; }

  const startX = npc.x; const startZ = npc.z;
  const speedNow = Math.hypot(npc.velX, npc.velZ);
  const steps = Math.max(1, Math.min(6, Math.ceil(speedNow * dt / .18)));
  for (let i = 0; i < steps; i++) {
    npc.x += npc.velX * dt / steps; npc.z += npc.velZ * dt / steps;
    resolveCollisions(npc, PARTNER_RADIUS);
  }
  avoidCar(npc, car);
  resolveCollisions(npc, PARTNER_RADIUS);
  // Quem sai da frente é ela: o jogador nunca é empurrado nem travado.
  const sepX = npc.x - player.x; const sepZ = npc.z - player.z;
  const sep = Math.hypot(sepX, sepZ);
  if (sep < 1) {
    const nx = sep > .001 ? sepX / sep : Math.sin(npc.yaw);
    const nz = sep > .001 ? sepZ / sep : Math.cos(npc.yaw);
    npc.x = player.x + nx; npc.z = player.z + nz;
    resolveCollisions(npc, PARTNER_RADIUS);
  }
  npc.x = Math.max(-390, Math.min(390, npc.x));
  npc.z = Math.max(-390, Math.min(390, npc.z));

  const actualSpeed = Math.hypot(npc.x - startX, npc.z - startZ) / dt;
  npc.speed += (actualSpeed - npc.speed) * (1 - Math.exp(-10 * dt));
  npc.moving = npc.speed > .45;
  npc.running = npc.speed > RUN_SPEED;

  // Presa longe demais (parede/interior entre os dois): reaparece perto.
  if (distSlot > 1.6 && distPlayer > 4.2 && actualSpeed < .55) {
    npc.stuckTime += dt;
    if (npc.stuckTime > STUCK_TELEPORT_AFTER) {
      reappearNear(npc, player);
      return;
    }
  } else {
    npc.stuckTime = Math.max(0, npc.stuckTime - dt * 2);
  }

  // Olhar: direção do passo andando; parada, monstro próximo ou o jogador.
  if (npc.speed > .7) {
    npc.yaw = dampAngle(npc.yaw, Math.atan2(npc.velX, npc.velZ), 7, dt);
  } else if (nearestMonster && nearestMonsterDist < MONSTER_FACE_RANGE) {
    npc.yaw = dampAngle(npc.yaw, Math.atan2(nearestMonster.x - npc.x, nearestMonster.z - npc.z), 5, dt);
  } else {
    npc.yaw = dampAngle(npc.yaw, Math.atan2(toPlayerX, toPlayerZ), 4.5, dt);
  }
}

export function nearPartner(npc: Partner, player: { x: number; z: number }) {
  return !npc.riding && Math.hypot(player.x - npc.x, player.z - npc.z) < PARTNER_TALK_RANGE;
}

/** Falas curtas, rotativas, de parceira de estrada — conversa opcional. */
export const PARTNER_LINES = [
  'Parceira: "Pronta quando você estiver. E dessa vez eu dirijo na volta."',
  'Parceira: "Fica perto de mim que eu fico de olho nas suas costas. Combinado?"',
  'Parceira: "Se o EMF chiar, a gente para, respira e só então entra. Sem heroísmo."',
  'Parceira: "Café do diner, sal no bolso e você do meu lado. A noite pode vir."',
  'Parceira: "Quando isso acabar, a gente vê o nascer do sol da estrada. Promete?"',
];

export function partnerLine(talks: number) {
  return PARTNER_LINES[((talks % PARTNER_LINES.length) + PARTNER_LINES.length) % PARTNER_LINES.length] as string;
}
