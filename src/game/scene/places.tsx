// Lugares novos da estrada: posto de gasolina, mercado abandonado,
// delegacia e trailer. Todos com entrada de verdade e interior mobiliado
// (planta e colisores em sim/world.ts; aqui só o desenho).
import { terrainHeight } from '../sim/content';
import { GAS_STATION, MARKET, POLICE, TRAILER, specOf } from '../sim/world';
import type { Palette } from './palette';
import type { TextureSet } from './textures';
import { Box, Label, PlaceLight, RoofPrism } from './props';
import { retile } from './textures';
import { EntryBush, Shell, WindowUnit } from './interiors';
import { Ball } from './rig';

function GasStation({ palette: p, tex }: { palette: Palette; tex: TextureSet }) {
  return <group position={[GAS_STATION.x, terrainHeight(GAS_STATION.x, GAS_STATION.z), GAS_STATION.z]}>
    {/* pátio de asfalto ligando a loja à estrada */}
    <mesh position={[-8, .03, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
      <planeGeometry args={[26, 21]} /><meshStandardMaterial color={p.paper} map={retile(tex.asphalt, [2.6, 2.1])} bumpMap={tex.asphalt} bumpScale={.25} roughness={1} envMapIntensity={.5} />
    </mesh>
    {/* loja do posto (frente para a estrada) */}
    <group rotation={[0, GAS_STATION.yaw, 0]}>
      <Box pos={[0, -.5, 0]} size={[13, 1.4, 9]} color={p.stone} map={tex.stone} />
      <Shell spec={specOf('posto')} palette={p} height={4.8} wall={p.paper} wallMap={tex.siding}
        ceilY={3.2} floor={p.dust} floorMap={tex.stone} door={p.blood} />
      <Box pos={[0, 5.02, 0]} size={[13.2, .45, 9.2]} color={p.blood} />
      <Box pos={[0, 5.45, 0]} size={[12.6, .45, 8.6]} color={p.metal} map={tex.shingle} />
      <Label text="ESTRELA CADENTE" sub="POSTO · LOJA · CAFÉ" palette={p} position={[0, 4.15, 4.12]} width={9.5} height={1.7} neon flicker />
      {[-4.1, 4.1].map(x => <WindowUnit key={x} pos={[x, 2.1, 4.05]} palette={p} lit />)}
      {[-1, 1].map(side => <WindowUnit key={side} pos={[side * 6.05, 2.1, 0]} palette={p}
        rotationY={side * Math.PI / 2} lit={side > 0} />)}
      <EntryBush pos={[-2.2, .5, 4.9]} palette={p} /><EntryBush pos={[2.2, .5, 4.9]} palette={p} />
    </group>
    {/* cobertura sobre as bombas */}
    <Box pos={[-8.5, 4.75, 0]} size={[8.6, .4, 15.6]} color={p.paper} />
    <Box pos={[-8.5, 4.52, 0]} size={[7.6, .08, 14.4]} color={p.amber} emissive glow={1.55} shadow={false} />
    <Box pos={[-8.5, 4.45, 0]} size={[8.8, .28, 15.8]} color={p.blood} />
    <Label text="GASOLINA" palette={p} position={[-12.85, 4.6, 0]} width={7} height={1.1} neon rotationY={-Math.PI / 2} />
    {([[-12, -6.5], [-12, 6.5], [-5, -6.5], [-5, 6.5]] as [number, number][]).map(([x, z], i) =>
      <mesh key={i} position={[x, 2.3, z]} castShadow>
        <cylinderGeometry args={[.24, .28, 4.6, 10]} />
        <meshStandardMaterial color={p.chrome} metalness={.6} roughness={.45} />
      </mesh>)}
    <Box pos={[-8.5, .14, 0]} size={[3.4, .28, 12]} color={p.stone} map={tex.stone} />
    {[-3.5, 3.5].map(z => <group key={z} position={[-8.5, 0, z]}>
      <Box pos={[0, .95, 0]} size={[.95, 1.7, 1.5]} color={p.blood} />
      <Box pos={[0, 2.05, 0]} size={[1, .55, 1.55]} color={p.paper} />
      <Label text="GAS" palette={p} position={[-.52, 2.08, 0]} width={1.2} height={.45} rotationY={-Math.PI / 2} />
      <Box pos={[-.5, 1.25, 0]} size={[.05, .5, .9]} color={p.metal} shadow={false} />
      <mesh position={[.55, 1.1, .45]} rotation={[0, 0, .4]}>
        <torusGeometry args={[.42, .05, 5, 12, Math.PI * 1.35]} />
        <meshStandardMaterial color={p.metal} roughness={.8} />
      </mesh>
      <mesh position={[0, 2.55, 0]}>
        <sphereGeometry args={[.13, 8, 6]} />
        <meshStandardMaterial color={p.amber} emissive={p.amber} emissiveIntensity={1.7} />
      </mesh>
    </group>)}
    {/* letreiro alto + quadro de preços */}
    <mesh position={[-14.5, 4.5, -13]} castShadow>
      <cylinderGeometry args={[.14, .18, 9, 8]} /><meshStandardMaterial color={p.metal} metalness={.6} roughness={.5} />
    </mesh>
    <Label text="POSTO" sub="ESTRELA CADENTE · 24H" palette={p} position={[-14.5, 9.7, -13]} width={8} height={2.8} neon flicker rotationY={-.4} />
    <Box pos={[-14.5, 2.2, -13]} size={[.14, 2.4, 1.7]} color={p.paper} rotation={-.4} />
    <Label text="2.89" sub="COMUM · DIESEL" palette={p} position={[-14.62, 2.5, -13.05]} width={1.6} height={1.1} rotationY={-.4 - Math.PI / 2} />
    {/* pilha de pneus + barris */}
    {[0, 1, 2].map(i => <mesh key={i} position={[-3.4, .32 + i * .52, 8.6]} rotation={[Math.PI / 2, 0, 0]} castShadow>
      <torusGeometry args={[.42, .2, 8, 16]} /><meshStandardMaterial color={p.hair} roughness={1} />
    </mesh>)}
    {[-4.6, -3.7].map(x => <mesh key={x} position={[x, .55, -8.4]} castShadow>
      <cylinderGeometry args={[.42, .42, 1.1, 11]} /><meshStandardMaterial color={p.rust} roughness={.8} metalness={.3} />
    </mesh>)}
    <PlaceLight position={[-8.5, 4.1, 0]} color={p.amber} intensity={62} distance={32} />
  </group>;
}

function Market({ palette: p, tex }: { palette: Palette; tex: TextureSet }) {
  return <>
    <group position={[MARKET.x, terrainHeight(MARKET.x, MARKET.z), MARKET.z]} rotation={[0, MARKET.yaw, 0]}>
      <Box pos={[0, -.5, 0]} size={[MARKET.hw * 2 + 1, 1.4, MARKET.hd * 2 + 1]} color={p.stone} map={tex.stone} />
      <Shell spec={specOf('mercado')} palette={p} height={5.5} wall={p.dust} wallMap={tex.brick}
        ceilY={3.7} ceil={p.dust} floor={p.stone} floorMap={tex.stone} door={p.wood} />
      <Box pos={[0, 5.72, 0]} size={[MARKET.hw * 2 + 1.2, .45, MARKET.hd * 2 + 1.2]} color={p.metal} map={tex.shingle} />
      <Box pos={[0, 6.15, 0]} size={[5.4, .5, 4]} color={p.chrome} />
      <Label text="MERCADO HOLLOW" sub="FECHADO · NÃO ENTRE" palette={p} position={[0, 4.6, MARKET.hd + .12]} width={12} height={2} neon flicker />
      {[-5.2, 5.2].map(x => <WindowUnit key={x} pos={[x, 2.4, MARKET.hd + .05]} palette={p} scale={1.3} lit={false} boarded />)}
      {[-1, 1].map(side => [-2.6, 1.6].map(z => <WindowUnit key={`${side}${z}`} pos={[side * (MARKET.hw + .05), 2.5, z]} palette={p} scale={1.3}
        rotationY={side * Math.PI / 2} lit={false} boarded={side < 0} />))}
      {/* toldo rasgado sobre a porta */}
      {[-2.6, 0, 2.6].map((x, i) => <mesh key={x} position={[x, 3.5 - (i === 1 ? .35 : 0), MARKET.hd + 1]}
        rotation={[-.5 - (i === 1 ? .45 : 0), 0, i === 1 ? .16 : 0]} castShadow>
        <boxGeometry args={[2.7, .08, 2.1]} />
        <meshStandardMaterial color={i % 2 ? p.paper : p.leaves} roughness={1} />
      </mesh>)}
      <Label text="FECHADO" palette={p} position={[1.9, 2.1, MARKET.hd + .12]} width={1.9} height={.62} rotationY={.14} />
      {([[-6.4, 6.6], [-5.2, 6.9], [6.5, 6.5]] as [number, number][]).map(([x, z], i) =>
        <Box key={i} pos={[x, .45, z]} size={[.9, .9, .9]} color={p.wood} map={tex.wood} rotation={i * .5} />)}
      <EntryBush pos={[-2.6, .55, MARKET.hd + .9]} palette={p} /><EntryBush pos={[2.8, .55, MARKET.hd + .9]} palette={p} />
    </group>
    {/* caçamba nos fundos */}
    <group position={[-27, terrainHeight(-27, -88.5), -88.5]}>
      <Box pos={[0, 1, 0]} size={[3, 2, 2]} color={p.leaves} />
      <Box pos={[0, 2.08, 0]} size={[3.1, .16, 2.1]} color={p.metal} rotation={.08} />
    </group>
  </>;
}

function PoliceStation({ palette: p, tex }: { palette: Palette; tex: TextureSet }) {
  return <group position={[POLICE.x, terrainHeight(POLICE.x, POLICE.z), POLICE.z]} rotation={[0, POLICE.yaw, 0]}>
    <Box pos={[0, -.5, 0]} size={[POLICE.hw * 2 + 1, 1.4, POLICE.hd * 2 + 1]} color={p.stone} map={tex.stone} />
    <Shell spec={specOf('delegacia')} palette={p} height={5.2} wall={p.paper} wallMap={tex.siding}
      ceilY={3.5} floor={p.dust} floorMap={tex.wood} door={p.cloth} />
    <RoofPrism pos={[0, 5.2, 0]} w={POLICE.hw * 2 + 1.2} h={2.6} d={POLICE.hd * 2 + 1.2} color={p.cloth} map={tex.shingle} />
    <Box pos={[0, 4.45, POLICE.hd + .06]} size={[10.4, 1.05, .14]} color={p.cloth} shadow={false} />
    <Label text="DELEGACIA" sub="CONDADO DE ASHWOOD" palette={p} position={[0, 4.45, POLICE.hd + .16]} width={9.8} height={1.3} neon />
    {[-4.8, 4.8].map(x => <group key={x}>
      <WindowUnit pos={[x, 2.35, POLICE.hd + .05]} palette={p} scale={1.25} lit />
      {[-.4, 0, .4].map(off =>
        <Box key={off} pos={[x + off, 2.35, POLICE.hd + .24]} size={[.05, 1.8, .05]} color={p.metal} shadow={false} />)}
    </group>)}
    {[-1, 1].map(side => [-2.4, 2.4].map(z => <WindowUnit key={`${side}${z}`} pos={[side * (POLICE.hw + .05), 2.35, z]} palette={p} scale={1.25}
      rotationY={side * Math.PI / 2} lit={side > 0} />))}
    <mesh position={[1.35, 3.1, POLICE.hd + .25]}>
      <sphereGeometry args={[.12, 8, 6]} />
      <meshStandardMaterial color={p.amber} emissive={p.amber} emissiveIntensity={1.7} />
    </mesh>
    {/* quadro de avisos + mastro com bandeira */}
    <Box pos={[-2.2, 1.85, POLICE.hd + .12]} size={[1.5, 1.15, .09]} color={p.wood} map={tex.wood} shadow={false} />
    <Box pos={[-2.2, 1.9, POLICE.hd + .18]} size={[1.25, .9, .04]} color={p.paper} shadow={false} />
    <group position={[6.6, 0, 6.4]}>
      <mesh position={[0, 3.5, 0]} castShadow>
        <cylinderGeometry args={[.06, .09, 7, 8]} /><meshStandardMaterial color={p.chrome} metalness={.7} roughness={.4} />
      </mesh>
      <Box pos={[.85, 6.35, 0]} size={[1.65, .95, .05]} color={p.blood} shadow={false} />
      <Box pos={[.45, 6.62, .04]} size={[.8, .42, .03]} color={p.cloth} shadow={false} />
      <Ball pos={[0, 7.08, 0]} scale={[.11, .11, .11]} color={p.amber} rough={.35} metal={.7} />
    </group>
    <EntryBush pos={[-2.8, .55, POLICE.hd + .9]} palette={p} /><EntryBush pos={[2.8, .55, POLICE.hd + .9]} palette={p} />
    <PlaceLight position={[0, 3.4, 7.5]} color={p.amber} intensity={38} distance={28} />
  </group>;
}

function Trailer({ palette: p, tex }: { palette: Palette; tex: TextureSet }) {
  return <group position={[TRAILER.x, terrainHeight(TRAILER.x, TRAILER.z), TRAILER.z]} rotation={[0, TRAILER.yaw, 0]}>
    <Box pos={[0, .28, 0]} size={[8.9, .3, 3.9]} color={p.metal} />
    <Shell spec={specOf('trailer')} palette={p} height={2.5} wall={p.chrome} wallMap={tex.siding}
      ceilY={2.32} ceil={p.paper} floor={p.wood} floorMap={tex.wood} door={p.blood} />
    {/* teto arredondado de alumínio + faixa lateral */}
    <Ball pos={[0, 2.42, 0]} scale={[4.45, 1.05, 1.92]} color={p.chrome} rough={.38} metal={.65} shadow />
    <Box pos={[0, 1.02, 1.72]} size={[8.45, .34, .06]} color={p.blood} shadow={false} />
    <Box pos={[0, 1.02, -1.72]} size={[8.45, .34, .06]} color={p.blood} shadow={false} />
    {[-.2, 2.1, 3.5].map(x => <WindowUnit key={x} pos={[x, 1.72, 1.74]} palette={p} lit />)}
    {[-2.9, .6, 3.2].map(x => <WindowUnit key={x} pos={[x, 1.72, -1.74]} palette={p} rotationY={Math.PI} lit={x > 0} />)}
    <WindowUnit pos={[4.24, 1.72, 0]} palette={p} rotationY={Math.PI / 2} lit />
    {/* toldo sobre a porta + luzinhas */}
    <mesh position={[-1.6, 2.52, 2.45]} rotation={[-.42, 0, 0]} castShadow>
      <boxGeometry args={[3, .07, 1.7]} /><meshStandardMaterial color={p.cloth} roughness={.95} />
    </mesh>
    {Array.from({ length: 9 }, (_, i) => <mesh key={i}
      position={[-3.6 + i * .9, 2.42 - Math.sin(i / 8 * Math.PI) * .22, 2.05]}>
      <sphereGeometry args={[.065, 7, 6]} />
      <meshStandardMaterial color={p.amber} emissive={p.amber} emissiveIntensity={1.7} />
    </mesh>)}
    {/* rodas, macacos e engate */}
    {[-1, 1].map(side => <mesh key={side} position={[.7, .44, side * 1.82]} rotation={[Math.PI / 2, 0, 0]} castShadow>
      <cylinderGeometry args={[.44, .44, .3, 14]} /><meshStandardMaterial color={p.hair} roughness={1} />
    </mesh>)}
    {([[-3.9, -1.5], [-3.9, 1.5], [3.9, -1.5], [3.9, 1.5]] as [number, number][]).map(([x, z], i) =>
      <mesh key={i} position={[x, .22, z]} castShadow>
        <cylinderGeometry args={[.07, .1, .45, 7]} /><meshStandardMaterial color={p.metal} metalness={.6} roughness={.5} />
      </mesh>)}
    {[-1, 1].map(side => <mesh key={side} position={[-5.05, .42, side * .42]} rotation={[0, side * .32, 0]} castShadow>
      <boxGeometry args={[1.9, .1, .1]} /><meshStandardMaterial color={p.metal} metalness={.6} roughness={.5} />
    </mesh>)}
    <mesh position={[-5.85, .3, 0]} castShadow>
      <cylinderGeometry args={[.16, .16, .6, 8]} /><meshStandardMaterial color={p.rust} roughness={.8} />
    </mesh>
    {/* acampamento: cadeiras, cooler e fogueira apagada */}
    {([[-.1, 3.6, .5], [1.1, 3.9, -.4]] as [number, number, number][]).map(([x, z, ry], i) =>
      <group key={i} position={[x, 0, z]} rotation={[0, ry, 0]}>
        <Box pos={[0, .42, 0]} size={[.62, .07, .58]} color={p.cloth} />
        <Box pos={[0, .78, -.3]} size={[.62, .72, .06]} color={p.cloth} />
      </group>)}
    <Box pos={[.5, .32, 3.1]} size={[.85, .64, .55]} color={p.paper} />
    <Box pos={[.5, .68, 3.1]} size={[.9, .1, .6]} color={p.blood} />
    <group position={[2.6, 0, 4.6]}>
      {Array.from({ length: 8 }, (_, i) => <Ball key={i}
        pos={[Math.sin(i / 8 * Math.PI * 2) * .62, .14, Math.cos(i / 8 * Math.PI * 2) * .62]}
        scale={[.24, .17, .24]} color={p.stone} rough={1} flat />)}
      <mesh position={[0, .16, 0]}>
        <sphereGeometry args={[.2, 8, 6]} />
        <meshStandardMaterial color={p.amber} emissive={p.blood} emissiveIntensity={1.5} />
      </mesh>
    </group>
    <PlaceLight position={[-1.6, 2.2, 3.4]} color={p.amber} intensity={28} distance={22} />
  </group>;
}

export function NewPlaces({ palette: p, tex }: { palette: Palette; tex: TextureSet }) {
  return <>
    <GasStation palette={p} tex={tex} />
    <Market palette={p} tex={tex} />
    <PoliceStation palette={p} tex={tex} />
    <Trailer palette={p} tex={tex} />
  </>;
}
