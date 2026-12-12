import { describe, expect, it } from 'vitest';
import { CASES } from './content';
import { createGame, monsterSeparation, PLAYER_RADIUS, spawnMonster, step } from './engine';
import { PARTNER_RADIUS } from './partner';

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

describe('monstros parados/empilhados (print do Paulo no diner, 2026-12-11)', () => {
  it('nascem longe do diner, do jogador e da parceira, sem empilhar entre si', () => {
    const s = createGame(() => .5);
    for (const m of s.monsters) {
      // Presença perto das rotas, mas nunca em cima do spawn/diner: a casa
      // mais perto (fantasma do motel) fica a ~57 m do jogador.
      expect(Math.hypot(m.x + 20, m.z - 5), m.kind).toBeGreaterThan(70); // diner
      expect(Math.hypot(m.x - s.player.x, m.z - s.player.z), m.kind).toBeGreaterThan(50);
      expect(Math.hypot(m.x - s.partner.x, m.z - s.partner.z), m.kind).toBeGreaterThan(50);
      expect(m.homeX).toBe(m.x); expect(m.homeZ).toBe(m.z);
    }
    for (let i = 0; i < s.monsters.length; i++)
      for (let j = i + 1; j < s.monsters.length; j++) {
        const a = s.monsters[i]!; const b = s.monsters[j]!;
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(1.8);
      }
  });

  it('patrulha no loop real por 2 min: todos andam, nenhum congela nem chega ao diner', { timeout: 30000 }, () => {
    const s = createGame(() => .5); s.mode = 'playing';
    const stats = s.monsters.map(m => ({ travel: 0, prev: { x: m.x, z: m.z }, still: 0, maxStill: 0, minDiner: Infinity }));
    for (let i = 0; i < 2400; i++) { // 120 s do step() real, jogador parado no spawn
      step(s, still, .05);
      s.monsters.forEach((m, j) => {
        const st = stats[j]!;
        const moved = Math.hypot(m.x - st.prev.x, m.z - st.prev.z);
        st.travel += moved; st.prev = { x: m.x, z: m.z };
        if (moved / .05 < .05) { st.still += .05; st.maxStill = Math.max(st.maxStill, st.still); } else st.still = 0;
        st.minDiner = Math.min(st.minDiner, Math.hypot(m.x + 20, m.z - 5));
      });
    }
    s.monsters.forEach((m, j) => {
      const st = stats[j]!;
      expect(st.travel, m.kind).toBeGreaterThan(60);
      expect(st.maxStill, m.kind).toBeLessThan(2.5);
      expect(st.minDiner, m.kind).toBeGreaterThan(45);
    });
  });

  it('assombrar circula sem congelar e sem encostar no jogador/parceira', () => {
    const s = createGame(() => .5); s.mode = 'playing';
    const wolf = s.monsters.find(m => m.kind === 'lobisomem'); if (!wolf) throw Error('Lobisomem ausente');
    s.monsters = [wolf];
    s.player.x = wolf.x - 20; s.player.z = wolf.z;
    s.partner.x = s.player.x; s.partner.z = s.player.z + 3;
    let travelLate = 0; let prev = { x: wolf.x, z: wolf.z };
    let minPlayer = Infinity; let minPartner = Infinity; let maxPlayerLate = 0;
    for (let i = 0; i < 1800; i++) { // 90 s
      step(s, still, .05);
      if (i >= 1200) { // último terço: já assombrando
        travelLate += Math.hypot(wolf.x - prev.x, wolf.z - prev.z);
        maxPlayerLate = Math.max(maxPlayerLate, Math.hypot(wolf.x - s.player.x, wolf.z - s.player.z));
      }
      prev = { x: wolf.x, z: wolf.z };
      minPlayer = Math.min(minPlayer, Math.hypot(wolf.x - s.player.x, wolf.z - s.player.z));
      minPartner = Math.min(minPartner, Math.hypot(wolf.x - s.partner.x, wolf.z - s.partner.z));
    }
    // Antes: 0,00 m no segundo minuto (estátua a 6,9 m). Agora circula.
    expect(travelLate).toBeGreaterThan(25);
    expect(maxPlayerLate).toBeLessThan(14);
    expect(minPlayer).toBeGreaterThanOrEqual(monsterSeparation('lobisomem', PLAYER_RADIUS) - .01);
    expect(minPartner).toBeGreaterThanOrEqual(monsterSeparation('lobisomem', PARTNER_RADIUS) - .01);
    expect(s.health).toBe(100);
  });

  it('jogador atravessando o monstro assombrando não empilha (separação mínima)', () => {
    const s = createGame(() => .5); s.mode = 'playing';
    const wolf = spawnMonster(1, 'lobisomem', 0, 60, 1); s.monsters = [wolf];
    s.player.x = -20; s.player.z = 60; s.partner.x = -23; s.partner.z = 60;
    let minPlayer = Infinity; let minPartner = Infinity;
    for (let i = 0; i < 600; i++) { // anda para leste, direto nele
      step(s, { forward: 1, strafe: 0, run: false, jump: false, yaw: Math.PI / 2 }, .05);
      minPlayer = Math.min(minPlayer, Math.hypot(wolf.x - s.player.x, wolf.z - s.player.z));
      minPartner = Math.min(minPartner, Math.hypot(wolf.x - s.partner.x, wolf.z - s.partner.z));
    }
    // Antes: 0,12 m do jogador e 1,32 m da parceira (dentro dela).
    expect(minPlayer).toBeGreaterThanOrEqual(monsterSeparation('lobisomem', PLAYER_RADIUS) - .01);
    expect(minPartner).toBeGreaterThanOrEqual(monsterSeparation('lobisomem', PARTNER_RADIUS) - .01);
  });

  it('perseguição por trás não para sobre a parceira', () => {
    const s = createGame(() => .5); s.mode = 'playing';
    const vamp = spawnMonster(5, 'vampiro', 0, 0, -1); s.monsters = [vamp];
    s.player.x = 0; s.player.z = 20; s.partner.x = 0; s.partner.z = 17;
    let minPlayer = Infinity; let minPartner = Infinity;
    for (let i = 0; i < 400; i++) { // 20 s
      step(s, still, .05);
      minPlayer = Math.min(minPlayer, Math.hypot(vamp.x - s.player.x, vamp.z - s.player.z));
      minPartner = Math.min(minPartner, Math.hypot(vamp.x - s.partner.x, vamp.z - s.partner.z));
    }
    // Antes: parava a 0,80 m da parceira (mínimo 0,33 m no caminho).
    expect(minPartner).toBeGreaterThanOrEqual(monsterSeparation('vampiro', PARTNER_RADIUS) - .01);
    expect(minPlayer).toBeGreaterThanOrEqual(monsterSeparation('vampiro', PLAYER_RADIUS) - .01);
    expect(s.health).toBeLessThan(100); // continua atacando
  });

  it('monstro fora do território (estrada do diner) volta para casa em vez de ficar empilhado', () => {
    const s = createGame(() => .5); s.mode = 'playing';
    const wolf = s.monsters.find(m => m.kind === 'lobisomem'); if (!wolf) throw Error('Lobisomem ausente');
    s.monsters = [wolf];
    wolf.x = 0; wolf.z = 10; // onde o print mostrava; home continua o celeiro
    let minPartner = Infinity;
    for (let i = 0; i < 1200; i++) { // 60 s
      step(s, still, .05);
      minPartner = Math.min(minPartner, Math.hypot(wolf.x - s.partner.x, wolf.z - s.partner.z));
    }
    expect(Math.hypot(wolf.x - wolf.homeX, wolf.z - wolf.homeZ)).toBeLessThan(20);
    expect(Math.hypot(wolf.x + 20, wolf.z - 5)).toBeGreaterThan(90);
    expect(minPartner).toBeGreaterThanOrEqual(monsterSeparation('lobisomem', PARTNER_RADIUS) - .01);
    expect(s.health).toBe(100);
  });
});
