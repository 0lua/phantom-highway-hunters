// Dump da geometria dos moradores (com poses/gestos) p/ o render offline
// de prova visual (render_npcs.py). Uso: bun modelos-3d/dump_npcs.ts > /tmp/npcs-geom.json
import { BoxGeometry, Matrix4, Mesh } from 'three';
import { buildNpc, type NpcRig } from '../src/game/scene/npcModels';
import { NPC_DEFS, type NpcId } from '../src/game/sim/npcs';

// Pose de vitrine por morador: gestos da animação (Npcs.tsx) congelados.
type Pose = Partial<Record<
  'hipsY' | 'torsoX' | 'torsoY' | 'headX' | 'headY' | 'headZ'
  | 'lShX' | 'lShZ' | 'lElX' | 'lElZ' | 'rShX' | 'rShZ' | 'rElX' | 'rElZ'
  | 'lThX' | 'rThX' | 'lSnX' | 'rSnX', number>>;
const POSES: Record<NpcId, Pose> = {
  lia: { lShX: -.7, lShZ: .42, lElX: -1.1, rShX: -.4, rShZ: -.42, rElX: -.8, headZ: .06 }, // explicando
  nina: { hipsY: .6, lThX: -1.42, rThX: -1.38, lSnX: 1.4, rSnX: 1.36, torsoX: .07, lShX: -.42, rShX: -.42, lShZ: .14, rShZ: -.14, lElX: -.72, rElX: -.72, headY: .25 }, // sentada
  theo: { lThX: .5, rThX: -.5, lSnX: .15, rSnX: .6, lShX: -.45, rShX: .45, lShZ: .15, rShZ: -.15, lElX: -.5, rElX: -.35, torsoX: .06 }, // andando
  bento: { lShX: -.5, rShX: -.46, lShZ: -.28, rShZ: .28, lElX: -1.42, rElX: -1.52, lElZ: -.88, rElZ: .88 }, // braços cruzados
  otavio: { rShX: -1.38, rShZ: -.08, rElX: -.06, lShX: .12, torsoY: -.22, headY: -.4 }, // apontando
  rui: { rShZ: -2.45, rShX: -.15, rElZ: -.7, rElX: -.25, headZ: -.08 }, // acenando
  davi: { rShX: -.16, rShZ: .1, rElX: -.62, lShX: -.3, lElX: -.5, headY: .3 }, // mão no bolso
  marina: { rShZ: -2.45, rShX: -.15, rElZ: .1, rElX: -.25, headZ: -.1, lShX: -.2, lElX: -.4 }, // acenando
  enzo: { lShX: -.3, rShX: -.3, lShZ: -.18, rShZ: .18, lElX: -1.05, rElX: -1.05, headY: -.2 }, // mãos no canguru
  andre: { lShX: -.5, rShX: -.46, lShZ: -.28, rShZ: .28, lElX: -1.42, rElX: -1.52, lElZ: -.88, rElZ: .88, headY: .15 }, // cruzados
  horacio: { rShX: -1.38, rShZ: -.08, rElX: -.06, torsoY: -.2, headY: -.35 }, // apontando
  vera: { lShX: -.7, lShZ: .42, lElX: -1.1, rShX: -.4, rShZ: -.42, rElX: -.8 }, // explicando
  tomas: { rShZ: -2.45, rShX: -.15, rElZ: -.7, rElX: -.25, headZ: -.08 }, // acenando p/ carona
};

function applyPose(rig: NpcRig, p: Pose) {
  rig.hips.position.y = p.hipsY ?? rig.hipsY;
  rig.torso.rotation.set(p.torsoX ?? 0, p.torsoY ?? 0, 0);
  rig.head.rotation.set(p.headX ?? 0, p.headY ?? 0, p.headZ ?? 0);
  rig.lShoulder.rotation.set(p.lShX ?? 0, 0, p.lShZ ?? .13);
  rig.rShoulder.rotation.set(p.rShX ?? 0, 0, p.rShZ ?? -.13);
  rig.lElbow.rotation.set(p.lElX ?? -.18, 0, p.lElZ ?? 0);
  rig.rElbow.rotation.set(p.rElX ?? -.18, 0, p.rElZ ?? 0);
  rig.lThigh.rotation.x = p.lThX ?? 0;
  rig.rThigh.rotation.x = p.rThX ?? 0;
  rig.lShin.rotation.x = p.lSnX ?? .03;
  rig.rShin.rotation.x = p.rSnX ?? .03;
}

type OutMesh = { npc: string; color: number; pos: number[]; idx: number[] };
const out: OutMesh[] = [];
const backRow = NPC_DEFS.slice(0, 7);
const frontRow = NPC_DEFS.slice(7);
const place = (def: (typeof NPC_DEFS)[number], x: number, z: number, yaw: number) => {
  const rig = buildNpc(def.id, def.height);
  applyPose(rig, POSES[def.id]);
  rig.root.position.set(x, 0, z);
  rig.root.rotation.y = yaw;
  rig.root.updateMatrixWorld(true);
  rig.root.traverse(obj => {
    const mesh = obj as Mesh;
    if (!mesh.isMesh) return;
    const geo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    const mat = mesh.material as { color?: { getHex: () => number } };
    const pos = Array.from(geo.getAttribute('position').array as Float32Array,
      v => Math.round(v * 1000) / 1000);
    const idx = geo.index ? Array.from(geo.index.array as Uint32Array) : [];
    out.push({ npc: def.id, color: mat.color?.getHex() ?? 0x888888, pos, idx });
  });
  if (def.id === 'nina') { // cadeira simples sob a sentada
    const chair = new Mesh(new BoxGeometry(.52, .07, .5));
    const parts: [number, number, number, number, number, number][] = [
      [.52, .07, .5, 0, .46, 0], [.52, .72, .06, 0, .82, -.24],
      [.06, .44, .06, -.21, .22, -.2], [.06, .44, .06, .21, .22, -.2],
      [.06, .44, .06, -.21, .22, .2], [.06, .44, .06, .21, .22, .2],
    ];
    for (const [w, h, d, dx, dy, dz] of parts) {
      const g = new BoxGeometry(w, h, d);
      g.applyMatrix4(new Matrix4().makeRotationY(yaw)
        .setPosition(x + dx * Math.cos(yaw) + dz * Math.sin(yaw), dy,
          z - dx * Math.sin(yaw) + dz * Math.cos(yaw)));
      out.push({
        npc: 'cadeira', color: 0x7a5a38,
        pos: Array.from(g.getAttribute('position').array as Float32Array,
          v => Math.round(v * 1000) / 1000),
        idx: Array.from(g.index!.array as Uint32Array),
      });
    }
    void chair;
  }
};
backRow.forEach((def, i) => place(def, -4.8 + i * 1.6, -1.7, (i - 3) * .05));
frontRow.forEach((def, i) => place(def, -3 + i * 1.2, 1.05, (i - 2.5) * .06));

console.log(JSON.stringify({
  names: NPC_DEFS.map(d => ({ id: d.id, name: d.name })),
  meshes: out,
}));
