// Registro de modelos GLB reais por ator.
//
// Enquanto `url` for null (e não houver `loadUrl`), o ator continua 100%
// procedural — nenhum arquivo é pedido e nada muda visualmente. Registrar um
// modelo liga o caminho GLB (GlbActor) com o procedural de reserva enquanto
// carrega e se o GLB falhar (GlbBoundary).
//
// COMO REGISTRAR UM GLB NOVO (3 passos):
// 1. Gere/obtenha o .glb (image-to-3D), de preferência já otimizado
//    (meshopt/draco são decodificados pelo drei) e com o personagem de pé,
//    olhando para a frente. Confira a pose dos braços (baixo/A/T).
// 2. Entregue o arquivo por UM destes caminhos:
//    a) Base64 preguiçoso — RECOMENDADO para o GitHub Pages. O push do
//       repositório é snapshot só-texto (UTF-8): binário em public/ NÃO vai
//       para docs/, então um .glb solto quebraria no Pages. Base64 dentro de
//       um chunk JS vai como texto e funciona nos dois lugares:
//         // src/game/scene/glb/data/vampiro.ts
//         export default "base64:..."  (ou só o base64, sem prefixo)
//         // aqui:  loadUrl: () => import('./data/vampiro').then(m => m.default)
//       O chunk só é baixado quando o ator monta. Custo: +33% de tamanho.
//       Para um teste rápido local, `url: 'base64:...'` inline também serve.
//    b) Asset do Lovable — suba o .glb pelo Lovable (vira /__l5e/assets-v1/…)
//       e registre `url: '/__l5e/assets-v1/<id>/vampiro.glb'`. assetUrl()
//       resolve: no Lovable/dev serve local; no Pages busca do site público
//       do Lovable (mesmo caminho dos GLBs de cenário em World.tsx).
//    c) URL https pública qualquer: `url: 'https://…/vampiro.glb'` (precisa
//       de CORS liberado). Arquivo em public/models/ só funciona no dev e no
//       Lovable — NÃO no Pages (ver item a) — por isso não é o caminho aqui.
// 3. Ajuste `height` (metros, bate com o procedural), `yawOffset` se o modelo
//    não olhar para +Z (ex.: Math.PI se olhar para -Z, ±Math.PI/2 de lado) e
//    `armPose` conforme a pose gerada. Teste no jogo; se algo sair errado,
//    volte `url` para null — o procedural assume de novo na hora.
import { assetUrl } from '@/lib/asset-url';
import type { ArmPose, BoneName } from './skin';

export type ActorId =
  | 'cacador' | 'parceira' | 'vampiro' | 'lobisomem'
  | 'fantasma' | 'demonio' | 'policial' | 'carro'
  // Moradores NPC (sim/npcs.ts): url null = procedural de npcModels.ts;
  // registrar um GLB aqui troca o morador sem mexer em rotina/animação.
  | 'npc-lia' | 'npc-nina' | 'npc-theo' | 'npc-bento' | 'npc-otavio'
  | 'npc-rui' | 'npc-davi' | 'npc-marina' | 'npc-enzo' | 'npc-andre'
  | 'npc-horacio' | 'npc-vera' | 'npc-tomas';

export type SocketName = 'maoDireita' | 'maoEsquerda' | 'costas' | 'cabeca';

export type SocketConfig = {
  /** Osso pai do socket (padrão: mão→cotovelo, costas→chest, cabeça→head). */
  bone?: BoneName;
  /** Posição em metros relativa ao osso (padrão calculado da altura/pose). */
  position?: [number, number, number];
  /** Rotação Euler em radianos. */
  rotation?: [number, number, number];
};

export type GlbModelConfig = {
  /** URL do GLB, 'base64:…' inline, ou null = procedural (padrão). */
  url: string | null;
  /** Alternativa preguiçosa: resolve para URL ou base64 (chunk separado). */
  loadUrl?: () => Promise<string>;
  /** Altura alvo em metros (normalização apoia os pés no chão). */
  height: number;
  /** Correção de direção em radianos (frente do jogo = +Z). */
  yawOffset: number;
  /** Pose dos braços do modelo gerado (muda o eixo do balanço). */
  armPose?: ArmPose;
  /** Descruza pernas cruzadas da pose gerada (ver uncrossLegs em skin.ts). */
  uncrossLegs?: boolean;
  /** Substitui as pernas do modelo por pernas novas retas com jeans/bota
   *  limpos (ver legs.ts): recorta a malha abaixo do quadril e gera
   *  coxa/canela/bota proporcionais. Para pose cruzada + textura riscada
   *  que o descruzamento não resolve (parceira). */
  rebuildLegs?: boolean;
  /** |x| do pivô coxa/canela em fração da altura (padrão .09; pernas
   *  estreitas pedem menos, senão o balanço vira órbita e cruza). */
  legBoneX?: number;
  /** |x| dos pivôs [ombro, cotovelo] em fração da altura (padrão
   *  .15/.18; modelo estreito com pivô fora do braço estica o
   *  antebraço em folha ao balançar). */
  armBoneX?: [number, number];
  /** Cor multiplicativa opcional (clona materiais). */
  tint?: number;
  /** false = sem skinning (carro): malha rígida, pose() vira no-op. */
  skinned?: boolean;
  /** Escala pelo comprimento em z em vez da altura (carro: 5,5 m). */
  fitLength?: number;
  /** Ajustes finos dos sockets (mão direita/esquerda, costas, cabeça). */
  sockets?: Partial<Record<SocketName, SocketConfig>>;
};

// Alturas batendo com os modelos procedurais atuais (medidas nos builders).
export const GLB_MODELS: Record<ActorId, GlbModelConfig> = {
  // Caçador real (Krea/Hunyuan3D 2.1 a partir da referência nova
  // oficial do Paulo, 2026-12-12; otimizado: 40 mil tris, 385 KB,
  // textura webp 1024 + meshopt). Braços retos ao lado do corpo,
  // óculos/barba/jaqueta/bandoleira/pochetes fiéis à referência.
  // A espingarda já vem modelada nas costas — o backGun procedural
  // não é usado no GLB.
  cacador: {
    url: null,
    loadUrl: () => import('./data/cacador').then(m => m.default),
    height: 1.86, yawOffset: 0, armPose: 'down',
    // Socket recalibrado p/ o modelo novo medindo a mão real da malha
    // (centroide dos vértices de pele) com skinning/poses reais do
    // jogo: [-.025,-.244,-.128] deixa o cabo a 0,3-2,3 cm do centro
    // da mão em porte/mira/andando/correndo (o valor do modelo
    // antigo, [-.13,-.11,.06], ficava ~26 cm fora da mão nova).
    sockets: { maoDireita: { position: [-.025, -.244, -.128] } },
  },
  // Parceira real (Krea/Hunyuan3D 2.1 a partir da referência nova
  // oficial do Paulo, 2026-12-12; otimizada: 40 mil tris, 430 KB,
  // textura webp 1024 + meshopt). Xadrez/regata/fivela/jeans/botas
  // fiéis e pernas PRÓPRIAS retas e paralelas — sem rebuildLegs
  // (as pernas refeitas de legs.ts eram p/ o modelo antigo cruzado).
  parceira: {
    url: null,
    loadUrl: () => import('./data/parceira').then(m => m.default),
    height: 1.68, yawOffset: 0, armPose: 'down',
    // Pivôs medidos no modelo: centro das pernas ~.068H, ombro
    // ~.115H e cotovelo/antebraço ~.145H (mais estreita que o padrão).
    legBoneX: .068, armBoneX: [.115, .145],
  },
  vampiro: { url: null, height: 2.45, yawOffset: 0 },
  // Lobisomem real (Meshy AI, baixado pelo Paulo em 2026-12-12;
  // curvado de pelagem cinza, membros completos, 57 mil tris/606 KB,
  // textura clareada p/ noite). Substitui o do Tripo (braço cotoco).
  // Altura base 2,5 m × escala da variante (cinzento 2,13 m, alfa
  // 2,75 m) — curvado, maior que o caçador (1,86 m).
  lobisomem: {
    url: null,
    loadUrl: () => import('./data/lobisomem').then(m => m.default),
    height: 2.5, yawOffset: 0, armPose: 'down',
  },
  fantasma: { url: null, height: 2.15, yawOffset: 0 },
  demonio: { url: null, height: 2.45, yawOffset: 0 },
  policial: { url: null, height: 1.86, yawOffset: 0 },
  carro: { url: null, height: 1.53, yawOffset: 0, skinned: false, fitLength: 5.5 },
  // Alturas batendo com sim/npcs.ts (NPC_DEFS).
  // Lia (NPC de roxo) real: Krea/Hunyuan3D 2.1 da referência do Paulo,
  // otimizado 454 KB. Braços cruzados na pose gerada.
  'npc-lia': { url: null, loadUrl: () => import('./data/npc-lia').then(m => m.default), height: 1.66, yawOffset: 0, armPose: 'down' },
  'npc-nina': { url: null, height: 1.62, yawOffset: 0 },
  'npc-theo': { url: null, height: 1.74, yawOffset: 0 },
  'npc-bento': { url: null, height: 1.92, yawOffset: 0 },
  'npc-otavio': { url: null, height: 1.88, yawOffset: 0 },
  'npc-rui': { url: null, height: 1.84, yawOffset: 0 },
  'npc-davi': { url: null, height: 1.76, yawOffset: 0 },
  'npc-marina': { url: null, height: 1.68, yawOffset: 0 },
  'npc-enzo': { url: null, height: 1.78, yawOffset: 0 },
  // André (NPC de regata) real: Krea/Hunyuan3D 2.1, otimizado 361 KB.
  'npc-andre': { url: null, loadUrl: () => import('./data/npc-andre').then(m => m.default), height: 1.86, yawOffset: 0, armPose: 'down' },
  'npc-horacio': { url: null, height: 1.72, yawOffset: 0 },
  'npc-vera': { url: null, height: 1.7, yawOffset: 0 },
  'npc-tomas': { url: null, height: 1.8, yawOffset: 0 },
};

export function glbConfig(actor: ActorId): GlbModelConfig {
  return GLB_MODELS[actor];
}

/** true se há modelo registrado (senão o ator nem monta o caminho GLB). */
export function hasGlbModel(actor: ActorId): boolean {
  const cfg = GLB_MODELS[actor];
  return cfg.url !== null || cfg.loadUrl !== undefined;
}

// ---------------------------------------------------------------------------
// Resolução de URL: base64 -> Blob URL (cacheado), caminho absoluto ->
// assetUrl (regra Lovable/Pages), https/data/blob passam direto.
// ---------------------------------------------------------------------------
const blobUrlCache = new Map<string, string>();

export function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/^data:[^,]*,/, '').replace(/\s/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function resolveGlbSource(source: string): string {
  if (source.startsWith('base64:') || /^[A-Za-z0-9+/=\s]{64,}$/.test(source.trim())) {
    const cached = blobUrlCache.get(source);
    if (cached) return cached;
    const bytes = base64ToBytes(source.replace(/^base64:/, ''));
    let url: string;
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      url = URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer], { type: 'model/gltf-binary' }));
    } else {
      url = `data:model/gltf-binary;base64,${source.replace(/^base64:/, '')}`;
    }
    blobUrlCache.set(source, url);
    return url;
  }
  if (source.startsWith('/')) return assetUrl(source);
  return source;
}

/** URL final síncrona do ator, ou null se procedural/preguiçoso. */
export function resolveGlbUrl(actor: ActorId): string | null {
  const { url } = GLB_MODELS[actor];
  return url === null ? null : resolveGlbSource(url);
}

const lazyCache = new Map<ActorId, Promise<string>>();

/** Promise cacheada da URL final (para loadUrl preguiçoso + Suspense). */
export function loadGlbUrl(actor: ActorId): Promise<string> {
  const sync = resolveGlbUrl(actor);
  if (sync !== null) return Promise.resolve(sync);
  const cfg = GLB_MODELS[actor];
  if (!cfg.loadUrl) return Promise.reject(new Error(`Sem GLB registrado para ${actor}`));
  let pending = lazyCache.get(actor);
  if (!pending) {
    pending = cfg.loadUrl().then(resolveGlbSource);
    lazyCache.set(actor, pending);
  }
  return pending;
}
