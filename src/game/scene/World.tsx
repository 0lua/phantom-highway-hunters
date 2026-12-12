// Fase 3 — mapa com vida.
//
// Posições e colisores vêm de sim/world.ts (fonte única). Cidade variada
// (casas com telhado/varanda/janelas acesas e apagadas, não cópias do mesmo
// prédio), diner e motel de beira de estrada, cemitério com grade e
// mausoléu, casa assombrada com janela piscando, celeiro com silo, capela,
// caixa d'água, postes acesos, placas, cercas, carros abandonados, pedras,
// mato, trilhas de terra ligando os locais e névoa baixa.
import { Suspense, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF, useTexture } from '@react-three/drei';
import {
  Box3, Float32BufferAttribute, InstancedMesh, Matrix4, Mesh, Object3D, PlaneGeometry, Vector3,
  type MeshStandardMaterial,
} from 'three';
import forestAsset from '@/assets/models/forest-trees.glb.asset.json';
import buildingAsset from '@/assets/models/abandoned-building.glb.asset.json';
import { assetUrl } from '@/lib/asset-url';
import { terrainHeight } from '../sim/content';
import {
  ABANDONED_BUILDINGS, BARN, CHAPEL, DINER, GRAVESTONES, GRAVEYARD, HAUNTED,
  DIRT_PATHS, HOUSES, MAUSOLEUM, MOTEL, TREES, WATER_TOWER, seeded, specOf, type HouseSpec,
} from '../sim/world';
import type { Palette } from './palette';
import { makeTextures, retile, roughnessOf, type TextureSet } from './textures';
import { Grass, GroundPatches } from './grass';
import { useGame } from '../store';
import {
  AbandonedCars, Box, DeadTrees, DirtPath, Fences, GroundDetail, Instances,
  Label, Mist, PlaceLight, RoadSigns, RoofPrism, StreetLamps, UtilityPoles,
} from './props';
import { Ball } from './rig';
import { Furniture, InteriorLight, Shell, WindowUnit } from './interiors';
import { NewPlaces } from './places';
import { identidade } from '@/assets/identidade/config';

const HOUSE_TINTS = ['paper', 'dust', 'amber', 'ghost', 'stone', 'paper', 'dust', 'amber'] as const;
function House({ spec, palette: p, tex }: { spec: HouseSpec; palette: Palette; tex: TextureSet }) {
  const wallMap = spec.wall === 'brick' ? tex.brick : spec.wall === 'siding' ? tex.siding : tex.stone;
  const tint = p[HOUSE_TINTS[spec.tint % HOUSE_TINTS.length] ?? 'paper'];
  const floors = spec.h > 6.2 ? [2, spec.h - 2.1] : [2];
  const frontWindows = [-spec.w / 3.1, spec.w / 3.1];
  const roofH = 2.9;
  return <group position={[spec.x, terrainHeight(spec.x, spec.z), spec.z]} rotation={[0, spec.yaw, 0]}>
    <Box pos={[0, -.5, 0]} size={[spec.w + .5, 1.4, spec.d + .5]} color={p.stone} map={tex.stone} />
    {spec.enterable
      ? <Shell spec={specOf(`casa-${spec.x}-${spec.z}`)} palette={p} height={spec.h}
          wall={tint} wallMap={wallMap} ceilY={3.45} floor={p.wood} floorMap={tex.wood} door={p.wood} />
      : <Box pos={[0, spec.h / 2, 0]} size={[spec.w, spec.h, spec.d]} color={tint} map={wallMap} />}
    {spec.roof === 'gable' && <RoofPrism pos={[0, spec.h, 0]} w={spec.w + 1.2} h={roofH} d={spec.d + 1.2} color={p.paper} map={tex.shingle} />}
    {spec.roof === 'hip' && <mesh position={[0, spec.h + roofH / 2, 0]} rotation={[0, Math.PI / 4, 0]} scale={[spec.w / 8.4, 1, spec.d / 8.4]} castShadow>
      <coneGeometry args={[6.2, roofH, 4]} /><meshStandardMaterial color={p.cloth} map={tex.shingle} bumpMap={tex.shingle} bumpScale={.3} roughnessMap={roughnessOf(tex.shingle) ?? null} roughness={.98} envMapIntensity={.35} />
    </mesh>}
    {spec.roof === 'flat' && <Box pos={[0, spec.h + .22, 0]} size={[spec.w + .7, .45, spec.d + .7]} color={p.metal} map={tex.shingle} />}
    <Box pos={[spec.w / 4, spec.h + 2, -spec.d / 5]} size={[.9, 2.6, .9]} color={p.paper} map={tex.brick} />
    {/* porta (aberta nas casas exploráveis) + janelas da frente */}
    {!spec.enterable && <>
      <Box pos={[0, 1.45, spec.d / 2 + .06]} size={[1.2, 2.9, .14]} color={p.wood} map={tex.wood} />
      <Box pos={[0, 3.05, spec.d / 2 + .08]} size={[1.7, .3, .16]} color={p.paper} shadow={false} />
      <mesh position={[.4, 1.1, spec.d / 2 + .16]}><sphereGeometry args={[.055, 8, 6]} /><meshStandardMaterial color={p.amber} metalness={.8} roughness={.3} /></mesh>
    </>}
    {floors.map((y, floor) => frontWindows.map((x, i) =>
      <WindowUnit key={`${floor}-${i}`} pos={[x, y + .55, spec.d / 2 + .05]} palette={p} scale={1.18}
        lit={spec.lit} boarded={!spec.lit && floor === 0 && i === 1} />))}
    {[-1, 1].map(side => floors.map((y, floor) => [-spec.d / 4.2, spec.d / 4.2].map((z, i) =>
      <WindowUnit key={`${side}-${floor}-${i}`} pos={[side * (spec.w / 2 + .05), y + .55, z]} palette={p} scale={1.18}
        rotationY={side * Math.PI / 2} lit={spec.lit && floor === 0} />)))}
    {/* faixa entre andares + rodapé: leitura de casa de 2 pavimentos */}
    {spec.h > 6.2 && <Box pos={[0, 3.55, 0]} size={[spec.w + .18, .22, spec.d + .18]} color={p.paper} shadow={false} />}
    {spec.porch && <group>
      <Box pos={[0, .28, spec.d / 2 + 1.7]} size={[spec.w * .82, .3, 3.4]} color={p.wood} map={tex.wood} />
      <Box pos={[0, 3.55, spec.d / 2 + 1.7]} size={[spec.w * .88, .18, 3.8]} color={p.metal} map={tex.shingle} />
      {[-1, 1].map(side => <mesh key={side} position={[side * spec.w * .38, 1.85, spec.d / 2 + 3.1]} castShadow>
        <cylinderGeometry args={[.1, .12, 3.3, 8]} /><meshStandardMaterial color={p.paper} roughness={.8} />
      </mesh>)}
      <Box pos={[0, .12, spec.d / 2 + 3.7]} size={[2.4, .24, .8]} color={p.stone} map={tex.stone} />
      {spec.lit && <mesh position={[1.1, 3, spec.d / 2 + .25]}>
        <sphereGeometry args={[.11, 8, 6]} /><meshStandardMaterial color={p.amber} emissive={p.amber} emissiveIntensity={1.7} />
      </mesh>}
    </group>}
    {/* caixa de correio + arbustos do quintal */}
    <group position={[spec.w / 3, 0, spec.d / 2 + 5]}>
      <mesh position={[0, .55, 0]}><cylinderGeometry args={[.05, .05, 1.1, 6]} /><meshStandardMaterial color={p.wood} /></mesh>
      <Ball pos={[0, 1.22, 0]} scale={[.24, .17, .42]} color={p.metal} rough={.5} metal={.5} />
    </group>
    {[-1, 1].map(side => <Ball key={side} pos={[side * spec.w * .42, .65, spec.d / 2 + .8]}
      scale={[1.05, .72, .85]} color={p.pine} rough={1} flat shadow />)}
  </group>;
}

function Diner({ palette: p, tex }: { palette: Palette; tex: TextureSet }) {
  return <group position={[DINER.x, terrainHeight(DINER.x, DINER.z), DINER.z]}>
    {/* estacionamento */}
    <mesh position={[2, .04, 10]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
      <planeGeometry args={[30, 13]} /><meshStandardMaterial color={p.paper} map={retile(tex.asphalt, [3, 1.4])} bumpMap={tex.asphalt} bumpScale={.25} roughness={1} envMapIntensity={.5} />
    </mesh>
    {[-9, -5, -1, 3, 7, 11].map(x => <Box key={x} pos={[x, .07, 12.5]} size={[.14, .02, 5]} color={p.paper} shadow={false} />)}
    <Box pos={[0, .12, 0]} size={[23, .25, 18]} color={p.stone} map={tex.stone} />
    <group position={[0, 0, -3]}>
      <Shell spec={specOf('diner')} palette={p} height={5.8} wall={p.dust} wallMap={tex.siding}
        ceilY={3.7} floor={p.paper} floorMap={tex.stone} door={p.glass} />
    </group>
    <Box pos={[0, 5.95, -3]} size={[18, .35, 10]} color={p.blood} />
    <Box pos={[0, 6.4, -3]} size={[17.4, .6, 9.4]} color={p.metal} map={tex.shingle} />
    <Box pos={[-5, 7.1, -4]} size={[2.6, .9, 2]} color={p.chrome} />
    <mesh position={[4.5, 7.2, -4]}><cylinderGeometry args={[.45, .45, 1.1, 10]} /><meshStandardMaterial color={p.chrome} metalness={.7} roughness={.4} /></mesh>
    {/* toldo listrado */}
    {Array.from({ length: 9 }, (_, i) => <Box key={i} pos={[-8 + i * 2, 4.55, 2.1]}
      size={[2, .14, 2.6]} color={i % 2 ? p.paper : p.blood} shadow={false} />)}
    {[-4.85, 4.85].map(x => <Box key={x} pos={[x, 1, 1.6]} size={[7.3, 1.8, .2]} color={p.chrome} />)}
    {[-6.5, -3.5, 3.5, 6.5].map(x => <group key={x}>
      <Box pos={[x, 2.7, 1.56]} size={[2.9, 2.2, .12]} color={p.paper} shadow={false} />
      <Box pos={[x, 2.7, 1.62]} size={[2.7, 2, .14]} color={p.amber} emissive glow={1.55} shadow={false} />
      <Box pos={[x, 2.7, 1.72]} size={[.08, 2, .1]} color={p.chrome} shadow={false} />
      <Box pos={[x, 2.7, 1.73]} size={[2.7, .07, .1]} color={p.chrome} shadow={false} />
      {/* silhuetas de clientes/balcão atrás do vidro */}
      <Ball pos={[x - .6, 2.35, 1.66]} scale={[.22, .3, .05]} color={p.metal} rough={.8} />
    </group>)}
    <Box pos={[0, 3.95, 1.66]} size={[2.9, .3, .16]} color={p.chrome} shadow={false} />
    <Label text="ENTRE" palette={p} position={[0, 3.35, 1.72]} width={1.7} height={.55} neon />
    <Label text="ÚLTIMA PARADA" sub="D I N E R  ·  C A F É  &  A B R I G O" palette={p} position={[0, 7.7, -2]} width={15} height={3.3} neon flicker />
    <Label text="ABERTO" palette={p} position={[3.5, 2.5, 1.78]} width={2} height={.65} neon flicker />
    <PlaceLight position={[0, 3, 5]} color={p.amber} intensity={50} distance={34} /> {/* v13: 85 a 3,5m da fachada lavava o diner */}
    {/* bomba de gasolina, caçamba, engradados, barris */}
    <group position={[10.5, 0, 6]}>
      <Box pos={[0, 1.1, 0]} size={[1.4, 2.1, 1]} color={p.blood} /><Box pos={[0, 2.45, 0]} size={[1.5, .7, 1.05]} color={p.paper} />
      <Label text="GAS" palette={p} position={[0, 2.5, .54]} width={1.3} height={.5} />
      <Box pos={[0, 1.55, .54]} size={[.9, .35, .03]} color={p.metal} shadow={false} />
      <mesh position={[.8, 1.2, .2]}><torusGeometry args={[.45, .05, 4, 12, Math.PI * 1.4]} /><meshStandardMaterial color={p.metal} /></mesh>
    </group>
    <Box pos={[-10.5, 1, -6]} size={[3.2, 2, 2.2]} color={p.leaves} />
    <Box pos={[-10.5, 2.1, -6]} size={[3.3, .18, 2.3]} color={p.metal} />
    {([[-9, 3.4], [-8.1, 3.4], [-8.55, 2.5]] as [number, number][]).map(([x, z], i) =>
      <Box key={i} pos={[x, .45, z]} size={[.85, .9, .85]} color={p.wood} map={tex.wood} rotation={i * .4} />)}
    {[8.6, 9.5].map(x => <mesh key={x} position={[x, .55, 2.8]} castShadow>
      <cylinderGeometry args={[.42, .42, 1.1, 11]} /><meshStandardMaterial color={p.rust} roughness={.8} metalness={.3} />
    </mesh>)}
    <Box pos={[-11, 4, 7]} size={[.18, 8, .18]} color={p.wood} />
    <Label text="GAS & DINER" sub="ÚLTIMA LUZ POR 80 MILHAS" palette={p} position={[-11, 8, 7]} width={7} height={2.5} neon flicker />
    {identidade.cartazDiner && <Suspense fallback={null}><Poster url={identidade.cartazDiner} position={[-7, 2.5, 1.8]} /></Suspense>}
  </group>;
}
function Poster({ url, position }: { url: string; position: [number, number, number] }) {
  const texture = useTexture(url);
  return <mesh position={position}><planeGeometry args={[2, 3]} /><meshStandardMaterial map={texture} /></mesh>;
}

/** Motel de beira de estrada — 7 quartos com porta de verdade e interior,
 *  mais o escritório explorável (salvamento continua no diner, regra do
 *  projeto). Fachada longa para a estrada. */
function Motel({ palette: p, tex }: { palette: Palette; tex: TextureSet }) {
  const doors = Array.from({ length: 7 }, (_, i) => -10.5 + i * 3.5);
  return <>
    <group position={[MOTEL.x, terrainHeight(MOTEL.x, MOTEL.z), MOTEL.z]}>
      <mesh position={[-11, .04, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[13, 34]} /><meshStandardMaterial color={p.paper} map={retile(tex.asphalt, [1.4, 3.6])} bumpMap={tex.asphalt} bumpScale={.25} roughness={1} envMapIntensity={.5} />
      </mesh>
      {doors.map(z => <Box key={z} pos={[-11, .07, z]} size={[5.5, .02, .14]} color={p.paper} shadow={false} />)}
      <Box pos={[0, -.5, 0]} size={[11, 1.4, 27]} color={p.stone} map={tex.stone} />
      <Shell spec={specOf('motel')} palette={p} height={5.3} wall={p.paper} wallMap={tex.siding}
        ceilY={3.15} floor={p.dust} floorMap={tex.wood} door={p.cloth} />
      <Box pos={[0, 5.55, 0]} size={[MOTEL.hw * 2 + 1, .5, MOTEL.hd * 2 + 1]} color={p.cloth} map={tex.shingle} />
      <Box pos={[-MOTEL.hw - 1.4, 4.05, 0]} size={[2.8, .16, MOTEL.hd * 2]} color={p.blood} />
      {doors.map((z, i) => <group key={z}>
        <Box pos={[-MOTEL.hw - .07, 2, z + 1.3]} size={[.12, 1.25, .85]} color={i % 3 === 0 ? p.amber : p.glass} emissive={i % 3 === 0} glow={1.55} rough={i % 3 === 0 ? .35 : .16} env={i % 3 === 0 ? .3 : 1} shadow={false} />
        <mesh position={[-MOTEL.hw - .35, 2.95, z]}><sphereGeometry args={[.1, 8, 6]} />
          <meshStandardMaterial color={p.amber} emissive={p.amber} emissiveIntensity={i % 2 ? 1.7 : .3} /></mesh>
        <Label text={`${i + 1}`} palette={p} position={[-MOTEL.hw - .14, 2.95, z - 1.25]} width={.55} height={.55} rotationY={-Math.PI / 2} />
      </group>)}
      {/* letreiro alto piscando */}
      <mesh position={[-19, 4.4, -8]} castShadow><cylinderGeometry args={[.14, .18, 8.8, 8]} /><meshStandardMaterial color={p.metal} metalness={.6} roughness={.5} /></mesh>
      <Label text="MOTEL" sub="LUA CRESCENTE · VAGAS" palette={p} position={[-19, 9.6, -8]} width={8.5} height={3} neon flicker rotationY={-.35} />
      <PlaceLight position={[-9, 3.4, 0]} color={p.amber} intensity={52} distance={28} />
      {/* máquina de gelo + piscina vazia atrás */}
      <Box pos={[-MOTEL.hw - 1, 1, 12.6]} size={[1.4, 2, 1.8]} color={p.paper} />
      <Label text="GELO" palette={p} position={[-MOTEL.hw - 1.75, 1.5, 12.6]} width={1.5} height={.7} rotationY={-Math.PI / 2} />
      <group position={[10.5, 0, 0]}>
        <Box pos={[0, .35, 0]} size={[6.5, .7, 12]} color={p.stone} map={tex.stone} />
        <Box pos={[0, .62, 0]} size={[5.5, .25, 11]} color={p.water} shadow={false} />
      </group>
    </group>
    {/* escritório do motel, com entrada e interior */}
    <group position={[MOTEL.officeX, terrainHeight(MOTEL.officeX, MOTEL.officeZ), MOTEL.officeZ]}>
      <Box pos={[0, -.5, 0]} size={[11, 1.4, 9]} color={p.stone} map={tex.stone} />
      <Shell spec={specOf('motel-escritorio')} palette={p} height={4.7} wall={p.dust} wallMap={tex.siding}
        ceilY={3.1} floor={p.wood} floorMap={tex.wood} door={p.blood} />
      <RoofPrism pos={[0, 4.7, 0]} w={11} h={2.3} d={9} color={p.paper} map={tex.shingle} />
      <Box pos={[-5.07, 2.1, 2.4]} size={[.12, 1.5, 2]} color={p.amber} emissive glow={1.55} shadow={false} />
      <Box pos={[-5.07, 2.1, -2.4]} size={[.12, 1.5, 2]} color={p.glass} shadow={false} />
      <Label text="ESCRITÓRIO" sub="CHAVES · CAFÉ" palette={p} position={[-5.25, 3.45, 0]} width={5.2} height={1.25} neon rotationY={-Math.PI / 2} />
      <mesh position={[-5.4, 2.8, 1.3]}><sphereGeometry args={[.11, 8, 6]} />
        <meshStandardMaterial color={p.amber} emissive={p.amber} emissiveIntensity={1.7} /></mesh>
    </group>
  </>;
}

function Graveyard({ palette: p, tex }: { palette: Palette; tex: TextureSet }) {
  return <group position={[GRAVEYARD.x, terrainHeight(GRAVEYARD.x, GRAVEYARD.z), GRAVEYARD.z]}>
    {/* muros de pedra + grade de ferro na frente (portão no meio) */}
    {[-13, 13].map(x => <Box key={x} pos={[x, 1, -5]} size={[.7, 2, 28]} color={p.paper} map={tex.stone} />)}
    <Box pos={[0, 1, -19]} size={[26.7, 2, .7]} color={p.paper} map={tex.stone} />
    {[-8.5, 8.5].map(x => <group key={x}>
      <Instances items={Array.from({ length: 15 }, (_, i) => ({
        pos: [x - 4.2 + i * .6, .85, 9] as [number, number, number], scale: [1, 1, 1] as [number, number, number],
      }))}>
        <cylinderGeometry args={[.035, .035, 1.7, 5]} /><meshStandardMaterial color={p.metal} metalness={.7} roughness={.45} />
      </Instances>
      <Box pos={[x, 1.55, 9]} size={[9, .09, .09]} color={p.metal} shadow={false} />
      <Box pos={[x, .45, 9]} size={[9, .09, .09]} color={p.metal} shadow={false} />
    </group>)}
    {[-4.3, 4.3].map(x => <group key={x}>
      <Box pos={[x, 1.5, 9]} size={[.8, 3, .8]} color={p.paper} map={tex.stone} />
      <Ball pos={[x, 3.25, 9]} scale={[.42, .42, .42]} color={p.stone} rough={1} />
      <mesh position={[x, 2.2, 9.45]}><sphereGeometry args={[.13, 8, 6]} />
        <meshStandardMaterial color={p.amber} emissive={p.amber} emissiveIntensity={1.7} /></mesh>
    </group>)}
    <Label text="SANTA CINZA" sub="QUE OS MORTOS DESCANSEM" palette={p} position={[0, 3.9, 9]} width={9} height={1.9} />
    {/* lápides variadas (algumas cruzes) + velas */}
    {GRAVESTONES.map((stone, i) => <group key={i}
      position={[stone.x - GRAVEYARD.x, 0, stone.z - GRAVEYARD.z]} rotation={[stone.tilt, seeded(i + 9) * .5 - .25, stone.tilt]}>
      {stone.cross
        ? <><Box pos={[0, .85, 0]} size={[.22, 1.7 * stone.tall, .22]} color={p.paper} map={tex.stone} />
            <Box pos={[0, 1.25 * stone.tall, 0]} size={[.85, .2, .2]} color={p.paper} map={tex.stone} /></>
        : <><Box pos={[0, .62 * stone.tall, 0]} size={[1.05, 1.25 * stone.tall, .34]} color={p.paper} map={tex.stone} />
            <mesh position={[0, 1.25 * stone.tall, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
              <cylinderGeometry args={[.52, .52, .34, 12, 1, false, 0, Math.PI]} />
              <meshStandardMaterial color={p.paper} map={tex.stone} bumpMap={tex.stone} bumpScale={.3} roughnessMap={roughnessOf(tex.stone) ?? null} roughness={1} envMapIntensity={.35} />
            </mesh></>}
      <Box pos={[0, .12, .35]} size={[1.3, .24, .9]} color={p.stone} map={tex.stone} />
      {i % 5 === 0 && <mesh position={[.45, .3, .5]}><sphereGeometry args={[.07, 7, 6]} />
        <meshStandardMaterial color={p.amber} emissive={p.amber} emissiveIntensity={1.7} /></mesh>}
    </group>)}
    {/* mausoléu */}
    <group position={[MAUSOLEUM.x - GRAVEYARD.x, 0, MAUSOLEUM.z - GRAVEYARD.z]}>
      <Box pos={[0, 1.9, 0]} size={[MAUSOLEUM.hw * 2, 3.8, MAUSOLEUM.hd * 2]} color={p.paper} map={tex.stone} />
      <RoofPrism pos={[0, 3.8, 0]} w={MAUSOLEUM.hw * 2 + .8} h={1.3} d={MAUSOLEUM.hd * 2 + .8} color={p.stone} map={tex.shingle} />
      <Box pos={[0, 1.5, MAUSOLEUM.hd + .06]} size={[1.5, 3, .14]} color={p.metal} />
      {[-2.2, 2.2].map(x => <mesh key={x} position={[x, 1.9, MAUSOLEUM.hd + .5]} castShadow>
        <cylinderGeometry args={[.26, .3, 3.8, 10]} /><meshStandardMaterial color={p.paper} map={tex.stone} bumpMap={tex.stone} bumpScale={.3} roughnessMap={roughnessOf(tex.stone) ?? null} roughness={.98} envMapIntensity={.35} />
      </mesh>)}
      <Label text="FAMÍLIA VALE" palette={p} position={[0, 3.35, MAUSOLEUM.hd + .12]} width={3.6} height={.8} />
    </group>
    {/* cruz grande + sino da capelinha do cemitério */}
    <Box pos={[-5, 2.8, -14]} size={[.4, 5.6, .4]} color={p.wood} map={tex.wood} />
    <Box pos={[-5, 4.1, -14]} size={[2.7, .4, .4]} color={p.wood} map={tex.wood} />
  </group>;
}

function HauntedHouse({ palette: p, tex }: { palette: Palette; tex: TextureSet }) {
  const flickerWindow = useRef<MeshStandardMaterial>(null);
  useFrame(({ clock }) => {
    if (!flickerWindow.current) return;
    const t = clock.elapsedTime;
    flickerWindow.current.emissiveIntensity = Math.sin(t * 17.3) * Math.sin(t * 3.7) > .86 ? .15 : 1.7;
  });
  return <group position={[HAUNTED.x, terrainHeight(HAUNTED.x, HAUNTED.z), HAUNTED.z]}>
    <Box pos={[0, -.5, 0]} size={[17.2, 1.4, 13.6]} color={p.stone} map={tex.stone} />
    <Shell spec={specOf('casa-assombrada')} palette={p} height={8.8} wall={p.cloth} wallMap={tex.siding}
      ceilY={3.7} ceil={p.dust} floor={p.wood} floorMap={tex.wood} door={p.metal} />
    <RoofPrism pos={[0, 8.8, 0]} w={17.4} h={4.1} d={13.8} color={p.metal} map={tex.shingle} />
    {/* torre lateral com telhado cônico */}
    <mesh position={[-7.8, 5.4, 4.3]} castShadow>
      <cylinderGeometry args={[2.5, 2.7, 10.8, 10]} /><meshStandardMaterial color={p.cloth} map={tex.siding} bumpMap={tex.siding} bumpScale={.3} roughnessMap={roughnessOf(tex.siding) ?? null} roughness={.98} envMapIntensity={.4} />
    </mesh>
    <mesh position={[-7.8, 12.6, 4.3]} castShadow>
      <coneGeometry args={[3.2, 3.6, 10]} /><meshStandardMaterial color={p.metal} map={tex.shingle} bumpMap={tex.shingle} bumpScale={.3} roughnessMap={roughnessOf(tex.shingle) ?? null} roughness={.98} envMapIntensity={.35} />
    </mesh>
    <WindowUnit pos={[-7.8, 9, 6.85]} lit={false} palette={p} boarded scale={1.25} />
    <Box pos={[5.8, 11.4, -2.5]} size={[1.1, 3.6, 1.1]} color={p.paper} map={tex.brick} />
    {/* varanda torta */}
    <Box pos={[0, .5, 7.9]} size={[18.6, .35, 4.2]} color={p.wood} map={tex.wood} />
    <Box pos={[0, 5.3, 7.9]} size={[18.6, .22, 4.4]} color={p.metal} map={tex.shingle} />
    {[-8.5, -2.9, 2.9, 8.5].map((x, i) => <mesh key={x} position={[x, 2.9, 9.2]} rotation={[0, 0, i === 1 ? .09 : 0]} castShadow>
      <cylinderGeometry args={[.12, .14, 4.7, 8]} /><meshStandardMaterial color={p.paper} roughness={.9} />
    </mesh>)}
    {[-5, 5].map(x => [3, 6.9].map(y =>
      <WindowUnit key={`${x}${y}`} pos={[x, y, 6.35]} palette={p} scale={1.25} lit={x === 5 && y === 6.9} boarded={x === -5} />))}
    {/* janela que pisca sozinha */}
    <mesh position={[0, 7.4, 6.38]}>
      <boxGeometry args={[1.15, 1.5, .1]} />
      <meshStandardMaterial ref={flickerWindow} color={p.blood} emissive={p.blood} emissiveIntensity={1.7} roughness={.4} />
    </mesh>
    <PlaceLight position={[0, 3.6, 9]} color={p.blood} intensity={26} distance={28} />
    <Label text="CASA DOS SUSSURROS" sub="NÃO BATA NA JANELA" palette={p} position={[9.8, 2.2, 12.6]} width={4.6} height={1.5} rotationY={.4} />
  </group>;
}

function Barn({ palette: p, tex }: { palette: Palette; tex: TextureSet }) {
  return <group position={[BARN.x, terrainHeight(BARN.x, BARN.z), BARN.z]}>
    <Box pos={[0, -.5, 0]} size={[16, 1.4, 15]} color={p.stone} map={tex.stone} />
    <Shell spec={specOf('celeiro')} palette={p} height={7.6} wall={p.blood} wallMap={tex.wood}
      floor={p.dust} floorMap={tex.dirt} door={p.wood} flatDoors />
    {[-4.5, -1.5, 1.5, 4.5].map(z => <Box key={z} pos={[0, 7.45, z]} size={[15, .28, .34]} color={p.wood} map={tex.wood} shadow={false} />)}
    <RoofPrism pos={[0, 7.6, 0]} w={16.2} h={4.2} d={15.2} color={p.paper} map={tex.shingle} />
    {/* portões abertos encostados na parede (folhas do Shell) + trilho */}
    <Box pos={[0, 4.75, -7.18]} size={[11.5, .18, .12]} color={p.metal} shadow={false} />
    <Box pos={[0, 5.6, -7.1]} size={[1.8, 1.6, .14]} color={p.metal} shadow={false} />
    <Label text="RED HOLLOW" palette={p} position={[0, 8.7, -7.4]} width={8} height={1.3} />
    {/* silo */}
    <group position={[15, 0, -11]}>
      <mesh position={[0, 5.5, 0]} castShadow>
        <cylinderGeometry args={[3, 3, 11, 14]} /><meshStandardMaterial color={p.chrome} map={tex.stone} bumpMap={tex.stone} bumpScale={.2} roughnessMap={roughnessOf(tex.stone) ?? null} roughness={.7} metalness={.45} envMapIntensity={.8} />
      </mesh>
      <Ball pos={[0, 11, 0]} scale={[3, 1.7, 3]} color={p.rust} rough={.8} metal={.3} shadow />
      {[2.5, 5.5, 8.5].map(y => <mesh key={y} position={[0, y, 0]}>
        <torusGeometry args={[3.02, .06, 5, 24]} /><meshStandardMaterial color={p.rust} roughness={.8} />
      </mesh>)}
    </group>
    {/* fardos de feno, cocho, engradados */}
    {([[-9, -4], [9, 10]] as [number, number][]).map(([x, z], i) => <mesh key={i} position={[x, 1.35, z]} rotation={[0, i, Math.PI / 2]} castShadow>
      <cylinderGeometry args={[1.4, 1.4, 2, 12]} /><meshStandardMaterial color={p.amber} roughness={1} />
    </mesh>)}
    <Box pos={[-11, .55, 6]} size={[3.6, 1.1, 1.2]} color={p.wood} map={tex.wood} />
    <Box pos={[-11, 1.05, 6]} size={[3.3, .14, .9]} color={p.water} shadow={false} />
    {([[-9.5, -8.6], [-8.4, -8.6], [-9, -8.6]] as [number, number][]).map(([x, z], i) =>
      <Box key={i} pos={[x, i === 2 ? 1.35 : .45, z]} size={[.9, .9, .9]} color={p.wood} map={tex.wood} rotation={i * .5} />)}
    <PlaceLight position={[0, 4.5, -9.5]} color={p.amber} intensity={40} distance={28} />
    <mesh position={[0, 5.1, -7.4]}><sphereGeometry args={[.14, 8, 6]} />
      <meshStandardMaterial color={p.amber} emissive={p.amber} emissiveIntensity={1.7} /></mesh>
  </group>;
}

function Chapel({ palette: p, tex }: { palette: Palette; tex: TextureSet }) {
  return <group position={[CHAPEL.x, terrainHeight(CHAPEL.x, CHAPEL.z), CHAPEL.z]} rotation={[0, -Math.PI / 2, 0]}>
    <Box pos={[0, -.5, 0]} size={[11, 1.4, 15]} color={p.stone} map={tex.stone} />
    <Shell spec={specOf('capela')} palette={p} height={7} wall={p.paper} wallMap={tex.siding}
      ceilY={4.7} floor={p.wood} floorMap={tex.wood} door={p.wood} />
    <RoofPrism pos={[0, 7, 0]} w={11} h={3.6} d={15} color={p.metal} map={tex.shingle} />
    {/* torre sineira */}
    <group position={[0, 0, 7.6]}>
      <Shell spec={specOf('capela-torre')} palette={p} height={11.6} wall={p.paper} wallMap={tex.siding}
        floor={p.stone} floorMap={tex.stone} door={p.wood} />
    </group>
    <mesh position={[0, 13.3, 7.6]} rotation={[0, Math.PI / 4, 0]} castShadow>
      <coneGeometry args={[3, 3.4, 4]} /><meshStandardMaterial color={p.metal} map={tex.shingle} bumpMap={tex.shingle} bumpScale={.3} roughnessMap={roughnessOf(tex.shingle) ?? null} roughness={.98} envMapIntensity={.35} />
    </mesh>
    <Box pos={[0, 10, 9.35]} size={[1.5, 2.2, .12]} color={p.metal} shadow={false} />
    <Box pos={[0, 15.7, 7.6]} size={[.14, 1.5, .14]} color={p.paper} shadow={false} />
    <Box pos={[0, 15.9, 7.6]} size={[.85, .14, .14]} color={p.paper} shadow={false} />
    {[-1, 1].map(side => [-4, 0, 4].map(z =>
      <WindowUnit key={`${side}${z}`} pos={[side * 5.05, 3.9, z]} palette={p} scale={1.3} rotationY={side * Math.PI / 2} lit={z === 0} />))}
  </group>;
}

function WaterTower({ palette: p, tex }: { palette: Palette; tex: TextureSet }) {
  return <group position={[WATER_TOWER.x, terrainHeight(WATER_TOWER.x, WATER_TOWER.z), WATER_TOWER.z]}>
    {([[-3, -3], [3, -3], [-3, 3], [3, 3]] as [number, number][]).map(([x, z], i) =>
      <mesh key={i} position={[x * .82, 7, z * .82]} rotation={[z * .028, 0, -x * .028]} castShadow>
        <cylinderGeometry args={[.22, .3, 14.5, 8]} /><meshStandardMaterial color={p.rust} roughness={.8} metalness={.4} />
      </mesh>)}
    {[4, 8, 12].map(y => <mesh key={y} position={[0, y, 0]} rotation={[Math.PI / 2, 0, 0]}>
      <torusGeometry args={[3.6 - y * .09, .07, 5, 4]} /><meshStandardMaterial color={p.rust} roughness={.8} />
    </mesh>)}
    <mesh position={[0, 17.5, 0]} castShadow>
      <cylinderGeometry args={[5.2, 5.2, 6.5, 16]} /><meshStandardMaterial color={p.dust} map={tex.stone} bumpMap={tex.stone} bumpScale={.2} roughnessMap={roughnessOf(tex.stone) ?? null} roughness={.85} metalness={.35} envMapIntensity={.7} />
    </mesh>
    <mesh position={[0, 22.2, 0]} castShadow>
      <coneGeometry args={[5.7, 2.8, 16]} /><meshStandardMaterial color={p.rust} map={tex.shingle} bumpMap={tex.shingle} bumpScale={.3} roughnessMap={roughnessOf(tex.shingle) ?? null} roughness={.95} envMapIntensity={.35} />
    </mesh>
    <Label text="ASHWOOD" palette={p} position={[0, 17.8, 5.25]} width={8} height={2.2} />
    <mesh position={[0, 24, 0]}><sphereGeometry args={[.22, 8, 6]} />
      <meshStandardMaterial color={p.blood} emissive={p.blood} emissiveIntensity={1.7} /></mesh>
  </group>;
}

function ImportedTown({ palette: p }: { palette: Palette }) {
  const { scene } = useGLTF(assetUrl(buildingAsset.url));
  const buildings = useMemo(() => ABANDONED_BUILDINGS.map(spec => {
    const clone = scene.clone(true);
    const box = new Box3().setFromObject(clone);
    const size = box.getSize(new Vector3());
    const scale = 9.5 * spec.scale / size.y;
    const center = box.getCenter(new Vector3());
    clone.scale.setScalar(scale);
    clone.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
    clone.traverse(n => { if (n instanceof Mesh) { n.castShadow = true; n.receiveShadow = true; } });
    return { clone, spec };
  }), [scene]);
  return <>{buildings.map(({ clone, spec }, i) =>
    <group key={i} position={[spec.x, terrainHeight(spec.x, spec.z), spec.z]} rotation={[0, spec.yaw, 0]}>
      <primitive object={clone} />
    </group>)}
    <Label text="HOLLOW CREEK" sub="POPULAÇÃO: —" palette={p} position={[-14, 3.2, -86]} width={7.5} height={2.1} rotationY={.5} />
  </>;
}

function Forest() {
  const { scene } = useGLTF(assetUrl(forestAsset.url));
  const parts = useMemo(() => {
    scene.updateMatrixWorld(true);
    const result: { geometry: Mesh['geometry']; material: Mesh['material']; transform: Matrix4 }[] = [];
    scene.traverse(n => { if (n instanceof Mesh) result.push({ geometry: n.geometry, material: n.material, transform: n.matrixWorld.clone() }); });
    return result;
  }, [scene]);
  return <>{parts.map((part, i) => <TreeInstances key={i} part={part} />)}</>;
}
function TreeInstances({ part }: { part: { geometry: Mesh['geometry']; material: Mesh['material']; transform: Matrix4 } }) {
  const ref = useRef<InstancedMesh>(null);
  useEffect(() => {
    const mesh = ref.current; if (!mesh) return;
    const dummy = new Object3D();
    TREES.forEach((tree, i) => {
      dummy.position.set(tree.x, terrainHeight(tree.x, tree.z), tree.z);
      dummy.rotation.y = tree.rot;
      dummy.scale.setScalar(tree.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix.clone().multiply(part.transform));
    });
    mesh.count = TREES.length; mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere();
  }, [part]);
  return <instancedMesh ref={ref} args={[part.geometry, part.material, Math.max(1, TREES.length)]} receiveShadow castShadow />;
}

export function World({ palette: p }: { palette: Palette }) {
  const tex = useMemo(() => makeTextures(p), [p]);
  useEffect(() => () => {
    for (const t of Object.values(tex)) { roughnessOf(t)?.dispose(); t.dispose(); }
  }, [tex]);
  const ground = useMemo(() => {
    const geo = new PlaneGeometry(800, 800, 140, 140); geo.rotateX(-Math.PI / 2);
    const points = geo.attributes['position'];
    if (points) {
      // Variação de cor em larga escala por vértice (custo zero por quadro):
      // quebra a repetição da textura — baixadas mais escuras/úmidas,
      // margens da estrada empoeiradas, manchas de mato seco.
      const colors = new Float32Array(points.count * 3);
      const noise = (x: number, z: number) =>
        Math.sin(x * .021 + Math.sin(z * .017) * 2.1) * .5 + Math.sin(z * .013 + Math.sin(x * .019) * 1.7) * .5;
      for (let i = 0; i < points.count; i++) {
        const x = points.getX(i); const z = points.getZ(i);
        const h = terrainHeight(x, z);
        points.setY(i, h - .08);
        const patch = noise(x, z); // -1..1
        const dry = noise(x * 2.7 + 40, z * 2.7 - 25); // manchas menores de capim seco
        const dusty = Math.max(0, 1 - Math.abs(x) / 26) * .5 + Math.max(0, 1 - Math.abs(z - 270) / 22) * .35;
        const shade = .72 + patch * .22 + Math.min(.18, Math.max(-.14, h * .02));
        colors[i * 3] = shade * (1 + dusty * .3 + Math.max(0, dry) * .16);
        colors[i * 3 + 1] = shade * (1 + dusty * .1 - Math.max(0, patch) * .04 + Math.max(0, dry) * .05);
        colors[i * 3 + 2] = shade * (1 - dusty * .22 - Math.max(0, dry) * .12);
      }
      geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
    }
    geo.computeVertexNormals();
    return geo;
  }, []);
  // Asfalto molhado na chuva: roughness cai e o reflexo de ambiente sobe,
  // postes/faróis "espelham" na pista. Só mexe nos 3 materiais da estrada.
  const roadMats = useRef<(MeshStandardMaterial | null)[]>([]);
  useFrame(() => {
    const wet = useGame.getState().sim.weather === 'chuva';
    for (const mat of roadMats.current) {
      if (!mat) continue;
      const targetRough = wet ? .38 : 1;
      const targetEnv = wet ? 1.15 : .5;
      mat.roughness += (targetRough - mat.roughness) * .04;
      mat.envMapIntensity += (targetEnv - mat.envMapIntensity) * .04;
    }
  });
  useEffect(() => () => ground.dispose(), [ground]);
  const dashes = useMemo(() => Array.from({ length: 104 }, (_, i) => ({
    pos: [0, .045, -385 + i * 7.5] as [number, number, number],
    rot: [0, (seeded(i + 5) - .5) * .04, 0] as [number, number, number],
    scale: [1, 1, .75 + seeded(i + 8) * .45] as [number, number, number],
  })).filter((_, i) => i % 17 !== 8), []);
  const roadWear = useMemo(() => Array.from({ length: 240 }, (_, i) => ({
    pos: [(seeded(i + 2100) - .5) * 8.6, .032, (seeded(i + 2110) - .5) * 780] as [number, number, number],
    rot: [-Math.PI / 2, 0, seeded(i + 2120) * Math.PI] as [number, number, number],
    scale: [.5 + seeded(i + 2130) * 1.5, .35 + seeded(i + 2140) * .8, 1] as [number, number, number],
  })), []);
  const reflectors = useMemo(() => Array.from({ length: 66 }, (_, i) => ({
    pos: [(i % 2 ? -4.85 : 4.85), .32, -380 + i * 11.6] as [number, number, number],
    scale: [1, 1, 1] as [number, number, number],
  })), []);

  return <>
    <mesh geometry={ground} receiveShadow>
      <meshStandardMaterial map={tex.ground} bumpMap={tex.ground} bumpScale={.4}
        roughnessMap={roughnessOf(tex.ground) ?? null} roughness={1}
        color={p.paper} vertexColors envMapIntensity={.3} />
    </mesh>
    {/* Rota 13 + cruzamento + rua da cidade */}
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, .015, 0]} receiveShadow>
      <planeGeometry args={[10.5, 800]} />
      <meshStandardMaterial ref={m => { roadMats.current[0] = m; }} map={tex.asphalt} bumpMap={tex.asphalt} bumpScale={.22}
        roughnessMap={roughnessOf(tex.asphalt) ?? null} roughness={1} envMapIntensity={.5} />
    </mesh>
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, .025, 270]} receiveShadow>
      <planeGeometry args={[380, 9.5]} />
      <meshStandardMaterial ref={m => { roadMats.current[1] = m; }} map={retile(tex.asphalt, [1, 52], true)} bumpMap={tex.asphalt} bumpScale={.22}
        roughness={1} envMapIntensity={.5} />
    </mesh>
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-4, terrainHeight(-4, -112) + .03, -112]} receiveShadow>
      <planeGeometry args={[86, 8]} />
      <meshStandardMaterial ref={m => { roadMats.current[2] = m; }} map={retile(tex.asphalt, [1, 12], true)} bumpMap={tex.asphalt} bumpScale={.22}
        roughness={1} envMapIntensity={.5} />
    </mesh>
    {/* acostamento de cascalho/terra dos dois lados da Rota 13 */}
    {[-6.55, 6.55].map(x => <mesh key={x} rotation={[-Math.PI / 2, 0, 0]} position={[x, .008, 0]} receiveShadow>
      <planeGeometry args={[2.7, 800]} />
      <meshStandardMaterial map={tex.gravel} bumpMap={tex.gravel} bumpScale={.35}
        roughnessMap={roughnessOf(tex.gravel) ?? null} roughness={1} envMapIntensity={.3} />
    </mesh>)}
    {[-6.2, 6.2].map(x => <mesh key={`c${x}`} rotation={[-Math.PI / 2, 0, 0]} position={[x, .012, 270]} receiveShadow>
      <planeGeometry args={[380, 2.7]} />
      <meshStandardMaterial map={retile(tex.gravel, [1.4, 52], true)} bumpMap={tex.gravel} bumpScale={.35}
        roughness={1} envMapIntensity={.3} />
    </mesh>)}
    {/* remendos escuros e buracos com terra aparecendo no asfalto */}
    <Instances items={roadWear}>
      <circleGeometry args={[1, 9]} />
      <meshStandardMaterial color={p.wood} roughness={1} envMapIntensity={.3}
        polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
    </Instances>
    <Instances items={dashes}>
      <boxGeometry args={[.16, .025, 3.1]} /><meshStandardMaterial color={p.stripe} roughness={.8} />
    </Instances>
    {[-4.6, 4.6].map(x => <Box key={x} pos={[x, .035, 0]} size={[.1, .02, 800]} color={p.stripe} shadow={false} />)}
    <Instances items={reflectors}>
      <boxGeometry args={[.12, .5, .12]} />
      <meshStandardMaterial color={p.amber} emissive={p.amber} emissiveIntensity={1.9} roughness={.4} />
    </Instances>
    {/* trilhas de terra ligando os locais e a porta de cada casa */}
    {DIRT_PATHS.map((path, i) =>
      <DirtPath key={i} from={path.from} to={path.to} width={path.width} tex={tex} />)}

    <StreetLamps palette={p} />
    <UtilityPoles palette={p} />
    <RoadSigns palette={p} />
    <Fences palette={p} />
    <AbandonedCars palette={p} />
    <DeadTrees palette={p} />
    <GroundDetail palette={p} />
    <GroundPatches palette={p} />
    <Grass palette={p} />
    <Mist palette={p} />

    <Diner palette={p} tex={tex} />
    <Motel palette={p} tex={tex} />
    <Graveyard palette={p} tex={tex} />
    <HauntedHouse palette={p} tex={tex} />
    <Barn palette={p} tex={tex} />
    <Chapel palette={p} tex={tex} />
    <WaterTower palette={p} tex={tex} />
    {HOUSES.map((spec, i) => <House key={i} spec={spec} palette={p} tex={tex} />)}
    <NewPlaces palette={p} tex={tex} />
    <Furniture palette={p} />
    <InteriorLight palette={p} />
    <Suspense fallback={null}><Forest /><ImportedTown palette={p} /></Suspense>

    {/* montanhas no horizonte */}
    {Array.from({ length: 10 }, (_, i) => <mesh key={i}
      position={[(i % 2 ? -1 : 1) * (235 + seeded(i) * 85), -4, (i - 4.5) * 105]}>
      <coneGeometry args={[85 + seeded(i + 3) * 70, 85 + seeded(i + 7) * 55, 6]} />
      <meshStandardMaterial color={i % 3 ? p.pine : p.stone} flatShading roughness={1} envMapIntensity={.25} />
    </mesh>)}
  </>;
}
