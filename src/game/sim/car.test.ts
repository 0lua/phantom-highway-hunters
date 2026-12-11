import { describe, expect, it } from 'vitest';
import {
  CAR_ENTRY_RANGE, FEEL, carBodyDistance, carExitPosition, createGame, cycleWeapon,
  equipWeapon, fire, interact, loadSnapshot, nearbyInteraction, reloadWeapon,
  saveSnapshot, spawnMonster, speedKmh, step, toggleFlashlight, type Sim,
} from './engine';
import { joystickVector, mergeDriveInput } from './input';
import { pointInObstacle } from './world';

const still = { forward: 0, strafe: 0, run: false, jump: false, yaw: Math.PI };
const drive = (s: Sim, seconds: number, input = still) => {
  for (let t = 0; t < seconds; t += .016) step(s, input, .016);
};
function parked(x = 0, z = 100, yaw = Math.PI) {
  const s = createGame(); s.mode = 'playing'; s.monsters = [];
  s.car.x = x; s.car.z = z; s.car.yaw = yaw; s.car.speed = 0; s.car.steer = 0;
  return s;
}
function driving(x = 0, z = 200, yaw = Math.PI, speed = 0) {
  const s = parked(x, z, yaw); s.driving = true; s.car.speed = speed;
  s.player.x = x; s.player.z = z;
  return s;
}

describe('Carro — entrar e sair', () => {
  it('prompt e entrada só perto da carroceria, não a 5 m do centro', () => {
    const s = parked(0, 100, Math.PI);
    // 4 m ao lado do centro: longe demais (antes entrava).
    s.player.x = 4; s.player.z = 100;
    expect(carBodyDistance(s.car, s.player)).toBeGreaterThan(CAR_ENTRY_RANGE);
    expect(nearbyInteraction(s)).toBeNull();
    interact(s); expect(s.driving).toBe(false);
    // Ao lado da porta: prompt aparece e entra.
    s.player.x = 1.8; s.player.z = 100;
    expect(nearbyInteraction(s)).toBe('Entrar no carro');
    interact(s); expect(s.driving).toBe(true);
    expect(s.player.x).toBe(s.car.x); expect(s.player.z).toBe(s.car.z);
  });
  it('entra também pela frente/traseira perto do para-choque', () => {
    const s = parked(0, 100, 0); // frente p/ +z
    s.player.x = 0; s.player.z = 104; // 1,25 m do para-choque dianteiro
    expect(nearbyInteraction(s)).toBe('Entrar no carro');
    s.player.z = 106.5; // longe demais
    expect(nearbyInteraction(s)).toBeNull();
  });
  it('carro estacionado no diner não bloqueia entrar, nem o carro bloqueia salvar', () => {
    const s = parked(-12, 12, Math.PI);
    // Colado no carro e mais perto dele que do ponto de save: entra.
    s.player.x = -10.2; s.player.z = 12;
    expect(nearbyInteraction(s)).toBe('Entrar no carro');
    interact(s); expect(s.driving).toBe(true);
    interact(s); expect(s.driving).toBe(false);
    // No ponto do diner, longe do carro: salva.
    s.car.x = 0; s.car.z = 100;
    s.player.x = -15; s.player.z = 12; s.health = 40;
    expect(nearbyInteraction(s)).toContain('Salvar no diner');
    expect(interact(s)).toBe('save'); expect(s.health).toBe(100);
  });
  it('sai pela porta no referencial do carro, em qualquer rumo, sem ficar em parede', () => {
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2, .7, 2.4]) {
      const s = driving(0, 100, yaw, 0);
      interact(s);
      expect(s.driving).toBe(false);
      expect(pointInObstacle(s.player.x, s.player.z, .55)).toBeNull();
      // Desceu ao lado do carro (não a 3 m em X do mundo, como antes).
      expect(carBodyDistance(s.car, s.player)).toBeGreaterThan(1.2);
      expect(carBodyDistance(s.car, s.player)).toBeLessThan(2.6);
      expect(s.player.yaw).toBeCloseTo(yaw);
      expect(s.car.speed).toBe(0);
    }
  });
  it('encostado na parede do motel, desce pelo lado livre', () => {
    // Motel: caixa x 25..35, z 39..65. Carro paralelo à parede oeste,
    // porta do motorista virada p/ a parede.
    const s = driving(23.2, 52, 0, 0);
    const exit = carExitPosition(s);
    expect(exit.x).toBeLessThan(23.2); // lado oposto ao motel
    expect(pointInObstacle(exit.x, exit.z, .55)).toBeNull();
    interact(s);
    expect(s.player.x).toBeLessThan(23.2);
  });
  it('não pula do carro em movimento; parado devagar, desce', () => {
    const s = driving(0, 100, Math.PI, 20);
    interact(s);
    expect(s.driving).toBe(true);
    expect(s.notice).toContain('Pare o carro');
    s.car.speed = 3;
    interact(s);
    expect(s.driving).toBe(false);
  });
});

describe('Carro — dirigir', () => {
  it('acelera até uma máxima realista e o velocímetro bate (km/h)', () => {
    const s = driving(0, 220, Math.PI, 0);
    drive(s, 12, { ...still, forward: 1 });
    expect(s.car.speed).toBeGreaterThan(26);
    expect(s.car.speed).toBeLessThanOrEqual(FEEL.CAR_MAX);
    expect(speedKmh(s.car.speed)).toBeGreaterThan(93);
    expect(speedKmh(30)).toBe(108);
    expect(speedKmh(-8)).toBe(29);
    expect(s.car.z).toBeLessThan(220); // andou p/ onde a frente aponta
  });
  it('pedal contrário freia forte antes de virar ré, e a ré tem teto', () => {
    const s = driving(0, 200, Math.PI, 25);
    drive(s, .5, { ...still, forward: -1 });
    expect(s.car.speed).toBeLessThan(16); // freou de verdade
    expect(s.car.speed).toBeGreaterThan(0); // ainda não é ré
    drive(s, 6, { ...still, forward: -1 });
    expect(s.car.speed).toBeLessThan(-5);
    expect(s.car.speed).toBeGreaterThanOrEqual(-FEEL.CAR_REVERSE_MAX);
  });
  it('sem pedal desacelera sozinho e o freio de mão para bem mais rápido', () => {
    const coast = driving(0, 200, Math.PI, 25);
    drive(coast, 2, still);
    expect(coast.car.speed).toBeLessThan(18);
    expect(coast.car.speed).toBeGreaterThan(5);
    const hand = driving(0, 200, Math.PI, 25);
    drive(hand, 1, { ...still, jump: true });
    expect(hand.car.speed).toBeLessThan(2);
    drive(hand, 1, { ...still, jump: true });
    expect(hand.car.speed).toBe(0); // freio de mão não vira ré
  });
  it('D vira p/ direita andando, A p/ esquerda, e na ré inverte', () => {
    const right = driving(0, 200, Math.PI, 12); right.car.steer = 1;
    step(right, { ...still, forward: 1, strafe: 1 }, .05);
    expect(right.car.yaw).toBeLessThan(Math.PI);
    const left = driving(0, 200, Math.PI, 12); left.car.steer = -1;
    step(left, { ...still, forward: 1, strafe: -1 }, .05);
    expect(left.car.yaw).toBeGreaterThan(Math.PI);
    const reverse = driving(0, 200, Math.PI, -6); reverse.car.steer = 1;
    step(reverse, { ...still, forward: -1, strafe: 1 }, .05);
    expect(reverse.car.yaw).toBeGreaterThan(Math.PI);
  });
  it('direção é suavizada e mais pesada em alta velocidade; parado não gira no lugar', () => {
    const s = driving(0, 200, Math.PI, 12);
    step(s, { ...still, forward: 1, strafe: 1 }, .016);
    expect(s.car.steer).toBeGreaterThan(0);
    expect(s.car.steer).toBeLessThan(.5); // não pula p/ o batente num frame
    drive(s, 1, { ...still, forward: 1, strafe: 1 });
    expect(s.car.steer).toBeGreaterThan(.95);

    const slow = driving(0, 200, Math.PI, 8); slow.car.steer = 1;
    step(slow, { ...still, strafe: 1 }, .05);
    const fast = driving(0, 200, Math.PI, 28); fast.car.steer = 1;
    step(fast, { ...still, strafe: 1 }, .05);
    expect(Math.abs(fast.car.yaw - Math.PI)).toBeLessThan(Math.abs(slow.car.yaw - Math.PI));

    const stopped = driving(0, 200, Math.PI, 0); stopped.car.steer = 1;
    step(stopped, { ...still, strafe: 1 }, .05);
    expect(stopped.car.yaw).toBe(Math.PI);
  });
  it('joystick de toque: zona morta e acelerador independente da direção', () => {
    expect(joystickVector(3, -3)).toEqual({ forward: 0, strafe: 0, run: false });
    expect(mergeDriveInput(0, 0, 1, 1)).toEqual({ forward: 1, strafe: 1 });
    expect(mergeDriveInput(1, 1, 1, 1)).toEqual({ forward: 1, strafe: 1 });
  });
});

describe('Carro — colisão', () => {
  it('bate no motel, perde velocidade e sai de ré sem ficar preso', () => {
    const s = driving(8, 52, Math.PI / 2, 24); // rumo +x, motel em x>=25
    drive(s, 3, { ...still, forward: 1 });
    expect(s.car.x).toBeLessThan(23.5);
    expect(pointInObstacle(s.car.x, s.car.z, 0)).toBeNull();
    expect(Math.abs(s.car.speed)).toBeLessThan(6); // batida custou velocidade
    const stuckX = s.car.x;
    drive(s, 2, { ...still, forward: -1 }); // ré p/ desencostar
    expect(s.car.x).toBeLessThan(stuckX - 3);
  });
  it('não atravessa poste de luz nem árvore em alta velocidade', () => {
    const lamp = driving(7.6, 10, Math.PI, 28); // poste em (7.6, 0)
    drive(lamp, 2, { ...still, forward: 1 });
    expect(lamp.car.z).toBeGreaterThan(1.5);
    expect(Math.abs(lamp.car.speed)).toBeLessThan(8);
  });
  it('raspão lateral na parede não mata a velocidade nem prende o carro', () => {
    // Paralelo à parede oeste do motel, lateral encostando.
    const s = driving(24.2, 44, 0, 15);
    drive(s, 1, { ...still, forward: 1 });
    expect(s.car.z).toBeGreaterThan(53); // continuou andando ao longo da parede
    expect(s.car.speed).toBeGreaterThan(9);
    expect(pointInObstacle(s.car.x, s.car.z, 0)).toBeNull();
  });
  it('em dt grande (fps baixo) não tunela cerca nem entra pela porta do diner', () => {
    const fence = driving(34, 128, Math.PI / 2, 30); // cerca em x=42
    for (let i = 0; i < 60; i++) step(fence, { ...still, forward: 1 }, .05);
    expect(fence.car.x).toBeLessThan(41);
    const door = driving(-20, 14, Math.PI, 28); // porta do diner em (-20, ~0,5)
    for (let i = 0; i < 120; i++) step(door, { ...still, forward: 1 }, .05);
    expect(door.car.z).toBeGreaterThan(1.5);
  });
  it('criatura no caminho é empurrada sem dano e sem ferir o motorista', () => {
    const s = driving(0, 60, Math.PI, 16);
    const wolf = spawnMonster(9, 'lobisomem', 0, 50, -1);
    s.monsters = [wolf];
    drive(s, 1.2, { ...still, forward: 1 });
    expect(wolf.health).toBe(wolf.maxHealth); // atropelar não substitui a fraqueza
    expect(s.health).toBe(100); // monstro não ataca quem dirige
    const displaced = Math.abs(wolf.x) > .8 || Math.hypot(wolf.recoilX, wolf.recoilZ) > .5 || wolf.z < 46;
    expect(displaced).toBe(true);
  });
  it('monstro encostado no carro parado não ataca o motorista', () => {
    const s = driving(0, 100, Math.PI, 0);
    s.clues = ['c1a', 'c1b', 'c1c'];
    const wolf = spawnMonster(1, 'lobisomem', 2, 100, 1);
    s.monsters = [wolf];
    drive(s, 3, still);
    expect(s.health).toBe(100);
  });
});

describe('Carro — arma, lanterna e save', () => {
  it('dirigindo: arma/lanterna/recarga desativadas; ao descer, tudo volta', () => {
    const s = driving(0, 100, Math.PI, 0);
    s.weapon = 'sal'; s.ammo.sal = 2; s.flashlight = true;
    expect(equipWeapon(s, 'ferro')).toBe(false);
    expect(cycleWeapon(s)).toBe('sal');
    expect(toggleFlashlight(s)).toBe(false);
    expect(s.flashlight).toBe(true); // estado preservado p/ quando descer
    reloadWeapon(s); expect(s.reload).toBe(0);
    expect(fire(s, Math.PI)).toBe(false);
    interact(s); // desce
    expect(s.driving).toBe(false);
    expect(equipWeapon(s, 'ferro')).toBe(true);
    expect(toggleFlashlight(s)).toBe(true);
    expect(s.flashlight).toBe(false);
  });
  it('save preserva posição e rumo do carro; load volta parado e fora de parede', () => {
    const s = parked(14, -40, 2.2);
    s.player.x = -15; s.player.z = 12;
    const restored = loadSnapshot(saveSnapshot(s));
    expect(restored?.car.x).toBeCloseTo(14);
    expect(restored?.car.z).toBeCloseTo(-40);
    expect(restored?.car.yaw).toBeCloseTo(2.2);
    expect(restored?.car.speed).toBe(0);
    expect(restored?.driving).toBe(false);
  });
  it('save com carro dentro do motel ou fora do mundo é corrigido no load', () => {
    const raw = JSON.stringify({
      version: 1, player: { x: -15, z: 12 }, car: { x: 30, z: 52, yaw: 1 },
      hour: 21, clues: [], completed: [], discovered: [], activeCase: 0, weapon: 'sal', monsters: [],
    });
    const restored = loadSnapshot(raw);
    expect(restored).not.toBeNull();
    if (restored) expect(pointInObstacle(restored.car.x, restored.car.z, 0)).toBeNull();
    const far = loadSnapshot(JSON.stringify({
      version: 1, player: { x: 0, z: 0 }, car: { x: 99999, z: -99999, yaw: 0 },
      hour: 21, clues: [], completed: [], discovered: [], activeCase: 0, weapon: 'sal', monsters: [],
    }));
    expect(Math.abs(far?.car.x ?? 999)).toBeLessThanOrEqual(390);
    expect(Math.abs(far?.car.z ?? 999)).toBeLessThanOrEqual(390);
  });
});
