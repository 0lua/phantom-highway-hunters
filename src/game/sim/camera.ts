// Câmera em terceira pessoa estilo GTA (pedido do Paulo: "a visão da
// câmera tá ruim, faça algo mais como no GTA").
//
// Antes: braço fixo de 7,5 m, câmera a ~4,5 m de altura olhando um ponto
// 7 m à frente, FOV vertical de 55° e rotação rígida (só a posição tinha
// lerp; o olhar acompanhava o arraste na hora). Resultado: personagem
// pequeno e longe, sensação de câmera de vigilância e teto atravessado
// nos interiores.
//
// Agora, como no GTA:
// - atrás do ombro: braço curto (~4 m), deslocamento lateral p/ o
//   personagem ficar à esquerda do centro e a mira livre no meio da tela;
// - atraso elástico: yaw/pitch suavizados + mola criticamente amortecida
//   (smoothDamp) na posição e no pivô — a câmera "pesa", sem nadar;
// - mirando/atirando (segurar Atirar no toque, botão do mouse no desktop,
//   ou logo após o tiro) ela aproxima por cima do ombro e fecha o FOV,
//   voltando suave ao soltar;
// - colisão de câmera: o braço encurta rápido ao encostar em parede/árvore
//   e volta devagar (sem pop), com trava final p/ nunca entrar na parede,
//   altura mínima sobre o chão e teto respeitado nos interiores (braço e
//   altura menores dentro de casa, transição suave ao entrar/sair);
// - dirigindo: atrás do carro, mais longe e com FOV abrindo conforme a
//   velocidade, balanço suave nas curvas (yaw com atraso maior), arraste
//   olha ao redor e o offset volta sozinho (ver Scene/input);
// - recentralização suave atrás do personagem ao andar sem mexer na mira.
//
// Tudo aqui é matemática pura (sem React/Three, como manda o AGENTS.md):
// a cena só copia posição/foco/FOV para a câmera do Three a cada quadro.
import { terrainHeight } from './content';
import { OBSTACLES, segmentHitT, worldToInterior, type InteriorSpec, type Obstacle } from './world';

export type Vec3 = { x: number; y: number; z: number };

/** Parâmetros de enquadramento por situação (metros / graus de FOV vertical). */
export type CameraParams = { back: number; side: number; height: number; focusY: number; focusAhead: number; fov: number };
export const CAMERA_PARAMS: Record<'foot' | 'aim' | 'interior' | 'drive', CameraParams> = {
  // A pé na rua: perto o bastante p/ ver o Mercer, longe o bastante p/
  // enxergar a criatura chegando pelo lado. FOV 62° na horizontal do
  // celular (~2,2:1) abre ~104° — antes eram 55°/97° com o dobro da distância.
  foot: { back: 4.7, side: .22, height: 2.65, focusY: 1.45, focusAhead: 4.2, fov: 60 },
  // Mirando: cola no ombro direito, personagem maior à esquerda, zoom leve.
  aim: { back: 2.2, side: 1.02, height: 1.98, focusY: 1.52, focusAhead: 8, fov: 50 },
  // Interior: braço curto e FOV aberto p/ ver o cômodo sem atravessar o teto.
  interior: { back: 3.2, side: .3, height: 2.2, focusY: 1.4, focusAhead: 4, fov: 64 },
  // Dirigindo: atrás do carro, estrada à vista; velocidade afasta e abre FOV.
  drive: { back: 8.4, side: 0, height: 3.15, focusY: 1.3, focusAhead: 10, fov: 63 },
};

/**
 * Altura do teto de cada interior (espelha os `ceilY` desenhados em
 * scene/World.tsx e scene/places.tsx). Sem teto desenhado (celeiro, torre)
 * o limite é a altura da parede. Casa explorável: 3,45.
 */
const CEILINGS: Record<string, number> = {
  diner: 3.7, motel: 3.15, 'motel-escritorio': 3.1, 'casa-assombrada': 3.7,
  celeiro: 6.6, capela: 4.7, 'capela-torre': 10, posto: 3.2, mercado: 3.7,
  delegacia: 3.5, trailer: 2.32,
};
export function ceilingForInterior(id: string): number {
  return CEILINGS[id] ?? 3.45;
}

/**
 * Colisores que a câmera respeita. Obstáculo baixo (cerca, lápide, pedra,
 * móvel, carro abandonado…) fica abaixo da câmera: encurtar o braço neles
 * fazia a câmera colar nas costas do Mercer no cemitério e dentro de casa.
 * Parede, casa, árvore, poste, muro e afins continuam bloqueando.
 */
const LOW_LABELS = new Set([
  'cerca', 'lápide', 'pedra', 'móvel', 'carro abandonado', 'placa',
  'grade do cemitério', 'fardo de feno', 'caçamba do diner',
  'caçamba do mercado', 'mastro da delegacia', 'letreiro do diner',
  'letreiro do motel', 'letreiro do posto', 'bomba de gasolina', 'bomba do posto',
]);
export const CAMERA_OBSTACLES: Obstacle[] = OBSTACLES.filter(o => !LOW_LABELS.has(o.label));

// ------------------------------------------------------------ matemática
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Suavização exponencial independente de fps: fração do caminho em dt. */
export const dampFactor = (rate: number, dt: number) => 1 - Math.exp(-rate * Math.max(0, dt));
export const damp = (current: number, target: number, rate: number, dt: number) =>
  current + (target - current) * dampFactor(rate, dt);
/** Menor diferença angular com sinal, em [-π, π]. */
export const angleDelta = (from: number, to: number) =>
  Math.atan2(Math.sin(to - from), Math.cos(to - from));
export const dampAngle = (current: number, target: number, rate: number, dt: number) =>
  current + angleDelta(current, target) * dampFactor(rate, dt);

/**
 * Mola criticamente amortecida (smoothDamp do Unity): acelera, freia e
 * assenta no alvo sem passar dele — o atraso elástico da câmera GTA.
 * Muta `pos`/`vel`. `maxSpeed` limita a perseguição em saltos grandes
 * (entrar no carro, atravessar a porta) p/ virar deslize, não teleporte.
 */
export function smoothDampVec(pos: Vec3, vel: Vec3, target: Vec3, smoothTime: number, dt: number, maxSpeed = Infinity) {
  if (!(dt > 0)) return;
  const omega = 2 / Math.max(.0001, smoothTime);
  const x = omega * dt;
  const exp = 1 / (1 + x + .48 * x * x + .235 * x * x * x);
  let changeX = pos.x - target.x; let changeY = pos.y - target.y; let changeZ = pos.z - target.z;
  const maxChange = maxSpeed * smoothTime;
  const changeLen = Math.hypot(changeX, changeY, changeZ);
  if (changeLen > maxChange && changeLen > 0) {
    const scale = maxChange / changeLen;
    changeX *= scale; changeY *= scale; changeZ *= scale;
  }
  const tempX = (vel.x + omega * changeX) * dt;
  const tempY = (vel.y + omega * changeY) * dt;
  const tempZ = (vel.z + omega * changeZ) * dt;
  vel.x = (vel.x - omega * tempX) * exp;
  vel.y = (vel.y - omega * tempY) * exp;
  vel.z = (vel.z - omega * tempZ) * exp;
  pos.x = target.x + (changeX + tempX) * exp;
  pos.y = target.y + (changeY + tempY) * exp;
  pos.z = target.z + (changeZ + tempZ) * exp;
  // Nunca passa do alvo (a fórmula já garante no eixo; isto cobre o vetor).
  if ((target.x - pos.x) * changeX + (target.y - pos.y) * changeY + (target.z - pos.z) * changeZ < 0) {
    pos.x = target.x; pos.y = target.y; pos.z = target.z;
    vel.x = 0; vel.y = 0; vel.z = 0;
  }
}

/**
 * FOV vertical p/ a proporção da tela: na horizontal do celular mantém o
 * FOV do enquadramento; em tela estreita (retrato/janela quadrada) abre o
 * vertical p/ não perder as laterais — com teto p/ não distorcer.
 */
export function fovForAspect(fov: number, aspect: number): number {
  if (!Number.isFinite(aspect) || aspect >= 1.6) return fov;
  const widened = 2 * Math.atan(Math.tan(fov * Math.PI / 360) * 1.6 / Math.max(.3, aspect)) * 180 / Math.PI;
  return clamp(widened, fov, 80);
}

/** Recentralização atrás do personagem ao andar (ver Scene p/ as condições). */
export const RECENTER = {
  /** Só depois deste tempo sem mexer na mira (ms). */
  delayMs: 1000,
  rate: .9,
  /** Velocidade angular máxima (rad/s): alinhamento gentil, nunca um giro. */
  maxRate: .6,
  /** Ângulo maior que isto é intenção do jogador (andar de costas/lado): não mexe. */
  maxAngle: 1.15,
  deadzone: .01,
} as const;
export function recenterYaw(yaw: number, targetYaw: number, dt: number): number {
  const delta = angleDelta(yaw, targetYaw);
  if (Math.abs(delta) < RECENTER.deadzone || Math.abs(delta) > RECENTER.maxAngle) return yaw;
  const step = clamp(delta * dampFactor(RECENTER.rate, dt), -RECENTER.maxRate * dt, RECENTER.maxRate * dt);
  return yaw + step;
}

// ------------------------------------------------------------------ rig
export type CameraRig = {
  pos: Vec3; vel: Vec3;
  pivot: Vec3; pivotVel: Vec3;
  focus: Vec3;
  yaw: number; pitch: number;
  aimBlend: number; interiorBlend: number; driveBlend: number; speedBlend: number;
  /** Comprimento atual do braço (encurta na parede, volta devagar). */
  arm: number;
  fov: number;
  ready: boolean;
};
export function createCameraRig(): CameraRig {
  return {
    pos: { x: 0, y: 3, z: 0 }, vel: { x: 0, y: 0, z: 0 },
    pivot: { x: 0, y: 1.55, z: 0 }, pivotVel: { x: 0, y: 0, z: 0 },
    focus: { x: 0, y: 1.4, z: 1 },
    yaw: Math.PI, pitch: .12,
    aimBlend: 0, interiorBlend: 0, driveBlend: 0, speedBlend: 0,
    arm: 0, fov: CAMERA_PARAMS.foot.fov, ready: false,
  };
}
/** Novo jogo/save carregado: próximo quadro nasce já enquadrado, sem voo. */
export function resetCameraRig(rig: CameraRig) {
  rig.ready = false;
  rig.vel.x = rig.vel.y = rig.vel.z = 0;
  rig.pivotVel.x = rig.pivotVel.y = rig.pivotVel.z = 0;
  rig.aimBlend = 0; rig.interiorBlend = 0; rig.driveBlend = 0; rig.speedBlend = 0;
}

export type CameraInput = {
  /** Posição do personagem (ou do carro, dirigindo) no plano. */
  target: { x: number; z: number };
  /** Altura do chão sob o alvo. */
  groundY: number;
  /** Altura do pulo (0 no chão). */
  jumpY?: number;
  /** Yaw desejado: olhar do jogador a pé; rumo do carro + offset dirigindo. */
  yaw: number;
  pitch: number;
  driving: boolean;
  carSpeed?: number;
  moving?: boolean;
  running?: boolean;
  /** 0 = livre, 1 = mirando (segurando); valores no meio = logo após o tiro. */
  aiming?: number;
  interior?: InteriorSpec | null;
  aspect?: number;
  /** Pinch zoom do toque: <1 aproxima, >1 afasta (Roblox). */
  zoom?: number;
  obstacles?: Obstacle[];
};

/**
 * Avança a câmera um quadro e devolve posição/foco/FOV p/ a cena aplicar.
 * Transições (entrar/sair do carro, porta do interior, mirar) são blends
 * contínuos + mola: nenhum corte seco.
 */
export function stepCamera(rig: CameraRig, input: CameraInput, dt: number): { position: Vec3; focus: Vec3; fov: number } {
  const stepDt = clamp(Number.isFinite(dt) ? dt : 0, 0, .05);
  const obstacles = input.obstacles ?? CAMERA_OBSTACLES;
  const jumpY = input.jumpY ?? 0;

  // Blends de situação: mirar entra rápido e sai devagar; interior e
  // direção trocam em ~meio segundo (a porta/o carro não dão tranco).
  const aimTarget = input.driving ? 0 : clamp(input.aiming ?? 0, 0, 1);
  rig.aimBlend = damp(rig.aimBlend, aimTarget, aimTarget > rig.aimBlend ? 9 : 4.5, stepDt);
  rig.interiorBlend = damp(rig.interiorBlend, input.interior && !input.driving ? 1 : 0, 4.5, stepDt);
  rig.driveBlend = damp(rig.driveBlend, input.driving ? 1 : 0, 3.4, stepDt);
  const speedTarget = input.driving
    ? clamp(Math.abs(input.carSpeed ?? 0) / 30, 0, 1)
    : input.running && input.moving ? 1 : input.moving ? .35 : 0;
  rig.speedBlend = damp(rig.speedBlend, speedTarget, 2.8, stepDt);

  // Yaw/pitch com atraso: a pé responde rápido (mirar, mais ainda);
  // dirigindo em velocidade balança nas curvas como no GTA.
  const driveYawRate = 7 - clamp(Math.abs(input.carSpeed ?? 0) / 18, 0, 1) * 2.4;
  const yawRate = lerp(14 + rig.aimBlend * 5, driveYawRate, rig.driveBlend);
  if (!rig.ready) { rig.yaw = input.yaw; rig.pitch = input.pitch; }
  else {
    rig.yaw = dampAngle(rig.yaw, input.yaw, yawRate, stepDt);
    rig.pitch = damp(rig.pitch, input.pitch, 11, stepDt);
  }

  // Pivô (ombro do personagem / centro do carro) perseguindo com mola curta.
  const pivotH = lerp(1.55, 1.1, rig.driveBlend);
  const pivotTarget: Vec3 = {
    x: input.target.x,
    y: input.groundY + pivotH + jumpY * .5,
    z: input.target.z,
  };
  if (!rig.ready || Math.hypot(pivotTarget.x - rig.pivot.x, pivotTarget.z - rig.pivot.z) > 20) {
    // Nascimento/teleporte (save, respawn): nasce enquadrado, sem voo longo.
    rig.pivot = { ...pivotTarget };
    rig.pivotVel.x = rig.pivotVel.y = rig.pivotVel.z = 0;
    rig.ready = false; // força o snap da posição mais abaixo
  } else {
    smoothDampVec(rig.pivot, rig.pivotVel, pivotTarget, lerp(.06, .14, rig.driveBlend), stepDt, lerp(30, 48, rig.driveBlend));
  }

  // Enquadramento: rua → interior → mira → carro, tudo misturado.
  const p = { ...CAMERA_PARAMS.foot };
  const mix = (to: CameraParams, t: number) => {
    p.back = lerp(p.back, to.back, t); p.side = lerp(p.side, to.side, t);
    p.height = lerp(p.height, to.height, t); p.focusY = lerp(p.focusY, to.focusY, t);
    p.focusAhead = lerp(p.focusAhead, to.focusAhead, t); p.fov = lerp(p.fov, to.fov, t);
  };
  mix(CAMERA_PARAMS.interior, rig.interiorBlend * (1 - rig.driveBlend));
  mix(CAMERA_PARAMS.aim, rig.aimBlend * (1 - rig.driveBlend));
  mix(CAMERA_PARAMS.drive, rig.driveBlend);
  p.back *= clamp(input.zoom ?? 1, .55, 1.8);
  // Velocidade: correndo afasta um pouco; dirigindo afasta, sobe e abre FOV.
  p.back += rig.speedBlend * lerp(.55, 3, rig.driveBlend);
  p.height += rig.speedBlend * .55 * rig.driveBlend;
  p.fov += rig.speedBlend * lerp(3, 9, rig.driveBlend);
  // Pitch do arraste: descer o dedo sobe a câmera e abaixa o foco (olhar
  // p/ baixo); subir faz o contrário. Mirando, o foco responde mais.
  const pitchDelta = rig.pitch - .12;
  p.height = clamp(p.height + pitchDelta * (2.4 + rig.aimBlend * 1.6) * (1 - rig.driveBlend * .3), .75, 4.6);
  p.focusY = clamp(p.focusY - pitchDelta * (1.7 + rig.aimBlend * 2.6), .15, 3.2);
  // Teto do interior: altura desejada nunca passa dele (blend = transição).
  if (input.interior) {
    const cap = ceilingForInterior(input.interior.id) - .28;
    p.height = lerp(p.height, Math.min(p.height, cap), rig.interiorBlend);
  }

  const fx = Math.sin(rig.yaw); const fz = Math.cos(rig.yaw);
  const rx = -Math.cos(rig.yaw); const rz = Math.sin(rig.yaw); // direita da tela
  const groundAtPivot = rig.pivot.y - pivotH;
  const desired: Vec3 = {
    x: rig.pivot.x - fx * p.back + rx * p.side,
    y: groundAtPivot + p.height + jumpY * .35,
    z: rig.pivot.z - fz * p.back + rz * p.side,
  };

  // Colisão do braço: encurta até antes da parede. Encurtar é rápido
  // (não atravessa), voltar é devagar (não dá pop ao sair do canto).
  const fullDist = Math.hypot(p.back, p.side);
  const hitT = segmentHitT(rig.pivot, desired, .3, obstacles);
  const minArm = lerp(.8, 2.7, rig.driveBlend);
  const allowed = hitT === null ? fullDist : clamp(hitT * fullDist - .15, minArm, fullDist);
  if (!rig.ready) rig.arm = allowed;
  else if (allowed < rig.arm) rig.arm = damp(rig.arm, allowed, 22, stepDt);
  else rig.arm = damp(rig.arm, allowed, 3.2, stepDt);
  rig.arm = Math.min(rig.arm, fullDist);
  const armT = fullDist > 0 ? rig.arm / fullDist : 1;
  desired.x = rig.pivot.x + (desired.x - rig.pivot.x) * armT;
  desired.z = rig.pivot.z + (desired.z - rig.pivot.z) * armT;
  // Braço curto não derruba a câmera na cabeça: altura cede só com a raiz.
  desired.y = rig.pivot.y + (desired.y - rig.pivot.y) * Math.sqrt(armT);

  if (!rig.ready) {
    rig.pos = { ...desired };
    rig.vel.x = rig.vel.y = rig.vel.z = 0;
    rig.fov = fovForAspect(p.fov, input.aspect ?? 16 / 9);
    rig.ready = true;
  } else {
    smoothDampVec(
      rig.pos, rig.vel, desired,
      lerp(.13, .2, rig.driveBlend) * (1 - rig.aimBlend * .35),
      stepDt, lerp(24, 42, rig.driveBlend),
    );
  }

  // Travas finais: a mola pode atrasar numa curva junto à parede — quem
  // manda é a colisão, não a mola. Nunca dentro de parede, chão ou teto.
  const posHitT = segmentHitT(rig.pivot, rig.pos, .22, obstacles);
  if (posHitT !== null && posHitT < 1) {
    const t = Math.max(.12, posHitT * .9);
    rig.pos.x = rig.pivot.x + (rig.pos.x - rig.pivot.x) * t;
    rig.pos.z = rig.pivot.z + (rig.pos.z - rig.pivot.z) * t;
    rig.vel.x *= .4; rig.vel.z *= .4;
  }
  const floorY = Math.max(terrainHeight(rig.pos.x, rig.pos.z) + .55, input.groundY + .45);
  if (rig.pos.y < floorY) { rig.pos.y = floorY; if (rig.vel.y < 0) rig.vel.y = 0; }
  if (input.interior && !input.driving) {
    const local = worldToInterior(input.interior, rig.pos.x, rig.pos.z);
    if (Math.abs(local.x) < input.interior.hw && Math.abs(local.z) < input.interior.hd) {
      const ceilY = input.groundY + ceilingForInterior(input.interior.id) - .22;
      if (rig.pos.y > ceilY) { rig.pos.y = ceilY; if (rig.vel.y > 0) rig.vel.y = 0; }
    }
  }

  // Foco deslocado junto com o ombro: a direção do olhar fica paralela ao
  // rumo de mira (centro da tela = direção do tiro), personagem à esquerda.
  rig.focus.x = rig.pivot.x + rx * p.side + fx * p.focusAhead;
  rig.focus.y = groundAtPivot + p.focusY + jumpY * .4;
  rig.focus.z = rig.pivot.z + rz * p.side + fz * p.focusAhead;

  rig.fov = damp(rig.fov, fovForAspect(p.fov, input.aspect ?? 16 / 9), 5, stepDt);
  return { position: rig.pos, focus: rig.focus, fov: rig.fov };
}

/**
 * Rumo de movimento desacoplado do olhar (toque): no GTA, arrastar p/
 * olhar ao redor NÃO vira o personagem — ele continua correndo no mesmo
 * rumo do mundo e a câmera recentraliza atrás dele ao soltar. Antes o
 * arraste girava o rumo junto (personagem virava com a câmera) e
 * recentralizar girando o rumo faria o caminho curvar em espiral com o
 * joystick na diagonal.
 *
 * `baseYaw` é o yaw da câmera quando o joystick foi empurrado (ou
 * reposicionado de verdade); o rumo do personagem é baseYaw + ângulo do
 * joystick. Segurar o joystick firme e girar a câmera não muda o rumo.
 * Empurrar o joystick p/ outra direção da tela (mudança > ~11°) reposiciona
 * a base na câmera atual — virar continua sendo pelo joystick, relativo à
 * tela. Voltar o joystick p/ o centro preserva o rumo (depois que a câmera
 * recentralizou atrás, centrar o dedo não pode virar o personagem de volta).
 * Teclado/mouse seguem câmera-relativos como sempre (ver Scene).
 */
export type MoveYawState = { baseYaw: number | null; stickAtBase: number };
export function createMoveYawState(): MoveYawState {
  return { baseYaw: null, stickAtBase: 0 };
}
export function movementInputYaw(
  state: MoveYawState, cameraYaw: number, forward: number, strafe: number,
): number {
  if (Math.hypot(forward, strafe) < .25) {
    state.baseYaw = null;
    return cameraYaw;
  }
  const stick = -Math.atan2(strafe, forward);
  if (state.baseYaw === null) {
    state.baseYaw = cameraYaw;
    state.stickAtBase = stick;
  } else if (Math.abs(angleDelta(state.stickAtBase, stick)) > .2) {
    const headingBefore = state.baseYaw + state.stickAtBase;
    state.baseYaw = Math.abs(stick) < Math.abs(state.stickAtBase)
      ? headingBefore - stick // centrando o dedo: mantém o rumo do mundo
      : cameraYaw; // nova direção na tela: rumo relativo à câmera
    state.stickAtBase = stick;
  }
  return state.baseYaw;
}
