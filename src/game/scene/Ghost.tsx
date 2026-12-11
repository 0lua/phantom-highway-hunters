// Fantasma remodelado a partir da referência do dono (frente e costas):
// homem magro, alto e triste, translúcido com brilho azul-esverdeado
// espectral e fios de névoa subindo ao redor do corpo. Cabelo castanho
// bagunçado espetado, rosto pálido alongado, olheiras profundas escuras,
// sobrancelhas caídas, expressão sofrida, orelhas aparentes, pescoço fino,
// camisa social clara com gola, bolso no peito e mangas enroladas até o
// cotovelo, gravata escura frouxa com nó baixo, cinto fino, calça social
// cinza, sapatos sociais, braços longos caídos com mãos pálidas, flutuando
// com os pés fora do chão e as pontas para baixo. Costas: pala/costura da
// camisa, bolsos traseiros da calça e névoa ao redor.
//
// Efeitos: transparência real em todas as peças (opacity .55–.8, depthWrite
// desligado para uma peça não cortar a outra), emissivo ciano suave, halo
// aditivo ao redor do corpo + brilho no chão sob os pés, fumaça procedural
// barata (cones instanciados subindo em hélice + faíscas instanciadas, 2
// draw calls), flutuação com balanço e fade ao piscar — o comportamento de
// visibilidade continua o da simulação (m.visible alternando); aqui só a
// opacidade interpola em ~0,35s em vez de cortar seco. Fraquezas (sal/ferro)
// e interface com Monsters/Scene inalteradas: mesmo draw(m), mesma
// assinatura { palette }. Cores locais fiéis à referência em qualquer tema;
// o ciano espectral acompanha a paleta (p.ghost).
//
// Espírito e fantasma são a MESMA criatura (correção do dono): as duas
// aparições usam este corpo/rosto. O espírito (caso do sino no cemitério)
// só ganha acessórios sobre o mesmo modelo — correntes cruzadas no peito e
// o sino enferrujado na mão — sem virar outra criatura. Nomes, casos e
// fraquezas (sal/ferro nos dois) ficam como estão no bestiário.
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { AdditiveBlending, BackSide, DoubleSide, Group, InstancedMesh, Mesh, Object3D, type Material } from 'three';
import { terrainHeight } from '../sim/content';
import type { CreatureRigHandle } from './Werewolf';
import type { Palette } from './palette';
import type { Vec3 } from './rig';

// Paleta local da referência.
const C = {
  skin: 0xdcebe6, skinShade: 0xa9c4c0,
  hair: 0x5d4230,
  shirt: 0xe9f1ee, shirtShade: 0xb7ccc8,
  tie: 0x2c3a3c, belt: 0x303f3d, buckle: 0x9fb4b2,
  pants: 0x7b8b90, pantsDark: 0x5f7076,
  shoe: 0x39484a, dark: 0x1c2a32, socket: 0x3a525c,
  glow: 0x9fe8e0,
} as const;

type Mat = { color: number; opacity: number; ei?: number; rough?: number; metal?: number };
/** Material espectral: sempre transparente e sem depthWrite (sem cortes). */
function GM({ color, opacity, ei = .3, rough = .55, metal = 0 }: Mat) {
  return <meshStandardMaterial color={color} transparent opacity={opacity} depthWrite={false}
    emissive={C.glow} emissiveIntensity={ei} roughness={rough} metalness={metal} />;
}
const skin: Mat = { color: C.skin, opacity: .72, ei: .34 };
const skinShade: Mat = { color: C.skinShade, opacity: .66, ei: .3 };
const shirt: Mat = { color: C.shirt, opacity: .68, ei: .3 };
const shirtShade: Mat = { color: C.shirtShade, opacity: .62, ei: .28 };
const pants: Mat = { color: C.pants, opacity: .75, ei: .24, rough: .8 };
const pantsDark: Mat = { color: C.pantsDark, opacity: .72, ei: .22, rough: .85 };
const hair: Mat = { color: C.hair, opacity: .8, ei: .14, rough: .9 };
const dark: Mat = { color: C.dark, opacity: .8, ei: .08, rough: .7 };

/** Elipsoide espectral (cabeça, peito, mãos…). */
function Ell({ pos = [0, 0, 0], scale, rot = [0, 0, 0], mat }: { pos?: Vec3; scale: Vec3; rot?: Vec3; mat: Mat }) {
  return <mesh position={pos} rotation={rot} scale={scale}><sphereGeometry args={[1, 14, 11]} /><GM {...mat} /></mesh>;
}
/** Caixa espectral (gola, bolso, gravata, sobrancelhas…). */
function Box({ pos = [0, 0, 0], size, rot = [0, 0, 0], mat }: { pos?: Vec3; size: Vec3; rot?: Vec3; mat: Mat }) {
  return <mesh position={pos} rotation={rot}><boxGeometry args={size} /><GM {...mat} /></mesh>;
}
/** Segmento de membro: nasce na junta e desce -Y afunilando. */
function SegG({ len, r1, r2, pos = [0, 0, 0], rot = [0, 0, 0], mat, flat = 1 }:
  { len: number; r1: number; r2: number; pos?: Vec3; rot?: Vec3; mat: Mat; flat?: number }) {
  return <group position={pos} rotation={rot} scale={[1, 1, flat]}>
    <mesh position={[0, -len / 2, 0]}><cylinderGeometry args={[r2, r1, len, 10]} /><GM {...mat} /></mesh>
  </group>;
}
/** Cilindro elíptico (tronco da camisa, cinto, punho enrolado, pescoço). */
function Cyl({ pos = [0, 0, 0], r1, r2, h, rot = [0, 0, 0], squash = 1, mat, open = false }:
  { pos?: Vec3; r1: number; r2: number; h: number; rot?: Vec3; squash?: number; mat: Mat; open?: boolean }) {
  return <mesh position={pos} rotation={rot} scale={[1, 1, squash]}>
    <cylinderGeometry args={[r1, r2, h, 14, 1, open]} /><GM {...mat} />
  </mesh>;
}

type Item = { pos: Vec3; rot?: Vec3; scale: Vec3 };
/** Cópias instanciadas da mesma peça (cabelo espetado, dedos, botões) em 1 draw call. */
function Inst({ items, kind, mat }: { items: Item[]; kind: 'cone' | 'box' | 'sphere'; mat: Mat }) {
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
  return <instancedMesh ref={ref} frustumCulled={false} args={[undefined, undefined, Math.max(1, items.length)]}>
    {kind === 'cone' ? <coneGeometry args={[1, 1, 6]} /> : kind === 'box' ? <boxGeometry args={[1, 1, 1]} /> : <sphereGeometry args={[1, 8, 6]} />}
    <GM {...mat} />
  </instancedMesh>;
}

// Cabelo bagunçado espetado: tufos para cima/frente/lados + franja caída.
const HAIR_SPIKES: Item[] = [
  [-.07, .16, .02, .5, 0, .55], [-.03, .19, .05, .35, 0, .2], [.02, .2, .03, .3, 0, -.15],
  [.07, .17, .0, .45, 0, -.5], [.1, .12, -.04, .2, 0, -.85], [-.1, .12, -.03, .25, 0, .85],
  [-.05, .17, -.07, -.35, 0, .3], [.04, .18, -.08, -.4, 0, -.25], [0, .15, -.11, -.7, 0, 0],
  [-.08, .1, .07, .9, 0, .5], [.085, .1, .06, .85, 0, -.55], [-.02, .13, .1, 1.05, 0, .1],
].map(([x, y, z, rx, ry, rz]) => ({ pos: [x, y, z] as Vec3, rot: [rx, ry, rz] as Vec3, scale: [.04, .11, .04] as Vec3 }));
// Dedos longos pálidos, levemente curvados para dentro.
const FINGERS: Item[] = [-1.5, -.5, .5, 1.5].map(c => ({
  pos: [c * .018, -.1, .012] as Vec3, rot: [Math.PI + .35, 0, c * .07] as Vec3,
  scale: [.01, .085 - Math.abs(c) * .01, .01] as Vec3,
}));
// Botões da camisa (a gravata cobre os de cima; os de baixo aparecem).
const BUTTONS: Item[] = [1.33, 1.24].map(y => ({ pos: [0, y, .124] as Vec3, scale: [.012, .012, .006] as Vec3 }));
// Passadores do cinto.
const BELT_LOOPS: Item[] = [-.14, -.06, .06, .14].map(x => ({
  pos: [x, 1.14, x === -.14 || x === .14 ? 0 : .11] as Vec3,
  rot: [0, x === -.14 ? Math.PI / 2 : x === .14 ? -Math.PI / 2 : 0, 0] as Vec3,
  scale: [.022, .07, .012] as Vec3,
}));

const WISPS = 14; const SPARKS = 18;

export const Ghost = forwardRef<CreatureRigHandle, { palette: Palette; spirit?: boolean }>(function Ghost({ palette: p, spirit = false }, ref) {
  const root = useRef<Group>(null); const body = useRef<Group>(null); const head = useRef<Group>(null);
  const tie = useRef<Group>(null); const bell = useRef<Group>(null);
  const arms = useRef<(Group | null)[]>([]); const legs = useRef<(Group | null)[]>([]);
  const wisps = useRef<InstancedMesh>(null); const sparks = useRef<InstancedMesh>(null);
  const dummy = useRef(new Object3D());
  const mats = useRef<Material[]>([]); const fade = useRef(0); const lastPhase = useRef<number | null>(null);

  useImperativeHandle(ref, () => ({ draw(m) {
    const r = root.current; if (!r) return;
    // Fade do piscar: m.visible continua mandando; só a opacidade interpola.
    const dt = lastPhase.current === null ? 0 : Math.min(.1, Math.max(0, m.phase - lastPhase.current));
    lastPhase.current = m.phase;
    if (m.health <= 0) { fade.current = 0; r.visible = false; return; }
    const target = m.visible ? 1 : 0;
    fade.current += Math.sign(target - fade.current) * Math.min(Math.abs(target - fade.current), dt / .35);
    r.visible = fade.current > .02;
    if (!r.visible) return;
    if (!mats.current.length) r.traverse(o => {
      if (o instanceof Mesh) {
        const mat = o.material as Material & { opacity: number };
        mat.userData['baseOpacity'] = mat.opacity; mats.current.push(mat);
      }
    });
    const flicker = .96 + Math.sin(m.phase * 7.3) * .04;
    for (const mat of mats.current) (mat as Material & { opacity: number }).opacity =
      (mat.userData['baseOpacity'] as number) * fade.current * flicker;

    r.position.set(m.x, terrainHeight(m.x, m.z) + .3 + Math.sin(m.phase * 1.4) * .08, m.z);
    r.rotation.y = m.yaw;
    const attack = m.lunge > 0 ? Math.sin((1 - m.lunge / .42) * Math.PI) : 0;
    if (body.current) {
      body.current.rotation.x = .05 + attack * .38;
      body.current.rotation.z = Math.sin(m.phase * 1.1) * .045;
      body.current.rotation.y = Math.sin(m.phase * .7) * .06;
    }
    if (head.current) { // cabisbaixo e triste; levanta no ataque
      head.current.rotation.x = .2 - attack * .34 + Math.sin(m.phase * .9) * .04;
      head.current.rotation.z = Math.sin(m.phase * .8) * .07;
    }
    if (tie.current) tie.current.rotation.x = Math.sin(m.phase * 1.7) * .06 + attack * .3;
    if (bell.current) bell.current.rotation.z = Math.sin(m.phase * 3.2) * .4;
    arms.current.forEach((arm, i) => { // caídos ao lado do corpo; alcançam no ataque
      if (!arm) return;
      arm.rotation.x = Math.sin(m.phase * 1.3 + i * Math.PI) * .07 - attack * 1.25;
      arm.rotation.z = (i ? -1 : 1) * (.1 + attack * .18);
    });
    legs.current.forEach((leg, i) => {
      if (!leg) return;
      leg.rotation.x = Math.sin(m.phase * 1.15 + i * Math.PI) * .06 - attack * .18;
      leg.rotation.z = (i ? -1 : 1) * .03;
    });
    // Névoa: fios subindo em hélice ao redor do corpo (escala some nas pontas).
    const d = dummy.current;
    if (wisps.current) {
      for (let i = 0; i < WISPS; i++) {
        const t = (m.phase * .06 + i / WISPS) % 1;
        const a = i * 2.4 + m.phase * .45 + t * 3.2;
        const rad = .27 + Math.sin(t * Math.PI) * .13;
        const s = Math.sin(t * Math.PI);
        d.position.set(Math.sin(a) * rad, .05 + t * 2.05, Math.cos(a) * rad);
        d.rotation.set(Math.cos(a) * .5, 0, -Math.sin(a) * .5);
        d.scale.set(.012 + s * .03, .16 + s * .22, .009 + s * .014);
        d.updateMatrix(); wisps.current.setMatrixAt(i, d.matrix);
      }
      wisps.current.instanceMatrix.needsUpdate = true;
    }
    if (sparks.current) {
      for (let i = 0; i < SPARKS; i++) {
        const t = (m.phase * .09 + i / SPARKS) % 1;
        const a = i * 3.7 + m.phase * .3;
        const rad = .28 + (i % 5) * .07;
        const s = Math.sin(t * Math.PI) * .014;
        d.position.set(Math.sin(a) * rad, t * 2.15, Math.cos(a) * rad);
        d.rotation.set(0, 0, 0); d.scale.set(s, s, s);
        d.updateMatrix(); sparks.current.setMatrixAt(i, d.matrix);
      }
      sparks.current.instanceMatrix.needsUpdate = true;
    }
  } }), []);

  return <group ref={root}>
    {/* halo espectral ao redor do corpo + brilho no chão sob os pés */}
    <mesh position={[0, 1.05, 0]} scale={[.46, 1.12, .4]} renderOrder={1}>
      <sphereGeometry args={[1, 16, 12]} />
      <meshBasicMaterial color={p.ghost} transparent opacity={.045} depthWrite={false}
        blending={AdditiveBlending} side={BackSide} />
    </mesh>
    <mesh position={[0, -.26, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
      <circleGeometry args={[.55, 20]} />
      <meshBasicMaterial color={C.glow} transparent opacity={.13} depthWrite={false} blending={AdditiveBlending} />
    </mesh>
    <group ref={body}>
      {/* pernas: calça social cinza, barra enrolada, sapato com ponta para baixo */}
      {[-1, 1].map((side, i) => <group key={side} ref={g => { legs.current[i] = g; }} position={[side * .098, 1.02, 0]}>
        <SegG len={.5} r1={.08} r2={.06} mat={pants} />
        <SegG len={.42} r1={.056} r2={.044} pos={[0, -.5, -.012]} rot={[-.05, 0, 0]} mat={pants} />
        <Cyl pos={[0, -.9, -.03]} r1={.058} r2={.06} h={.075} mat={pantsDark} />
        <group position={[0, -.96, -.035]} rotation={[.85, 0, 0]}>
          <Ell pos={[0, -.015, .07]} scale={[.05, .035, .115]} mat={{ color: C.shoe, opacity: .78, ei: .2, rough: .45 }} />
          <Box pos={[0, -.045, -.045]} size={[.075, .045, .05]} mat={{ color: C.shoe, opacity: .78, ei: .2, rough: .45 }} />
        </group>
      </group>)}
      {/* quadril, cinto fino com fivela e passadores, bolsos traseiros */}
      <Ell pos={[0, 1.04, 0]} scale={[.16, .13, .12]} mat={pants} />
      <Cyl pos={[0, 1.14, 0]} r1={.17} r2={.175} h={.05} squash={.7} mat={{ color: C.belt, opacity: .8, ei: .18, rough: .6 }} />
      <Box pos={[0, 1.14, .125]} size={[.07, .04, .015]} mat={{ color: C.buckle, opacity: .8, ei: .3, metal: .7, rough: .35 }} />
      <Inst items={BELT_LOOPS} kind="box" mat={{ color: C.belt, opacity: .8, ei: .18 }} />
      {[-1, 1].map(side => <Box key={side} pos={[side * .085, 1.03, -.12]} size={[.105, .02, .012]} mat={pantsDark} />)}
      {/* tronco: camisa social clara solta, pala e costura nas costas */}
      <Cyl pos={[0, 1.42, 0]} r1={.188} r2={.158} h={.54} squash={.66} mat={shirt} />
      <Ell pos={[0, 1.55, 0]} scale={[.195, .185, .132]} mat={shirt} />
      <Ell pos={[0, 1.62, 0]} scale={[.215, .095, .122]} mat={shirt} />
      <Cyl pos={[0, 1.18, 0]} r1={.165} r2={.178} h={.09} squash={.68} mat={shirtShade} />
      <Box pos={[0, 1.59, -.124]} size={[.33, .016, .012]} mat={shirtShade} />
      <Box pos={[0, 1.38, -.12]} size={[.014, .42, .012]} mat={shirtShade} />
      {/* frente: abertura, botões e bolso no peito (lado esquerdo dele) */}
      <Box pos={[0, 1.45, .124]} size={[.02, .4, .01]} mat={shirtShade} />
      <Inst items={BUTTONS} kind="sphere" mat={shirtShade} />
      <Box pos={[.108, 1.47, .112]} size={[.095, .11, .014]} rot={[0, -.18, 0]} mat={shirt} />
      <Box pos={[.108, 1.525, .118]} size={[.095, .016, .014]} rot={[0, -.18, 0]} mat={shirtShade} />
      {/* gola aberta: banda atrás e pontas na frente, peito pálido no V */}
      <mesh position={[0, 1.685, -.01]} rotation={[.12, 0, 0]} scale={[1, 1, .8]}>
        <cylinderGeometry args={[.105, .125, .07, 14, 1, true, Math.PI * .55, Math.PI * .9]} />
        <meshStandardMaterial color={C.shirt} transparent opacity={.68} depthWrite={false}
          emissive={C.glow} emissiveIntensity={.3} roughness={.55} side={DoubleSide} />
      </mesh>
      {[-1, 1].map(side => <Box key={side} pos={[side * .072, 1.64, .09]} size={[.07, .13, .014]}
        rot={[.25, side * -.35, side * .5]} mat={shirt} />)}
      <Ell pos={[0, 1.62, .07]} scale={[.05, .085, .045]} mat={skin} />
      {/* gravata escura frouxa, nó baixo, ponta até o cinto */}
      <group ref={tie} position={[0, 1.575, .12]}>
        <Box size={[.048, .065, .028]} rot={[.15, 0, .06]} mat={{ color: C.tie, opacity: .8, ei: .16, rough: .7 }} />
        <Box pos={[.004, -.19, .012]} size={[.05, .32, .016]} rot={[.04, 0, .02]} mat={{ color: C.tie, opacity: .8, ei: .16, rough: .7 }} />
        <mesh position={[.008, -.39, .02]} rotation={[Math.PI, 0, .02]} scale={[1, 1, .3]}>
          <coneGeometry args={[.032, .07, 4]} /><GM color={C.tie} opacity={.8} ei={.16} rough={.7} />
        </mesh>
      </group>
      {/* braços longos caídos: manga enrolada até o cotovelo, antebraço e mão pálidos */}
      {[-1, 1].map((side, i) => <group key={side} ref={g => { arms.current[i] = g; }} position={[side * .22, 1.6, 0]}>
        <Ell scale={[.075, .088, .082]} mat={shirt} />
        <SegG len={.3} r1={.07} r2={.058} mat={shirt} />
        <Cyl pos={[0, -.325, 0]} r1={.072} r2={.074} h={.095} mat={shirtShade} />
        <SegG len={.3} r1={.043} r2={.034} pos={[0, -.37, 0]} mat={skin} />
        <Ell pos={[0, -.73, .008]} scale={[.044, .085, .026]} mat={skin} />
        <group position={[0, -.78, .008]}><Inst items={FINGERS} kind="cone" mat={skin} /></group>
        <Ell pos={[-side * .045, -.72, .02]} scale={[.016, .045, .016]} rot={[.3, 0, side * .5]} mat={skin} />
        {spirit && i === 1 && <group ref={bell} position={[0, -.86, .03]}>
          <mesh position={[0, -.04, 0]}><cylinderGeometry args={[.02, .02, .13, 7]} /><GM color={0x6b4a33} opacity={.8} ei={.12} rough={.9} /></mesh>
          <mesh position={[0, -.2, 0]}><coneGeometry args={[.11, .2, 11, 1, true]} />
            <meshStandardMaterial color={0x8a5638} transparent opacity={.78} depthWrite={false}
              emissive={C.glow} emissiveIntensity={.14} metalness={.5} roughness={.6} side={DoubleSide} /></mesh>
          <Ell pos={[0, -.33, 0]} scale={[.04, .04, .04]} mat={dark} />
        </group>}
      </group>)}
      {spirit && [-1, 1].map(side => <group key={side} position={[0, 1.5, .135]} rotation={[.1, 0, side * .5]}>
        {[0, 1, 2, 3, 4, 5, 6, 7].map(i => <mesh key={i} position={[0, -.3 + i * .086, 0]} rotation={[i % 2 ? Math.PI / 2 : 0, 0, 0]}>
          <torusGeometry args={[.03, .011, 5, 10]} />
          <meshStandardMaterial color={0x8fa5a8} transparent opacity={.75} depthWrite={false}
            emissive={C.glow} emissiveIntensity={.18} metalness={.8} roughness={.45} />
        </mesh>)}
      </group>)}
      {/* pescoço fino e cabeça alongada, cabisbaixa */}
      <Cyl pos={[0, 1.72, .01]} r1={.042} r2={.05} h={.17} mat={skinShade} />
      <group ref={head} position={[0, 1.92, .02]}>
        <Ell scale={[.104, .145, .114]} mat={skin} />
        <Ell pos={[0, -.1, .028]} scale={[.082, .1, .088]} mat={skin} />
        <Ell pos={[0, -.185, .045]} scale={[.042, .04, .045]} mat={skinShade} />
        {[-1, 1].map(side => <group key={side}>
          {/* orelhas aparentes */}
          <Ell pos={[side * .105, -.03, -.005]} scale={[.021, .042, .033]} mat={skinShade} />
          {/* olhos fundos, olheiras profundas, sobrancelhas caídas de tristeza */}
          <Ell pos={[side * .042, .008, .102]} scale={[.028, .022, .014]} mat={{ color: C.socket, opacity: .68, ei: .1 }} />
          <Ell pos={[side * .042, -.012, .108]} scale={[.013, .013, .008]} mat={dark} />
          <Ell pos={[side * .044, -.04, .1]} scale={[.032, .016, .012]} mat={{ color: C.socket, opacity: .58, ei: .08 }} />
          <Box pos={[side * .046, .058, .104]} size={[.058, .014, .013]} rot={[0, side * .15, side * -.42]} mat={dark} />
          {/* sulco nasolabial sofrido */}
          <Box pos={[side * .04, -.115, .1]} size={[.01, .055, .008]} rot={[0, 0, side * .25]} mat={skinShade} />
        </group>)}
        {/* nariz, boca pequena virada para baixo, rugas da testa */}
        <mesh position={[0, -.055, .118]} rotation={[.45, 0, 0]}>
          <coneGeometry args={[.024, .075, 8]} /><GM {...skinShade} />
        </mesh>
        {[-1, 1].map(side => <Box key={side} pos={[side * .02, -.152, .098]} size={[.04, .009, .01]}
          rot={[0, side * .2, side * -.3]} mat={dark} />)}
        <Box pos={[0, .095, .104]} size={[.09, .008, .008]} mat={skinShade} />
        {/* cabelo castanho bagunçado: calota, costas até a nuca, costeletas, tufos */}
        <Ell pos={[0, .075, -.022]} scale={[.114, .098, .122]} mat={hair} />
        <Ell pos={[0, -.01, -.078]} scale={[.102, .115, .05]} mat={hair} />
        {[-1, 1].map(side => <Box key={side} pos={[side * .1, -.02, .045]} size={[.022, .09, .03]} mat={hair} />)}
        <Inst items={HAIR_SPIKES} kind="cone" mat={hair} />
      </group>
    </group>
    {/* névoa procedural: fios em hélice + faíscas subindo (2 draw calls) */}
    <instancedMesh ref={wisps} frustumCulled={false} renderOrder={2} args={[undefined, undefined, WISPS]}>
      <coneGeometry args={[1, 1, 7]} />
      <meshBasicMaterial color={C.glow} transparent opacity={.09} depthWrite={false} blending={AdditiveBlending} />
    </instancedMesh>
    <instancedMesh ref={sparks} frustumCulled={false} renderOrder={3} args={[undefined, undefined, SPARKS]}>
      <sphereGeometry args={[1, 6, 5]} />
      <meshBasicMaterial color={0xd8fff8} transparent opacity={.55} depthWrite={false} blending={AdditiveBlending} />
    </instancedMesh>
  </group>;
});
