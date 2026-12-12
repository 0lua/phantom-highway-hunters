import { describe, expect, it } from 'vitest';
import { createGame, step, FEEL, type Input, type Sim } from './engine';
import { PARTNER_MAX_SPEED, PARTNER_RUN_SPEED } from './partner';

// Velocidade natural a pé (pedido do Paulo): andar ~1,7 m/s, correr
// ~4,3 m/s, com aceleração/desaceleração suave e parceira casando.
const DT = 1 / 60;
const still: Input = { forward: 0, strafe: 0, run: false, jump: false, yaw: 0 };

function openField(): Sim {
  const s = createGame();
  s.mode = 'playing';
  s.monsters = [];
  s.player.x = 0; s.player.z = 0;
  s.partner.x = 30; s.partner.z = 30;
  s.car.x = 60; s.car.z = 60;
  return s;
}
function runFor(s: Sim, input: Input, seconds: number) {
  for (let i = 0; i < Math.round(seconds / DT); i++) step(s, input, DT);
}

describe('Velocidade natural do jogador', () => {
  it('constantes: andar 1,7 m/s e correr 4,3 m/s; parceira um pouco acima', () => {
    expect(FEEL.WALK).toBe(1.7);
    expect(FEEL.RUN).toBe(4.3);
    expect(PARTNER_MAX_SPEED).toBeGreaterThan(FEEL.RUN);
    expect(PARTNER_MAX_SPEED).toBeLessThan(FEEL.RUN * 1.25);
    expect(PARTNER_RUN_SPEED).toBeGreaterThan(FEEL.WALK);
    expect(PARTNER_RUN_SPEED).toBeLessThan(FEEL.RUN);
  });

  it('acelera suave até andar, sem salto instantâneo de velocidade', () => {
    const s = openField();
    step(s, { ...still, forward: 1 }, DT);
    expect(s.player.speed).toBeGreaterThan(0);
    expect(s.player.speed).toBeLessThan(FEEL.WALK * .5); // primeiro frame não é velocidade cheia
    runFor(s, { ...still, forward: 1 }, 2);
    expect(s.player.speed).toBeCloseTo(FEEL.WALK, 1);
    expect(s.player.moving).toBe(true);
    expect(s.player.running).toBe(false);
    // 2 s andando (com a rampa inicial) cobre menos que 2 × 1,7 m.
    expect(s.player.z).toBeGreaterThan(2.8);
    expect(s.player.z).toBeLessThan(3.4);
  });

  it('correndo chega a 4,3 m/s e running só liga perto da corrida', () => {
    const s = openField();
    runFor(s, { ...still, forward: 1, run: true }, .08);
    expect(s.player.running).toBe(false); // ainda acelerando
    runFor(s, { ...still, forward: 1, run: true }, 2);
    expect(s.player.speed).toBeCloseTo(FEEL.RUN, 1);
    expect(s.player.running).toBe(true);
  });

  it('soltar o input desacelera suave e para sem deslizar longe', () => {
    const s = openField();
    runFor(s, { ...still, forward: 1, run: true }, 2);
    const zAtRelease = s.player.z;
    runFor(s, still, .1);
    expect(s.player.speed).toBeGreaterThan(0); // não para instantaneamente
    expect(s.player.speed).toBeLessThan(FEEL.RUN);
    runFor(s, still, 2);
    expect(s.player.speed).toBe(0);
    expect(s.player.moving).toBe(false);
    expect(s.player.z - zAtRelease).toBeLessThan(.7); // deslize curto de frenagem
  });

  it('input analógico parcial anda devagar (joystick empurrado pouco)', () => {
    const s = openField();
    runFor(s, { ...still, forward: .4 }, 2);
    expect(s.player.speed).toBeCloseTo(FEEL.WALK * .4, 1);
  });

  it('diagonal não anda mais rápido que reto', () => {
    const s = openField();
    runFor(s, { ...still, forward: 1, strafe: 1 }, 2);
    expect(s.player.speed).toBeCloseTo(FEEL.WALK, 1);
  });
});
