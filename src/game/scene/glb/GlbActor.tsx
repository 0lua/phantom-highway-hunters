// Ator GLB: carrega o modelo registrado (models.ts), normaliza (altura,
// centro, pés no chão, yaw), gera skinning em runtime (skin.ts) e expõe
// pose(p) + sockets. Deve ser montado dentro de <GlbBoundary> com o
// procedural de reserva — este componente suspende enquanto carrega e
// lança se o GLB falhar; a fronteira contém os dois casos.
//
// Múltiplas instâncias do mesmo ator compartilham a geometria preparada
// (cache por URL+altura+yaw); cada instância tem esqueleto próprio e só
// clona materiais quando há mutação (tint, fade via setOpacity).
// Geometrias do cache não são descartadas no unmount (são compartilhadas e
// limitadas ao registro); materiais clonados são.
import {
  forwardRef, Fragment, use, useEffect, useImperativeHandle, useMemo, type ReactNode,
} from 'react';
import { createPortal } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import {
  Bone, BufferAttribute, BufferGeometry, Color, Float32BufferAttribute, Group, Matrix4, Mesh,
  MeshStandardMaterial, Object3D, Skeleton, SkinnedMesh, SRGBColorSpace, Vector3,
  type Material, type Object3DEventMap,
} from 'three';
import {
  glbConfig, loadGlbUrl, resolveGlbUrl,
  type ActorId, type GlbModelConfig, type SocketName,
} from './models';
import {
  applyPose, boneRestPositions, diffuseSkinWeights, floatAttributeValues,
  normalizeTransform, uncrossLegs, BONE_ORDER, BONE_PARENT,
  type BoneName, type GlbPose,
} from './skin';
import { buildLegsGeometry, cropLegTriangles } from './legs';

export type GlbActorHandle = {
  /** Aplica a pose normalizada (ver GlbPose em skin.ts). */
  pose: (p: GlbPose) => void;
  /** Opacidade 0..1 (fade). Exige material mutável — liga sozinho. */
  setOpacity: (v: number) => void;
  /** Sockets para pendurar armas/itens (mão direita, costas, cabeça…). */
  sockets: Record<SocketName, Object3D>;
  group: Group;
};

type PreparedPart = {
  geometry: Mesh['geometry'];
  material: Material | Material[];
  /** true = skinIndex/skinWeight já vêm prontos (pernas reconstruídas). */
  hasSkin?: boolean;
};
type Prepared = { parts: PreparedPart[]; size: [number, number, number] };

const preparedCache = new Map<string, Prepared>();

function prepareModel(scene: Object3D, cfg: GlbModelConfig, cacheKey: string): Prepared {
  const cached = preparedCache.get(cacheKey);
  if (cached) return cached;

  scene.updateMatrixWorld(true);
  const yaw = new Matrix4().makeRotationY(cfg.yawOffset);
  const meshes: Mesh[] = [];
  scene.traverse(obj => {
    const mesh = obj as Mesh;
    if (mesh.isMesh && mesh.geometry?.attributes['position']) meshes.push(mesh);
  });
  if (!meshes.length) throw new Error('GLB sem malhas renderizáveis');

  // Caixa envolvente exata já girada pelo yawOffset (vértice a vértice).
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  const v = new Vector3();
  for (const mesh of meshes) {
    const pos = mesh.geometry.attributes['position']!;
    const m = yaw.clone().multiply(mesh.matrixWorld);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m);
      if (v.x < min[0]) min[0] = v.x;
      if (v.y < min[1]) min[1] = v.y;
      if (v.z < min[2]) min[2] = v.z;
      if (v.x > max[0]) max[0] = v.x;
      if (v.y > max[1]) max[1] = v.y;
      if (v.z > max[2]) max[2] = v.z;
    }
  }
  const norm = normalizeTransform(min, max, {
    height: cfg.height,
    ...(cfg.fitLength !== undefined ? { fitLength: cfg.fitLength } : {}),
  });
  // p' = scale * (yaw * p - subtract): pés no chão, centrado, altura alvo.
  const normalize = new Matrix4().makeScale(norm.scale, norm.scale, norm.scale)
    .multiply(new Matrix4().makeTranslation(-norm.subtract[0], -norm.subtract[1], -norm.subtract[2]))
    .multiply(yaw);

  const skinned = cfg.skinned !== false;
  let legsRemoved = 0;
  const parts: PreparedPart[] = meshes.map(mesh => {
    const geometry = mesh.geometry.clone();
    // Desquantiza antes de transformar: posição int16 normalizada
    // estouraria (wrap p/ negativo) ao receber coordenadas em metros
    // > 1 — era a figura deformada/cone dos prints do Paulo. Ver
    // floatAttributeValues em skin.ts.
    for (const name of Object.keys(geometry.attributes)) {
      const attr = geometry.attributes[name]!;
      if (attr.normalized || !(attr.array instanceof Float32Array)) {
        geometry.setAttribute(name,
          new Float32BufferAttribute(floatAttributeValues(attr), attr.itemSize));
      }
    }
    geometry.applyMatrix4(normalize.clone().multiply(mesh.matrixWorld));
    if (cfg.rebuildLegs) {
      // Pernas refeitas (legs.ts): recorta a malha original abaixo do
      // quadril — some a pose cruzada e a textura riscada das pernas;
      // tronco/cinto/fivela/camisa/mãos ficam do modelo.
      const pos = geometry.attributes['position']!;
      const { kept, removed } = cropLegTriangles(
        pos.array as Float32Array, geometry.index?.array ?? null, cfg.height);
      if (removed > 0 && kept.length >= 3) { geometry.setIndex(new BufferAttribute(kept, 1)); legsRemoved += removed; }
    } else if (cfg.uncrossLegs) {
      // Pernas cruzadas da pose gerada viram linhas retas antes do
      // skinning (pesos calculados já sobre a geometria corrigida).
      const pos = geometry.attributes['position']!;
      uncrossLegs(pos.array as Float32Array, cfg.height, cfg.legBoneX);
      pos.needsUpdate = true;
    }
    if (skinned) {
      // Heurística por região + difusão laplaciana na adjacência da
      // malha (skin.ts): transições suaves nas juntas sem diluir
      // mão/perna. Custo único aqui — o resultado fica no cache.
      const pos = geometry.attributes['position']!;
      const { skinIndex, skinWeight } = diffuseSkinWeights(
        pos.array as Float32Array, geometry.index?.array ?? null, cfg.height);
      geometry.setAttribute('skinIndex', new BufferAttribute(skinIndex, 4));
      geometry.setAttribute('skinWeight', new BufferAttribute(skinWeight, 4));
    }
    geometry.computeBoundingSphere();
    return { geometry, material: mesh.material as Material | Material[] };
  });

  // Só entra perna nova se o recorte realmente tirou a malha antiga
  // (senão seriam duas pernas sobrepostas; o modelo fica como veio).
  if (cfg.rebuildLegs && skinned && legsRemoved > 0) {
    try {
      const legs = buildLegsGeometry(cfg.height);
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new Float32BufferAttribute(legs.positions, 3));
      // Cores sRGB -> linear (espaço de trabalho do three).
      const linear = new Float32Array(legs.colors.length);
      const tmp = new Color();
      for (let i = 0; i < legs.colors.length; i += 3) {
        tmp.setRGB(legs.colors[i]!, legs.colors[i + 1]!, legs.colors[i + 2]!, SRGBColorSpace);
        linear[i] = tmp.r; linear[i + 1] = tmp.g; linear[i + 2] = tmp.b;
      }
      geometry.setAttribute('color', new Float32BufferAttribute(linear, 3));
      geometry.setAttribute('skinIndex', new BufferAttribute(legs.skinIndex, 4));
      geometry.setAttribute('skinWeight', new Float32BufferAttribute(legs.skinWeight, 4));
      geometry.setIndex(new BufferAttribute(legs.index, 1));
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
      parts.push({
        geometry,
        material: new MeshStandardMaterial({ vertexColors: true, roughness: .88, metalness: 0 }),
        hasSkin: true,
      });
    } catch {
      // Sem pernas novas o modelo recortado ficaria sem pernas: nesse
      // caso a GlbBoundary assume com o procedural (erro sobe).
      throw new Error('Falha ao reconstruir as pernas do modelo');
    }
  }

  const prepared = { parts, size: norm.size };
  preparedCache.set(cacheKey, prepared);
  return prepared;
}

function cloneMaterials(
  material: Material | Material[],
  tint: number | undefined,
  cloned: Material[],
): Material | Material[] {
  const cloneOne = (mat: Material) => {
    const copy = mat.clone();
    if (tint !== undefined && 'color' in copy) {
      (copy as Material & { color: Color }).color.multiply(new Color(tint));
    }
    cloned.push(copy);
    return copy;
  };
  return Array.isArray(material) ? material.map(cloneOne) : cloneOne(material);
}

const SOCKET_BONE: Record<SocketName, BoneName> = {
  maoDireita: 'elbowR', maoEsquerda: 'elbowL', costas: 'chest', cabeca: 'head',
};

function defaultSocketPosition(name: SocketName, cfg: GlbModelConfig): [number, number, number] {
  const h = cfg.height;
  const armPose = cfg.armPose ?? 'down';
  switch (name) {
    case 'maoDireita':
    case 'maoEsquerda': {
      const side = name === 'maoDireita' ? 1 : -1;
      // Da ponta do cotovelo até a mão, conforme a pose gerada.
      if (armPose === 'tpose') return [side * .20 * h, 0, 0];
      if (armPose === 'apose') return [side * .13 * h, -.13 * h, 0];
      return [side * .02 * h, -.19 * h, 0];
    }
    case 'costas': return [0, .04 * h, -.15 * h];
    case 'cabeca': return [0, .15 * h, 0];
  }
}

export type GlbActorProps = {
  actor: ActorId;
  /** Tint multiplicativo (sobrepõe o do registro); clona materiais. */
  tint?: number;
  /** Clona materiais mesmo sem tint (necessário p/ setOpacity/fade). */
  mutableMaterial?: boolean;
  /** Filhos pendurados nos sockets, ex.: { maoDireita: <primitive … /> }. */
  children?: Partial<Record<SocketName, ReactNode>>;
};

export const GlbActor = forwardRef<GlbActorHandle, GlbActorProps>(function GlbActor(
  { actor, tint: tintProp, mutableMaterial = false, children }, ref,
) {
  const cfg = glbConfig(actor);
  const url = use(loadGlbUrl(actor)); // suspende no loadUrl preguiçoso
  const { scene } = useGLTF(url); // suspende / lança p/ a GlbBoundary
  const tint = tintProp ?? cfg.tint;
  const needsClone = mutableMaterial || tint !== undefined;

  const built = useMemo(() => {
    const cacheKey = [url, cfg.height, cfg.yawOffset, cfg.fitLength ?? '', cfg.skinned !== false,
      cfg.uncrossLegs ?? false, cfg.rebuildLegs ?? false, cfg.legBoneX ?? ''].join('|');
    const prepared = prepareModel(scene, cfg, cacheKey);
    const group = new Group();
    group.visible = false; // aparece no primeiro pose()/draw do ator
    const cloned: Material[] = [];
    const materials: Material[] = [];

    let bones: Record<BoneName, Bone> | null = null;
    let skeleton: Skeleton | null = null;
    if (cfg.skinned !== false) {
      const rest = boneRestPositions(cfg.height, cfg.legBoneX);
      bones = {} as Record<BoneName, Bone>;
      for (const name of BONE_ORDER) {
        const bone = new Bone();
        bone.name = name;
        const parent = BONE_PARENT[name];
        const [x, y, z] = rest[name];
        if (parent) {
          const [px, py, pz] = rest[parent];
          bone.position.set(x - px, y - py, z - pz);
          bones[parent].add(bone);
        } else {
          bone.position.set(x, y, z);
          group.add(bone);
        }
        bones[name] = bone;
      }
      group.updateMatrixWorld(true);
      skeleton = new Skeleton(BONE_ORDER.map(name => bones![name]));
    }

    for (const part of prepared.parts) {
      const material = needsClone ? cloneMaterials(part.material, tint, cloned) : part.material;
      if (Array.isArray(material)) materials.push(...material);
      else materials.push(material);
      const mesh = skeleton
        ? new SkinnedMesh(part.geometry, material)
        : new Mesh(part.geometry, material);
      mesh.castShadow = true;
      mesh.frustumCulled = false; // skinning move vértices p/ fora da esfera
      if (skeleton) (mesh as SkinnedMesh).bind(skeleton);
      group.add(mesh);
    }

    const sockets = {} as Record<SocketName, Object3D>;
    (Object.keys(SOCKET_BONE) as SocketName[]).forEach(name => {
      const socket = new Object3D();
      socket.name = `socket:${name}`;
      const override = cfg.sockets?.[name];
      socket.position.set(...(override?.position ?? defaultSocketPosition(name, cfg)));
      if (override?.rotation) socket.rotation.set(...override.rotation);
      const parentBone = bones?.[override?.bone ?? SOCKET_BONE[name]];
      (parentBone ?? group).add(socket);
      sockets[name] = socket;
    });

    return { group, bones, sockets, cloned, materials };
    // cfg é registro estático; scene/url identificam o modelo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, url, actor, tint, needsClone]);

  useEffect(() => () => {
    built.cloned.forEach(mat => mat.dispose());
  }, [built]);

  useImperativeHandle(ref, () => ({
    pose(p: GlbPose) {
      built.group.visible = true;
      if (built.bones) applyPose(built.bones, p, cfg.height, cfg.armPose ?? 'down');
    },
    setOpacity(v: number) {
      for (const mat of built.materials) {
        const m = mat as Material & { opacity: number };
        const base = (m.userData['baseOpacity'] as number | undefined) ?? m.opacity;
        m.userData['baseOpacity'] = base;
        m.transparent = true;
        m.opacity = base * Math.min(1, Math.max(0, v));
        m.depthWrite = m.opacity > .6;
      }
    },
    sockets: built.sockets,
    group: built.group,
  }), [built, cfg]);

  return (
    <>
      <primitive object={built.group as Object3D<Object3DEventMap>} />
      {children
        ? (Object.keys(children) as SocketName[])
            .filter(name => children[name] != null)
            .map(name => <Fragment key={name}>{createPortal(children[name], built.sockets[name])}</Fragment>)
        : null}
    </>
  );
});

// Pré-carrega os modelos registrados com URL síncrona (loadUrl preguiçoso
// fica para quando o ator montar). Sem registro, não pede nada.
for (const actor of Object.keys({ cacador: 1, parceira: 1, vampiro: 1, lobisomem: 1, fantasma: 1, demonio: 1, policial: 1, carro: 1 }) as ActorId[]) {
  try {
    const url = resolveGlbUrl(actor);
    if (url) useGLTF.preload(url);
  } catch {
    // Base64 inválido etc.: a GlbBoundary trata na montagem.
  }
}
