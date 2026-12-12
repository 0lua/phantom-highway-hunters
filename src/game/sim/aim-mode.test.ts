import { describe, expect, it } from 'vitest';
import { createGame, fire, step, type Input, type Sim } from './engine';

// Modo travado/mira (pedido do Paulo): corpo gira junto com a câmera e o
// movimento vira strafe de shooter; destravado volta ao GTA livre (corpo
// vira para a direção do movimento).
const DT = 1 / 60;
const still: Input = { forward: 0, strafe: 0, run: false, jump: false, yaw: Math.PI };

function openField(): Sim {
  const s = createGame();
  s.mode = 'playing';
  s.monsters = [];
  s.player.x = 0; s.player.z = 0; s.player.yaw = Math.PI;
  s.partner.x = 30; s.partner.z = 30;
  s.car.x = 60; s.car.z = 60;
  return s;
}
function runFor(s: Sim, input: Input, seconds: number) {
  for (let i = 0; i < Math.round(seconds / DT); i++) step(s, input, DT);
}

describe('Modo travado/mira — strafe', () => {
  it('travado: andar para o lado não vira o corpo (strafe)', () => {
    const s = openField();
    // yaw PI = olhando para -z; strafe +1 = direita da tela (+x).
    runFor(s, { ...still, strafe: 1, aimLocked: true }, 1);
    expect(s.player.x).toBeGreaterThan(1);
    expect(Math.abs(s.player.z)).toBeLessThan(.05);
    expect(s.player.yaw).toBeCloseTo(Math.PI);
    expect(s.player.moving).toBe(true);
  });

  it('travado: andar para trás não vira as costas', () => {
    const s = openField();
    runFor(s, { ...still, forward: -1, aimLocked: true }, 1);
    expect(s.player.z).toBeGreaterThan(1); // recuou (+z, costas p/ +z)
    expect(s.player.yaw).toBeCloseTo(Math.PI); // continua encarando -z
  });

  it('travado parado: corpo acompanha o giro da câmera', () => {
    const s = openField();
    step(s, { ...still, yaw: .7, aimLocked: true }, DT);
    expect(s.player.yaw).toBeCloseTo(.7);
    expect(s.player.moving).toBe(false);
  });

  it('destravado (GTA livre): corpo vira para a direção do movimento', () => {
    const s = openField();
    runFor(s, { ...still, strafe: 1 }, .5);
    expect(s.player.x).toBeGreaterThan(.3);
    // Andando para +x, o corpo encara +x (yaw PI/2), não a câmera (PI).
    expect(s.player.yaw).toBeCloseTo(Math.PI / 2);
  });

  it('tiro vai para o centro da mira: acerta à frente, erra ao lado', () => {
    const s = openField();
    s.weapon = 'ferro';
    const target = { ...createGame().monsters[0]!, x: 0, z: -10, health: 100, maxHealth: 100, visible: true, caseId: -1 };
    s.monsters = [target];
    // Mira (yaw PI) apontada para -z, onde o alvo está: acerta.
    expect(fire(s, Math.PI)).toBe(true);
    expect(target.health).toBeLessThan(100);
    // Alvo ao lado (+x), mira continua para -z: erra.
    target.health = 100; target.x = 10; target.z = 0; s.cooldown = 0;
    expect(fire(s, Math.PI)).toBe(true);
    expect(target.health).toBe(100);
  });
});
