import { describe, expect, it } from 'vitest';
import { CASES } from './content';
import { createGame, spawnMonster, step } from './engine';

const still = { forward: 0, strafe: 0, run: false, jump: false, yaw: Math.PI };

describe('monstros se movem (relato do Paulo: "não se movem")', () => {
  it('patrulha longe do jogador, sem investigação', () => {
    const s = createGame(); s.mode = 'playing';
    const wolf = spawnMonster(1, 'lobisomem', 64, 130, 1);
    s.monsters = [wolf]; s.player.x = 5; s.player.z = 20;
    const start = { x: wolf.x, z: wolf.z };
    for (let i = 0; i < 600; i++) step(s, still, .05); // 30 s
    expect(Math.hypot(wolf.x - start.x, wolf.z - start.z)).toBeGreaterThan(3);
  });
  it('todos os tipos patrulham', () => {
    for (const kind of ['fantasma', 'espirito', 'lobisomem', 'vampiro', 'demonio'] as const) {
      const s = createGame(); s.mode = 'playing';
      const m = spawnMonster(9, kind, 60, 60, -1);
      s.monsters = [m]; s.player.x = -100; s.player.z = -100;
      const start = { x: m.x, z: m.z };
      let travelled = 0; let prev = { ...start };
      for (let i = 0; i < 600; i++) {
        step(s, still, .05);
        travelled += Math.hypot(m.x - prev.x, m.z - prev.z);
        prev = { x: m.x, z: m.z };
      }
      expect(travelled, kind).toBeGreaterThan(10);
    }
  });
  it('sem investigação aproxima até assombrar, sem atacar', () => {
    const s = createGame(); s.mode = 'playing';
    const demon = s.monsters[2]; if (!demon) throw Error('Demônio ausente');
    s.monsters = [demon];
    s.player.x = demon.x + 20; s.player.z = demon.z;
    for (let i = 0; i < 400; i++) step(s, still, .05);
    const d = Math.hypot(s.player.x - demon.x, s.player.z - demon.z);
    expect(d).toBeLessThan(12);
    expect(s.health).toBe(100);
  });
  it('investigado persegue e ataca', () => {
    const s = createGame(); s.mode = 'playing';
    s.clues = CASES[0]?.clues.map(c => c.id) ?? [];
    const spirit = s.monsters[0]; if (!spirit) throw Error('Espírito ausente');
    s.monsters = [spirit];
    s.player.x = spirit.x + 25; s.player.z = spirit.z;
    for (let i = 0; i < 900; i++) step(s, still, .05);
    expect(Math.hypot(s.player.x - spirit.x, s.player.z - spirit.z)).toBeLessThan(6);
    expect(s.health).toBeLessThan(100);
  });
});
