// Grama de verdade + manchas de chão (desenho).
//
// Tufos instanciados (1 lâmina = 1 triângulo, 9 por tufo) agrupados em
// células de 48 m: só os chunks a até ~105 m do jogador ficam ligados,
// então o celular desenha ~2 mil tufos (~18 mil tris) em vez dos ~9 mil
// do mapa inteiro. O balanço do vento é no vertex shader (uniform de
// tempo, fase pela posição da instância) — custo zero de CPU por quadro.
// Cores noturnas: base verde-fechada, ponta pálida pegando o luar, parte
// dos tufos secos/amarelados. Posições vêm de sim/grass.ts.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, InstancedMesh,
  MeshStandardMaterial, Object3D,
} from 'three';
import { terrainHeight } from '../sim/content';
import {
  GRASS_VIEW_RADIUS, chunkByCell, grassTufts, groundPatches,
  type GroundPatch, type Tuft,
} from '../sim/grass';
import { seeded } from '../sim/world';
import { useGame } from '../store';
import type { Palette } from './palette';

const BLADES = 9;

/** Geometria de um tufo unitário (altura 1, base no chão): lâminas
 *  triangulares inclinadas p/ fora, cor em gradiente base→ponta. */
function tuftGeometry() {
  const positions: number[] = [];
  const colors: number[] = [];
  const normals: number[] = [];
  for (let i = 0; i < BLADES; i++) {
    const angle = (i / BLADES) * Math.PI * 2 + seeded(i + 7) * .8;
    const lean = .18 + seeded(i + 13) * .4; // quanto a ponta tomba p/ fora
    const height = .72 + seeded(i + 17) * .28;
    const width = .055 + seeded(i + 19) * .035;
    const cx = Math.cos(angle); const cz = Math.sin(angle);
    const px = -cz * width; const pz = cx * width;
    const bx = cx * .16; const bz = cz * .16;
    // base esquerda, base direita, ponta
    positions.push(bx - px, 0, bz - pz, bx + px, 0, bz + pz,
      bx + cx * lean, height, bz + cz * lean);
    // gradiente: base escura (sombra do mato), ponta clara (luar)
    colors.push(.32, .38, .3, .32, .38, .3, 1.05, 1.1, .92);
    for (let k = 0; k < 3; k++) normals.push(cx * .4, .9, cz * .4);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geo.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  return geo;
}

type Chunk<T> = { centerX: number; centerZ: number; items: T[] };

/** Liga/desliga chunks pela distância ao jogador (checagem espaçada). */
function useChunkVisibility<T>(chunks: Chunk<T>[]) {
  const refs = useRef<(InstancedMesh | null)[]>([]);
  const timer = useRef(1);
  useFrame((_, dt) => {
    timer.current += dt;
    if (timer.current < .3) return;
    timer.current = 0;
    const player = useGame.getState().sim.player;
    chunks.forEach((chunk, i) => {
      const mesh = refs.current[i];
      if (!mesh) return;
      mesh.visible = Math.hypot(chunk.centerX - player.x, chunk.centerZ - player.z)
        < GRASS_VIEW_RADIUS + 34;
    });
  });
  return refs;
}

export function Grass({ palette: p }: { palette: Palette }) {
  const chunks = useMemo(() => chunkByCell(grassTufts()), []);
  const geometry = useMemo(tuftGeometry, []);
  const material = useMemo(() => {
    const mat = new MeshStandardMaterial({
      color: 0xffffff, vertexColors: true, roughness: 1, metalness: 0,
      side: DoubleSide, envMapIntensity: .25,
    });
    // Vento: a ponta (y alto) balança, a base fica presa. Fase e direção
    // variam pela posição da instância p/ não balançar tudo junto.
    mat.onBeforeCompile = shader => {
      shader.uniforms['uTime'] = { value: 0 };
      mat.userData['shader'] = shader;
      shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec2 ipos = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
          float sway = sin(uTime * 1.7 + ipos.x * .35 + ipos.y * .23)
                     + .55 * sin(uTime * 3.1 + ipos.x * .9 - ipos.y * .6);
          float bend = position.y * position.y;
          transformed.x += sway * .055 * bend;
          transformed.z += sway * .032 * bend;
        #endif`,
      );
    };
    return mat;
  }, []);
  useFrame(({ clock }) => {
    const shader = material.userData['shader'] as { uniforms: Record<string, { value: number }> } | undefined;
    const uniform = shader?.uniforms['uTime'];
    if (uniform) uniform.value = clock.elapsedTime;
  });
  useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);
  const refs = useChunkVisibility(chunks);

  // matriz + cor de cada tufo, uma vez por chunk
  const fills = useMemo(() => chunks.map(chunk => (mesh: InstancedMesh | null) => {
    if (!mesh || mesh.userData['filled']) return;
    mesh.userData['filled'] = true;
    const dummy = new Object3D();
    const green = p.leaves.clone().lerp(p.pine, .45);
    const dry = p.dust.clone().lerp(p.leaves, .35);
    const color = new Color();
    chunk.items.forEach((tuft: Tuft, i) => {
      dummy.position.set(tuft.x, terrainHeight(tuft.x, tuft.z) - .03, tuft.z);
      dummy.rotation.set(0, tuft.rot, 0);
      dummy.scale.set(tuft.r * 2.1, tuft.h, tuft.r * 2.1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      color.copy(green).lerp(dry, tuft.dry)
        .multiplyScalar(.75 + seeded(i + chunk.centerX) * .5);
      mesh.setColorAt(i, color);
    });
    mesh.count = chunk.items.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }), [chunks, p]);

  return <>{chunks.map((chunk, i) =>
    <instancedMesh key={i} ref={mesh => { refs.current[i] = mesh; fills[i]?.(mesh); }}
      args={[geometry, material, Math.max(1, chunk.items.length)]}
      frustumCulled receiveShadow />)}</>;
}

/** Manchas de terra/capim seco/cascalho sobre o chão (mesmo LOD). */
export function GroundPatches({ palette: p }: { palette: Palette }) {
  const chunks = useMemo(() => chunkByCell(groundPatches()), []);
  const refs = useChunkVisibility(chunks);
  const fills = useMemo(() => chunks.map(chunk => (mesh: InstancedMesh | null) => {
    if (!mesh || mesh.userData['filled']) return;
    mesh.userData['filled'] = true;
    const dummy = new Object3D();
    const tones = [
      p.wood.clone().multiplyScalar(.62), // terra escura úmida
      p.dust.clone().lerp(p.leaves, .45).multiplyScalar(.8), // capim seco
      p.stone.clone().multiplyScalar(.85), // cascalho claro
    ];
    const color = new Color();
    chunk.items.forEach((patch: GroundPatch, i) => {
      dummy.position.set(patch.x, terrainHeight(patch.x, patch.z) + .015, patch.z);
      dummy.rotation.set(-Math.PI / 2, 0, patch.rot);
      dummy.scale.set(patch.r, patch.r * (.55 + seeded(i + 3) * .5), 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      color.copy(tones[patch.kind] ?? tones[0]!).multiplyScalar(.8 + seeded(i + 9) * .4);
      mesh.setColorAt(i, color);
    });
    mesh.count = chunk.items.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }), [chunks, p]);

  return <>{chunks.map((chunk, i) =>
    <instancedMesh key={i} ref={mesh => { refs.current[i] = mesh; fills[i]?.(mesh); }}
      args={[undefined, undefined, Math.max(1, chunk.items.length)]} frustumCulled receiveShadow>
      <circleGeometry args={[1, 9]} />
      <meshStandardMaterial roughness={1} envMapIntensity={.25}
        polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
    </instancedMesh>)}</>;
}
