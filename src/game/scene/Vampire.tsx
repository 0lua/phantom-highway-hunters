// Vampiro da estrada esculpido (refação de qualidade visual pedida pelo
// dono): superfícies contínuas suaves, nenhuma caixa/esfera facetada
// aparente. Tronco de casaco em lathe deformado, colete como casca
// frontal com barra em ponta e decote em V, babado (jabot) como
// superfície ondulada em camadas, capa como tecido paramétrico drapeado
// com ondas e barra rasgada (escura fora, forro vermelho dentro, painel
// central xadrez nas costas), gola alta curva atrás da cabeça, mangas
// bufantes com rugas, mãos longas de dedos curvos com garras, rosto
// angular esculpido (maçãs, mandíbula, sobrancelhas, presas) e cabelo
// penteado para trás com entradas e pico de viúva em mechas tubulares.
// Texturas procedurais em canvas: xadrez da calça, tecido do colete,
// fibras da capa/camisa e couro; materiais PBR (olho brilhante, metal
// da fivela/adaga, couro das botas).
//
// Identidade da referência mantida e comportamento/interface intactos:
// mesmo draw(m) (deslize inclinado, dash com capa abrindo, ataque de
// braços abertos, recuo da cabeça) e mesma assinatura { palette }.
// buildVampireModel() (three puro) é o mesmo modelo renderizado na
// prévia de estúdio e montado pelo componente no jogo.
import { forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import { Color, DoubleSide, Group } from 'three';
import { terrainHeight } from '../sim/content';
import type { Monster } from '../sim/engine';
import {
  blobGeo, canvasTex, fiberTex, gauss, hash, instancedOf, latheGeo,
  leatherTex, meshOf, sstep, stdMat, surfGeo, tubeGeo,
  type CreatureRigHandle, type V3,
} from './Werewolf';
import type { Palette } from './palette';
import { GlbActor, type GlbActorHandle } from './glb/GlbActor';
import { GlbBoundary } from './glb/GlbBoundary';
import { hasGlbModel } from './glb/models';

const C = {
  skin: 0xbcccda, skinShade: 0x869db2,
  hair: 0x0a111e, hairSheen: 0x22334a,
  cape: 0x182635, capeDark: 0x0d1622,
  lining: 0x6d0813, liningDark: 0x7c0a18,
  shirt: 0xcac2ae, vest: 0x8c101d,
  belt: 0x5a3620, silver: 0x6e767e,
  boot: 0x0e131c, black: 0x141a24, bone: 0xe8e2d2, eye: 0xd80f22,
} as const;

export type VampireNodes = {
  body: Group; cape: Group; head: Group; arms: Group[]; elbows: Group[]; legs: Group[];
};

export function buildVampireModel() {
  // ---- texturas procedurais ----
  const plaidTex = canvasTex(256, (ctx, s) => {
    ctx.fillStyle = '#22364a'; ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = 'rgba(12,22,34,.38)';
      ctx.fillRect(i * 64, 0, 26, s); ctx.fillRect(0, i * 64, s, 26);
      ctx.fillStyle = 'rgba(120,160,190,.28)';
      ctx.fillRect(i * 64 + 30, 0, 3, s); ctx.fillRect(0, i * 64 + 30, s, 3);
      ctx.fillStyle = 'rgba(150,40,50,.20)';
      ctx.fillRect(i * 64 + 46, 0, 2, s); ctx.fillRect(0, i * 64 + 46, s, 2);
    }
  });
  const checkTex = canvasTex(256, (ctx, s) => {
    ctx.fillStyle = '#5e0711'; ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#7d0f1e';
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++)
      if ((r + c) % 2) ctx.fillRect(c * 64, r * 64, 64, 64);
    ctx.fillStyle = 'rgba(0,0,0,.18)';
    for (let i = 0; i < 900; i++) ctx.fillRect(hash(i) * s, hash(i + 400) * s, 2, 2);
  });
  const vestTex = canvasTex(256, (ctx, s) => {
    ctx.fillStyle = '#c8c8c8'; ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = 'rgba(70,70,70,.26)';
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const x = c * 32 + (r % 2) * 16, y = r * 32;
      ctx.beginPath(); ctx.moveTo(x, y + 5); ctx.lineTo(x + 7, y + 16); ctx.lineTo(x, y + 27); ctx.lineTo(x - 7, y + 16); ctx.fill();
    }
  });
  const clothTex = fiberTex('#dedede', 'rgba(90,90,90,.22)', 'rgba(255,255,255,.3)', 1300);
  const capeTex = fiberTex('#c6c6c6', 'rgba(20,20,28,.3)', 'rgba(255,255,255,.2)', 1500);
  const leather = leatherTex();

  const skinMat = stdMat(0xffffff, .46, { vertexColors: true });
  const skinPlain = stdMat(C.skin, .46);
  const hairMat = stdMat(C.hair, .34, { map: capeTex });
  const hairSheenMat = stdMat(C.hairSheen, .3);
  const capeMat = stdMat(C.cape, .74, { map: capeTex, bump: capeTex, bumpScale: .01, side: DoubleSide });
  const capeDarkMat = stdMat(C.capeDark, .8, { map: capeTex, side: DoubleSide });
  const liningMat = stdMat(C.lining, .58, { map: capeTex, side: DoubleSide });
  const checkMat = stdMat(0xffffff, .72, { map: checkTex, side: DoubleSide });
  const shirtMat = stdMat(C.shirt, .88, { map: clothTex, bump: clothTex, bumpScale: .012, side: DoubleSide });
  const vestMat = stdMat(0xffffff, .58, { map: vestTex, vertexColors: true, side: DoubleSide });
  const pantsMat = stdMat(0xffffff, .84, { map: plaidTex, bump: clothTex, bumpScale: .008 });
  const beltMat = stdMat(C.belt, .66, { map: leather });
  const bootMat = stdMat(C.boot, .4, { map: leather });
  const silverMat = stdMat(C.silver, .5, { metal: .5 });
  const boneMat = stdMat(C.bone, .38);
  const eyeMat = stdMat(C.eye, .14, { emissive: C.eye, ei: .7 });
  const darkMat = stdMat(0x2a0d12, .6);

  const group = new Group();
  const body = new Group(); group.add(body);

  /* ---- capa drapeada + gola alta (nó animado no dash) ---- */
  const cape = new Group(); cape.position.set(0, 2.02, -.14); body.add(cape);
  const drape = (u: number, v: number): V3 => {
    const uu = u * 2 - 1;
    const width = .34 + v * .39;
    const hem = Math.pow(v, 7) * (Math.abs(Math.sin(u * Math.PI * 3.5 + .4)) * .26 + hash(Math.round(u * 14)) * .06);
    const x = uu * width;
    const y = .08 - v * 2.04 + hem;
    const z = -.06 - v * .15 - (1 - uu * uu) * .09
      + Math.sin(uu * 6.5 + 1) * .075 * v + Math.sin(uu * 12) * .03 * v
      + Math.pow(Math.abs(uu), 3) * (.13 + v * .22);
    return [x, y, z];
  };
  const capeGeo = surfGeo(28, 20, drape, { uv: [4, 3] });
  cape.add(meshOf(capeGeo, capeDarkMat));
  cape.add(meshOf(capeGeo, liningMat, { pos: [0, 0, .014], shadow: false }));
  // painel central xadrez das costas, seguindo o drapeado
  cape.add(meshOf(surfGeo(12, 18, (u, v) => {
    const p = drape(.5 + (u - .5) * .34, .1 + v * .86);
    return [p[0], p[1], p[2] - .016];
  }, { uv: [2, 6] }), checkMat, { shadow: false }));
  // abas frontais longas emoldurando o corpo (forro vermelho à vista)
  for (const side of [-1, 1]) {
    const panel = surfGeo(10, 20, (u, v) => {
      const uu = u * 2 - 1;
      const hem = Math.pow(v, 7) * Math.abs(Math.sin(u * Math.PI * 2)) * .16;
      return [
        side * (.345 + uu * (.035 + v * .035) + v * .045),
        -.03 - v * 1.92 + hem,
        .1 + Math.sin(uu * 2.6 + side) * .045 * (0.3 + v) + v * .035 - Math.abs(uu) * .03,
      ];
    }, { uv: [1.2, 3] });
    cape.add(meshOf(panel, capeMat, { pos: [0, 0, -.012] }));
    cape.add(meshOf(panel, liningMat, { shadow: false }));
  }
  // gola alta em arco suave atrás da cabeça: vermelha por dentro, escura
  // por fora, borda superior enrolada — sem pontas/chamas laterais
  const collarPt = (u: number, v: number): V3 => {
    const uu = u * 2 - 1, a = uu * 1.02;
    const r = .245 + v * .055;
    const top = .335 - Math.abs(uu) * .075; // arco: centro alto, laterais descem
    return [
      Math.sin(a) * r,
      -.05 + v * top,
      .1 - Math.cos(a) * r * .92 - v * .1,
    ];
  };
  const collarGeo = surfGeo(26, 10, collarPt, { uv: [3, 1.4] });
  cape.add(meshOf(collarGeo, capeDarkMat, { pos: [0, 0, -.016] }));
  cape.add(meshOf(collarGeo, liningMat, { shadow: false }));
  { // borda enrolada seguindo o arco
    const edge: V3[] = [];
    for (let k = 0; k <= 16; k++) edge.push(collarPt(k / 16, 1));
    cape.add(meshOf(tubeGeo(edge, [.017, .017], { radial: 8, segs: 24 }), liningMat, { shadow: false }));
    const base: V3[] = [];
    for (let k = 0; k <= 16; k++) base.push(collarPt(k / 16, .06));
    cape.add(meshOf(tubeGeo(base, [.02, .02], { radial: 8, segs: 24 }), capeMat, { shadow: false }));
  }

  /* ---- tronco: casaco, saia do casaco, colete, babado ---- */
  body.add(meshOf(latheGeo(
    [[.02, .9], [.27, .96], [.305, 1.08], [.275, 1.24], [.262, 1.42], [.295, 1.62], [.31, 1.8], [.282, 1.94], [.16, 2.02], [.02, 2.05]],
    {
      seg: 24, rows: 27, uv: [4, 2.6],
      deform: (x, y, z, th) => {
        const shoulder = 1 + .14 * gauss(y, 1.89, .1) * Math.abs(Math.sin(th));
        const chest = .035 * gauss(y, 1.7, .22) * Math.max(0, Math.cos(th));
        return [x * shoulder * .92, y, z * .72 + chest];
      },
    }), capeMat));
  // saia do casaco aberta na frente, barra ondulada
  const coatSkirt = (rOff: number) => latheGeo(
    [[.335 + rOff, 1.26], [.37 + rOff, 1.08], [.425 + rOff, .88]],
    {
      seg: 20, rows: 8, thetaStart: .72, thetaLength: Math.PI * 2 - 1.44, uv: [4, 1.2],
      deform: (x, y, z, th, v) => [x, y + Math.pow(v, 3) * Math.sin(th * 7) * .035, z * .78],
    });
  body.add(meshOf(coatSkirt(0), capeDarkMat));
  body.add(meshOf(coatSkirt(-.014), liningMat, { shadow: false }));
  // ombros marcados do casaco
  for (const side of [-1, 1])
    body.add(meshOf(blobGeo([.125, .105, .135], {
      deform: (x, y, z) => [x + side * Math.max(0, -y) * .3, y, z],
    }), capeMat, { pos: [side * .3, 1.9, 0] }));
  // colete vermelho: casca frontal, decote em V, barra em ponta
  const vestBase = new Color(C.vest), vestDark = vestBase.clone().multiplyScalar(.62);
  body.add(meshOf(latheGeo(
    [[.285, 1.2], [.278, 1.42], [.305, 1.62], [.318, 1.8], [.292, 1.94]],
    {
      seg: 18, rows: 17, thetaStart: -1.02, thetaLength: 2.04, uv: [3.4, 2.6],
      deform: (x, y, z, th) => {
        const point = .17 * gauss(th, 0, .34) * sstep(1.38, 1.2, y); // ponta inferior
        const vee = .24 * gauss(th, 0, .42) * sstep(1.68, 1.94, y); // decote em V
        return [x, y - point - vee, z * .74 + .038 * gauss(y, 1.68, .24) * Math.cos(th)];
      },
      color: (_x, _y, _z, th) => vestBase.clone().lerp(vestDark, sstep(.55, 1.02, Math.abs(th))),
    }), vestMat));
  // botões pretos brilhantes do colete
  body.add(instancedOf(blobGeo([1, 1, .55], { w: 9, h: 7 }), stdMat(C.black, .3),
    [1.64, 1.52, 1.4].map((y, i) => ({
      pos: [0, y, .262 - i * .009] as V3, scale: [.021, .021, .021] as V3,
    }))));
  // lapelas escuras curvas sobre o colete
  for (const side of [-1, 1])
    body.add(meshOf(surfGeo(8, 12, (u, v) => {
      const inner = .082 + v * .045, outer = .168 - v * .02;
      const x = side * (inner + (outer - inner) * u);
      return [x, 1.96 - v * .31, .258 - u * .055 + Math.sin(v * 3) * .01 + (1 - v) * .025];
    }, { uv: [1, 1.6] }), capeMat));
  // babado (jabot) volumoso em três camadas onduladas sobre o peito
  for (let layer = 0; layer < 3; layer++) {
    const zOff = .012 + layer * .018, yOff = layer * .072, wScale = 1 - layer * .13;
    body.add(meshOf(surfGeo(18, 15, (u, v) => {
      const uu = u * 2 - 1;
      const width = (.09 + Math.sin(Math.min(1, v * 1.15) * Math.PI) * .058) * wScale;
      const scallop = Math.pow(v, 5) * Math.abs(Math.sin(u * Math.PI * 3 + layer)) * .02;
      return [
        uu * width,
        2.01 - yOff - v * .245 + scallop,
        .262 + zOff + Math.sin(u * Math.PI * 6 + v * 5 + layer * 1.7) * .018 * (0.35 + v)
          + Math.sin(v * Math.PI * 3.4 + layer) * .024 - Math.abs(uu) * .062,
      ];
    }, { uv: [2.4, 2.4] }), shirtMat, { shadow: false }));
  }
  // gola franzida volumosa ao redor do pescoço
  body.add(meshOf(latheGeo(
    [[.078, 1.925], [.108, 1.985], [.092, 2.04], [.068, 2.075]],
    {
      seg: 26, rows: 9, uv: [5, 1],
      deform: (x, y, z, th) => {
        const wave = 1 + Math.sin(th * 12) * .13;
        return [x * wave, y + Math.sin(th * 12 + 1) * .014, z * wave * .92 + .012];
      },
    }), shirtMat, { shadow: false }));

  /* ---- cinto, fivela, adaga no coldre, bolsa ---- */
  body.add(meshOf(latheGeo(
    [[.292, 1.155], [.305, 1.2], [.305, 1.255], [.292, 1.29]],
    { seg: 25, rows: 8, uv: [6, 1], deform: (x, y, z) => [x, y, z * .75] },
  ), beltMat));
  const buckle = new Group(); buckle.position.set(0, 1.222, .228); body.add(buckle);
  for (const y of [.052, -.052])
    buckle.add(meshOf(tubeGeo([[-.068, y, 0], [.068, y, 0]], [.013, .013], { radial: 7, segs: 2 }), silverMat, { shadow: false }));
  for (const x of [-.069, .069])
    buckle.add(meshOf(tubeGeo([[x, -.052, 0], [x, .052, 0]], [.013, .013], { radial: 7, segs: 2 }), silverMat, { shadow: false }));
  const dagger = new Group(); dagger.position.set(.28, 1.18, .1); dagger.rotation.set(.1, -.4, .42); body.add(dagger);
  dagger.add(meshOf(tubeGeo([[0, -.02, 0], [0, -.24, 0], [0, -.4, 0]], [[.05, .032], [.044, .028], [.008, .006]],
    { radial: 9, segs: 10 }), beltMat));
  dagger.add(meshOf(tubeGeo([[-.075, .015, 0], [.075, .015, 0]], [.013, .011], { radial: 8, segs: 6 }), silverMat, { shadow: false }));
  dagger.add(meshOf(tubeGeo([[0, .02, 0], [0, .15, 0]], [.027, .024], { radial: 10, segs: 7 }), stdMat(C.black, .55)));
  for (let i = 0; i < 3; i++)
    dagger.add(meshOf(tubeGeo([[0, .05 + i * .04, 0], [0, .062 + i * .04, 0]], [.03, .03], { radial: 10, segs: 2 }), silverMat, { shadow: false }));
  dagger.add(meshOf(blobGeo([.04, .04, .04], { w: 14, h: 10 }), silverMat, { pos: [0, .185, 0], shadow: false }));
  body.add(meshOf(blobGeo([.075, .095, .055], {
    deform: (x, y, z) => [x, y, z + .02 * sstep(.02, .09, y)],
  }), beltMat, { pos: [-.28, 1.1, .08], rot: [0, .5, .08] }));

  /* ---- cabeça angular esculpida ---- */
  const head = new Group(); head.position.set(0, 1.92, .02); head.scale.setScalar(1.14); body.add(head);
  head.add(meshOf(tubeGeo([[0, -.08, 0], [0, .06, .005], [0, .18, .01]], [.068, .06, .058], { radial: 11, segs: 8 }), skinPlain));
  const skinBase = new Color(C.skin), skinShade = new Color(C.skinShade);
  head.add(meshOf(blobGeo([.114, .152, .124], {
    w: 22, h: 16,
    deform: (x, y, z) => {
      const jaw = 1 - .26 * sstep(-.02, -.14, y); // mandíbula angular, sem focinho
      const cheek = 1 + .09 * gauss(y, -.01, .04) * gauss(Math.abs(x), .098, .045); // maçãs marcadas
      const chin = .02 * gauss(x, 0, .034) * gauss(y, -.135, .036) * sstep(.04, .1, z);
      const brow = .018 * gauss(y, .05, .032) * gauss(z, .11, .05);
      const temple = 1 - .07 * gauss(y, .085, .045) * gauss(Math.abs(x), .105, .04);
      const flat = z > .07 && y > -.11 && y < .06 ? .07 + (z - .07) * .82 : z; // plano do rosto
      const jawAngle = Math.sign(x) * .011 * gauss(y, -.085, .032) * gauss(Math.abs(x), .082, .032);
      return [x * jaw * cheek * temple + jawAngle, y, flat + chin + brow - .014 * gauss(y, -.15, .045)];
    },
    color: (x, y, z) => {
      const socket = gauss(Math.abs(x), .052, .034) * gauss(y, .032, .03) * sstep(.07, .12, z);
      const under = gauss(y, -.07, .035) * gauss(Math.abs(x), .085, .045) * sstep(.03, .1, z);
      return skinBase.clone().lerp(skinShade, Math.min(1, socket * .75 + under * .5))
        .multiplyScalar(.97 + hash(Math.round(x * 200) + Math.round(y * 200) * 3) * .05);
    },
  }), skinMat, { pos: [0, .312, .008] }));
  // nariz humano proporcional: ponte, ponta e asas discretas
  head.add(meshOf(tubeGeo(
    [[0, .382, .098], [0, .33, .122], [0, .29, .134], [0, .266, .126], [0, .252, .112]],
    [[.013, .017], [.015, .02], [.017, .019], [.016, .014], [.012, .01]], { radial: 9, segs: 12 }), skinPlain, { shadow: false }));
  for (const side of [-1, 1])
    head.add(meshOf(blobGeo([.015, .011, .013], { w: 10, h: 8 }), skinPlain,
      { pos: [side * .019, .258, .117], shadow: false }));
  // olhos vermelhos amendoados, pálpebras e sobrancelhas marcadas
  for (const side of [-1, 1]) {
    head.add(meshOf(blobGeo([.03, .017, .013], { w: 14, h: 10 }), darkMat,
      { pos: [side * .051, .338, .108], rot: [0, side * .3, side * -.16], shadow: false }));
    head.add(meshOf(blobGeo([.017, .0135, .01], { w: 15, h: 11 }), eyeMat,
      { pos: [side * .05, .337, .118], rot: [0, side * .3, side * -.16], shadow: false }));
    head.add(meshOf(blobGeo([.006, .008, .005], { w: 8, h: 6 }), darkMat,
      { pos: [side * .05, .337, .127], shadow: false })); // pupila vertical
    head.add(meshOf(blobGeo([.0035, .0035, .003], { w: 8, h: 6 }),
      stdMat(0xffffff, .1, { emissive: 0xffffff, ei: .5 }),
      { pos: [side * .044, .344, .13], shadow: false }));
    head.add(meshOf(tubeGeo( // pálpebra superior
      [[side * .02, .352, .118], [side * .051, .359, .12], [side * .082, .348, .104]],
      [.008, .01, .006], { radial: 7, segs: 7 }), skinPlain, { shadow: false }));
    head.add(meshOf(tubeGeo( // sobrancelha escura inclinada sobre o olho vermelho
      [[side * .013, .372, .122], [side * .053, .39, .12], [side * .095, .386, .094]],
      [[.012, .0075], [.014, .0085], [.005, .004]], { radial: 8, segs: 10 }), hairMat, { shadow: false }));
    // orelha pontuda longa e achatada + interior
    head.add(meshOf(tubeGeo(
      [[side * .104, .342, -.005], [side * .152, .388, -.016], [side * .198, .435, -.024]],
      [[.042, .018], [.03, .013], [.004, .003]], { radial: 9, segs: 10 }), skinPlain));
    head.add(meshOf(tubeGeo(
      [[side * .12, .352, .01], [side * .17, .398, .0], [side * .202, .435, -.008]],
      [[.021, .007], [.015, .005], [.003, .002]], { radial: 8, segs: 10 }),
      stdMat(0x9db2c4, .6), { shadow: false }));
  }
  // boca fina, lábio inferior e presas discretas
  head.add(meshOf(tubeGeo(
    [[-.046, .204, .1], [0, .197, .114], [.046, .204, .1]],
    [.0055, .007, .0055], { radial: 7, segs: 8 }), stdMat(0x6e1420, .45), { shadow: false }));
  head.add(meshOf(blobGeo([.03, .011, .013], { w: 12, h: 8 }), stdMat(0xb98a94, .5),
    { pos: [0, .185, .105], shadow: false }));
  for (const side of [-1, 1]) // presas discretas
    head.add(meshOf(tubeGeo(
      [[side * .028, .198, .108], [side * .029, .174, .112], [side * .028, .156, .108]],
      [.007, .005, .0012], { radial: 7, segs: 7 }), boneMat, { shadow: false }));
  // cabelo preto penteado para trás: calota com entradas + mechas + pico
  head.add(meshOf(blobGeo([.136, .152, .147], {
    w: 20, h: 14,
    deform: (x, y, z) => {
      // linha do cabelo recua nas têmporas (entradas em V), pico no centro
      const hairline = -.045 + .1 * sstep(.012, .095, Math.abs(x));
      let yy = y, zz = z;
      if (z > .01 && y < hairline) { zz = z - (hairline - y) * .85; yy = hairline - (hairline - y) * .18; }
      const back = sstep(-.05, -.14, z) * sstep(.02, -.13, y); // desce na nuca
      return [x * (1 + .05 * back), yy - back * .09, zz - back * .015];
    },
  }), hairMat, { pos: [0, .415, -.022] }));
  for (let i = -3; i <= 3; i++) { // mechas penteadas para trás com brilho
    const x = i * .032;
    head.add(meshOf(tubeGeo(
      [[x * .8, .5 - Math.abs(i) * .012, .085 - Math.abs(i) * .014],
       [x, .565 - Math.abs(i) * .01, -.01],
       [x * 1.05, .5, -.125], [x * .95, .36, -.155]],
      [.015, .017, .015, .008], { radial: 7, segs: 12 }),
      i % 2 ? hairSheenMat : hairMat, { shadow: false }));
  }
  for (const side of [-1, 1]) // costeletas longas
    head.add(meshOf(tubeGeo(
      [[side * .118, .44, .01], [side * .12, .32, .015], [side * .112, .23, .02]],
      [[.02, .032], [.017, .029], [.006, .011]], { radial: 8, segs: 10 }), hairMat));
  head.add(meshOf(tubeGeo( // pico de viúva
    [[0, .475, .1], [0, .425, .118], [0, .39, .122]],
    [[.026, .014], [.02, .011], [.003, .003]], { radial: 8, segs: 8 }), hairMat, { shadow: false }));

  /* ---- braços: mangas bufantes, punho franzido, mãos com garras ---- */
  const arms: Group[] = [], elbows: Group[] = [], legs: Group[] = [];
  const puff = (cx: number) => (x: number, y: number, z: number, a: number, t: number): V3 => {
    // dobras longitudinais e franzidos transversais da manga bufante
    const wrinkle = 1 + Math.sin(a * 9 + t * 5) * .045 + Math.sin(a * 4 - t * 14) * .03
      + Math.sin(t * 22) * .018;
    return [cx + (x - cx) * wrinkle, y, z * wrinkle];
  };
  for (const side of [-1, 1]) {
    const arm = new Group(); arm.position.set(side * .31, 1.88, 0); body.add(arm);
    arms.push(arm);
    arm.add(meshOf(blobGeo([.105, .112, .112], {
      deform: (x, y, z) => [x + side * Math.max(0, -y) * .25, y, z],
    }), capeMat, { pos: [side * .01, -.03, 0] }));
    arm.add(meshOf(tubeGeo(
      [[0, .02, 0], [side * .03, -.13, .004], [side * .035, -.27, .007], [side * .025, -.42, .01]],
      [.068, .104, .092, .058], { radial: 13, segs: 15, uv: [4, 2.4], deform: puff(side * .03) }), shirtMat));
    const elbow = new Group(); elbow.position.set(side * .025, -.44, .01); arm.add(elbow);
    elbows.push(elbow);
    elbow.add(meshOf(tubeGeo(
      [[0, .03, 0], [0, -.12, .008], [0, -.25, .012], [0, -.36, .015]],
      [.056, .094, .078, .046], { radial: 13, segs: 14, uv: [4, 2.2], deform: puff(0) }), shirtMat));
    // punho com babado franzido volumoso
    elbow.add(meshOf(latheGeo(
      [[.052, -.345], [.088, -.395], [.104, -.45], [.082, -.492]],
      {
        seg: 24, rows: 9, uv: [5, 1],
        deform: (x, y, z, th) => {
          const wave = 1 + Math.sin(th * 10) * .19;
          return [x * wave, y + Math.sin(th * 10 + 1) * .013, z * wave];
        },
      }), shirtMat, { shadow: false }));
    // mão pálida longa e proporcional: palma estreita, dedos e garras
    elbow.add(meshOf(blobGeo([.043, .078, .047], {
      deform: (x, y, z) => [x * (1 - .22 * sstep(-.03, -.075, y)), y, z + .01 * sstep(0, -.07, y)],
    }), skinPlain, { pos: [0, -.56, .018] }));
    for (let f = 0; f < 4; f++) {
      const fx = (f - 1.5) * .021, len = .088 - Math.abs(f - 1.5) * .008;
      elbow.add(meshOf(tubeGeo(
        [[fx, -.625, .03], [fx * 1.1, -.625 - len * .55, .042], [fx * 1.16, -.625 - len, .056]],
        [.0125, .0105, .0075], { radial: 7, segs: 8 }), skinPlain, { shadow: false }));
      elbow.add(meshOf(tubeGeo(
        [[fx * 1.16, -.625 - len, .056], [fx * 1.2, -.646 - len, .068]],
        [.006, .001], { radial: 7, segs: 6 }), boneMat, { shadow: false }));
    }
    elbow.add(meshOf(tubeGeo( // polegar
      [[-side * .038, -.545, .036], [-side * .062, -.615, .052], [-side * .07, -.675, .066]],
      [.012, .0105, .007], { radial: 8, segs: 10 }), skinPlain, { shadow: false }));

    /* ---- pernas: calça xadrez sutil + botas até o joelho ---- */
    const leg = new Group(); leg.position.set(side * .155, 1.0, 0); body.add(leg);
    legs.push(leg);
    leg.add(meshOf(tubeGeo(
      [[0, .08, 0], [side * .012, -.24, .012], [0, -.5, .005]],
      [[.128, .122], [.117, .11], [.086, .082]],
      {
        radial: 11, segs: 13, uv: [2.2, 2.2],
        deform: (x, y, z) => [x, y, z + .03 * gauss(y, -.22, .18) * sstep(.02, .11, z)], // coxa
      }), pantsMat));
    leg.add(meshOf(tubeGeo(
      [[0, -.46, .005], [0, -.6, 0]],
      [.082, .074], { radial: 13, segs: 7, uv: [2.2, 1] }), pantsMat));
    // bota alta: cano com boca larga dobrada, pé pontudo e salto
    leg.add(meshOf(latheGeo(
      [[.062, -.94], [.07, -.78], [.078, -.62], [.096, -.52], [.112, -.465], [.104, -.43]],
      {
        seg: 18, rows: 17, uv: [3, 2],
        deform: (x, y, z, th) => [x, y + Math.sin(th * 2 + side) * .008 * sstep(-.55, -.44, y), z * .92 + .01 * gauss(y, -.8, .12) * Math.max(0, -Math.cos(th))],
      }), bootMat));
    leg.add(meshOf(blobGeo([.07, .048, .165], {
      deform: (x, y, z) => [x * (1 - .45 * sstep(.05, .16, z)), y - .012 * sstep(.02, .15, z), z],
    }), bootMat, { pos: [0, -.955, .085] }));
    leg.add(meshOf(tubeGeo(
      [[0, -.97, .2], [0, -.982, .3]],
      [[.042, .03], [.006, .005]], { radial: 10, segs: 7 }), bootMat, { shadow: false }));
    leg.add(meshOf(tubeGeo(
      [[0, -.94, -.055], [0, -1.0, -.06]],
      [[.045, .04], [.04, .035]], { radial: 10, segs: 6 }), bootMat, { shadow: false }));
  }

  return { group, nodes: { body, cape, head, arms, elbows, legs } as VampireNodes };
}

const VampireProcedural = forwardRef<CreatureRigHandle, { monster: Monster; palette: Palette }>(function VampireProcedural({ monster }, ref) {
  const root = useRef<Group>(null);
  const model = useMemo(() => buildVampireModel(), []);

  // Animação/comportamento preservados: deslize inclinado, dash, ataque, recuo.
  useImperativeHandle(ref, () => ({ draw(m: Monster) {
    const r = root.current; if (!r) return;
    const n = model.nodes;
    r.visible = m.health > 0 && m.visible;
    const dash = m.dashTime > 0 ? 1 : 0;
    r.position.set(m.x, terrainHeight(m.x, m.z) + .14 + Math.sin(m.phase * 2.6) * .07, m.z);
    r.rotation.y = m.yaw;
    const attack = m.lunge > 0 ? Math.sin((1 - m.lunge / .42) * Math.PI) : 0;
    n.body.rotation.x = .14 + dash * .3 + attack * .32;
    n.body.rotation.z = Math.sin(m.phase * 1.8) * .04;
    n.cape.rotation.x = -.1 - dash * .38 + Math.sin(m.phase * 3.4) * .06;
    const flare = 1 + dash * .25 + attack * .2;
    n.cape.scale.set(flare, 1, 1);
    n.head.rotation.z = Math.sin(m.phase * 1.3) * .09;
    n.head.rotation.x = -.08 - attack * .2;
    n.arms.forEach((arm, i) => {
      arm.rotation.x = -.28 - dash * .5 - attack * 1.3 + Math.sin(m.phase * 2.2 + i * Math.PI) * .07;
      arm.rotation.z = (i ? 1 : -1) * (.3 + attack * .55 + dash * .25);
    });
    n.elbows.forEach(arm => { arm.rotation.x = -.35 - attack * .3; });
    n.legs.forEach((leg, i) => {
      leg.rotation.x = .22 + dash * .45 + Math.sin(m.phase * 2.6 + i * Math.PI) * .1;
    });
  } }), [model]);

  return <group ref={root} position={[monster.x, terrainHeight(monster.x, monster.z), monster.z]}><primitive object={model.group} /></group>;
});


/**
 * Vampiro com GLB opcional (registro em glb/models.ts): sem modelo
 * registrado é exatamente o procedural acima; com modelo, o procedural
 * cobre o carregamento/erro e o GLB assume com a mesma assinatura draw(m)
 * (deslize inclinado, dash, ataque viram parâmetros de pose).
 */
export const Vampire = forwardRef<CreatureRigHandle, { monster: Monster; palette: Palette }>(function Vampire(props, ref) {
  const procedural = useRef<CreatureRigHandle>(null);
  const glb = useRef<GlbActorHandle>(null);
  const root = useRef<Group>(null);
  useImperativeHandle(ref, () => ({ draw(m: Monster) {
    if (!glb.current || !root.current) { procedural.current?.draw(m); return; }
    const r = root.current;
    r.visible = m.health > 0 && m.visible;
    r.position.set(m.x, terrainHeight(m.x, m.z) + .14 + Math.sin(m.phase * 2.6) * .07, m.z);
    r.rotation.y = m.yaw;
    glb.current.pose({
      phase: m.phase * 2.2, amp: .35, lean: .14,
      dash: m.dashTime > 0 ? 1 : 0,
      attack: m.lunge > 0 ? Math.sin((1 - m.lunge / .42) * Math.PI) : 0,
      armSpread: .35,
    });
  } }), []);
  if (!hasGlbModel('vampiro')) return <VampireProcedural ref={ref} {...props} />;
  return <group ref={root} position={[props.monster.x, terrainHeight(props.monster.x, props.monster.z), props.monster.z]}>
    <GlbBoundary label="vampiro" fallback={<VampireProcedural ref={procedural} {...props} />}>
      <GlbActor ref={glb} actor="vampiro" />
    </GlbBoundary>
  </group>;
});
