import { describe, expect, it } from 'vitest';
import {
  createPartner, nearPartner, partnerExitPosition, partnerLine, partnerSeatPosition,
  stepPartner, PARTNER_LINES, PARTNER_RADIUS, PARTNER_SPAWN, type PartnerContext,
} from './partner';
import { createGame, interact, interactionTarget, loadSnapshot, nearbyInteraction, saveSnapshot, step } from './engine';
import { pointInObstacle } from './world';
import { CASES } from './content';

const DT = 1 / 60;
const still = { forward: 0, strafe: 0, run: false, jump: false, yaw: 0 };

function ctx(player: { x: number; z: number; yaw?: number }, extra: Partial<PartnerContext> = {}): PartnerContext {
  return {
    player: { yaw: 0, ...player },
    driving: false,
    car: { x: -4.8, z: 15, yaw: Math.PI },
    monsters: [],
    ...extra,
  };
}
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

describe('Parceira caçadora', () => {
  it('nasce lado a lado com o Mercer no ponto inicial, sem bloquear nada', () => {
    const npc = createPartner();
    expect(npc.x).toBe(PARTNER_SPAWN.x);
    expect(npc.z).toBe(PARTNER_SPAWN.z);
    expect(pointInObstacle(npc.x, npc.z, PARTNER_RADIUS)).toBeNull();
    // Pose de dupla: ~1,7 m do spawn dele (5, 20), mesma direção (diner).
    expect(dist(npc, { x: 5, z: 20 })).toBeGreaterThan(1.3);
    expect(dist(npc, { x: 5, z: 20 })).toBeLessThan(2.2);
    expect(npc.yaw).toBeCloseTo(Math.PI);
    expect(dist(npc, { x: -15, z: 12 })).toBeGreaterThan(6); // longe do save
    expect(npc.riding).toBe(false);
    expect(nearPartner(npc, { x: 5, z: 20 })).toBe(true); // conversa já no início
  });

  it('vem ao encontro, para perto e encara o jogador parado', () => {
    const npc = createPartner();
    npc.x = -16.6; npc.z = 10.4; // longe: porta do diner
    const player = { x: 5, z: 20, yaw: Math.PI }; // spawn do Mercer
    for (let i = 0; i < 60 * 12; i++) stepPartner(npc, ctx(player), DT);
    expect(dist(npc, player)).toBeGreaterThan(2.1);
    expect(dist(npc, player)).toBeLessThan(3.7);
    expect(npc.moving).toBe(false);
    const facing = Math.atan2(player.x - npc.x, player.z - npc.z);
    expect(Math.abs(Math.atan2(Math.sin(npc.yaw - facing), Math.cos(npc.yaw - facing)))).toBeLessThan(.2);
    expect(nearPartner(npc, player)).toBe(true);
  });

  it('segue andando e correndo sem ficar para trás', () => {
    const npc = createPartner();
    const player = { x: 0, z: 0, yaw: 0 };
    npc.x = 1; npc.z = -3; npc.prevPlayerX = 0; npc.prevPlayerZ = 0;
    // Anda para o norte (+z) no ritmo do jogador (1,7 m/s).
    for (let i = 0; i < 60 * 6; i++) {
      player.z += 1.7 * DT;
      stepPartner(npc, ctx(player, { car: { x: 60, z: 60, yaw: 0 } }), DT);
    }
    expect(dist(npc, player)).toBeLessThan(4.5);
    expect(npc.moving).toBe(true);
    // Corre (4,3 m/s): ela corre junto e alcança.
    let sawRunning = false;
    for (let i = 0; i < 60 * 6; i++) {
      player.z += 4.3 * DT;
      stepPartner(npc, ctx(player, { car: { x: 60, z: 60, yaw: 0 } }), DT);
      if (npc.running) sawRunning = true;
    }
    expect(sawRunning).toBe(true);
    expect(dist(npc, player)).toBeLessThan(5);
    // Jogador para: ela para junto, sem orbitar nem encostar.
    for (let i = 0; i < 60 * 4; i++) stepPartner(npc, ctx(player, { car: { x: 60, z: 60, yaw: 0 } }), DT);
    expect(npc.moving).toBe(false);
    expect(dist(npc, player)).toBeGreaterThan(1.8);
    expect(dist(npc, player)).toBeLessThan(4);
  });

  it('não atravessa parede: presa longe, reaparece perto em ponto livre', () => {
    const npc = createPartner();
    // Jogador dentro do diner, ela do lado de fora com parede no meio.
    const player = { x: -25, z: -4, yaw: 0 };
    npc.x = -25; npc.z = 6; npc.prevPlayerX = player.x; npc.prevPlayerZ = player.z;
    let crossedWall = false;
    for (let i = 0; i < 60 * 8; i++) {
      stepPartner(npc, ctx(player), DT);
      if (pointInObstacle(npc.x, npc.z, PARTNER_RADIUS - .05)) crossedWall = true;
    }
    expect(crossedWall).toBe(false);
    expect(dist(npc, player)).toBeLessThan(4.5); // reapareceu perto dele
  });

  it('teleporte do jogador: reaparece perto, atrás dele', () => {
    const npc = createPartner();
    const player = { x: 120, z: -180, yaw: 0 }; // longe do diner
    stepPartner(npc, ctx(player), DT);
    expect(dist(npc, player)).toBeLessThan(4);
    expect(npc.z).toBeLessThan(player.z); // atrás (yaw 0 = olhando +z)
    expect(pointInObstacle(npc.x, npc.z, PARTNER_RADIUS)).toBeNull();
  });

  it('dirigindo vai no banco do carona e desce pela porta do passageiro', () => {
    const npc = createPartner();
    const car = { x: 10, z: 40, yaw: 0 };
    const player = { x: car.x, z: car.z, yaw: 0 };
    stepPartner(npc, ctx(player, { driving: true, car }), DT);
    expect(npc.riding).toBe(true);
    const seat = partnerSeatPosition(car);
    expect(npc.x).toBeCloseTo(seat.x);
    expect(npc.z).toBeCloseTo(seat.z);
    expect(seat.x).toBeLessThan(car.x); // passageiro: lado -x local (yaw 0)
    expect(nearPartner(npc, player)).toBe(false); // sem conversa no volante
    // Carro anda: ela acompanha o banco.
    car.z += 30;
    stepPartner(npc, ctx({ x: car.x, z: car.z, yaw: 0 }, { driving: true, car }), DT);
    expect(dist(npc, partnerSeatPosition(car))).toBeLessThan(.01);
    // Desce: aparece ao lado da porta do passageiro, em ponto livre.
    const exit = partnerExitPosition(car);
    stepPartner(npc, ctx({ x: car.x + 1.9, z: car.z, yaw: 0 }, { driving: false, car }), DT);
    expect(npc.riding).toBe(false);
    expect(dist(npc, exit)).toBeLessThan(.01);
    expect(npc.x).toBeLessThan(car.x);
    expect(pointInObstacle(npc.x, npc.z, PARTNER_RADIUS)).toBeNull();
  });

  it('encara monstro próximo quando parada e desvia se ele encostar', () => {
    const npc = createPartner();
    const player = { x: 0, z: 0, yaw: 0 };
    npc.x = 3; npc.z = 0; npc.prevPlayerX = 0; npc.prevPlayerZ = 0;
    const monster = { x: 3, z: 9, health: 50, visible: true };
    for (let i = 0; i < 90; i++) stepPartner(npc, ctx(player, { monsters: [monster], car: { x: 60, z: 60, yaw: 0 } }), DT);
    expect(npc.yaw).toBeCloseTo(0, 0); // olhando +z, para o monstro
    // Monstro encostado nela: ela sai da frente.
    monster.z = .8;
    for (let i = 0; i < 60; i++) stepPartner(npc, ctx(player, { monsters: [monster], car: { x: 60, z: 60, yaw: 0 } }), DT);
    expect(dist(npc, monster)).toBeGreaterThan(1.2);
  });

  it('conversa pelo E com falas rotativas, sem bloquear nada', () => {
    const s = createGame(); s.mode = 'playing';
    s.player.x = 0; s.player.z = 60; // longe de carro/diner/pista
    s.partner.x = 2.6; s.partner.z = 60;
    expect(interactionTarget(s)).toBe('partner');
    expect(nearbyInteraction(s)).toBe('Falar com a parceira');
    expect(interact(s)).toBeUndefined(); // não é save nem entrada no carro
    expect(s.driving).toBe(false);
    // Legenda própria da dupla: não disputa o aviso do jogo.
    expect(s.partnerSpeech).toBe(PARTNER_LINES[0]);
    expect(s.partnerSpeech).toContain('dessa vez eu dirijo na volta');
    expect(s.partnerSpeechUntil).toBeGreaterThan(s.time);
    expect(s.notice).not.toContain('Parceira');
    interact(s);
    expect(s.partnerSpeech).toBe(PARTNER_LINES[1]);
    expect(partnerLine(PARTNER_LINES.length)).toBe(PARTNER_LINES[0]); // gira
  });

  it('prioridade: carro, diner, pista e policial vencem a conversa', () => {
    // Carro junto dela: E entra no carro.
    const byCar = createGame(); byCar.mode = 'playing';
    byCar.player.x = byCar.car.x + 2; byCar.player.z = byCar.car.z;
    byCar.partner.x = byCar.player.x + 2; byCar.partner.z = byCar.player.z;
    expect(interactionTarget(byCar)).toBe('car');
    // No diner: E salva (ela nasce ali e não pode roubar o save).
    const byDiner = createGame(); byDiner.mode = 'playing';
    byDiner.player.x = -15; byDiner.player.z = 12;
    byDiner.partner.x = -13; byDiner.partner.z = 12; // colada nele no save
    expect(nearPartner(byDiner.partner, byDiner.player)).toBe(true);
    expect(interactionTarget(byDiner)).toBe('diner');
    expect(interact(byDiner)).toBe('save');
    // Pista junto: investigar primeiro.
    const clue = CASES[0]?.clues[0];
    if (!clue) throw new Error('sem pista no caso 0');
    const byClue = createGame(); byClue.mode = 'playing';
    byClue.player.x = clue.x + 2; byClue.player.z = clue.z;
    byClue.partner.x = clue.x + 4; byClue.partner.z = clue.z;
    byClue.car.x = 200; byClue.car.z = 200;
    expect(interactionTarget(byClue)).toBe('clue');
    // Policial junto: ela acompanha o jogador, não pode roubar a conversa.
    const byPolice = createGame(); byPolice.mode = 'playing';
    byPolice.player.x = byPolice.policeman.x - 2.4; byPolice.player.z = byPolice.policeman.z;
    byPolice.partner.x = byPolice.player.x - 2.5; byPolice.partner.z = byPolice.player.z;
    expect(interactionTarget(byPolice)).toBe('policeman');
  });

  it('step do jogo: ela acompanha, sai da frente e não trava o jogador', () => {
    const s = createGame(); s.mode = 'playing';
    // Jogador plantado no spawn: ela vem do diner até ele.
    for (let i = 0; i < 60 * 10; i++) step(s, still, DT);
    expect(dist(s.partner, s.player)).toBeLessThan(3.8);
    expect(s.partner.moving).toBe(false);
    // Jogador anda para cima dela: quem sai da frente é ela, sem empurrão.
    const before = { x: s.player.x, z: s.player.z };
    s.partner.x = s.player.x; s.partner.z = s.player.z + 1.2;
    for (let i = 0; i < 60; i++) step(s, { ...still, forward: 1, yaw: 0 }, DT);
    expect(s.player.z - before.z).toBeGreaterThan(1); // andou livre (1,7 m/s por 1 s)
    expect(dist(s.partner, s.player)).toBeGreaterThan(.8);
  });

  it('não entra no save e save antigo continua válido', () => {
    const s = createGame(); s.mode = 'playing';
    s.partner.x = 50; s.partner.z = 50; s.partner.talks = 3;
    const raw = saveSnapshot(s);
    expect(raw).not.toContain('partner');
    const loaded = loadSnapshot(raw);
    if (!loaded) throw new Error('save não carregou');
    expect(loaded.partner.x).toBe(PARTNER_SPAWN.x); // nasce fresca no diner
    expect(loaded.partner.talks).toBe(0);
    // Save no formato antigo (sem parceira) carrega igual.
    const old = JSON.stringify({ version: 1, player: { x: 5, z: 20 }, car: { x: -4.8, z: 15, yaw: Math.PI }, hour: 20, clues: [], completed: [], discovered: [], monsters: [], activeCase: 0, weapon: 'sal' });
    const fromOld = loadSnapshot(old);
    if (!fromOld) throw new Error('save antigo não carregou');
    expect(fromOld.partner.x).toBe(PARTNER_SPAWN.x);
  });
});
