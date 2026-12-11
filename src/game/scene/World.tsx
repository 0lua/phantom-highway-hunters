import { Suspense, useEffect, useMemo, useRef } from 'react';
import { useGLTF } from '@react-three/drei';
import { Box3, CanvasTexture, Color, DoubleSide, InstancedMesh, Matrix4, Mesh, Object3D, PlaneGeometry, RepeatWrapping, SRGBColorSpace, Vector3, type Group } from 'three';
import forestAsset from '@/assets/models/forest-trees.glb.asset.json';
import buildingAsset from '@/assets/models/abandoned-building.glb.asset.json';
import { assetUrl } from '@/lib/asset-url';
import { CASES, terrainHeight } from '../sim/content';
import type { Palette } from './palette';
import { identidade } from '@/assets/identidade/config';
import { useTexture } from '@react-three/drei';
const random = (n: number) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
function surface(p: Palette, road = false) {
  const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 256; const ctx = canvas.getContext('2d');
  if (ctx) { ctx.fillStyle = `#${(road ? p.asphalt : p.ground).getHexString()}`; ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 9000; i++) { ctx.globalAlpha = .04 + random(i + 77) * .17; ctx.fillStyle = `#${(i % 2 ? p.dust : p.metal).getHexString()}`; ctx.fillRect(random(i) * 256, random(i + 400) * 256, road ? 1 : 2, 2); }
  }
  const texture = new CanvasTexture(canvas); texture.colorSpace = SRGBColorSpace; texture.wrapS = texture.wrapT = RepeatWrapping; texture.repeat.set(road ? 2 : 70, road ? 120 : 70); return texture;
}
function Label({ text, sub = '', palette: p, position, width = 8, height = 2.5, neon = false }: { text: string; sub?: string; palette: Palette; position: [number, number, number]; width?: number; height?: number; neon?: boolean }) {
  const texture = useMemo(() => {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 300; const ctx = c.getContext('2d');
    if (ctx) { ctx.fillStyle = `#${p.metal.getHexString()}`; ctx.fillRect(0, 0, 1024, 300); ctx.strokeStyle = `#${p.amber.getHexString()}`; ctx.lineWidth = 9; ctx.strokeRect(12, 12, 1000, 276); ctx.fillStyle = `#${p.amber.getHexString()}`; ctx.textAlign = 'center'; ctx.font = 'bold 110px Georgia'; ctx.fillText(text, 512, sub ? 145 : 190, 950); if (sub) { ctx.font = '32px monospace'; ctx.fillText(sub, 512, 238, 930); } }
    const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t;
  }, [text, sub, p]);
  useEffect(() => () => texture.dispose(), [texture]);
  return <mesh position={position}><planeGeometry args={[width, height]} /><meshStandardMaterial map={texture} emissiveMap={texture} emissive={p.paper} emissiveIntensity={neon ? 1.7 : .18} roughness={.7} side={DoubleSide} /></mesh>;
}
function Poster({ url, position }: { url: string; position: [number, number, number] }) { const texture = useTexture(url); return <mesh position={position}><planeGeometry args={[2, 3]} /><meshStandardMaterial map={texture} /></mesh>; }
function Box({ pos, size, color, emissive = false, rotation = 0 }: { pos: [number, number, number]; size: [number, number, number]; color: Color; emissive?: boolean; rotation?: number }) {
  return <mesh position={pos} rotation={[0, rotation, 0]} castShadow receiveShadow><boxGeometry args={size} /><meshStandardMaterial color={color} roughness={emissive ? .25 : .8} {...(emissive ? { emissive: color } : {})} emissiveIntensity={emissive ? 1.4 : 0} /></mesh>;
}
function Diner({ palette: p }: { palette: Palette }) {
  return <group position={[-20, terrainHeight(-20, 0), -1]}>
    <Box pos={[0, .12, 0]} size={[23, .25, 18]} color={p.stone} />
    <Box pos={[0, 2.5, -3]} size={[17, 5, 9]} color={p.dust} />
    <Box pos={[0, 5.15, -3]} size={[18, .35, 10]} color={p.blood} />
    <Box pos={[0, 4.1, 1.55]} size={[18, .65, 1]} color={p.blood} />
    <Box pos={[0, 1, 1.6]} size={[17, 1.8, .2]} color={p.chrome} />
    {[-6.5, -3.5, 3.5, 6.5].map(x => <group key={x}>
      <Box pos={[x, 2.7, 1.6]} size={[2.7, 2, .14]} color={p.amber} emissive />
      <Box pos={[x, 2.7, 1.72]} size={[.08, 2, .1]} color={p.chrome} />
      <Box pos={[x, 2.7, 1.73]} size={[2.7, .07, .1]} color={p.chrome} />
    </group>)}
    <Box pos={[0, 2, 1.64]} size={[1.7, 3.6, .15]} color={p.glass} />
    <Label text="ÚLTIMA PARADA" sub="D I N E R  ·  C A F É  &  A B R I G O" palette={p} position={[0, 6.6, -2]} width={15} height={3.3} neon />
    <Label text="ABERTO" palette={p} position={[3.5, 2.5, 1.76]} width={2} height={.65} neon />
    <pointLight position={[0, 3, 4]} color={p.amber} intensity={60} distance={30} decay={2} />
    <group position={[10.5, 0, 6]}>
      <Box pos={[0, 1.1, 0]} size={[1.4, 2.1, 1]} color={p.blood} /><Box pos={[0, 2.45, 0]} size={[1.5, .7, 1.05]} color={p.paper} />
      <Label text="GAS" palette={p} position={[0, 2.5, .54]} width={1.3} height={.5} />
      <Box pos={[0, 1.55, .54]} size={[.9, .35, .03]} color={p.metal} />
      <mesh position={[.8, 1.2, .2]}><torusGeometry args={[.45, .05, 4, 12, Math.PI * 1.4]} /><meshStandardMaterial color={p.metal} /></mesh>
    </group>
    <Box pos={[-11, 4, 7]} size={[.18, 8, .18]} color={p.wood} />
    <Label text="GAS & DINER" sub="ÚLTIMA LUZ POR 80 MILHAS" palette={p} position={[-11, 8, 7]} width={7} height={2.5} neon />
    {identidade.cartazDiner && <Suspense fallback={null}><Poster url={identidade.cartazDiner} position={[-7, 2.5, 1.8]} /></Suspense>}
  </group>;
}
function ImportedTown({ palette: p }: { palette: Palette }) {
  const { scene } = useGLTF(assetUrl(buildingAsset.url));
  const buildings = useMemo(() => [-1, 0, 1].map(i => {
    const clone = scene.clone(true); const box = new Box3().setFromObject(clone); const size = box.getSize(new Vector3()); const scale = 8 / size.y; const center = box.getCenter(new Vector3());
    clone.scale.setScalar(scale); clone.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale); clone.traverse(n => { if (n instanceof Mesh) { n.castShadow = true; n.receiveShadow = true; } });
    return { clone, x: -25 - Math.abs(i) * 10, z: -112 + i * 20 };
  }), [scene]);
  return <>{buildings.map((b, i) => <group key={i} position={[b.x, terrainHeight(b.x, b.z), b.z]} rotation={[0, Math.PI / 2, 0]}><primitive object={b.clone} /></group>)}<Label text="HOLLOW CREEK" sub="POPULAÇÃO: —" palette={p} position={[-12, 2.5, -86]} width={7} height={2} /></>;
}
function Forest() {
  const { scene } = useGLTF(assetUrl(forestAsset.url));
  const parts = useMemo(() => {
    scene.updateMatrixWorld(true); const result: { geometry: Mesh['geometry']; material: Mesh['material']; transform: Matrix4 }[] = [];
    scene.traverse(n => { if (n instanceof Mesh) result.push({ geometry: n.geometry, material: n.material, transform: n.matrixWorld.clone() }); }); return result;
  }, [scene]);
  return <>{parts.map((part, i) => <TreeInstances key={i} part={part} />)}</>;
}
function TreeInstances({ part }: { part: { geometry: Mesh['geometry']; material: Mesh['material']; transform: Matrix4 } }) {
  const ref = useRef<InstancedMesh>(null);
  useEffect(() => {
    const m = ref.current; if (!m) return; const dummy = new Object3D(); let count = 0;
    for (let i = 0; i < 220; i++) {
      const x = (random(i + 15) - .5) * 760; const z = (random(i + 1000) - .5) * 760;
      if (Math.abs(x) < 28 || (x > -45 && x < 20 && z > -30 && z < 40) || CASES.some(c => Math.hypot(x - c.x, z - c.z) < 24)) continue;
      dummy.position.set(x, terrainHeight(x, z), z); dummy.rotation.y = random(i + 37) * Math.PI * 2; dummy.scale.setScalar(3.7 + random(i + 27) * 3.5); dummy.updateMatrix();
      m.setMatrixAt(count++, dummy.matrix.clone().multiply(part.transform));
    }
    m.count = count; m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere();
  }, [part]);
  return <instancedMesh ref={ref} args={[part.geometry, part.material, 220]} receiveShadow castShadow />;
}
function Graveyard({ palette: p }: { palette: Palette }) {
  const stones = useRef<InstancedMesh>(null);
  useEffect(() => { const mesh = stones.current; if (!mesh) return; const obj = new Object3D(); for (let i = 0; i < 22; i++) { const x = (i % 5 - 2) * 3.8; const z = Math.floor(i / 5) * -4; obj.position.set(x, .8, z); obj.rotation.z = (random(i) - .5) * .2; obj.scale.set(1, 1 + random(i) * .45, 1); obj.updateMatrix(); mesh.setMatrixAt(i, obj.matrix); } mesh.instanceMatrix.needsUpdate = true; }, []);
  return <group position={[36, terrainHeight(36, -88), -88]}>
    <instancedMesh ref={stones} args={[undefined, undefined, 22]} castShadow><boxGeometry args={[1.1, 1.7, .4]} /><meshStandardMaterial color={p.stone} roughness={1} /></instancedMesh>
    {[-13, 13].map(x => <Box key={x} pos={[x, 1, -5]} size={[.5, 2, 28]} color={p.stone} />)}
    <Box pos={[0, 1, -19]} size={[26, 2, .5]} color={p.stone} />
    <Box pos={[-5, 2.8, 4]} size={[.4, 5.6, .4]} color={p.wood} /><Box pos={[-5, 4, 4]} size={[2.7, .4, .4]} color={p.wood} />
    <Label text="SANTA CINZA" sub="QUE OS MORTOS DESCANSEM" palette={p} position={[0, 3.6, 7]} width={9} height={1.8} />
  </group>;
}
function HauntedHouse({ palette: p }: { palette: Palette }) {
  return <group position={[-65, terrainHeight(-65, -195), -195]}>
    <Box pos={[0, 3.7, 0]} size={[13, 7.4, 10]} color={p.wood} />
    <mesh position={[0, 9, 0]} rotation={[0, Math.PI / 4, 0]} castShadow><coneGeometry args={[10, 4, 4]} /><meshStandardMaterial color={p.metal} /></mesh>
    <Box pos={[0, 1, 6]} size={[15, .35, 4]} color={p.dust} />
    {[-5, 5].map(x => <Box key={x} pos={[x, 2.7, 7]} size={[.3, 4, .3]} color={p.stone} />)}
    <Box pos={[0, 5, 6.5]} size={[15, .35, 4]} color={p.metal} />
    {[-4, 4].map(x => [2.8, 6.1].map(y => <group key={`${x}${y}`}><Box pos={[x, y, 5.06]} size={[1.6, 1.7, .1]} color={p.amber} emissive /><Box pos={[x, y, 5.15]} size={[.1, 1.7, .1]} color={p.metal} /></group>))}
    <Box pos={[0, 2.5, 5.1]} size={[1.8, 3, .1]} color={p.metal} />
    <pointLight position={[0, 3, 6]} color={p.blood} intensity={15} distance={22} />
  </group>;
}
function Barn({ palette: p }: { palette: Palette }) {
  return <group position={[64, terrainHeight(64, 142), 142]}>
    <Box pos={[0, 3.3, 0]} size={[15, 6.6, 14]} color={p.blood} />
    <mesh position={[0, 8, 0]} rotation={[0, Math.PI / 4, 0]} castShadow><coneGeometry args={[11.5, 4, 4]} /><meshStandardMaterial color={p.metal} /></mesh>
    <Box pos={[0, 2.2, -7.1]} size={[6, 4.4, .12]} color={p.wood} />
    <Box pos={[0, 2.2, -7.2]} size={[.14, 4.4, .14]} color={p.paper} />
    <Box pos={[0, 4.4, -7.2]} size={[6, .14, .14]} color={p.paper} />
    {[-9, 9].map(x => <mesh key={x} position={[x, 1, -4]} rotation={[0, 0, Math.PI / 2]} castShadow><cylinderGeometry args={[1.4, 1.4, 2, 10]} /><meshStandardMaterial color={p.dust} /></mesh>)}
    <Label text="RED HOLLOW" palette={p} position={[0, 5.6, -7.2]} width={8} height={1.2} />
  </group>;
}
export function World({ palette: p }: { palette: Palette }) {
  const ground = useMemo(() => {
    const g = new PlaneGeometry(800, 800, 140, 140); g.rotateX(-Math.PI / 2); const points = g.attributes['position'];
    if (points) for (let i = 0; i < points.count; i++) points.setY(i, terrainHeight(points.getX(i), points.getZ(i)) - .08);
    g.computeVertexNormals(); return g;
  }, []);
  const groundMap = useMemo(() => surface(p), [p]); const roadMap = useMemo(() => surface(p, true), [p]);
  useEffect(() => () => { ground.dispose(); groundMap.dispose(); roadMap.dispose(); }, [ground, groundMap, roadMap]);
  const stripes = useRef<InstancedMesh>(null); const poles = useRef<InstancedMesh>(null); const wires = useRef<InstancedMesh>(null);
  useEffect(() => {
    const o = new Object3D();
    if (stripes.current) for (let i = 0; i < 110; i++) { o.position.set(0, .035, -390 + i * 7.1); o.scale.set(1, 1, 1); o.rotation.set(0, 0, 0); o.updateMatrix(); stripes.current.setMatrixAt(i, o.matrix); }
    if (poles.current) for (let i = 0; i < 24; i++) { o.position.set(-12, 5, -370 + i * 32); o.updateMatrix(); poles.current.setMatrixAt(i, o.matrix); }
    if (wires.current) for (let i = 0; i < 24; i++) { o.position.set(-12, 9.1, -354 + i * 32); o.updateMatrix(); wires.current.setMatrixAt(i, o.matrix); }
    for (const r of [stripes, poles, wires]) if (r.current) { r.current.instanceMatrix.needsUpdate = true; r.current.computeBoundingSphere(); }
  }, []);
  return <>
    <mesh geometry={ground} receiveShadow><meshStandardMaterial map={groundMap} roughness={1} color={p.paper} /></mesh>
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, .01, 0]} receiveShadow><planeGeometry args={[10, 800]} /><meshStandardMaterial map={roadMap} roughness={.83} /></mesh>
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, .02, 270]} receiveShadow><planeGeometry args={[380, 9]} /><meshStandardMaterial map={roadMap} /></mesh>
    <instancedMesh ref={stripes} args={[undefined, undefined, 110]}><boxGeometry args={[.14, .02, 3.2]} /><meshStandardMaterial color={p.stripe} /></instancedMesh>
    {[-4.5, 4.5].map(x => <Box key={x} pos={[x, .03, 0]} size={[.09, .015, 800]} color={p.paper} />)}
    <instancedMesh ref={poles} args={[undefined, undefined, 24]}><boxGeometry args={[.24, 10, .24]} /><meshStandardMaterial color={p.wood} /></instancedMesh>
    <instancedMesh ref={wires} args={[undefined, undefined, 24]}><boxGeometry args={[.035, .035, 32]} /><meshStandardMaterial color={p.metal} /></instancedMesh>
    <Diner palette={p} /><Graveyard palette={p} /><HauntedHouse palette={p} /><Barn palette={p} />
    <Suspense fallback={null}><Forest /><ImportedTown palette={p} /></Suspense>
    <Label text="ROTA 13" sub="ASHWOOD COUNTY" palette={p} position={[7, 3, 3]} width={2.5} height={2.8} />
    <Label text="MARCO 13" sub="NÃO FAÇA ACORDOS" palette={p} position={[7, 3, 270]} width={4} height={1.8} />
    {Array.from({ length: 8 }, (_, i) => <mesh key={i} position={[(i % 2 ? -1 : 1) * (220 + random(i) * 90), -3, (i - 4) * 120]}><coneGeometry args={[80 + random(i) * 70, 80 + random(i + 7) * 50, 5]} /><meshStandardMaterial color={p.pine} flatShading /></mesh>)}
  </>;
}
