import { describe, expect, it } from 'vitest';
import {
  createGame, FEEL, MONSTER_CHASE_SPEED, MONSTER_HOME_LEASH, MONSTER_PATROL_SPEED,
  MONSTER_TERRITORIES, monsterRadius, spawnMonster, step, VAMPIRE_DASH_MULTIPLIER, type Sim,
} from './engine';
import { LAMPS, pointInObstacle } from './world';

const still = { forward: 0, strafe: 0, run: false, jump: false, yaw: Math.PI };
const DT = .05;

/**
 * Levantamento de rota: jogador sai do diner andando pela estrada (input
 * real, andar = FEEL.WALK) por `seconds`, contando criaturas visíveis a
 * <30 m. Saúde reposta a cada passo — é medição de encontro, não combate
 * (sem isso o primeiro bicho mataria o levantador e a rota pararia).
 */
function roadSurvey(yaw: number, seconds: number) {
  const s = createGame(() => .5); s.mode = 'playing';
  const seen = new Map<number, { kind: string; first: number; minD: number }>();
  let maxEmf = 0;
  for (let i = 0; i < seconds / DT; i++) {
    s.health = 100;
    step(s, { forward: 1, strafe: 0, run: false, jump: false, yaw }, DT);
    maxEmf = Math.max(maxEmf, s.emf);
    for (const m of s.monsters) {
      if (m.health <= 0 || !m.visible) continue;
      const d = Math.hypot(m.x - s.player.x, m.z - s.player.z);
      if (d >= 30) continue;
      const cur = seen.get(m.id);
      if (!cur) seen.set(m.id, { kind: m.kind, first: s.time, minD: d });
      else cur.minD = Math.min(cur.minD, d);
    }
  }
  return { s, seen, maxEmf, first: Math.min(...[...seen.values()].map(v => v.first)) };
}

describe('presença dos monstros (relato do Paulo: "quase não vi nenhum bicho")', () => {
  it('territórios ficam nas rotas/lugares visitados, longe do spawn e sem empilhar', () => {
    expect(MONSTER_TERRITORIES).toHaveLength(7);
    for (const t of MONSTER_TERRITORIES) {
      // Casa a distância segura do spawn inicial (5,20) e do diner.
      expect(Math.hypot(t.home.x - 5, t.home.z - 20), t.kind).toBeGreaterThan(50);
      expect(Math.hypot(t.home.x + 20, t.home.z - 5), t.kind).toBeGreaterThan(70);
      for (const p of t.route) {
        // Ponto de patrulha em chão livre e dentro da coleira de casa.
        expect(pointInObstacle(p.x, p.z, monsterRadius(t.kind) * .8), `${t.kind} ${p.x},${p.z}`).toBeNull();
        expect(Math.hypot(p.x - t.home.x, p.z - t.home.z), t.kind).toBeLessThanOrEqual(MONSTER_HOME_LEASH);
      }
      // Patrulha cruza a estrada (x=0) — menos o possuído, que ronda o
      // quintal da Casa dos Sussurros, longe da estrada por desenho do caso.
      if (t.kind !== 'demonio') {
        expect(Math.min(...t.route.map(p => p.x)), t.kind).toBeLessThan(0);
        expect(Math.max(...t.route.map(p => p.x)), t.kind).toBeGreaterThan(0);
      }
      // Fantasma/espírito passa a <30 m de um poste: é o gatilho dos postes
      // piscando (scene/props.tsx StreetLamps).
      if (t.kind === 'fantasma' || t.kind === 'espirito') {
        const lampD = Math.min(...t.route.flatMap(p => LAMPS.map(l => Math.hypot(p.x - l.x, p.z - l.z))));
        expect(lampD, t.kind).toBeLessThan(30);
      }
    }
    // Casas espalhadas: nenhuma dupla dividindo o mesmo ponto da estrada.
    for (let i = 0; i < MONSTER_TERRITORIES.length; i++)
      for (let j = i + 1; j < MONSTER_TERRITORIES.length; j++) {
        const a = MONSTER_TERRITORIES[i]!.home; const b = MONSTER_TERRITORIES[j]!.home;
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(40);
      }
  });

  it('ritmo coerente com andar 1,7 / correr 4,3: perseguição escapável', () => {
    expect(FEEL.WALK).toBeCloseTo(1.7); expect(FEEL.RUN).toBeCloseTo(4.3);
    for (const kind of ['fantasma', 'espirito', 'vampiro', 'demonio'] as const)
      expect(MONSTER_CHASE_SPEED[kind], kind).toBeLessThan(FEEL.RUN);
    // Lobisomem à noite é a exceção ameaçadora, mas com teto (variante inclusa).
    expect(MONSTER_CHASE_SPEED.lobisomem).toBeGreaterThan(FEEL.RUN);
    expect(MONSTER_CHASE_SPEED.lobisomem).toBeLessThan(5);
    // Arranque do vampiro passa da corrida só no burst curto de 0,6 s.
    expect(MONSTER_CHASE_SPEED.vampiro * VAMPIRE_DASH_MULTIPLIER).toBeGreaterThan(FEEL.RUN);
    for (const speed of Object.values(MONSTER_PATROL_SPEED)) expect(speed).toBeLessThanOrEqual(2);
  });

  it.each(['fantasma', 'vampiro'] as const)('correndo, o jogador escapa do %s sem levar golpe', kind => {
    const s = createGame(() => .5); s.mode = 'playing';
    const m = spawnMonster(9, kind, 5, 45, -1); m.dashCooldown = 0;
    s.monsters = [m]; s.player.x = 5; s.player.z = 60;
    for (let i = 0; i < 240; i++) // 12 s correndo para o sul pela estrada
      step(s, { forward: 1, strafe: 0, run: true, jump: false, yaw: 0 }, DT);
    expect(s.health).toBe(100);
    expect(Math.hypot(m.x - s.player.x, m.z - s.player.z)).toBeGreaterThan(20);
  });

  it('EMF reage de longe e mesmo com o fantasma invisível', () => {
    const ghostSim = createGame(() => .5); ghostSim.mode = 'playing';
    const ghost = spawnMonster(9, 'fantasma', 5, 100, -1);
    ghost.phase = Math.PI * 1.5 / 1.3; // fundo do ciclo: invisível
    ghostSim.monsters = [ghost]; ghostSim.player.x = 5; ghostSim.player.z = 60;
    step(ghostSim, still, DT);
    expect(ghost.visible).toBe(false);
    expect(ghostSim.emf).toBeGreaterThan(.25); // "SINAL DETECTADO" no HUD a 40 m

    const wolfSim = createGame(() => .5); wolfSim.mode = 'playing';
    const wolf = spawnMonster(9, 'lobisomem', 5, 100, 1);
    wolfSim.monsters = [wolf]; wolfSim.player.x = 5; wolfSim.player.z = 60;
    step(wolfSim, still, DT);
    expect(wolfSim.emf).toBeGreaterThan(0); // corpóreo também, de menos longe
    expect(wolfSim.emf).toBeLessThan(ghostSim.emf);
  });

  it('refúgio do diner: criatura perto não persegue nem ataca quem está lá', () => {
    const s = createGame(() => .5); s.mode = 'playing';
    const vamp = spawnMonster(9, 'vampiro', 0, -10, -1);
    s.monsters = [vamp]; s.player.x = -15; s.player.z = 12; // porta do diner
    let minD = Infinity;
    for (let i = 0; i < 400; i++) {
      step(s, still, DT);
      minD = Math.min(minD, Math.hypot(vamp.x - s.player.x, vamp.z - s.player.z));
    }
    expect(s.health).toBe(100);
    expect(minD).toBeGreaterThan(8);
  });

  it('jogador parado no spawn por 1 min: nenhum bicho encosta, EMF no máximo fraco', { timeout: 30000 }, () => {
    const s = createGame(() => .5); s.mode = 'playing';
    let minD = Infinity; let maxEmf = 0;
    for (let i = 0; i < 1200; i++) {
      step(s, still, DT);
      maxEmf = Math.max(maxEmf, s.emf);
      for (const m of s.monsters) minD = Math.min(minD, Math.hypot(m.x - s.player.x, m.z - s.player.z));
    }
    expect(s.health).toBe(100);
    expect(minD).toBeGreaterThan(40);
    expect(maxEmf).toBeLessThan(.25);
  });

  it('no cemitério, o espírito vem assombrar do outro lado da estrada', { timeout: 30000 }, () => {
    const s = createGame(() => .5); s.mode = 'playing';
    const spirit = s.monsters[0]!; s.monsters = [spirit];
    spirit.x = -10; spirit.z = -88; // ponto oeste da rota dele
    s.player.x = 36; s.player.z = -88; // entre as lápides
    let minD = Infinity;
    for (let i = 0; i < 900; i++) {
      step(s, still, DT);
      minD = Math.min(minD, Math.hypot(spirit.x - s.player.x, spirit.z - s.player.z));
    }
    expect(minD).toBeLessThan(12); // chegou ao anel de assombrar
    expect(s.health).toBe(100); // sem investigação, assombra sem atacar
    expect(s.emf).toBeGreaterThan(.5);
  });

  it('no celeiro, o lobisomem vem assombrar do outro lado da estrada', { timeout: 30000 }, () => {
    const s = createGame(() => .5); s.mode = 'playing';
    const wolf = s.monsters[1]!; s.monsters = [wolf];
    wolf.x = -10; wolf.z = 134; // ponto oeste da rota dele
    s.player.x = 60; s.player.z = 140; // porta do celeiro
    let minD = Infinity;
    for (let i = 0; i < 1200; i++) {
      step(s, still, DT);
      minD = Math.min(minD, Math.hypot(wolf.x - s.player.x, wolf.z - s.player.z));
    }
    expect(minD).toBeLessThan(12);
    expect(s.health).toBe(100);
  });

  it('andando para o sul pela estrada, encontra 2+ criaturas em 2,5 min', { timeout: 90000 }, () => {
    const { seen, first, maxEmf } = roadSurvey(0, 150);
    // Medido: fantasma do motel ~13 s, lobisomem ~75 s, vampiro do posto
    // ~105 s, fantasma do cruzamento ~137 s.
    expect(seen.size).toBeGreaterThanOrEqual(2);
    expect(first).toBeLessThan(30);
    expect(maxEmf).toBeGreaterThan(.5);
  });

  it('andando para o norte pela estrada, encontra 2+ criaturas em 2,5 min', { timeout: 90000 }, () => {
    const { seen, first, maxEmf } = roadSurvey(Math.PI, 150);
    // Medido: espírito do cemitério ~53 s, vampiro da cidade ~58 s.
    expect(seen.size).toBeGreaterThanOrEqual(2);
    expect(first).toBeLessThan(75);
    expect(maxEmf).toBeGreaterThan(.5);
  });
});
