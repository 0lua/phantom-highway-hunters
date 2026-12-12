import { describe, expect, it } from 'vitest';
import { CASES, WEAPON_ORDER, locationAt } from './content';
import { createGame, cycleWeapon, equipWeapon, fire, spawnMonster, step } from './engine';
import { OBSTACLES, pointInObstacle, resolveCollisions, segmentBlocked, segmentHitT } from './world';
import { resolveAssetUrl } from '@/lib/asset-url';

const still = { forward: 0, strafe: 0, run: false, jump: false, yaw: Math.PI };

describe('Fase 3 — troca de arma', () => {
  it('botão Arma cicla as 5 armas e volta ao início', () => {
    const s = createGame(); s.mode = 'playing';
    const seen = [s.weapon];
    for (let i = 0; i < 5; i++) seen.push(cycleWeapon(s));
    expect(seen).toEqual([...WEAPON_ORDER, 'sal']);
  });
  it('equipar direto (barra do HUD/diário/teclado) troca e avisa', () => {
    const s = createGame(); s.mode = 'playing';
    expect(equipWeapon(s, 'agua')).toBe(true);
    expect(s.weapon).toBe('agua');
    expect(s.notice).toContain('Água benta');
    expect(equipWeapon(s, 'agua')).toBe(false);
  });
  it('trocar de arma andando/correndo/recarregando nunca bloqueia o movimento', () => {
    // Regressão do relato no celular: trocar de arma não pode travar o andar.
    for (const run of [false, true]) {
      const s = createGame(); s.mode = 'playing'; s.monsters = [];
      s.player.x = 0; s.player.z = 0;
      const input = { forward: 1, strafe: 0, run, jump: false, yaw: Math.PI };
      for (let i = 0; i < WEAPON_ORDER.length; i++) {
        s.reload = 1.2; // recarregando ao trocar
        const before = { x: s.player.x, z: s.player.z };
        cycleWeapon(s);
        for (let f = 0; f < 40; f++) step(s, input, .016);
        expect(Math.hypot(s.player.x - before.x, s.player.z - before.z)).toBeGreaterThan(.5);
        expect(s.player.moving).toBe(true);
      }
      // Equipar direto (HUD/teclado) idem, nas 5 armas.
      for (const w of WEAPON_ORDER) {
        const before = { x: s.player.x, z: s.player.z };
        equipWeapon(s, w);
        for (let f = 0; f < 40; f++) step(s, input, .016);
        expect(Math.hypot(s.player.x - before.x, s.player.z - before.z)).toBeGreaterThan(.5);
      }
    }
  });
  it('trocar durante a recarga funciona e cancela a recarga', () => {
    const s = createGame(); s.mode = 'playing'; s.reload = 1.8;
    cycleWeapon(s);
    expect(s.weapon).toBe('ferro');
    expect(s.reload).toBe(0);
  });
});

describe('Fase 3 — colisão', () => {
  it('empurra para fora de caixa, círculo e cerca rotacionada', () => {
    // O centro do diner agora é interior explorável; a parede é que bloqueia.
    const inDinerWall = { x: -28.35, z: -4 };
    expect(resolveCollisions(inDinerWall, .55)).toBe(true);
    expect(pointInObstacle(inDinerWall.x, inDinerWall.z, .4)).toBeNull();
    expect(pointInObstacle(-20, -4, .3)).toBeNull();
    const inLamp = { x: 7.6, z: 0 };
    resolveCollisions(inLamp, .55);
    expect(Math.hypot(inLamp.x - 7.6, inLamp.z)).toBeGreaterThanOrEqual(.89);
    const inFence = { x: 42, z: 128 };
    resolveCollisions(inFence, .55);
    expect(pointInObstacle(inFence.x, inFence.z, .5)).toBeNull();
  });
  it('jogador não atravessa a parede do diner andando', () => {
    const s = createGame(); s.mode = 'playing';
    s.player.x = -8; s.player.z = -4;
    for (let i = 0; i < 90; i++) step(s, { ...still, forward: 1, yaw: -Math.PI / 2 }, .05);
    expect(s.player.x).toBeGreaterThan(-11.6);
    expect(pointInObstacle(s.player.x, s.player.z, .4)).toBeNull();
  });
  it('carro não atravessa o motel e perde velocidade na batida', () => {
    const s = createGame(); s.mode = 'playing'; s.driving = true;
    s.car.x = 8; s.car.z = 52; s.car.yaw = Math.PI / 2; s.car.speed = 24;
    for (let i = 0; i < 120; i++) step(s, { ...still, forward: 1 }, .05);
    // Motel girado: fachada longa para a estrada, parede oeste em x=25.
    expect(s.car.x).toBeLessThan(23);
    expect(s.car.x).toBeGreaterThan(17);
    expect(pointInObstacle(s.car.x, s.car.z, 0)).toBeNull();
  });
  it('monstro perseguindo não atravessa o muro do cemitério', () => {
    const s = createGame(); s.mode = 'playing';
    s.clues = CASES[0]?.clues.map(c => c.id) ?? [];
    const spirit = s.monsters[0]; if (!spirit) throw Error('Espírito ausente');
    spirit.x = 30; spirit.z = -93;
    s.player.x = 14; s.player.z = -93;
    s.monsters = [spirit];
    for (let i = 0; i < 240; i++) {
      step(s, still, .05);
      expect(pointInObstacle(spirit.x, spirit.z, 0)).toBeNull();
    }
  });
  it('ninguém nasce dentro de um obstáculo', () => {
    const s = createGame(Math.random);
    expect(pointInObstacle(s.player.x, s.player.z, 0)).toBeNull();
    expect(pointInObstacle(s.car.x, s.car.z, 0)).toBeNull();
    for (const m of s.monsters) expect(pointInObstacle(m.x, m.z, 0), m.kind).toBeNull();
  });
  it('toda pista é alcançável a menos de 4,8 m sem entrar em parede', () => {
    for (const clue of CASES.flatMap(c => c.clues)) {
      let reachable = false;
      for (let ring = 0; ring <= 4 && !reachable; ring++) {
        for (let a = 0; a < 16; a++) {
          const x = clue.x + Math.sin(a / 16 * Math.PI * 2) * ring;
          const z = clue.z + Math.cos(a / 16 * Math.PI * 2) * ring;
          if (!pointInObstacle(x, z, .55)) { reachable = true; break; }
        }
      }
      expect(reachable, clue.id).toBe(true);
    }
  });
  it('há colisores para casas, árvores, lápides, postes e carros', () => {
    const labels = new Set(OBSTACLES.map(o => o.label));
    for (const label of ['casa', 'árvore', 'lápide', 'poste de luz', 'carro abandonado', 'motel', 'celeiro', 'cerca']) {
      expect(labels.has(label), label).toBe(true);
    }
    expect(OBSTACLES.length).toBeGreaterThan(300);
  });
});

describe('Fase 3 — tiro e câmera respeitam obstáculos', () => {
  it('parede da casa bloqueia o tiro; mudando de posição acerta', () => {
    const s = createGame(); s.mode = 'playing'; s.weapon = 'sal';
    const ghost = spawnMonster(9, 'fantasma', 80, 142, -1);
    s.monsters = [ghost];
    s.player.x = 52; s.player.z = 142;
    expect(segmentBlocked(s.player, ghost)).toBe(true);
    fire(s, Math.PI / 2);
    expect(ghost.health).toBe(90);
    expect(s.notice).toContain('obstáculo');
    ghost.x = 78; ghost.z = 128; s.player.x = 50; s.player.z = 126; s.cooldown = 0;
    fire(s, Math.atan2(ghost.x - s.player.x, ghost.z - s.player.z));
    expect(ghost.health).toBe(35);
  });
  it('segmento da câmera bate na parede antes de entrar nela', () => {
    // z=-49 mira a parede ao lado da porta (pelo vão da porta a câmera vê dentro).
    const t = segmentHitT({ x: 18, z: -49 }, { x: 30, z: -49 }, .45);
    expect(t).not.toBeNull();
    expect(t ?? 1).toBeLessThan(.6);
    expect(segmentHitT({ x: 0, z: 20 }, { x: 0, z: 28 }, .45)).toBeNull();
  });
});

describe('Fase 3 — motel e assets', () => {
  it('motel é um local nomeado do condado', () => {
    expect(locationAt({ x: 14, z: 46 })).toBe('Motel Lua Crescente');
  });
  it('no Pages os modelos carregam do Lovable; no dev/Lovable, da rota local', () => {
    const url = '/__l5e/assets-v1/abc/classic-car.glb';
    expect(resolveAssetUrl(url, '/phantom-highway-hunters/'))
      .toBe('https://phantom-highway-hunters.lovable.app/__l5e/assets-v1/abc/classic-car.glb');
    expect(resolveAssetUrl(url, '/')).toBe(url);
    expect(resolveAssetUrl('https://exemplo.com/x.glb', '/phantom-highway-hunters/'))
      .toBe('https://exemplo.com/x.glb');
  });
});
