import { describe, expect, it } from 'vitest';
import { cameraOffsetDrag, decayCameraOffset, joystickVector, lookDrag, mergeMoveInput, CAMERA_OFFSET_LIMITS } from './input';

describe('Controles de toque', () => {
  it('arrastar para cima move para frente e para a direita move para a direita', () => {
    expect(joystickVector(0, -56)).toEqual({ forward: 1, strafe: 0, run: true });
    expect(joystickVector(28, 0)).toEqual({ forward: -0, strafe: .5, run: false });
  });
  it('limita a diagonal e combina teclado e joystick sem exceder a velocidade', () => {
    const stick = joystickVector(56, -56);
    expect(Math.hypot(stick.forward, stick.strafe)).toBeCloseTo(1);
    const merged = mergeMoveInput(1, 1, 1, 1);
    expect(Math.hypot(merged.forward, merged.strafe)).toBeCloseTo(1);
  });
});

describe('Olhar ao redor (Fase 1)', () => {
  it('a pé, arrastar para a direita gira o olhar e o pitch tem limite', () => {
    const r = lookDrag(0, .12, 100, 0);
    expect(r.yaw).toBeCloseTo(-.75);
    expect(lookDrag(0, .12, 0, 10000).pitch).toBe(.7);
    expect(lookDrag(0, .12, 0, -10000).pitch).toBe(-.25);
  });
  it('dirigindo, o arraste desloca a câmera com limite (não gira o carro)', () => {
    const r = cameraOffsetDrag(0, 0, -100, 40);
    expect(r.yaw).toBeCloseTo(.75);
    expect(r.pitch).toBeCloseTo(.2);
    expect(cameraOffsetDrag(0, 0, -100000, 0).yaw).toBe(CAMERA_OFFSET_LIMITS.yaw);
    expect(cameraOffsetDrag(0, 0, 100000, 0).yaw).toBe(-CAMERA_OFFSET_LIMITS.yaw);
  });
  it('ao soltar, o offset volta suavemente para zero', () => {
    const r = decayCameraOffset(1, .4, .5);
    expect(r.yaw).toBeGreaterThan(0); expect(r.yaw).toBeLessThan(1);
    expect(decayCameraOffset(1, .4, 10)).toEqual({ yaw: 0, pitch: 0 });
    expect(decayCameraOffset(0, 0, .016)).toEqual({ yaw: 0, pitch: 0 });
  });
});
