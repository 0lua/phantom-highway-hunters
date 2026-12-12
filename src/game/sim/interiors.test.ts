import { describe, expect, it } from 'vitest';
import { CASES, locationAt } from './content';
import { createGame, interact, step } from './engine';
import {
  HOUSES, INTERIORS, OBSTACLES, interiorAt, interiorToWorld, pointInObstacle,
  resolveCollisions, segmentHitT, worldToInterior,
  type DoorSpec, type InteriorSpec,
} from './world';

const still = { forward: 0, strafe: 0, run: false, jump: false, yaw: Math.PI };

/** Centro do vão e normal para fora, no quadro local do prédio. */
function doorFrame(spec: InteriorSpec, door: DoorSpec) {
  switch (door.side) {
    case 'front': return { at: { x: door.offset, z: spec.hd }, out: { x: 0, z: 1 }, wallLen: spec.hw };
    case 'back': return { at: { x: door.offset, z: -spec.hd }, out: { x: 0, z: -1 }, wallLen: spec.hw };
    case 'left': return { at: { x: -spec.hw, z: door.offset }, out: { x: -1, z: 0 }, wallLen: spec.hd };
    case 'right': return { at: { x: spec.hw, z: door.offset }, out: { x: 1, z: 0 }, wallLen: spec.hd };
  }
}

/** Anda em linha reta de `from` até `to` resolvendo colisão a cada passo. */
function walk(from: { x: number; z: number }, to: { x: number; z: number }, radius = .55) {
  const pos = { ...from };
  const dist = Math.hypot(to.x - from.x, to.z - from.z);
  const steps = Math.ceil(dist / .07);
  for (let i = 0; i < steps; i++) {
    pos.x += (to.x - from.x) / steps;
    pos.z += (to.z - from.z) / steps;
    resolveCollisions(pos, radius);
  }
  return pos;
}

describe('Interiores — entradas de verdade', () => {
  it('lugares principais e casas exploráveis estão registrados', () => {
    const ids = INTERIORS.map(s => s.id);
    for (const id of ['diner', 'motel', 'motel-escritorio', 'casa-assombrada', 'celeiro',
      'capela', 'posto', 'mercado', 'delegacia', 'trailer']) {
      expect(ids, id).toContain(id);
    }
    expect(HOUSES.length).toBeGreaterThanOrEqual(15);
    expect(HOUSES.filter(h => h.enterable).length).toBeGreaterThanOrEqual(10);
    expect(INTERIORS.every(s => s.doors.length >= 1 && s.furniture.length >= 3)).toBe(true);
    expect(OBSTACLES.filter(o => o.label === 'móvel').length).toBeGreaterThan(120);
  });

  it('dá para entrar andando por todas as portas', () => {
    for (const spec of INTERIORS) {
      for (const door of spec.doors) {
        const { at, out } = doorFrame(spec, door);
        const from = interiorToWorld(spec, at.x + out.x * 2.6, at.z + out.z * 2.6);
        const to = interiorToWorld(spec, at.x - out.x * 2.6, at.z - out.z * 2.6);
        const end = walk(from, to);
        expect(Math.hypot(end.x - to.x, end.z - to.z),
          `${spec.id} porta ${door.side}@${door.offset}`).toBeLessThan(.4);
        expect(pointInObstacle(end.x, end.z, 0), spec.id).toBeNull();
      }
    }
  });

  it('a parede ao lado da porta bloqueia', () => {
    for (const spec of INTERIORS) {
      for (const door of spec.doors) {
        const { at, out, wallLen } = doorFrame(spec, door);
        const along = door.side === 'front' || door.side === 'back' ? 'x' : 'z';
        const candidates = [door.offset + door.width / 2 + 1.3, door.offset - door.width / 2 - 1.3]
          .filter(off => Math.abs(off) < wallLen - .7);
        const offset = candidates[0];
        if (offset === undefined) continue; // torre da capela: parede curta demais
        const start = { ...at, [along]: offset };
        const from = interiorToWorld(spec, start.x + out.x * 2.2, start.z + out.z * 2.2);
        const to = interiorToWorld(spec, start.x - out.x * 2.2, start.z - out.z * 2.2);
        const end = walk(from, to);
        const local = worldToInterior(spec, end.x, end.z);
        const crossed = Math.abs(local.x) < spec.hw - .2 && Math.abs(local.z) < spec.hd - .2;
        expect(crossed, `${spec.id} parede ${door.side}@${offset}`).toBe(false);
      }
    }
  });

  it('o centro de cada interior é alcançável e livre de móveis', () => {
    for (const spec of INTERIORS) {
      expect(pointInObstacle(spec.x, spec.z, .3), spec.id).toBeNull();
      expect(interiorAt(spec.x, spec.z)?.id, spec.id).toBe(spec.id);
    }
    expect(interiorAt(0, 20)).toBeNull();
    expect(interiorAt(-20, -4)?.id).toBe('diner');
  });

  it('jogador entra no diner andando e para no balcão', () => {
    const s = createGame(); s.mode = 'playing'; s.monsters = [];
    s.player.x = -20; s.player.z = 6;
    for (let i = 0; i < 170; i++) step(s, { ...still, forward: 1, yaw: Math.PI }, .05); // 1,7 m/s até o balcão
    expect(interiorAt(s.player.x, s.player.z)?.id).toBe('diner');
    expect(s.player.z).toBeLessThan(-2);
    expect(s.player.z).toBeGreaterThan(-6.2); // balcão segura
  });

  it('criaturas também usam as portas (possuído e lobisomem)', () => {
    const haunted = INTERIORS.find(s => s.id === 'casa-assombrada');
    const barn = INTERIORS.find(s => s.id === 'celeiro');
    if (!haunted || !barn) throw Error('interior ausente');
    const demon = walk({ x: -65, z: -186 }, { x: -65, z: -196 }, .72);
    expect(interiorAt(demon.x, demon.z)?.id).toBe('casa-assombrada');
    const wolf = walk({ x: 64, z: 130 }, { x: 64, z: 140 }, 1);
    expect(interiorAt(wolf.x, wolf.z)?.id).toBe('celeiro');
  });

  it('o carro não cabe na porta do diner', () => {
    const s = createGame(); s.mode = 'playing'; s.driving = true; s.monsters = [];
    s.car.x = -20; s.car.z = 12; s.car.yaw = Math.PI; s.car.speed = 16;
    for (let i = 0; i < 120; i++) step(s, { ...still, forward: 1 }, .05);
    expect(s.car.z).toBeGreaterThan(1.5);
    expect(interiorAt(s.car.x, s.car.z)).toBeNull();
  });

  it('câmera/tiro: vão da porta livre, parede ao lado bloqueia', () => {
    expect(segmentHitT({ x: -20, z: -4 }, { x: -20, z: 5 }, .1)).toBeNull();
    const t = segmentHitT({ x: -24, z: -4 }, { x: -24, z: 5 }, .1);
    expect(t).not.toBeNull();
    expect(t ?? 1).toBeLessThan(.7);
  });
});

describe('Lugares novos e casas', () => {
  it('novos lugares são locais nomeados', () => {
    expect(locationAt({ x: 20, z: 204 })).toBe('Posto Estrela Cadente');
    expect(locationAt({ x: -24, z: -78 })).toBe('Mercado Hollow');
    expect(locationAt({ x: 24, z: -150 })).toBe('Delegacia de Ashwood');
    expect(locationAt({ x: 34, z: -162 })).toBe('Capela de Santa Cinza');
    expect(locationAt({ x: -20, z: 232 })).toBe('Trailer do Viajante');
    expect(locationAt({ x: -15, z: 12 })).toBe('Diner Última Parada');
    expect(locationAt({ x: 14, z: 46 })).toBe('Motel Lua Crescente');
  });

  it('pistas continuam alcançáveis e o save do diner intacto', () => {
    for (const clue of CASES.flatMap(c => c.clues)) {
      let reachable = false;
      for (let ring = 0; ring <= 2 && !reachable; ring += .5) {
        for (let a = 0; a < 16; a++) {
          const x = clue.x + Math.sin(a / 16 * Math.PI * 2) * ring;
          const z = clue.z + Math.cos(a / 16 * Math.PI * 2) * ring;
          if (!pointInObstacle(x, z, .55)) { reachable = true; break; }
        }
      }
      expect(reachable, clue.id).toBe(true);
    }
    const s = createGame(); s.mode = 'playing'; s.health = 40;
    s.player.x = -15; s.player.z = 12;
    expect(interact(s)).toBe('save');
    expect(s.health).toBe(100);
  });

  it('ninguém nasce dentro de parede ou móvel', () => {
    const s = createGame(Math.random);
    expect(pointInObstacle(s.player.x, s.player.z, 0)).toBeNull();
    expect(pointInObstacle(s.car.x, s.car.z, 0)).toBeNull();
    for (const m of s.monsters) expect(pointInObstacle(m.x, m.z, 0), m.kind).toBeNull();
  });
});
