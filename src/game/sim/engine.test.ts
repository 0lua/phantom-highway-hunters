import { describe, expect, it } from 'vitest';
import { CASES, WEAPONS, distance, type WeaponId, type WolfVariantId } from './content';
import { createGame, fire, interact, laySalt, loadSnapshot, MONSTER_CHASE_SPEED, saveSnapshot, spawnMonster, step, VAMPIRE_DASH_MULTIPLIER, weaponDamage } from './engine';
const still = { forward: 0, strafe: 0, run: false, jump: false, yaw: Math.PI };
describe('Regras de caça', () => {
  it('sal e ferro ferem fantasmas, mas prata não', () => { expect(weaponDamage('fantasma', 'sal')).toBe(55); expect(weaponDamage('fantasma', 'ferro')).toBe(34); expect(weaponDamage('fantasma', 'prata')).toBe(0); });
  it('somente prata fere o lobisomem', () => { expect(weaponDamage('lobisomem', 'prata')).toBe(65); expect(weaponDamage('lobisomem', 'ferro')).toBe(0); expect(weaponDamage('lobisomem', 'sal')).toBe(0); });
  it('água benta fere o demônio', () => { expect(weaponDamage('demonio', 'agua')).toBe(70); expect(weaponDamage('demonio', 'sal')).toBe(0); });
  it('cada um dos três casos exige lanterna e três pistas antes da conclusão', () => {
    expect(CASES.length).toBe(3);
    for (const c of CASES) {
      const s = createGame(); s.mode = 'playing';
      const first = c.clues[0]; if (!first) throw Error('Pista ausente');
      s.player.x = first.x; s.player.z = first.z; s.flashlight = false; interact(s); expect(s.clues.length).toBe(0);
      s.flashlight = true;
      for (const clue of c.clues) { s.player.x = clue.x; s.player.z = clue.z; interact(s); }
      expect(s.clues.length).toBe(3); expect(s.discovered).toContain(c.kind);
      const m = s.monsters.find(m => m.caseId === c.id); if (!m) throw Error('Entidade ausente');
      s.player.x = m.x; s.player.z = m.z + 2; s.weapon = c.kind === 'demonio' ? 'agua' : c.kind === 'lobisomem' ? 'prata' : 'sal';
      fire(s, Math.PI); s.cooldown = 0; fire(s, Math.PI);
      expect(s.completed).toContain(c.id); expect(s.result).toBe(c.id);
    }
  });
  it('círculo de sal impede dano de demônios', () => { const s = createGame(); s.mode = 'playing'; s.player.x = -65; s.player.z = -186; s.clues = CASES[2]?.clues.map(c => c.id) ?? []; const m = s.monsters[2]; if (!m) throw Error('Demônio ausente'); m.x = s.player.x; m.z = s.player.z; laySalt(s); step(s, still, .05); expect(s.health).toBe(100); expect(s.saltCount).toBe(2); });
  it('W segue a câmera e D aponta para a direita', () => { const s = createGame(); s.mode = 'playing'; const x = s.player.x; const z = s.player.z; step(s, { ...still, forward: 1 }, .05); expect(s.player.z).toBeLessThan(z); step(s, { ...still, strafe: 1 }, .05); expect(s.player.x).toBeGreaterThan(x); });
  it('E entra e sai do carro', () => { const s = createGame(); s.mode = 'playing'; s.player.x = s.car.x; s.player.z = s.car.z; interact(s); expect(s.driving).toBe(true); interact(s); expect(s.driving).toBe(false); });
  it('apenas o diner permite salvar e recarrega a saúde', () => { const s = createGame(); s.mode = 'playing'; s.health = 30; expect(interact(s)).toBeUndefined(); s.player.x = -15; s.player.z = 12; expect(interact(s)).toBe('save'); expect(s.health).toBe(100); });
  it('salvamento restaura pistas e casos e rejeita dados inválidos', () => { const s = createGame(); s.clues = ['c0a']; s.completed = [1]; const restored = loadSnapshot(saveSnapshot(s)); expect(restored?.clues).toEqual(['c0a']); expect(restored?.completed).toEqual([1]); expect(loadSnapshot('{"version":1}')).toBeNull(); });
});

describe('Integração das novas criaturas', () => {
  it('vampiros nascem com 7 pontos de vida', () => {
    const vampire = spawnMonster(8, 'vampiro', 0, 0, -1);
    expect(vampire.health).toBe(7); expect(vampire.maxHealth).toBe(7);
  });
  it('a estaca causa 1 de dano e precisa de sete golpes para eliminar um vampiro', () => {
    const s = createGame(); s.mode = 'playing'; s.weapon = 'estaca';
    s.player.x = 0; s.player.z = 0;
    const vampire = spawnMonster(8, 'vampiro', 0, 2, -1); s.monsters = [vampire];
    expect(weaponDamage('vampiro', 'estaca')).toBe(1);
    for (let hit = 1; hit <= 7; hit++) {
      s.cooldown = 0; expect(fire(s, 0)).toBe(true); expect(vampire.health).toBe(7 - hit);
      expect(s.actionDuration).toBe(.55); expect(s.cooldown).toBe(.55);
    }
    expect(s.ammo.estaca).toBe(1);
  });
  it('a estaca só alcança criaturas a menos de 3 metros', () => {
    const s = createGame(); s.mode = 'playing'; s.weapon = 'estaca'; s.player.x = 0; s.player.z = 0;
    const vampire = spawnMonster(8, 'vampiro', 0, 3.01, -1); s.monsters = [vampire];
    fire(s, 0); expect(vampire.health).toBe(7);
    vampire.z = 2.99; s.cooldown = 0; fire(s, 0); expect(vampire.health).toBe(6);
  });
  it.each<[WeaponId, number]>([['sal', 6.6], ['ferro', 4.08], ['prata', 7.8], ['agua', 8.4]])('%s causa apenas 12%% do dano normal ao vampiro', (weapon, expected) => {
    expect(weaponDamage('vampiro', weapon)).toBeCloseTo(expected);
    expect(weaponDamage('vampiro', weapon)).toBeCloseTo(WEAPONS[weapon].damage * .12);
  });
  it.each<[number, WolfVariantId, number]>([[0, 'cinzento', 110], [.25, 'marrom', 121], [.5, 'alfa', 176], [.75, 'palido', 93.5]])('sorteio %s cria variante %s com a vida esperada', (random, variant, health) => {
    const wolf = spawnMonster(1, 'lobisomem', 0, 0, -1, () => random);
    expect(wolf.variant).toBe(variant); expect(wolf.health).toBeCloseTo(health); expect(wolf.maxHealth).toBeCloseTo(health);
  });
  it('o vampiro corre por 0,6 segundo a 1,5 vezes a velocidade, com intervalo de 3 segundos', () => {
    // Fora do refúgio do diner (lá nenhuma criatura persegue).
    const s = createGame(); s.mode = 'playing'; s.player.x = 0; s.player.z = -40;
    const vampire = spawnMonster(8, 'vampiro', 0, -30, -1); vampire.dashCooldown = 0; s.monsters = [vampire];
    step(s, still, .05);
    expect(vampire.dashTime).toBe(.6); expect(vampire.dashCooldown).toBe(3);
    expect(vampire.z).toBeCloseTo(-30 - MONSTER_CHASE_SPEED.vampiro * VAMPIRE_DASH_MULTIPLIER * .05);
    for (let frame = 0; frame < 11; frame++) { s.player.z = vampire.z - 10; step(s, still, .05); }
    expect(vampire.dashTime).toBeCloseTo(.05);
    s.player.z = vampire.z - 10; step(s, still, .05);
    expect(vampire.dashTime).toBeCloseTo(0);
    s.player.z = vampire.z - 10; const before = vampire.z; step(s, still, .05);
    expect(before - vampire.z).toBeCloseTo(MONSTER_CHASE_SPEED.vampiro * .05);
    for (let frame = 0; frame < 48; frame++) { s.player.z = vampire.z - 10; step(s, still, .05); }
    expect(vampire.dashTime).toBe(.6); expect(vampire.dashCooldown).toBe(3);
  });
  it.each([4, 16])('o vampiro inicia a corrida no limite de %s metros', range => {
    const s = createGame(); s.mode = 'playing'; s.player.x = 0; s.player.z = -40;
    const vampire = spawnMonster(8, 'vampiro', 0, -40 + range, -1); vampire.dashCooldown = 0; s.monsters = [vampire];
    step(s, still, .05); expect(vampire.dashTime).toBe(.6);
  });
  it.each([3.9, 16.1])('o vampiro não inicia corrida fora da faixa, a %s metros', range => {
    const s = createGame(); s.mode = 'playing'; s.player.x = 0; s.player.z = -40;
    const vampire = spawnMonster(8, 'vampiro', 0, -40 + range, -1); vampire.dashCooldown = 0; s.monsters = [vampire];
    step(s, still, .05); expect(vampire.dashTime).toBe(0);
  });
  it('separa dois monstros na mesma posição por 1,8 metro', () => {
    const s = createGame(); s.mode = 'playing'; s.driving = true;
    const a = spawnMonster(8, 'vampiro', 80, 80, -1); const b = spawnMonster(9, 'vampiro', 80, 80, -1); s.monsters = [a, b];
    step(s, still, .05); expect(distance(a, b)).toBeCloseTo(1.8);
  });
  it('reserva 2,4 metros de separação quando há um lobisomem', () => {
    const s = createGame(); s.mode = 'playing'; s.driving = true;
    const wolf = spawnMonster(8, 'lobisomem', 80, 80, -1); const vampire = spawnMonster(9, 'vampiro', 80.5, 80, -1); s.monsters = [wolf, vampire];
    step(s, still, .05); expect(distance(wolf, vampire)).toBeCloseTo(2.4);
  });
  it('restaura salvamento v1 sem estaca, vampiros ou campos de animação', () => {
    const old = JSON.stringify({ version: 1, player: { x: 12, z: -80 }, car: { x: -4.8, z: 15 }, hour: 21, clues: ['c0a', 'c0b', 'c0c'], completed: [0], discovered: ['espirito'], activeCase: 1, weapon: 'agua', monsters: [{ id: 0, health: 0 }, { id: 1, health: 82 }, { id: 2, health: 90 }] });
    const s = loadSnapshot(old); if (!s) throw Error('Salvamento antigo rejeitado');
    expect(s.player.x).toBe(12); expect(s.player.z).toBe(-80); expect(s.completed).toEqual([0]); expect(s.clues).toEqual(['c0a', 'c0b', 'c0c']);
    expect(s.activeCase).toBe(1); expect(s.weapon).toBe('agua'); expect(s.hour).toBe(21); expect(s.ammo.estaca).toBe(1);
    expect(s.monsters.find(m => m.id === 0)?.health).toBe(0); expect(s.monsters.find(m => m.id === 1)?.health).toBe(82);
    expect(s.monsters.filter(m => m.kind === 'vampiro').map(m => m.health)).toEqual([7, 7]);
    expect(s.monsters.every(m => Number.isFinite(m.yaw) && Number.isFinite(m.recoilX) && Number.isFinite(m.dashTime))).toBe(true);
    step(s, still, .05); expect(s.mode).toBe('playing');
  });
  it('preserva variante, dano recebido e estaca em novos salvamentos v1', () => {
    const s = createGame(() => .5); s.weapon = 'estaca'; const wolf = s.monsters.find(m => m.kind === 'lobisomem');
    if (!wolf) throw Error('Lobisomem ausente'); wolf.health = 96;
    const restored = loadSnapshot(saveSnapshot(s)); expect(restored?.weapon).toBe('estaca');
    const savedWolf = restored?.monsters.find(m => m.kind === 'lobisomem');
    expect(savedWolf?.variant).toBe('alfa'); expect(savedWolf?.health).toBe(96); expect(savedWolf?.maxHealth).toBe(176);
  });
});
