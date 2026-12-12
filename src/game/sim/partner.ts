// Segunda caçadora / parceira do Mercer (lógica pura, sem React/Three).
//
// Vibe de dupla protagonista: ela nasce lado a lado com o Mercer no ponto
// inicial (estacionamento do diner, os dois olhando na mesma direção) e
// acompanha de perto a pé — slot ao lado e um pouco atrás, corre para
// alcançar quando ele corre, para junto quando ele para, encara o monstro
// próximo (cabeça/corpo + inclinação de alerta) e conversa. As falas
// contextuais curtas passam pelo diretor de voz no fim deste arquivo:
// cooldown global + por evento, sem spam e sem roubar os avisos do jogo
// (legenda própria no HUD, ver engine.ts).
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

/**
 * Nascimento: lado a lado com o Mercer no spawn dele (5, 20), a ~1,7 m,
 * os dois olhando para o diner/carro (yaw PI) — pose de dupla desde o
 * primeiro frame, sem bloquear porta, save nem o carro.
 */
export const PARTNER_SPAWN = { x: 3.3, z: 20.4 };
export const PARTNER_RADIUS = .42;
/** Distância em que ela para de seguir e fica encarando o jogador. */
export const PARTNER_FOLLOW_DISTANCE = 3.1;
/** Distância em que o E/botão Ação oferece a conversa. */
export const PARTNER_TALK_RANGE = 3.6;
/** Além disso (teleporte/save longe) ela reaparece perto do jogador. */
export const PARTNER_TELEPORT_DISTANCE = 30;
// Casadas com a velocidade nova do jogador (andar 1,7 / correr 4,3 m/s):
// teto um pouco acima da corrida p/ alcançar sem deslizar, limiar de
// "correndo" no meio do caminho e aceleração no mesmo ritmo da dele.
export const PARTNER_MAX_SPEED = 5;
export const PARTNER_RUN_SPEED = 2.9;
const ACCEL = 14;
const STUCK_TELEPORT_AFTER = 1.4;
const MONSTER_FACE_RANGE = 13;

export type Partner = {
  x: number; z: number; yaw: number;
  moving: boolean; running: boolean; speed: number; phase: number; talks: number;
  /** true enquanto o jogador dirige: posição = banco do carona (cena esconde). */
  riding: boolean;
  /**
   * Gesto elegante, sem deformar o modelo: giro da cabeça relativo ao corpo
   * (radianos, ±0,65) para o foco — Mercer, monstro ou ponto da fala — e
   * `alert` 0..1 (inclinação leve do tronco; 1 = monstro perto, apontando).
   * A cena só lê; quem calcula é o passo da simulação.
   */
  headYaw: number; alert: number;
  // Estado interno (não vai para o save): acompanhamento + diretor de voz.
  velX: number; velZ: number; heading: number;
  prevPlayerX: number; prevPlayerZ: number; playerVelX: number; playerVelZ: number;
  stuckTime: number; backingOff: boolean;
  gestureTime: number; focusX: number | null; focusZ: number | null;
  voice: PartnerVoice;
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
    // Mesma direção do Mercer no spawn (diner/carro): dupla lado a lado.
    yaw: Math.PI,
    moving: false, running: false, speed: 0, phase: 0, talks: 0, riding: false,
    headYaw: 0, alert: 0,
    velX: 0, velZ: 0, heading: Math.PI,
    // Jogador nasce em (5, 20): sem velocidade fantasma no primeiro passo.
    prevPlayerX: 5, prevPlayerZ: 20,
    playerVelX: 0, playerVelZ: 0, stuckTime: 0, backingOff: false,
    gestureTime: 0, focusX: null, focusZ: null,
    voice: createPartnerVoice(),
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
    [-2.2, 1.15], [-2.2, -1.15], [0, 2.5], [0, -2.5], [2.2, 1.15], [2.2, -1.15],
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
    npc.stuckTime = 0; npc.headYaw = 0; npc.alert = 0; npc.gestureTime = 0;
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
  if (playerSpeed > .55) {
    npc.heading = dampAngle(npc.heading, Math.atan2(npc.playerVelX, npc.playerVelZ), 4.5, dt);
  }

  const toPlayerX = player.x - npc.x; const toPlayerZ = player.z - npc.z;
  const distPlayer = Math.hypot(toPlayerX, toPlayerZ);
  if (distPlayer > PARTNER_TELEPORT_DISTANCE) {
    reappearNear(npc, player);
    return;
  }

  // Ponto de acompanhamento de dupla: ao lado e um pouco atrás enquanto
  // ele anda (recua um tanto na corrida, p/ não trombar); parado, ela
  // fica onde está se já estiver perto — inclusive lado a lado a ~1,7 m,
  // sem se afastar sozinha da pose inicial.
  let slotX: number; let slotZ: number;
  if (playerSpeed > .55) {
    const fx = Math.sin(npc.heading); const fz = Math.cos(npc.heading);
    const back = 1.85 + Math.min(.55, playerSpeed * .1);
    slotX = player.x - fx * back + fz * 1.3;
    slotZ = player.z - fz * back - fx * 1.3;
  } else if (npc.backingOff || distPlayer < 1.5) {
    // Freou colada demais (chegou correndo): recua até a distância
    // confortável da dupla. A pose inicial a ~1,7 m não dispara isto.
    npc.backingOff = distPlayer < 2.15;
    const d = Math.max(.001, distPlayer);
    slotX = player.x - toPlayerX / d * 2.2;
    slotZ = player.z - toPlayerZ / d * 2.2;
  } else if (distPlayer <= 3.3) {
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
  if (distSlot > .28 || playerSpeed > .55) {
    desiredX = npc.playerVelX + toSlotX * 2.1;
    desiredZ = npc.playerVelZ + toSlotZ * 2.1;
    const desiredSpeed = Math.hypot(desiredX, desiredZ);
    if (desiredSpeed > PARTNER_MAX_SPEED) {
      desiredX *= PARTNER_MAX_SPEED / desiredSpeed;
      desiredZ *= PARTNER_MAX_SPEED / desiredSpeed;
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
  npc.running = npc.speed > PARTNER_RUN_SPEED;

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

  // Olhar e gesto (rigidez elegante: corpo vira p/ o foco, cabeça acompanha
  // com giro limitado e o tronco inclina de leve — nada de membro deformado
  // no GLB de mãos nos bolsos). Foco: monstro próximo > ponto da fala
  // recente > Mercer. Parada bem ao lado dele, ela mantém a pose de dupla
  // (mesma direção, virada só um tanto p/ ele) e espia com a cabeça.
  npc.gestureTime = Math.max(0, npc.gestureTime - dt);
  const monsterFocus = nearestMonster && nearestMonsterDist < MONSTER_FACE_RANGE
    ? nearestMonster : null;
  const focus = monsterFocus
    ?? (npc.gestureTime > 0 && npc.focusX !== null && npc.focusZ !== null
      ? { x: npc.focusX, z: npc.focusZ } : null);
  const alertTarget = monsterFocus ? 1 : npc.gestureTime > 0 ? .45 : 0;
  npc.alert += (alertTarget - npc.alert) * (1 - Math.exp(-6 * dt));
  if (npc.speed > .7) {
    npc.yaw = dampAngle(npc.yaw, Math.atan2(npc.velX, npc.velZ), 7, dt);
  } else if (focus) {
    npc.yaw = dampAngle(npc.yaw, Math.atan2(focus.x - npc.x, focus.z - npc.z), 5, dt);
  } else if (distPlayer < 2.2) {
    // Lado a lado: direção dele, com um quarto do giro p/ ele.
    const toPlayerYaw = Math.atan2(toPlayerX, toPlayerZ);
    const duoYaw = player.yaw + Math.atan2(
      Math.sin(toPlayerYaw - player.yaw), Math.cos(toPlayerYaw - player.yaw)) * .25;
    npc.yaw = dampAngle(npc.yaw, duoYaw, 3.5, dt);
  } else {
    npc.yaw = dampAngle(npc.yaw, Math.atan2(toPlayerX, toPlayerZ), 4.5, dt);
  }
  const headTargetPoint = focus ?? player;
  const headDelta = Math.atan2(
    Math.sin(Math.atan2(headTargetPoint.x - npc.x, headTargetPoint.z - npc.z) - npc.yaw),
    Math.cos(Math.atan2(headTargetPoint.x - npc.x, headTargetPoint.z - npc.z) - npc.yaw));
  // Andando, a cabeça só espia (corpo manda); parada, encara o foco.
  const headLimit = npc.speed > .7 ? .38 : .65;
  const headTarget = Math.max(-headLimit, Math.min(headLimit, headDelta * .8));
  npc.headYaw += (headTarget - npc.headYaw) * (1 - Math.exp(-7 * dt));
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

// ---------------------------------------------------------------------------
// Diretor de voz da dupla: falas contextuais curtas, originais, em legenda
// própria (não disputam o aviso do jogo). Sem spam por três travas:
// cooldown por evento, respiro global entre falas ambientes e nunca cortar
// uma fala recém-dita por outra de prioridade igual/menor. Eventos fortes
// (monstro, pista, caso) furam o respiro global, não o próprio cooldown.
// A conversa pelo E/Ação é explícita do jogador: sempre fala.
// ---------------------------------------------------------------------------
export type PartnerEvent =
  | 'entrar-carro' | 'sair-carro' | 'monstro' | 'pista' | 'caso'
  | 'assombrado' | 'amanhecer' | 'anoitecer';

export const PARTNER_EVENT_LINES: Record<PartnerEvent, readonly string[]> = {
  'entrar-carro': [
    'Parceira: "Banco do carona, rádio baixo e você no volante. Do nosso jeito."',
    'Parceira: "Entra, Mercer. Eu cuido do mapa e das suas costas."',
    'Parceira: "Se a gente voltar antes do amanhecer, o café é por minha conta."',
  ],
  'sair-carro': [
    'Parceira: "Pé no chão, olhos abertos. Fica do meu lado."',
    'Parceira: "Desci. Se algo se mexer, eu vejo antes de você."',
    'Parceira: "A pé a partir daqui, parceiro. Sem se separar."',
  ],
  monstro: [
    'Parceira: "Ali. Não pisca, Mercer — eu tô de olho nele."',
    'Parceira: "Tem algo perto. Respira e fica atrás de mim um segundo."',
    'Parceira: "Ele tá olhando pra gente. Eu cubro o seu lado."',
  ],
  pista: [
    'Parceira: "Boa. Isso encaixa — anota aí que eu guardo o lugar."',
    'Parceira: "A gente tá chegando perto. Sinto no ar, e não é só o frio."',
    'Parceira: "Mais uma peça. Juntos a gente monta esse quebra-cabeça."',
  ],
  caso: [
    'Parceira: "Acabou. A gente conseguiu — juntos, como sempre."',
    'Parceira: "Respira, Mercer. Essa alma descansa e a gente segue."',
    'Parceira: "Caso encerrado, parceiro. Não solta minha mão ainda."',
  ],
  assombrado: [
    'Parceira: "Esse lugar pesa no peito. Passo curto e perto de mim."',
    'Parceira: "Não gosto daqui... mas com você eu entro em qualquer porta."',
    'Parceira: "Silêncio demais. Se eu apertar seu braço, a gente recua."',
  ],
  amanhecer: [
    'Parceira: "Olha o céu, Mercer. A gente atravessou mais uma noite."',
    'Parceira: "Amanheceu. Café, estrada e você do meu lado. Tá bom assim."',
  ],
  anoitecer: [
    'Parceira: "O sol tá indo. Lanterna pronta? Eu fico colada em você."',
    'Parceira: "Noite chegando, parceiro. A gente enfrenta ela junto."',
  ],
};

/** Prioridade: fala forte fura o respiro global e pode cortar a ambiente. */
const PARTNER_EVENT_PRIORITY: Record<PartnerEvent, number> = {
  'entrar-carro': 0, 'sair-carro': 0, amanhecer: 0, anoitecer: 0,
  assombrado: 1, monstro: 2, pista: 2, caso: 3,
};
/** Cooldown próprio de cada evento (segundos de jogo). */
const PARTNER_EVENT_COOLDOWN: Record<PartnerEvent, number> = {
  'entrar-carro': 50, 'sair-carro': 50, monstro: 40, pista: 20, caso: 10,
  assombrado: 90, amanhecer: 300, anoitecer: 300,
};
/** Respiro mínimo entre falas ambientes (prioridade < 2). */
export const PARTNER_VOICE_GAP = 16;
/** Nunca cortar uma fala com menos que isso por outra igual/menor. */
const PARTNER_VOICE_MIN_HOLD = 4;

export type PartnerVoice = {
  lastAt: number; lastPriority: number;
  counts: Record<PartnerEvent, number>;
  cooldownUntil: Record<PartnerEvent, number>;
  // Vigia de contexto (engine.ts): bordas de monstro/lugar/hora.
  monsterArmed: boolean; hauntedId: string | null; wasNight: boolean | null;
};

export function createPartnerVoice(): PartnerVoice {
  const zero = () => ({
    'entrar-carro': 0, 'sair-carro': 0, monstro: 0, pista: 0, caso: 0,
    assombrado: 0, amanhecer: 0, anoitecer: 0,
  } as Record<PartnerEvent, number>);
  return {
    lastAt: -Infinity, lastPriority: -1, counts: zero(), cooldownUntil: zero(),
    monsterArmed: true, hauntedId: null, wasNight: null,
  };
}

/** Quanto tempo a legenda fica na tela (fala curta, leitura tranquila). */
export function partnerSpeechDuration(line: string) {
  return Math.min(5.5, 3 + line.length / 30);
}

function speak(npc: Partner, line: string, now: number, priority: number,
  focus?: { x: number; z: number }) {
  npc.voice.lastAt = now;
  npc.voice.lastPriority = priority;
  // Gesto junto da fala: vira cabeça/corpo p/ o foco e inclina de leve.
  npc.gestureTime = 2.4;
  npc.focusX = focus?.x ?? null;
  npc.focusZ = focus?.z ?? null;
  return line;
}

/**
 * Tenta uma fala contextual em `now` (tempo da simulação). Devolve a fala
 * ou null se alguma trava segurar — quem chama só exibe quando há fala.
 */
export function tryPartnerEventLine(npc: Partner, event: PartnerEvent, now: number,
  focus?: { x: number; z: number }): string | null {
  if (!Number.isFinite(now)) return null;
  const voice = npc.voice;
  const priority = PARTNER_EVENT_PRIORITY[event];
  if (now < voice.cooldownUntil[event]) return null;
  if (priority < 2 && now - voice.lastAt < PARTNER_VOICE_GAP) return null;
  if (now - voice.lastAt < PARTNER_VOICE_MIN_HOLD && priority <= voice.lastPriority) return null;
  const lines = PARTNER_EVENT_LINES[event];
  const line = lines[voice.counts[event] % lines.length] as string;
  voice.counts[event]++;
  voice.cooldownUntil[event] = now + PARTNER_EVENT_COOLDOWN[event];
  return speak(npc, line, now, priority, focus);
}

/** Conversa pelo E/Ação: pedido explícito, sempre fala (e conta o respiro). */
export function partnerTalkLine(npc: Partner, now: number) {
  const line = partnerLine(npc.talks);
  npc.talks++;
  return speak(npc, line, Number.isFinite(now) ? now : 0, 1);
}
