import { describe, expect, it } from 'vitest';
import { createGame, step } from './engine';
import { sanitizeSim, unstickPosition } from './recovery';
import { pointInObstacle } from './world';

// Regressão: "o personagem às vezes para e não consegue se mexer, às vezes
// volta". Nenhum estado transitório pode prender o movimento para sempre:
// posição dentro de colisor, NaN, dt inválido e timers de arma têm que se
// recuperar sozinhos.
const still = { forward: 0, strafe: 0, run: false, jump: false, yaw: Math.PI };

describe('Recuperação de movimento preso', () => {
  it('desencalha quem nasceu/carregou/desceu dentro de um colisor', () => {
    const inMausoleum = { x: 45, z: -101 }; // centro do mausoléu (caixa sólida)
    expect(pointInObstacle(inMausoleum.x, inMausoleum.z, .53)).not.toBeNull();
    expect(unstickPosition(inMausoleum, .55)).toBe(true);
    expect(pointInObstacle(inMausoleum.x, inMausoleum.z, .53)).toBeNull();
    // Desencalhe é local: não teleporta para o outro lado do mapa.
    expect(Math.hypot(inMausoleum.x - 45, inMausoleum.z + 101)).toBeLessThan(6);
  });

  it('não mexe em quem está em lugar livre ou só encostado na parede', () => {
    const free = { x: 5, z: 20 };
    expect(unstickPosition(free, .55)).toBe(false);
    expect(free).toEqual({ x: 5, z: 20 });
  });

  it('sanitiza NaN/fora do mapa de jogador, carro, vida e timers', () => {
    const s = createGame(); s.mode = 'playing';
    s.player.x = Number.NaN; s.player.z = 9999; s.player.y = Number.NaN; s.player.vy = Infinity;
    s.car.x = Number.NaN; s.car.speed = Number.NaN; s.car.steer = Infinity;
    s.health = Number.NaN; s.reload = Number.NaN; s.cooldown = -3; s.action = Infinity; s.hour = Number.NaN;
    expect(sanitizeSim(s)).toBe(true);
    for (const v of [s.player.x, s.player.z, s.player.y, s.player.vy, s.car.x, s.car.z, s.car.speed, s.car.steer, s.health, s.reload, s.cooldown, s.action, s.hour]) {
      expect(Number.isFinite(v)).toBe(true);
    }
    expect(Math.abs(s.player.x)).toBeLessThanOrEqual(390);
    expect(Math.abs(s.player.z)).toBeLessThanOrEqual(390);
    expect(s.reload).toBe(0); expect(s.cooldown).toBe(0); expect(s.action).toBe(0);
    expect(pointInObstacle(s.player.x, s.player.z, .53)).toBeNull();
    // E volta a andar no passo seguinte.
    const z = s.player.z;
    step(s, { ...still, forward: 1 }, .05);
    expect(s.player.z).not.toBe(z);
  });

  it('dt inválido (NaN, negativo, zero, gigante) não envenena a simulação', () => {
    const s = createGame(); s.mode = 'playing';
    const { x, z } = s.player; const time = s.time;
    step(s, { ...still, forward: 1 }, Number.NaN);
    step(s, { ...still, forward: 1 }, -1);
    step(s, { ...still, forward: 1 }, 0);
    expect(s.player.x).toBe(x); expect(s.player.z).toBe(z); expect(s.time).toBe(time);
    step(s, { ...still, forward: 1 }, 999); // aba suspensa: dt é limitado
    expect(Number.isFinite(s.player.z)).toBe(true);
    expect(Math.abs(s.player.z - z)).toBeLessThanOrEqual(7 * .05 + .001);
  });

  it('input NaN não trava nem envenena; o passo seguinte anda normal', () => {
    const s = createGame(); s.mode = 'playing';
    step(s, { forward: Number.NaN, strafe: Infinity, run: false, jump: false, yaw: Number.NaN }, .05);
    expect(Number.isFinite(s.player.x)).toBe(true);
    expect(Number.isFinite(s.player.z)).toBe(true);
    const z = s.player.z;
    step(s, { ...still, forward: 1 }, .05);
    expect(s.player.z).toBeLessThan(z);
  });

  it('recarga/cooldown/ação nunca bloqueiam o movimento', () => {
    const s = createGame(); s.mode = 'playing';
    s.reload = 5; s.cooldown = 5; s.action = 5; s.shot = 5;
    const z = s.player.z;
    for (let i = 0; i < 20; i++) step(s, { ...still, forward: 1 }, .05);
    expect(s.player.z).toBeLessThan(z - 1);
  });

  it('desliza ao longo da parede em vez de grudar (diagonal contra o diner)', () => {
    const s = createGame(); s.mode = 'playing';
    s.player.x = -10.5; s.player.z = -2;
    // Diagonal para dentro da parede leste do diner: o componente tangencial
    // (z) tem que continuar andando, sem atravessar a parede.
    for (let i = 0; i < 64; i++) step(s, { ...still, forward: 1, strafe: 1, yaw: -Math.PI / 2 }, .05); // 1,7 m/s deslizando
    expect(s.player.x).toBeGreaterThan(-11.6);
    expect(s.player.z).toBeLessThan(-5);
    expect(pointInObstacle(s.player.x, s.player.z, .4)).toBeNull();
  });
});
