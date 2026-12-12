// Infra GLB: pesos de skinning, normalização, registro/fallback, base64,
// pose e a fronteira de erro (procedural assume se o GLB falhar).
import { createElement } from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  applyPose, boneRestPositions, diffuseSkinWeights, dominantBone,
  floatAttributeValues, gaitAmp, gaitPhaseRate,
  normalizeTransform, skinWeights, uncrossLegs,
  BONE_ORDER, BONE_PARENT, type BoneLike, type BoneName,
} from './skin';
import {
  base64ToBytes, GLB_MODELS, hasGlbModel, resolveGlbSource, resolveGlbUrl,
  type ActorId,
} from './models';
import { GlbBoundary } from './GlbBoundary';
import {
  buildLegsGeometry, cropLegTriangles, LEG_CENTER_X, LEG_CUT_T,
} from './legs';
import { BufferAttribute } from 'three';

const H = 1.8;

describe('skinWeights', () => {
  it('pesos somam 1 e índices são válidos numa grade de vértices sintéticos', () => {
    for (let xi = -10; xi <= 10; xi++) {
      for (let yi = 0; yi <= 20; yi++) {
        for (const z of [-.3, 0, .3]) {
          const { index, weight } = skinWeights(xi * .09, yi * .09, z, H);
          const sum = weight.reduce((a, b) => a + b, 0);
          expect(sum).toBeCloseTo(1, 6);
          index.forEach((bone, i) => {
            expect(bone).toBeGreaterThanOrEqual(0);
            expect(bone).toBeLessThan(BONE_ORDER.length);
            if (weight[i]! > 0) expect(weight[i]).toBeLessThanOrEqual(1);
          });
          // Sem osso repetido entre as influências com peso.
          const used = index.filter((_, i) => weight[i]! > 0);
          expect(new Set(used).size).toBe(used.length);
        }
      }
    }
  });

  it('regiões corretas: cabeça, tronco, braços e pernas (direita = +X)', () => {
    expect(dominantBone(0, .94 * H, 0, H)).toBe('head');
    expect(dominantBone(0, .86 * H, 0, H)).toBe('neck');
    expect(dominantBone(0, .76 * H, .08 * H, H)).toBe('chest');
    expect(dominantBone(0, .63 * H, .08 * H, H)).toBe('torso');
    expect(dominantBone(0, .52 * H, 0, H)).toBe('hips');
    // Braços para baixo: ombro em cima, antebraço embaixo.
    expect(dominantBone(.24 * H, .78 * H, 0, H)).toBe('shoulderR');
    expect(dominantBone(.27 * H, .52 * H, 0, H)).toBe('elbowR');
    expect(dominantBone(-.24 * H, .78 * H, 0, H)).toBe('shoulderL');
    expect(dominantBone(-.27 * H, .52 * H, 0, H)).toBe('elbowL');
    // Braço em T: ponta afastada é antebraço, base é ombro.
    expect(dominantBone(.48 * H, .82 * H, 0, H)).toBe('elbowR');
    expect(dominantBone(.30 * H, .82 * H, 0, H)).toBe('shoulderR');
    // Pernas: coxa em cima, canela embaixo, lado pelo sinal de x.
    expect(dominantBone(.10 * H, .40 * H, 0, H)).toBe('thighR');
    expect(dominantBone(.10 * H, .14 * H, 0, H)).toBe('shinR');
    expect(dominantBone(-.10 * H, .40 * H, 0, H)).toBe('thighL');
    expect(dominantBone(-.10 * H, .14 * H, 0, H)).toBe('shinL');
    // Centro baixo (capa/saia) fica com o quadril, não rasga entre pernas.
    expect(dominantBone(0, .10 * H, -.18 * H, H)).toBe('hips');
  });

  it('transição suave na fronteira do cotovelo (sem corte seco)', () => {
    const a = skinWeights(.26 * H, .66 * H, 0, H);
    const names = a.index.map(i => BONE_ORDER[i]);
    expect(names).toContain('shoulderR');
    expect(names).toContain('elbowR');
  });
});

describe('hierarquia de ossos', () => {
  it('13 ossos, pai sempre antes do filho e nunca ele mesmo', () => {
    expect(BONE_ORDER).toHaveLength(13);
    BONE_ORDER.forEach((name, i) => {
      const parent = BONE_PARENT[name];
      if (name === 'hips') expect(parent).toBeNull();
      else {
        expect(parent).not.toBe(name);
        expect(BONE_ORDER.indexOf(parent!)).toBeLessThan(i);
      }
    });
  });
});

describe('normalizeTransform', () => {
  it('altura alvo, pés no chão e centro em x/z', () => {
    const min: [number, number, number] = [-1, 2, -.5];
    const max: [number, number, number] = [3, 6, 1.5];
    const n = normalizeTransform(min, max, { height: 1.8 });
    expect(n.scale).toBeCloseTo(.45);
    expect(n.size[1]).toBeCloseTo(1.8);
    const apply = (p: [number, number, number]): [number, number, number] => [
      (p[0] - n.subtract[0]) * n.scale,
      (p[1] - n.subtract[1]) * n.scale,
      (p[2] - n.subtract[2]) * n.scale,
    ];
    expect(apply(min)[1]).toBeCloseTo(0); // pés no chão
    expect(apply(max)[1]).toBeCloseTo(1.8); // topo na altura alvo
    expect((apply(min)[0] + apply(max)[0]) / 2).toBeCloseTo(0); // centrado x
    expect((apply(min)[2] + apply(max)[2]) / 2).toBeCloseTo(0); // centrado z
  });

  it('fitLength escala pelo comprimento (carro)', () => {
    const n = normalizeTransform([-1, 0, -2], [1, 1.1, 2], { height: 1.53, fitLength: 5.5 });
    expect(n.size[2]).toBeCloseTo(5.5);
    expect(n.scale).toBeCloseTo(1.375);
  });

  it('caixa degenerada não divide por zero', () => {
    const n = normalizeTransform([0, 0, 0], [0, 0, 0], { height: 1.8 });
    expect(Number.isFinite(n.scale)).toBe(true);
  });
});

describe('registro de modelos', () => {
  it('caçador, parceira e lobisomem têm GLB real; demais seguem procedurais', () => {
    const actors = Object.keys(GLB_MODELS) as ActorId[];
    expect(actors.sort()).toEqual([
      'cacador', 'carro', 'demonio', 'fantasma',
      'lobisomem',
      'npc-andre', 'npc-bento', 'npc-davi', 'npc-enzo', 'npc-horacio',
      'npc-lia', 'npc-marina', 'npc-nina', 'npc-otavio', 'npc-rui',
      'npc-theo', 'npc-tomas', 'npc-vera',
      'parceira', 'policial', 'vampiro',
    ]);
    for (const actor of actors) {
      expect(GLB_MODELS[actor].url).toBeNull();
      expect(resolveGlbUrl(actor)).toBeNull();
      expect(GLB_MODELS[actor].height).toBeGreaterThan(0);
    }
    // Modelos reais registrados via base64 preguiçoso (loadUrl).
    expect(hasGlbModel('cacador')).toBe(true);
    expect(hasGlbModel('parceira')).toBe(true);
    expect(hasGlbModel('lobisomem')).toBe(true);
    for (const actor of actors.filter(a => a !== 'cacador' && a !== 'parceira' && a !== 'lobisomem')) {
      expect(hasGlbModel(actor)).toBe(false);
    }
    expect(GLB_MODELS.carro.skinned).toBe(false);
    expect(GLB_MODELS.carro.fitLength).toBe(5.5);
  });

  it('base64 decodifica e vira URL carregável; caminho absoluto passa pelo assetUrl', () => {
    const magic = btoa('glTF'); // cabeçalho de todo GLB
    expect(Array.from(base64ToBytes(magic))).toEqual([0x67, 0x6c, 0x54, 0x46]);
    const url = resolveGlbSource(`base64:${magic}`);
    expect(url.startsWith('blob:') || url.startsWith('data:model/gltf-binary')).toBe(true);
    // Cache: mesma fonte, mesma URL (useGLTF não recarrega).
    expect(resolveGlbSource(`base64:${magic}`)).toBe(url);
    expect(resolveGlbSource('https://exemplo.com/vampiro.glb'))
      .toBe('https://exemplo.com/vampiro.glb');
    // Base "/" no teste: caminho do Lovable fica como está.
    expect(resolveGlbSource('/__l5e/assets-v1/abc/vampiro.glb'))
      .toBe('/__l5e/assets-v1/abc/vampiro.glb');
  });
});

function fakeBones(): Record<BoneName, BoneLike> {
  const bones = {} as Record<BoneName, BoneLike>;
  for (const name of BONE_ORDER) {
    bones[name] = {
      rotation: {
        x: 0, y: 0, z: 0,
        set(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; },
      } as BoneLike['rotation'],
      position: { x: 0, y: 0, z: 0 },
    };
  }
  return bones;
}

describe('applyPose', () => {
  it('passada balança pernas/braços em contralateral; parado fica neutro', () => {
    const bones = fakeBones();
    applyPose(bones, { phase: Math.PI / 2, amp: 1 }, H);
    expect(bones.thighL.rotation.x).toBeGreaterThan(.4);
    expect(bones.thighR.rotation.x).toBeLessThan(-.4);
    expect(bones.shoulderL.rotation.x).toBeLessThan(-.4);
    expect(bones.shoulderR.rotation.x).toBeGreaterThan(.4);

    const idle = fakeBones();
    applyPose(idle, { phase: 0, amp: 0 }, H);
    expect(Math.abs(idle.thighL.rotation.x)).toBeLessThan(.05);
    expect(idle.hips.position.y).toBeCloseTo(.52 * H);
  });

  it('soft reduz o balanço dos membros (andar rígido elegante)', () => {
    const full = fakeBones(); applyPose(full, { phase: Math.PI / 2, amp: .42 }, H);
    const soft = fakeBones(); applyPose(soft, { phase: Math.PI / 2, amp: .42, soft: .38 }, H);
    expect(Math.abs(soft.thighL.rotation.x)).toBeLessThan(Math.abs(full.thighL.rotation.x) * .5);
    expect(Math.abs(soft.shoulderR.rotation.x)).toBeLessThan(Math.abs(full.shoulderR.rotation.x) * .5);
  });

  it('ataque alcança os braços à frente e inclina o tronco', () => {
    const bones = fakeBones();
    applyPose(bones, { attack: 1, lean: .1 }, H);
    expect(bones.shoulderR.rotation.x).toBeLessThan(-1);
    expect(bones.shoulderL.rotation.x).toBeLessThan(-1);
    expect(bones.torso.rotation.x).toBeGreaterThan(.3);
  });

  it('tpose balança os braços no eixo z; airborne dobra as pernas', () => {
    const bones = fakeBones();
    applyPose(bones, { phase: Math.PI / 2, amp: 1 }, H, 'tpose');
    expect(Math.abs(bones.shoulderR.rotation.z)).toBeGreaterThan(.4);

    const air = fakeBones();
    applyPose(air, { airborne: 1 }, H);
    expect(air.shinL.rotation.x).toBeGreaterThan(.8);
    expect(air.thighL.rotation.x).toBeLessThan(-.4);
  });
});

describe('desquantização (regressão dos prints de 2026-12-11)', () => {
  // A parceira otimizada vem com posição int16 normalizada
  // (KHR_mesh_quantization). Escrever a altura já em metros (1,68)
  // de volta nesse atributo estoura o int16 e o vértice vira negativo:
  // o modelo "explodia" em cone/borrão e sobrava uma figurinha — as
  // duas figuras dos prints do Paulo eram partes do mesmo modelo.
  it('int16 normalizado estoura acima de 1 m; float preserva', () => {
    const raw = new Int16Array(1);
    raw[0] = Math.round(1.68 * 32767); // o que setXYZ faria sem desquantizar
    expect(raw[0]).toBeLessThan(0); // wrap: topo do corpo vai p/ baixo

    const attr = new BufferAttribute(new Int16Array([32767, -32767, 16384]), 3, true);
    const values = floatAttributeValues(attr);
    expect(values[0]).toBeCloseTo(1, 5);
    expect(values[1]).toBeCloseTo(-1, 5);
    expect(values[2]).toBeCloseTo(.5, 3);
    // Depois de desquantizar, escalar p/ metros não perde nada.
    const scaled = new Float32Array(values.map(v => v * 1.68));
    expect(scaled[0]).toBeCloseTo(1.68, 5);
  });
});

describe('uncrossLegs (pernas da parceira)', () => {
  it('tesoura vira duas linhas retas paralelas; tronco não mexe', () => {
    // Pernas sintéticas cruzadas em z e convergindo p/ o centro, como a
    // referência da parceira: coxa L à frente/canela L atrás, e vice-versa.
    const h = 1.68; const pts: number[] = [];
    for (let yi = 0; yi <= 20; yi++) {
      const y = yi / 20 * .5 * h;
      const cross = Math.cos(yi / 20 * Math.PI); // +1 coxa, -1 canela
      for (const side of [-1, 1]) {
        for (let k = 0; k < 12; k++) {
          const a = k / 12 * Math.PI * 2;
          pts.push(
            side * .035 * h + Math.cos(a) * .035,
            y,
            side * cross * .045 + Math.sin(a) * .035,
          );
        }
      }
    }
    pts.push(0, .8 * h, 0, .2, .8 * h, .1); // tronco/braço: intocados
    const pos = new Float32Array(pts);
    uncrossLegs(pos, h, .05);
    const centroid = (y0: number, y1: number, side: number) => {
      let sx = 0; let sz = 0; let n = 0;
      for (let i = 0; i < pos.length; i += 3) {
        if (pos[i + 1]! >= y0 && pos[i + 1]! < y1 && Math.sign(pos[i]!) === side) {
          sx += pos[i]!; sz += pos[i + 2]!; n++;
        }
      }
      return [sx / n, sz / n];
    };
    for (const [y0, y1] of [[0, .15 * h], [.15 * h, .3 * h], [.3 * h, .42 * h]] as const) {
      const [lx, lz] = centroid(y0, y1, -1);
      const [rx, rz] = centroid(y0, y1, 1);
      expect(lx).toBeCloseTo(-.05 * h, 1); // perna esquerda na sua linha
      expect(rx).toBeCloseTo(.05 * h, 1);
      expect(Math.abs(lz!)).toBeLessThan(.02); // sem tesoura em z
      expect(Math.abs(rz!)).toBeLessThan(.02);
    }
    expect(pos[pos.length - 6]).toBe(0);
    expect(pos[pos.length - 3]).toBeCloseTo(.2);
    // Pivô alinhado ao centro da perna estreita.
    const rest = boneRestPositions(h, .05);
    expect(rest.thighL[0]).toBeCloseTo(-.05 * h);
    expect(rest.shinR[0]).toBeCloseTo(.05 * h);
    expect(boneRestPositions(h).thighR[0]).toBeCloseTo(.09 * h); // padrão intacto
  });
});

describe('pernas reconstruídas da parceira (legs.ts)', () => {
  const h = 1.68;
  const legs = buildLegsGeometry(h);
  const pos = legs.positions;

  it('geometria íntegra: pés no chão, largura do quadril, volume positivo', () => {
    let minY = Infinity; let maxX = 0; let volume = 0;
    for (let i = 0; i < pos.length; i += 3) {
      minY = Math.min(minY, pos[i + 1]!);
      maxX = Math.max(maxX, Math.abs(pos[i]!));
      expect(Number.isFinite(pos[i]! + pos[i + 1]! + pos[i + 2]!)).toBe(true);
    }
    expect(minY).toBeCloseTo(0, 6); // bota apoiada no chão
    expect(maxX).toBeGreaterThan(.16); // casa com o quadril do modelo
    expect(maxX).toBeLessThan(.19);
    for (let i = 0; i < legs.index.length; i += 3) {
      const a = legs.index[i]! * 3; const b = legs.index[i + 1]! * 3; const c = legs.index[i + 2]! * 3;
      volume += pos[a]! * (pos[b + 1]! * pos[c + 2]! - pos[b + 2]! * pos[c + 1]!)
        - pos[a + 1]! * (pos[b]! * pos[c + 2]! - pos[b + 2]! * pos[c]!)
        + pos[a + 2]! * (pos[b]! * pos[c + 1]! - pos[b + 1]! * pos[c]!);
    }
    expect(volume).toBeGreaterThan(0); // winding p/ fora (FrontSide visível)
    // Pesos somam 1 e só usam quadril/coxa/canela.
    const allowed = new Set(['hips', 'thighL', 'shinL', 'thighR', 'shinR']);
    for (let v = 0; v < pos.length / 3; v++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        const w = legs.skinWeight[v * 4 + k]!;
        sum += w;
        if (w > 0) expect(allowed.has(BONE_ORDER[legs.skinIndex[v * 4 + k]!]!)).toBe(true);
      }
      expect(sum).toBeCloseTo(1, 5);
    }
  });

  it('pernas retas, separadas e paralelas em todas as faixas (sem tesoura)', () => {
    for (const [t0, t1] of [[.02, .12], [.14, .24], [.26, .34], [.36, .45]] as const) {
      for (const side of [-1, 1]) {
        let sx = 0; let sz = 0; let n = 0; let inner = Infinity;
        for (let i = 0; i < pos.length; i += 3) {
          const t = pos[i + 1]! / h;
          if (t < t0 || t >= t1 || Math.sign(pos[i]!) !== side) continue;
          // Ignora o tampo da pelve (centro) nas faixas altas.
          if (Math.abs(pos[i]!) < .02) continue;
          sx += pos[i]!; sz += pos[i + 2]!; n++;
          inner = Math.min(inner, Math.abs(pos[i]!));
        }
        expect(n).toBeGreaterThan(20);
        // Centro da perna na sua linha reta, dos dois lados, sem cruzar.
        expect(sx / n).toBeCloseTo(side * LEG_CENTER_X * h, 1);
        expect(Math.abs(sz / n)).toBeLessThan(.03); // sem tesoura em z
        expect(inner).toBeGreaterThan(.004); // vão entre as pernas
      }
    }
  });

  it('cores limpas: jeans azul acima, bota marrom abaixo', () => {
    const avg = (t0: number, t1: number) => {
      const sum: [number, number, number] = [0, 0, 0]; let n = 0;
      for (let i = 0; i < pos.length; i += 3) {
        const t = pos[i + 1]! / h;
        if (t < t0 || t >= t1) continue;
        sum[0] += legs.colors[i]!; sum[1] += legs.colors[i + 1]!; sum[2] += legs.colors[i + 2]!; n++;
      }
      return sum.map(v => v / n);
    };
    const jeans = avg(.2, .4);
    expect(jeans[2]!).toBeGreaterThan(jeans[0]! + .08); // azul domina
    const boot = avg(.03, .13);
    expect(boot[0]!).toBeGreaterThan(boot[2]! + .08); // marrom domina
  });

  it('recorte tira a malha abaixo do quadril e poupa camisa/tronco', () => {
    // Triângulos sintéticos: perna cruzada (baixo/centro), barra lateral
    // da camisa (baixo/fora do corredor) e tronco (acima do corte).
    const tri = (cx: number, cy: number) => [cx - .02, cy, 0, cx + .02, cy, 0, cx, cy + .03, 0];
    const positions = new Float32Array([
      ...tri(0, .1 * h), ...tri(-.05, .3 * h), // pernas: saem
      ...tri(.24, .44 * h), // ponta lateral da camisa: fica
      ...tri(0, .6 * h), ...tri(.1, (LEG_CUT_T + .02) * h), // tronco: fica
    ]);
    const { kept, removed } = cropLegTriangles(positions, null, h);
    expect(removed).toBe(2);
    expect(kept.length).toBe(9);
  });

  it('registro: parceira usa pernas refeitas; caçador segue original reto', () => {
    expect(GLB_MODELS.parceira.rebuildLegs).toBe(true);
    expect(GLB_MODELS.parceira.legBoneX).toBeCloseTo(LEG_CENTER_X);
    expect(GLB_MODELS.cacador.rebuildLegs).toBeUndefined();
  });

  it('legSoft articula as pernas sem soltar os braços (mãos nos bolsos)', () => {
    const bones = fakeBones();
    applyPose(bones, { phase: Math.PI / 2, amp: .55, soft: .3, legSoft: 1 }, h);
    // Passada de verdade: coxas opostas e amplas, sem cruzar (só eixo x).
    expect(bones.thighL.rotation.x).toBeGreaterThan(.25);
    expect(bones.thighR.rotation.x).toBeLessThan(-.25);
    expect(Math.abs(bones.thighL.rotation.z)).toBeLessThan(.03);
    expect(Math.abs(bones.shoulderL.rotation.x)).toBeLessThan(.12);
    const idle = fakeBones();
    applyPose(idle, { phase: 0, amp: 0, soft: .3, legSoft: 1 }, h);
    expect(Math.abs(idle.thighL.rotation.x)).toBeLessThan(.01); // parada reta
    expect(Math.abs(idle.thighR.rotation.x)).toBeLessThan(.01);
  });
});

describe('animação viva dos protagonistas', () => {
  it('braços dos GLBs reais recebem osso de braço (não colados no corpo)', () => {
    // Parceira: braço até .161H — o limiar antigo (.155-.235H) o ignorava.
    expect(dominantBone(.15 * 1.68, .66 * 1.68, 0, 1.68)).toBe('shoulderR');
    expect(dominantBone(-.145 * 1.68, .55 * 1.68, -.02, 1.68)).toBe('elbowL');
    // Caçador: mão na frente do quadril segue o cotovelo.
    expect(dominantBone(.09 * H, .52 * H, .11 * H, H)).toBe('elbowR');
    // Espingarda nas costas (acima do ombro) não balança com o braço.
    expect(dominantBone(.17 * H, .92 * H, -.08 * H, H)).not.toBe('shoulderR');
    // Tronco continua tronco.
    expect(dominantBone(.06 * H, .72 * H, .05 * H, H)).toBe('chest');
  });

  it('cadência casada com andar 1,7 e correr 4,3 m/s (sem deslizar)', () => {
    expect(gaitAmp(1.7)).toBeCloseTo(.57, 1);
    expect(gaitAmp(4.3)).toBeGreaterThan(.88);
    expect(gaitAmp(0)).toBe(0);
    const walk = gaitPhaseRate(1.7, 1.86, gaitAmp(1.7));
    const run = gaitPhaseRate(4.3, 1.86, gaitAmp(4.3));
    expect(walk).toBeGreaterThan(6.5); expect(walk).toBeLessThan(9.5);
    expect(run).toBeGreaterThan(11); expect(run).toBeLessThan(15);
    // Distância por ciclo coerente com a passada desenhada.
    const cycle = 2 * Math.PI * 1.7 / walk;
    expect(cycle).toBeGreaterThan(1.1); expect(cycle).toBeLessThan(1.7);
  });

  it('idle respira e transfere peso; armSwing amplia o balanço', () => {
    const a = fakeBones(); applyPose(a, { amp: 0, time: 0 }, H);
    const b = fakeBones(); applyPose(b, { amp: 0, time: 1.01 }, H);
    expect(Math.abs(b.chest.rotation.x - a.chest.rotation.x)).toBeGreaterThan(.01);
    const c = fakeBones(); applyPose(c, { amp: 0, time: 3.5 }, H);
    expect(Math.abs(c.hips.position.x)).toBeGreaterThan(.005);
    const base = fakeBones(); applyPose(base, { phase: Math.PI / 2, amp: .57, soft: .95 }, H);
    const wide = fakeBones();
    applyPose(wide, { phase: Math.PI / 2, amp: .57, soft: .95, armSwing: 1.25, armSpread: .16 }, H);
    expect(Math.abs(wide.shoulderR.rotation.x)).toBeGreaterThan(Math.abs(base.shoulderR.rotation.x) * 1.15);
    expect(wide.shoulderR.rotation.z).toBeGreaterThan(.14); // afastado do corpo
    expect(wide.shoulderL.rotation.z).toBeLessThan(-.14);
  });
});

describe('corrida e armas sem deformação (prints de 2026-12-12)', () => {
  it('coxa alta segue a coxa, não o quadril (perna esticada p/ trás)', () => {
    // Antes o quadril segurava ~55% deste vértice e a canela girava sozinha.
    const w = skinWeights(.09 * H, .45 * H, 0, H);
    const hipsW = w.weight[w.index.indexOf(BONE_ORDER.indexOf('hips'))] ?? 0;
    expect(dominantBone(.09 * H, .45 * H, 0, H)).toBe('thighR');
    expect(hipsW).toBeLessThan(.25);
    // Pochete/cinto no quadril não é braço (folha puxada junto com a arma).
    expect(dominantBone(.10 * H, .48 * H, .04 * H, H)).not.toBe('elbowR');
    // Mão real na frente do quadril continua seguindo o cotovelo.
    expect(dominantBone(.09 * H, .52 * H, .11 * H, H)).toBe('elbowR');
  });

  it('correndo: coxa contida e canela nunca horizontal p/ trás', () => {
    for (let phase = 0; phase < Math.PI * 2; phase += .1) {
      const bones = fakeBones();
      applyPose(bones, { phase, amp: gaitAmp(4.3), legSoft: 1 }, 1.86);
      for (const [thigh, shin] of [[bones.thighL, bones.shinL], [bones.thighR, bones.shinR]] as const) {
        expect(Math.abs(thigh.rotation.x)).toBeLessThan(.52);
        expect(shin.rotation.x).toBeGreaterThanOrEqual(0);
        expect(shin.rotation.x).toBeLessThan(.65);
        // Segmento da canela: no máximo ~62° da vertical (antes ~75°+).
        expect(thigh.rotation.x + shin.rotation.x).toBeLessThan(1.1);
      }
    }
  });

  it('difusão laplaciana: pesos somam 1, suaviza entre vizinhos, sem índice = semente', () => {
    // Grade simples cruzando a fronteira tronco/braço.
    const pos: number[] = []; const idx: number[] = [];
    const N = 12;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      pos.push((i / (N - 1) - .5) * .8, .45 + (j / (N - 1)) * .8, 0);
    }
    for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) {
      const a = j * N + i;
      idx.push(a, a + 1, a + N, a + 1, a + N + 1, a + N);
    }
    const positions = new Float32Array(pos);
    const diffused = diffuseSkinWeights(positions, new Uint32Array(idx), H);
    for (let v = 0; v < N * N; v++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        sum += diffused.skinWeight[v * 4 + k]!;
        expect(diffused.skinIndex[v * 4 + k]).toBeLessThan(BONE_ORDER.length);
      }
      expect(sum).toBeCloseTo(1, 5);
    }
    // Vizinhos têm pesos parecidos (sem degrau seco na junta).
    const mid = 6 * N + 6;
    for (let k = 0; k < 4; k++) {
      expect(Math.abs(diffused.skinWeight[mid * 4 + k]!
        - diffused.skinWeight[(mid + 1) * 4 + k]!)).toBeLessThan(.45);
    }
    const plain = diffuseSkinWeights(positions, null, H);
    const seed = skinWeights(positions[0]!, positions[1]!, positions[2]!, H);
    expect(plain.skinIndex[0]).toBe(seed.index[0]);
    expect(plain.skinWeight[0]).toBeCloseTo(seed.weight[0], 6);
  });

  it('socket da mão direita calibrado na mão real (arma não flutua)', () => {
    expect(GLB_MODELS.cacador.sockets?.maoDireita?.position).toEqual([-.13, -.11, .06]);
  });
});

describe('GlbBoundary', () => {
  it('erro no GLB mostra o fallback procedural (não derruba a árvore)', () => {
    const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    function Broken(): never { throw new Error('GLB 404'); }
    render(createElement(GlbBoundary, {
      fallback: createElement('div', null, 'procedural'),
      label: 'vampiro',
    }, createElement(Broken)));
    expect(screen.getByText('procedural')).toBeTruthy();
    consoleSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it('enquanto suspende, o fallback já está visível', () => {
    function Loading(): never { throw new Promise(() => {}); }
    render(createElement(GlbBoundary, {
      fallback: createElement('div', null, 'carregando-procedural'),
    }, createElement(Loading)));
    expect(screen.getByText('carregando-procedural')).toBeTruthy();
  });
});
