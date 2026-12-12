// Fase 3 — peças procedurais compartilhadas dos personagens.
//
// Em vez de caixas (o visual antigo, "feio" segundo o dono), os corpos são
// montados com elipsoides (esferas escaladas), segmentos afunilados
// (cilindros) e espinhos (cones): silhueta orgânica com geometria leve.
// Dentes/garras/pelos repetidos vão num único InstancedMesh por grupo para
// não explodir o número de draw calls no celular.
import { useEffect, useRef } from 'react';
import { Color, InstancedMesh, Object3D } from 'three';

export type Vec3 = [number, number, number];
type Mat = {
  color: Color | number; rough?: number; metal?: number;
  emissive?: Color | number; ei?: number; opacity?: number; flat?: boolean;
  /** Força do reflexo de ambiente (IBL). Padrão contido p/ a noite não lavar. */
  env?: number;
};
function materialProps(m: Mat) {
  return {
    color: m.color, roughness: m.rough ?? .85, metalness: m.metal ?? 0,
    envMapIntensity: m.env ?? .5,
    ...(m.emissive !== undefined ? { emissive: m.emissive, emissiveIntensity: m.ei ?? 1 } : {}),
    ...(m.opacity !== undefined ? { transparent: true, opacity: m.opacity, depthWrite: m.opacity > .6 } : {}),
    flatShading: m.flat ?? false,
  };
}

/** Elipsoide: esfera unitária escalada — cabeça, peito, ombros, focinho… */
export function Ball({ pos = [0, 0, 0], scale, rot = [0, 0, 0], shadow = false, ...mat }:
  Mat & { pos?: Vec3; scale: Vec3; rot?: Vec3; shadow?: boolean }) {
  return <mesh position={pos} rotation={rot} scale={scale} castShadow={shadow}>
    <sphereGeometry args={[1, 14, 11]} /><meshStandardMaterial {...materialProps(mat)} />
  </mesh>;
}

/** Segmento de membro: nasce na junta (origem) e desce -Y afunilando. */
export function Seg({ len, r1, r2, pos = [0, 0, 0], rot = [0, 0, 0], shadow = false, ...mat }:
  Mat & { len: number; r1: number; r2: number; pos?: Vec3; rot?: Vec3; shadow?: boolean }) {
  return <group position={pos} rotation={rot}>
    <mesh position={[0, -len / 2, 0]} castShadow={shadow}>
      <cylinderGeometry args={[r2, r1, len, 10]} /><meshStandardMaterial {...materialProps(mat)} />
    </mesh>
    <mesh scale={[r1, r1 * .92, r1]} castShadow={shadow}>
      <sphereGeometry args={[1, 12, 9]} /><meshStandardMaterial {...materialProps(mat)} />
    </mesh>
  </group>;
}

/** Cone/espinho apontando +Y por padrão (presas, garras, orelhas, pelos). */
export function Spike({ pos = [0, 0, 0], rot = [0, 0, 0], len, r, ...mat }:
  Mat & { pos?: Vec3; rot?: Vec3; len: number; r: number }) {
  return <mesh position={pos} rotation={rot}>
    <coneGeometry args={[r, len, 7]} /><meshStandardMaterial {...materialProps(mat)} />
  </mesh>;
}

export type InstanceItem = { pos: Vec3; rot?: Vec3; scale: Vec3 };
/** Muitas cópias da mesma peça (dentes, garras, pelos) em 1 draw call. */
export function Spikes({ items, ...mat }: Mat & { items: InstanceItem[] }) {
  const ref = useRef<InstancedMesh>(null);
  useEffect(() => {
    const mesh = ref.current; if (!mesh) return;
    const dummy = new Object3D();
    items.forEach((item, i) => {
      dummy.position.set(...item.pos);
      dummy.rotation.set(...(item.rot ?? [0, 0, 0]));
      dummy.scale.set(...item.scale);
      dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.count = items.length; mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [items]);
  return <instancedMesh ref={ref} args={[undefined, undefined, Math.max(1, items.length)]}>
    <coneGeometry args={[1, 1, 6]} /><meshStandardMaterial {...materialProps(mat)} />
  </instancedMesh>;
}

/** Olho brilhante (esfera emissiva) — o que vende a criatura no escuro. */
export function Eye({ pos, r = .045, color }: { pos: Vec3; r?: number; color: Color | number }) {
  return <mesh position={pos}>
    <sphereGeometry args={[r, 8, 6]} />
    <meshStandardMaterial color={color} emissive={color} emissiveIntensity={4.2} roughness={.3} envMapIntensity={.4} />
  </mesh>;
}

/** Interpolação suave de ângulo (poses sem tranco). */
export function dampAngle(current: number, target: number, rate: number, dt: number) {
  const delta = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return current + delta * (1 - Math.exp(-rate * dt));
}
export function damp(current: number, target: number, rate: number, dt: number) {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}
