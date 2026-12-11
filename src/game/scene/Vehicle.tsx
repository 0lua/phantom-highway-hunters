import { forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import { useGLTF } from '@react-three/drei';
import { Box3, Group, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import carAsset from '@/assets/models/classic-car.glb.asset.json';
import { assetUrl } from '@/lib/asset-url';
import { terrainHeight } from '../sim/content';
import type { Sim } from '../sim/engine';
import type { Palette } from './palette';
export type VehicleHandle = { draw: (s: Sim) => void };
export const Vehicle = forwardRef<VehicleHandle, { palette: Palette }>(function Vehicle({ palette: p }, ref) {
  const group = useRef<Group>(null); const { scene } = useGLTF(assetUrl(carAsset.url));
  const car = useMemo(() => {
    const clone = scene.clone(true); const box = new Box3().setFromObject(clone); const size = box.getSize(new Vector3()); const center = box.getCenter(new Vector3());
    const scale = 5.7 / Math.max(size.x, size.z); clone.scale.setScalar(scale); clone.position.set(-center.x * scale, -box.min.y * scale + .08, -center.z * scale);
    clone.traverse(node => { if (node instanceof Mesh) { node.castShadow = true; node.receiveShadow = true; const materials = Array.isArray(node.material) ? node.material : [node.material]; node.material = materials.map(mat => {
      const name = mat.name.toLowerCase(); const m = new MeshStandardMaterial({ color: name.includes('glass') || name.includes('window') ? p.glass : name.includes('wheel') || name.includes('tire') ? p.metal : name.includes('chrome') ? p.chrome : p.metal, roughness: .32, metalness: .65 }); return m;
    }); } });
    return clone;
  }, [scene, p]);
  useImperativeHandle(ref, () => ({ draw(s) { if (group.current) { group.current.position.set(s.car.x, terrainHeight(s.car.x, s.car.z), s.car.z); group.current.rotation.y = s.car.yaw; } } }), []);
  return <group ref={group} position={[-4.8, 0, 15]} rotation={[0, Math.PI, 0]}>
    <primitive object={car} />
    {/* Long hood, chrome bumpers and four headlights give the original vehicle a vintage silhouette. */}
    <mesh castShadow position={[0, .68, 1.45]}><boxGeometry args={[2.5, .36, 2]} /><meshStandardMaterial color={p.metal} metalness={.8} roughness={.3} /></mesh>
    <mesh position={[0, .46, 2.48]}><boxGeometry args={[2.65, .16, .13]} /><meshStandardMaterial color={p.chrome} metalness={1} roughness={.18} /></mesh>
    <mesh position={[0, .71, 2.48]}><boxGeometry args={[1.05, .24, .08]} /><meshStandardMaterial color={p.metal} /></mesh>
    {[-.95, -.65, .65, .95].map(x => <mesh key={x} position={[x, .76, 2.5]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[.13, .13, .045, 12]} /><meshStandardMaterial color={p.paper} emissive={p.amber} emissiveIntensity={2.5} /></mesh>)}
    <spotLight position={[-.9, .8, 2.6]} target-position={[-.9, 0, 35]} color={p.amber} intensity={220} distance={70} angle={.32} penumbra={.55} decay={1.35} />
    <spotLight position={[.9, .8, 2.6]} target-position={[.9, 0, 35]} color={p.amber} intensity={220} distance={70} angle={.32} penumbra={.55} decay={1.35} />
    {[-.9, .9].map(x => <mesh key={x} position={[x, .8, -2.5]}><boxGeometry args={[.33, .18, .06]} /><meshStandardMaterial color={p.blood} emissive={p.blood} emissiveIntensity={2} /></mesh>)}
  </group>;
});
