import { describe, expect, it } from 'vitest';
import {
  CAMERA_OBSTACLES, CAMERA_PARAMS, ceilingForInterior, createCameraRig,
  createMoveYawState, fovForAspect, movementInputYaw, recenterYaw, smoothDampVec, stepCamera,
  type CameraInput, type CameraRig, type Vec3,
} from './camera';
import { terrainHeight } from './content';
import { interiorAt, pointInObstacle, specOf, type Obstacle } from './world';

// Câmera GTA: enquadramento atrás do ombro, atraso elástico, mira por cima
// do ombro, colisão de braço, interior sem teto atravessado, carro e
// recentralização. Tudo matemática pura — roda sem renderizar nada.
// obstacles: undefined = colisores reais do mundo (interiores de verdade).
const base = (over: Omit<Partial<CameraInput>, 'obstacles'> & { obstacles?: Obstacle[] | undefined } = {}): CameraInput => {
  const { obstacles, ...rest } = over;
  return {
    target: { x: 0, z: 20 }, groundY: 0, yaw: Math.PI, pitch: .12,
    driving: false, aspect: 2.2, ...rest,
    ...(obstacles === undefined && 'obstacles' in over ? {} : { obstacles: obstacles ?? [] }),
  };
};
const run = (rig: CameraRig, input: CameraInput, seconds: number, dt = 1 / 60) => {
  let out = stepCamera(rig, input, dt);
  for (let t = dt; t < seconds; t += dt) out = stepCamera(rig, input, dt);
  return out;
};
const distXZ = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);

describe('Câmera GTA — enquadramento a pé', () => {
  it('atrás do ombro: perto, deslocada p/ direita, olhar paralelo à mira', () => {
    const rig = createCameraRig();
    const out = run(rig, base(), 2);
    // Braço curto (antes 7,5 m): personagem grande na tela do celular.
    expect(distXZ(out.position, { x: 0, z: 20 })).toBeGreaterThan(3.6);
    expect(distXZ(out.position, { x: 0, z: 20 })).toBeLessThan(5.1);
    expect(out.position.y).toBeGreaterThan(2); // altura de ombro+, não de vigilância
    expect(out.position.y).toBeLessThan(2.9);
    // Yaw π = olhando p/ -z: câmera atrás (+z) e à direita (+x) do Mercer,
    // que fica à esquerda do centro; foco alinhado com a câmera (mira reta).
    expect(out.position.z).toBeGreaterThan(20);
    expect(out.position.x).toBeGreaterThan(.5);
    expect(out.focus.z).toBeLessThan(20);
    expect(Math.abs(out.focus.x - out.position.x)).toBeLessThan(.15);
    expect(out.fov).toBeCloseTo(CAMERA_PARAMS.foot.fov, 0);
  });

  it('pitch do arraste sobe/desce a câmera sem entrar no chão', () => {
    const low = run(createCameraRig(), base({ pitch: -.25 }), 2);
    expect(low.position.y).toBeGreaterThanOrEqual(.5);
    expect(low.position.y).toBeLessThan(CAMERA_PARAMS.foot.height);
    const high = run(createCameraRig(), base({ pitch: .7 }), 2);
    expect(high.position.y).toBeGreaterThan(CAMERA_PARAMS.foot.height + .8);
    expect(high.focus.y).toBeLessThan(low.focus.y);
  });

  it('FOV abre em tela estreita e mantém na horizontal do celular', () => {
    expect(fovForAspect(62, 2.2)).toBe(62);
    expect(fovForAspect(62, 16 / 9)).toBe(62);
    expect(fovForAspect(62, 1)).toBeGreaterThan(62);
    expect(fovForAspect(62, 1)).toBeLessThanOrEqual(80);
    expect(fovForAspect(62, .5)).toBe(80);
    expect(fovForAspect(50, 1)).toBeGreaterThan(50);
  });
});

describe('Câmera GTA — suavização elástica', () => {
  it('yaw tem atraso (não gira rígido com o arraste) e assenta no alvo', () => {
    const rig = createCameraRig();
    run(rig, base({ yaw: 0 }), 1);
    stepCamera(rig, base({ yaw: 1.2 }), 1 / 60);
    expect(rig.yaw).toBeGreaterThan(0);
    expect(rig.yaw).toBeLessThan(.35); // um quadro só não teleporta o olhar
    run(rig, base({ yaw: 1.2 }), 1.5);
    expect(Math.abs(rig.yaw - 1.2)).toBeLessThan(.02);
  });

  it('mesmo resultado a 30 e 120 fps (independente de frame rate)', () => {
    const slow = createCameraRig(); const fast = createCameraRig();
    run(slow, base({ yaw: 0 }), 1, 1 / 30); run(fast, base({ yaw: 0 }), 1, 1 / 120);
    run(slow, base({ yaw: 1 }), .5, 1 / 30); run(fast, base({ yaw: 1 }), .5, 1 / 120);
    expect(Math.abs(slow.yaw - fast.yaw)).toBeLessThan(.03);
    expect(distXZ(slow.pos, fast.pos)).toBeLessThan(.3);
  });

  it('smoothDamp não passa do alvo e converge', () => {
    const pos: Vec3 = { x: 0, y: 0, z: 0 }; const vel: Vec3 = { x: 0, y: 0, z: 0 };
    let prev = 0;
    for (let i = 0; i < 90; i++) {
      smoothDampVec(pos, vel, { x: 10, y: 0, z: 0 }, .15, 1 / 60);
      expect(pos.x).toBeGreaterThanOrEqual(prev - 1e-9);
      expect(pos.x).toBeLessThanOrEqual(10);
      prev = pos.x;
    }
    expect(pos.x).toBeGreaterThan(9.9);
  });

  it('dt inválido não envenena a câmera; teleporte nasce enquadrado', () => {
    const rig = createCameraRig();
    run(rig, base(), 1);
    const out = stepCamera(rig, base(), Number.NaN);
    expect(Number.isFinite(out.position.x + out.position.y + out.position.z)).toBe(true);
    const teleported = stepCamera(rig, base({ target: { x: 100, z: -100 } }), 1 / 60);
    expect(distXZ(teleported.position, { x: 100, z: -100 })).toBeLessThan(5);
  });
});

describe('Câmera GTA — mira por cima do ombro', () => {
  it('segurar aproxima, desloca e fecha o FOV; soltar volta suave', () => {
    const rig = createCameraRig();
    const free = run(rig, base(), 2);
    const freeDist = distXZ(free.position, { x: 0, z: 20 });
    // Primeiro quadro da mira: blend parcial, sem corte seco.
    const first = stepCamera(rig, base({ aiming: 1 }), 1 / 60);
    expect(rig.aimBlend).toBeGreaterThan(0);
    expect(rig.aimBlend).toBeLessThan(.3);
    expect(distXZ(first.position, { x: 0, z: 20 })).toBeGreaterThan(3.4);
    const aiming = run(rig, base({ aiming: 1 }), 1);
    expect(distXZ(aiming.position, { x: 0, z: 20 })).toBeLessThan(2.7);
    expect(aiming.position.x).toBeGreaterThan(.85); // mais por cima do ombro
    expect(aiming.fov).toBeLessThan(54);
    expect(aiming.fov).toBeLessThan(free.fov);
    const back = run(rig, base({ aiming: 0 }), 1.5);
    expect(distXZ(back.position, { x: 0, z: 20 })).toBeCloseTo(freeDist, 0);
    expect(back.fov).toBeGreaterThan(58);
  });
});

describe('Câmera GTA — colisão de braço', () => {
  const wall: Obstacle = { kind: 'box', x: 0, z: -2, hw: 5, hd: .15, yaw: 0, label: 'parede' };
  const facingWall = (over: Partial<CameraInput> = {}) =>
    base({ target: { x: 0, z: 0 }, yaw: 0, obstacles: [wall], ...over });

  it('parede atrás encurta o braço: câmera não entra na parede', () => {
    const rig = createCameraRig();
    const out = run(rig, facingWall(), 2);
    expect(out.position.z).toBeGreaterThan(-1.85); // face da parede
    expect(pointInObstacle(out.position.x, out.position.z, 0, [wall])).toBeNull();
    expect(distXZ(out.position, { x: 0, z: 0 })).toBeLessThan(2.4);
    expect(out.position.y).toBeGreaterThan(1.4); // não despenca na cabeça
  });

  it('encurta rápido ao encostar e volta devagar ao sair (sem pop)', () => {
    const rig = createCameraRig();
    run(rig, facingWall({ obstacles: [] }), 2); // braço cheio, atrás da parede
    for (let i = 0; i < 3; i++) stepCamera(rig, facingWall(), 1 / 60);
    expect(rig.pos.z).toBeGreaterThan(-1.85); // já saiu de dentro da parede
    run(rig, facingWall(), 1);
    const short = distXZ(rig.pos, { x: 0, z: 0 });
    stepCamera(rig, facingWall({ obstacles: [] }), 1 / 60);
    expect(distXZ(rig.pos, { x: 0, z: 0 })).toBeLessThan(short + .5); // sem salto
    run(rig, facingWall({ obstacles: [] }), 2);
    expect(distXZ(rig.pos, { x: 0, z: 0 })).toBeGreaterThan(3.7); // voltou
  });

  it('obstáculo baixo não colapsa a câmera; parede/árvore bloqueiam', () => {
    const labels = new Set(CAMERA_OBSTACLES.map(o => o.label));
    for (const low of ['cerca', 'lápide', 'móvel', 'pedra', 'carro abandonado'])
      expect(labels.has(low), low).toBe(false);
    expect(labels.has('árvore')).toBe(true);
    expect(labels.has('diner')).toBe(true); // paredes dos interiores
  });
});

describe('Câmera GTA — interiores', () => {
  it('dentro do diner: braço curto, FOV aberto, abaixo do teto', () => {
    const spec = specOf('diner');
    const groundY = terrainHeight(spec.x, -4);
    const rig = createCameraRig();
    const out = run(rig, base({
      target: { x: spec.x, z: -4 }, groundY, interior: spec, obstacles: undefined,
    }), 2);
    expect(distXZ(out.position, { x: spec.x, z: -4 })).toBeLessThan(3.5);
    expect(out.position.y).toBeLessThan(groundY + ceilingForInterior('diner') - .15);
    expect(out.fov).toBeGreaterThan(62);
  });

  it('trailer (teto baixo de 2,32 m): câmera nunca atravessa o teto', () => {
    const spec = specOf('trailer');
    expect(interiorAt(spec.x, spec.z)?.id).toBe('trailer');
    const groundY = terrainHeight(spec.x, spec.z);
    const rig = createCameraRig();
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const out = run(rig, base({
        target: { x: spec.x, z: spec.z }, groundY, yaw, interior: spec, obstacles: undefined,
      }), 1.5);
      expect(out.position.y).toBeLessThanOrEqual(groundY + 2.32 - .15);
      expect(out.position.y).toBeGreaterThan(groundY + .5);
    }
  });

  it('entrar/sair do interior é transição, não corte', () => {
    const spec = specOf('diner');
    const rig = createCameraRig();
    run(rig, base(), 2); // rua, braço cheio
    const first = stepCamera(rig, base({ interior: spec }), 1 / 60);
    expect(distXZ(first.position, { x: 0, z: 20 })).toBeGreaterThan(3.4);
    const inside = run(rig, base({ interior: spec }), 2);
    expect(distXZ(inside.position, { x: 0, z: 20 })).toBeLessThan(3.5);
    const out = run(rig, base({ interior: null }), 2);
    expect(distXZ(out.position, { x: 0, z: 20 })).toBeGreaterThan(3.7);
  });
});

describe('Câmera GTA — dirigindo', () => {
  const driving = (over: Partial<CameraInput> = {}) =>
    base({ driving: true, carSpeed: 0, ...over });

  it('atrás do carro, centrada; velocidade afasta e abre o FOV', () => {
    const rig = createCameraRig();
    const stopped = run(rig, driving(), 2.5);
    expect(distXZ(stopped.position, { x: 0, z: 20 })).toBeGreaterThan(7.8);
    expect(distXZ(stopped.position, { x: 0, z: 20 })).toBeLessThan(9.2);
    expect(Math.abs(stopped.position.x)).toBeLessThan(.3); // sem offset de ombro
    expect(stopped.position.y).toBeGreaterThan(2.8);
    const stoppedY = stopped.position.y; const stoppedFov = stopped.fov;
    const fast = run(rig, driving({ carSpeed: 28 }), 2.5);
    expect(distXZ(fast.position, { x: 0, z: 20 })).toBeGreaterThan(10.5);
    expect(fast.fov).toBeGreaterThan(stoppedFov + 5);
    expect(fast.position.y).toBeGreaterThan(stoppedY);
  });

  it('curva: yaw da câmera balança com atraso maior que a pé', () => {
    const rig = createCameraRig();
    run(rig, driving({ yaw: 0, carSpeed: 20 }), 2);
    stepCamera(rig, driving({ yaw: .8, carSpeed: 20 }), 1 / 60);
    expect(rig.yaw).toBeGreaterThan(0);
    expect(rig.yaw).toBeLessThan(.12); // não acompanha rígido o volante
    run(rig, driving({ yaw: .8, carSpeed: 20 }), 2);
    expect(Math.abs(rig.yaw - .8)).toBeLessThan(.03);
  });

  it('entrar/sair do carro desliza o enquadramento, sem corte', () => {
    const rig = createCameraRig();
    run(rig, base(), 2);
    const entering = stepCamera(rig, driving(), 1 / 60);
    expect(distXZ(entering.position, { x: 0, z: 20 })).toBeLessThan(5.2);
    const inCar = run(rig, driving(), 2.5);
    expect(distXZ(inCar.position, { x: 0, z: 20 })).toBeGreaterThan(7.8);
    const exiting = stepCamera(rig, base(), 1 / 60);
    expect(distXZ(exiting.position, { x: 0, z: 20 })).toBeGreaterThan(6.5);
    const onFoot = run(rig, base(), 2.5);
    expect(distXZ(onFoot.position, { x: 0, z: 20 })).toBeLessThan(5.1);
  });
});

describe('Câmera GTA — recentralização ao andar', () => {
  it('alinhamento gentil: passo pequeno por quadro, converge em segundos', () => {
    const first = recenterYaw(0, .6, 1 / 60);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(.02);
    let yaw = 0;
    for (let i = 0; i < 180; i++) yaw = recenterYaw(yaw, .6, 1 / 60);
    expect(Math.abs(yaw - .6)).toBeLessThan(.05);
  });

  it('não luta com o jogador: andar de costas/de lado não recentraliza', () => {
    expect(recenterYaw(0, 2.5, 1 / 60)).toBe(0);
    expect(recenterYaw(0, Math.PI / 2, 1 / 60)).toBe(0);
    expect(recenterYaw(0, .005, 1 / 60)).toBe(0); // zona morta
  });

  it('atravessa a emenda ±π pelo caminho curto', () => {
    expect(recenterYaw(3.1, -3.1, 1 / 60)).toBeGreaterThan(3.1);
    expect(recenterYaw(-3.1, 3.1, 1 / 60)).toBeLessThan(-3.1);
  });
});

describe('Câmera GTA — olhar ao redor sem virar o personagem (toque)', () => {
  // Rumo do personagem = inputYaw + ângulo do joystick (convenção do engine).
  const heading = (inputYaw: number, forward: number, strafe: number) =>
    inputYaw - Math.atan2(strafe, forward);

  it('arrastar a câmera andando não muda o rumo; recentralizar também não', () => {
    const state = createMoveYawState();
    // Empurra p/ frente com a câmera em yaw 0: rumo 0.
    expect(heading(movementInputYaw(state, 0, 1, 0), 1, 0)).toBeCloseTo(0);
    // Arrasta p/ olhar 90° p/ o lado segurando o joystick: rumo continua 0.
    expect(heading(movementInputYaw(state, Math.PI / 2, 1, 0), 1, 0)).toBeCloseTo(0);
    // Câmera recentraliza de volta: rumo continua 0 (sem espiral).
    expect(heading(movementInputYaw(state, 0, 1, 0), 1, 0)).toBeCloseTo(0);
  });

  it('joystick diagonal + recentralizar + centrar o dedo = segue reto', () => {
    const state = createMoveYawState();
    const diag = Math.SQRT1_2;
    const h1 = heading(movementInputYaw(state, 0, diag, diag), diag, diag);
    expect(h1).toBeCloseTo(-Math.PI / 4);
    // Câmera recentralizou atrás do personagem (yaw = rumo).
    expect(heading(movementInputYaw(state, h1, diag, diag), diag, diag)).toBeCloseTo(h1);
    // Centra o dedo de uma vez: não vira de volta, segue no mesmo rumo.
    expect(heading(movementInputYaw(state, h1, 1, 0), 1, 0)).toBeCloseTo(h1);
    // Centrar aos poucos também não dá salto de rumo.
    const state2 = createMoveYawState();
    movementInputYaw(state2, 0, diag, diag);
    let prev = h1;
    for (const strafe of [.6, .45, .3, .15, 0]) {
      const h = heading(movementInputYaw(state2, h1, 1, strafe), 1, strafe);
      expect(Math.abs(h - prev)).toBeLessThan(.2);
      prev = h;
    }
    expect(prev).toBeCloseTo(h1, 1);
  });

  it('virar é pelo joystick relativo à tela; parar reseta a base', () => {
    const state = createMoveYawState();
    movementInputYaw(state, 0, 1, 0);
    // Empurra p/ direita da tela: vira p/ direita a partir da câmera.
    const diag = Math.SQRT1_2;
    expect(heading(movementInputYaw(state, 0, diag, diag), diag, diag)).toBeCloseTo(-Math.PI / 4);
    // Solta o joystick, gira a câmera parado e empurra de novo: rumo novo.
    movementInputYaw(state, 1, 0, 0);
    expect(heading(movementInputYaw(state, 1, 1, 0), 1, 0)).toBeCloseTo(1);
  });
});
