import { describe, expect, it } from 'vitest';
import {
  createNpcs, nearestNpc, npcLine, resolveNpcPlayerCollisions, stepNpcs,
  talkToNpc, NPC_DEFS, type NpcContext,
} from './npcs';
import { pointInObstacle } from './world';
import { createGame, interact, interactionTarget, nearbyInteraction, step } from './engine';

const farCtx = (over: Partial<NpcContext> = {}): NpcContext => ({
  player: { x: 0, z: 20 }, partner: { x: 1, z: 20, riding: false },
  monsters: [], driving: false, car: { x: -5, z: 15 }, time: 0, ...over,
});
const still = { forward: 0, strafe: 0, run: false, jump: false, yaw: 0 };

describe('Moradores NPC', () => {
  it('elenco de 13 espalhado pelos lugares, com falas e ator GLB', () => {
    expect(NPC_DEFS).toHaveLength(13);
    const places = new Set(NPC_DEFS.map(d => d.place));
    for (const place of [
      'Diner Última Parada', 'Mercado Hollow', 'Motel Lua Crescente',
      'Delegacia de Ashwood', 'Posto Estrela Cadente', 'Casa na Rota 13',
      'Capela de Santa Cinza', 'Hollow Creek', 'Trailer do Viajante',
      'Celeiro de Red Hollow', 'Cruzamento do Marco 13',
    ]) expect(places.has(place)).toBe(true);
    for (const def of NPC_DEFS) {
      expect(def.lines.length).toBeGreaterThanOrEqual(4);
      expect(def.actor).toBe(`npc-${def.id}`);
      expect(def.height).toBeGreaterThan(1.55);
      expect(def.height).toBeLessThan(2);
    }
    expect(new Set(NPC_DEFS.map(d => d.name)).size).toBe(13);
  });

  it('caminhos da rotina livres de colisores (sentada fica na cadeira)', () => {
    for (const def of NPC_DEFS) {
      if (def.mode === 'sentado') continue;
      const [a, b] = def.waypoints;
      const n = b ? 40 : 0;
      for (let i = 0; i <= n; i++) {
        const t = n ? i / n : 0;
        const x = a!.x + ((b?.x ?? a!.x) - a!.x) * t;
        const z = a!.z + ((b?.z ?? a!.z) - a!.z) * t;
        expect(pointInObstacle(x, z, def.radius), `${def.id} em ${x},${z}`).toBeNull();
      }
    }
  });

  it('anda entre os pontos com pausa, sem sair do segmento', () => {
    const npcs = createNpcs();
    const rui = npcs.find(n => n.def.id === 'rui')!;
    let sawMove = false; let sawPause = false;
    let minZ = Infinity; let maxZ = -Infinity;
    for (let i = 0; i < 60 * 45; i++) {
      stepNpcs(npcs, farCtx({ time: i / 60 }), 1 / 60);
      if (rui.moving) sawMove = true;
      if (!rui.moving && rui.pause > 0) sawPause = true;
      minZ = Math.min(minZ, rui.z); maxZ = Math.max(maxZ, rui.z);
      expect(Math.abs(rui.x - 20)).toBeLessThan(.3);
    }
    expect(sawMove).toBe(true);
    expect(sawPause).toBe(true);
    expect(minZ).toBeLessThan(197.5);
    expect(maxZ).toBeGreaterThan(201);
  });

  it('para e encara o jogador perto; sentada vira só a cabeça', () => {
    const npcs = createNpcs();
    const lia = npcs.find(n => n.def.id === 'lia')!;
    lia.pause = 0;
    const player = { x: lia.x, z: lia.z + 2.4 }; // do outro lado do balcão
    for (let i = 0; i < 180; i++) stepNpcs(npcs, farCtx({ player }), 1 / 60);
    expect(lia.moving).toBe(false);
    expect(Math.abs(Math.atan2(Math.sin(lia.yaw), Math.cos(lia.yaw)))).toBeLessThan(.2);

    const nina = npcs.find(n => n.def.id === 'nina')!;
    const before = { x: nina.x, z: nina.z };
    const side = { x: nina.x + 2, z: nina.z };
    for (let i = 0; i < 180; i++) stepNpcs(npcs, farCtx({ player: side }), 1 / 60);
    expect(nina.x).toBe(before.x);
    expect(nina.z).toBe(before.z);
    expect(Math.abs(nina.headYaw)).toBeGreaterThan(.5); // olhou p/ o lado
  });

  it('não empilha em monstro, jogador, parceira nem carro', () => {
    const npcs = createNpcs();
    const davi = npcs.find(n => n.def.id === 'davi')!;
    davi.pause = 0;
    // Monstro em cima: recua assustado e abre distância.
    const monster = { x: davi.x, z: davi.z, health: 50 };
    for (let i = 0; i < 120; i++) {
      stepNpcs(npcs, farCtx({ monsters: [monster] }), 1 / 60);
    }
    expect(Math.hypot(davi.x - monster.x, davi.z - monster.z)).toBeGreaterThan(1.2);

    // Jogador encostado: dá passagem.
    const andre = npcs.find(n => n.def.id === 'andre')!;
    const player = { x: andre.x, z: andre.z };
    for (let i = 0; i < 60; i++) stepNpcs(npcs, farCtx({ player }), 1 / 60);
    expect(Math.hypot(andre.x - player.x, andre.z - player.z)).toBeGreaterThan(.8);

    // Parceira em cima: sidestep.
    const enzo = npcs.find(n => n.def.id === 'enzo')!;
    const partner = { x: enzo.x, z: enzo.z, riding: false };
    for (let i = 0; i < 60; i++) stepNpcs(npcs, farCtx({ partner }), 1 / 60);
    expect(Math.hypot(enzo.x - partner.x, enzo.z - partner.z)).toBeGreaterThan(.6);

    // Carro chegando dirigindo: sai da frente.
    const tomas = npcs.find(n => n.def.id === 'tomas')!;
    const car = { x: tomas.x, z: tomas.z };
    for (let i = 0; i < 90; i++) {
      stepNpcs(npcs, farCtx({ driving: true, car, player: car }), 1 / 60);
    }
    expect(Math.hypot(tomas.x - car.x, tomas.z - car.z)).toBeGreaterThan(1.8);
  });

  it('colisão empurra o jogador para fora do corpo do morador', () => {
    const npcs = createNpcs();
    const vera = npcs.find(n => n.def.id === 'vera')!;
    const player = { x: vera.x + .2, z: vera.z };
    expect(resolveNpcPlayerCollisions(npcs, player, .55)).toBe(true);
    expect(Math.hypot(player.x - vera.x, player.z - vera.z))
      .toBeGreaterThanOrEqual(vera.def.radius + .55 - .001);
    expect(resolveNpcPlayerCollisions(npcs, { x: 0, z: 0 }, .55)).toBe(false);
  });

  it('conversa roda as falas e o mais perto ganha', () => {
    const npcs = createNpcs();
    const lia = npcs.find(n => n.def.id === 'lia')!;
    const player = { x: lia.x, z: lia.z + 2.2 };
    expect(nearestNpc(npcs, player)?.def.id).toBe('lia');
    const first = talkToNpc(lia, player, 10);
    expect(first).toContain('Lia Prado:');
    expect(lia.talkUntil).toBeGreaterThan(10);
    const second = talkToNpc(lia, player, 20);
    expect(second).not.toBe(first);
    lia.talks = lia.def.lines.length;
    expect(npcLine(lia)).toBe(first); // rodízio fecha o ciclo
    expect(nearestNpc(npcs, { x: 0, z: 20 })).toBeNull();
  });

  it('integração: E/botão Ação fala com o morador na legenda própria', () => {
    const s = createGame();
    s.mode = 'playing';
    const lia = s.npcs.find(n => n.def.id === 'lia')!;
    s.player.x = lia.x; s.player.z = lia.z + 2.2;
    s.partner.x = s.player.x + .5; s.partner.z = s.player.z; // parceira não rouba
    expect(interactionTarget(s)).toBe('npc');
    expect(nearbyInteraction(s)).toBe('Falar com Lia Prado');
    interact(s);
    expect(s.npcSpeech).toContain('Lia Prado:');
    expect(s.npcSpeechUntil).toBeGreaterThan(s.time);
    // Step da engine avança moradores sem quebrar nem empilhar no jogador.
    for (let i = 0; i < 120; i++) step(s, still, 1 / 60);
    for (const npc of s.npcs) {
      expect(Number.isFinite(npc.x)).toBe(true);
      expect(Number.isFinite(npc.z)).toBe(true);
    }
    expect(Math.hypot(lia.x - s.player.x, lia.z - s.player.z)).toBeGreaterThan(.8);
  });
});
