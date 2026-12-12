import { describe, expect, it } from 'vitest';
import { chunkByCell, grassAllowed, grassTufts, groundPatches } from './grass';
import { ABANDONED_BUILDINGS, HAUNTED, HOUSES, MARKET, POLICE, interiorAt, pointInObstacle } from './world';

describe('Casas maiores (proporção realista)', () => {
  it('toda casa tem pegada e altura de casa de verdade vs personagem de 1,86 m', () => {
    for (const h of HOUSES) {
      expect(h.w, `casa ${h.x},${h.z}`).toBeGreaterThanOrEqual(12);
      expect(h.d, `casa ${h.x},${h.z}`).toBeGreaterThanOrEqual(10.5);
      // beiral de 2 andares (a de telhado plano é a mais baixa)
      expect(h.h, `casa ${h.x},${h.z}`).toBeGreaterThanOrEqual(5.9);
    }
    expect(HAUNTED.hw * 2).toBeGreaterThanOrEqual(16);
    expect(MARKET.hw * 2).toBeGreaterThanOrEqual(15);
    expect(POLICE.hw * 2).toBeGreaterThanOrEqual(13.5);
    for (const b of ABANDONED_BUILDINGS) expect(b.scale).toBeGreaterThanOrEqual(1.1);
  });

  it('casas maiores não se sobrepõem nem invadem a estrada', () => {
    const boxes = HOUSES.map(h => {
      // AABB no mundo (yaw é ±90°: largura vira profundidade em z)
      const alongX = Math.abs(Math.sin(h.yaw)) > .5 ? h.d : h.w;
      const alongZ = Math.abs(Math.sin(h.yaw)) > .5 ? h.w : h.d;
      return { x: h.x, z: h.z, hw: alongX / 2, hd: alongZ / 2 };
    });
    for (const b of boxes) {
      expect(Math.abs(b.x) - b.hw, `frente da casa ${b.x},${b.z}`).toBeGreaterThan(13);
    }
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!; const b = boxes[j]!;
        const overlap = Math.abs(a.x - b.x) < a.hw + b.hw && Math.abs(a.z - b.z) < a.hd + b.hd;
        expect(overlap, `casas ${a.x},${a.z} x ${b.x},${b.z}`).toBe(false);
      }
    }
  });

  it('spawn/clues principais continuam fora dos colisores novos', () => {
    for (const [x, z] of [[-65, -186], [64, 130], [36, -83], [-56, -185], [-72, -187], [-64, -204]] as const) {
      expect(pointInObstacle(x, z, .3), `${x},${z}`).toBeNull();
    }
  });
});

describe('Grama e manchas de chão', () => {
  it('gera milhares de tufos determinísticos, nenhum sobre pista/interior', () => {
    const tufts = grassTufts();
    expect(tufts.length).toBeGreaterThan(6000);
    expect(tufts.length).toBeLessThan(11000);
    expect(grassTufts()).toEqual(tufts);
    for (const t of tufts) {
      expect(grassAllowed(t.x, t.z), `tufo ${t.x},${t.z}`).toBe(true);
      expect(interiorAt(t.x, t.z)).toBeNull();
      expect(Math.abs(t.x)).toBeGreaterThan(6.9);
      expect(t.h).toBeGreaterThan(.25);
      expect(t.h).toBeLessThan(1.05);
    }
  });

  it('há grama densa no acostamento e nos quintais', () => {
    const tufts = grassTufts();
    const shoulder = tufts.filter(t => Math.abs(t.x) > 7 && Math.abs(t.x) < 16 && Math.abs(t.z) < 200);
    expect(shoulder.length).toBeGreaterThan(900);
    const yards = tufts.filter(t => HOUSES.some(h => Math.hypot(t.x - h.x, t.z - h.z) < 20));
    expect(yards.length).toBeGreaterThan(700);
  });

  it('manchas de chão fora do asfalto e chunks de LOD cobrem tudo', () => {
    const patches = groundPatches();
    expect(patches.length).toBeGreaterThan(500);
    for (const patch of patches) expect(Math.abs(patch.x)).toBeGreaterThan(6.9);
    const chunks = chunkByCell(grassTufts());
    expect(chunks.reduce((sum, c) => sum + c.items.length, 0)).toBe(grassTufts().length);
    expect(chunks.length).toBeGreaterThan(20);
    // nenhum chunk sozinho estoura o orçamento de tris visíveis
    for (const chunk of chunks) expect(chunk.items.length).toBeLessThan(1400);
  });
});
