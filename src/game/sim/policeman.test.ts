import { describe, expect, it } from 'vitest';
import {
  createPoliceman, nearPoliceman, policemanLine, resolvePolicemanCollision,
  stepPoliceman, POLICEMAN_LINES, POLICEMAN_X, POLICEMAN_Z_MAX, POLICEMAN_Z_MIN,
} from './policeman';
import { createGame, interact, interactionTarget, nearbyInteraction, step, PLAYER_RADIUS } from './engine';

const far = { x: 0, z: 0 };
const still = { forward: 0, strafe: 0, run: false, jump: false, yaw: 0 };

describe('Policial de Ashwood', () => {
  it('patrulha ida e volta no quintal da delegacia, sem sair da linha', () => {
    const npc = createPoliceman();
    expect(npc.x).toBeCloseTo(POLICEMAN_X);
    let sawMin = false; let sawMax = false;
    for (let i = 0; i < 60 * 40; i++) {
      stepPoliceman(npc, far, 1 / 60);
      expect(npc.x).toBe(POLICEMAN_X);
      expect(npc.z).toBeGreaterThanOrEqual(POLICEMAN_Z_MIN);
      expect(npc.z).toBeLessThanOrEqual(POLICEMAN_Z_MAX);
      if (npc.z === POLICEMAN_Z_MIN) sawMin = true;
      if (npc.z === POLICEMAN_Z_MAX) sawMax = true;
    }
    expect(sawMin).toBe(true);
    expect(sawMax).toBe(true);
  });

  it('para e encara o jogador quando ele chega perto', () => {
    const npc = createPoliceman();
    const player = { x: npc.x - 3, z: npc.z }; // a oeste, do lado da cerca/estrada
    for (let i = 0; i < 120; i++) stepPoliceman(npc, player, 1 / 60);
    expect(npc.moving).toBe(false);
    expect(npc.yaw).toBeCloseTo(-Math.PI / 2, 1); // olhando para -X (o jogador)
    expect(npc.z).toBe(createPoliceman().z); // não andou enquanto encarava
  });

  it('colisão empurra o jogador para fora sem travar quem está longe', () => {
    const npc = createPoliceman();
    const player = { x: npc.x + .2, z: npc.z };
    expect(resolvePolicemanCollision(npc, player, PLAYER_RADIUS)).toBe(true);
    expect(Math.hypot(player.x - npc.x, player.z - npc.z)).toBeCloseTo(.48 + PLAYER_RADIUS);
    const distant = { x: npc.x - 5, z: npc.z };
    expect(resolvePolicemanCollision(npc, distant, PLAYER_RADIUS)).toBe(false);
    expect(distant.x).toBe(npc.x - 5);
  });

  it('conversa pelo E perto dele, com falas rotativas e sem salvar', () => {
    const s = createGame(); s.mode = 'playing';
    s.player.x = s.policeman.x - 2.4; s.player.z = s.policeman.z; // encostado na cerca
    expect(nearPoliceman(s.policeman, s.player)).toBe(true);
    expect(interactionTarget(s)).toBe('policeman');
    expect(nearbyInteraction(s)).toContain('policial');
    expect(interact(s)).toBeUndefined(); // não é save nem entrada no carro
    expect(s.driving).toBe(false);
    expect(s.notice).toBe(POLICEMAN_LINES[0]);
    interact(s);
    expect(s.notice).toBe(POLICEMAN_LINES[1]);
    expect(policemanLine(POLICEMAN_LINES.length)).toBe(POLICEMAN_LINES[0]); // gira
  });

  it('carro e diner continuam tendo prioridade sobre a conversa', () => {
    const s = createGame(); s.mode = 'playing';
    // Carro estacionado junto ao policial: E entra no carro, não conversa.
    s.car.x = s.policeman.x - 1.5; s.car.z = s.policeman.z;
    s.player.x = s.policeman.x - 2.4; s.player.z = s.policeman.z;
    expect(interactionTarget(s)).toBe('car');
    // No spawn, longe do policial, o E é da parceira ao lado (dupla) —
    // nunca do policial, do carro ou do save sem o jogador ir até lá.
    const fresh = createGame(); fresh.mode = 'playing';
    expect(interactionTarget(fresh)).toBe('partner');
  });

  it('step do jogo move o policial e não deixa o jogador atravessá-lo', () => {
    const s = createGame(); s.mode = 'playing';
    s.player.x = 0; s.player.z = 0;
    const z0 = s.policeman.z;
    for (let i = 0; i < 60; i++) step(s, still, 1 / 60);
    expect(s.policeman.z).not.toBe(z0); // patrulhou durante o step normal
    // Jogador plantado em cima dele: ele dá passagem e o empurrão separa
    // os corpos (sem espremer o jogador contra a cerca do quintal).
    s.player.x = s.policeman.x; s.player.z = s.policeman.z;
    for (let i = 0; i < 90; i++) step(s, still, 1 / 60);
    expect(Math.hypot(s.player.x - s.policeman.x, s.player.z - s.policeman.z))
      .toBeGreaterThanOrEqual(.48 + PLAYER_RADIUS - .01);
  });
});
