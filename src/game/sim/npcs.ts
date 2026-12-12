// Moradores NPC de Hollow Creek (lógica pura, sem React/Three).
//
// Moradores a partir das referências do dono (10) + extras de época (3),
// espalhados pelos lugares
// que o jogador visita: diner (atendente atrás do balcão + cliente sentada),
// mercado, escritório do motel, delegacia, posto, varanda de uma casa,
// frente da capela, calçada da cidade, trailer, celeiro e cruzamento.
// Roupas ganharam cara de cidade pequena americana de estrada (avental de
// diner, boné de posto, flanela, macacão) sem apagar as referências.
// Rotina simples e barata: andar entre dois pontos próximos com pausa nas
// pontas olhando para o lugar/estrada, parar e encarar o jogador quando ele
// chega perto (a conversa é pelo E/botão Ação, via engine.interact) e dar
// passagem — nunca empilhar em jogador/parceira/monstro nem bloquear porta:
// os caminhos ficam fora dos vãos e a separação empurra o morador para o
// lado, com a colisão do mundo resolvendo depois (resolveCollisions).
//
// O visual procedural vive em scene/npcModels.ts; cada morador tem um
// `actor` registrado em scene/glb/models.ts (url null = procedural), então
// trocar por um GLB gerado das referências é só registrar o modelo lá.
import { terrainHeight } from './content';
import { resolveCollisions } from './world';

export type NpcId = 'lia' | 'nina' | 'theo' | 'bento' | 'otavio' | 'rui' | 'davi' | 'marina' | 'enzo' | 'andre' | 'horacio' | 'vera' | 'tomas';
export type NpcMode = 'andar' | 'sentado';

export type NpcDef = {
  id: NpcId;
  /** Nome original do morador (prompt de interação e legenda). */
  name: string;
  /** Onde mora/trabalha (relatório/diário futuro). */
  place: string;
  /** Ator no registro de GLB (scene/glb/models.ts). */
  actor: string;
  /** Altura em metros — bate com o modelo procedural e com o futuro GLB. */
  height: number;
  radius: number;
  mode: NpcMode;
  /** Pontos da rotina (1 = fica no lugar; 2 = vai e volta). Fora de portas. */
  waypoints: { x: number; z: number }[];
  /** Rumo nas pausas (olhando para o balcão, a estrada, a porta…). */
  pauseYaw: number;
  speed: number;
  /**
   * Altura absoluta do piso onde ele pisa (interior/varanda têm piso acima
   * do terreno). null = segue o terreno (rua/posto).
   */
  floorY: number | null;
  /** Altura do assento acima do piso (só sentado). */
  seatY?: number;
  /** Falas curtas rotativas, com dicas dos casos. */
  lines: string[];
};

const pt = (x: number, z: number) => ({ x, z });
// Piso dos interiores: base do prédio + 0,18 (ver scene/interiors.tsx).
const floorOf = (x: number, z: number) => terrainHeight(x, z) + .18;

export const NPC_DEFS: NpcDef[] = [
  {
    // Referência: moça de cabelo preto longo com franja, blusa roxa de gola,
    // casaco azul-claro amarrado na cintura, calça azul larga e tênis.
    id: 'lia', name: 'Lia Prado', place: 'Diner Última Parada', actor: 'npc-lia',
    height: 1.66, radius: .38, mode: 'andar',
    // Atrás do balcão do diner (balcão em z≈-6,6; parede em z≈-8,2).
    waypoints: [pt(-24, -7.68), pt(-18, -7.68)], pauseYaw: 0, speed: .8,
    floorY: floorOf(-20, -1),
    lines: [
      'O café daqui espanta o sono. O que anda lá fora, nem café espanta. Fica até o amanhecer se puder.',
      'Ouviu o sino do cemitério de Santa Cinza? Ninguém toca aquele sino. Ninguém vivo, pelo menos.',
      'Se for mexer com espírito, leva sal grosso. Minha avó jurava que sal rompe a manifestação deles.',
      'A Nina ali na mesa viu luzes no cemitério de novo. Ela finge que não liga, mas não dorme direito há dias.',
    ],
  },
  {
    // Referência: moça de trança lateral, blusa amarela de gola alta,
    // saia preta plissada e botas pretas.
    id: 'nina', name: 'Nina Sales', place: 'Diner Última Parada', actor: 'npc-nina',
    height: 1.62, radius: .38, mode: 'sentado',
    // Cadeira da mesa leste do diner, de frente para a mesa (e para a porta).
    waypoints: [pt(-16.7, -2.28)], pauseYaw: 0, speed: 0,
    floorY: floorOf(-20, -1), seatY: .5,
    lines: [
      'Senta um pouco. Lá fora a estrada olha de volta, sabia? Principalmente perto do cemitério.',
      'O sineiro de Santa Cinza foi enterrado sem o sino da família. Desde então, à meia-noite… ele cobra.',
      'Se o EMF disparar junto de uma sepultura, não corre. Sal ou ferro, e mira com calma.',
      'Eu trabalho no mercado de dia. De noite, prefiro o diner. Aqui a luz pelo menos não pisca sozinha.',
    ],
  },
  {
    // Referência: rapaz de cabelo cacheado volumoso, moletom cinza largo,
    // bermuda jeans e tênis branco.
    id: 'theo', name: 'Theo Ramos', place: 'Mercado Hollow', actor: 'npc-theo',
    height: 1.74, radius: .4, mode: 'andar',
    // Corredor da frente do mercado, entre as prateleiras e a porta.
    waypoints: [pt(-25.1, -74.5), pt(-25.1, -81.5)], pauseYaw: Math.PI / 2, speed: .95,
    floorY: floorOf(-27, -78),
    lines: [
      'O mercado fechou faz tempo, mas minha mãe ainda manda eu buscar remédio aqui. Não conta pra ninguém.',
      'Do outro lado da estrada tem o cemitério. Quando o sino toca, as prateleiras daqui tremem junto.',
      'Um cara de olhos totalmente negros passou na estrada ontem. Não era lente, mano. Não era.',
      'Se for pra Casa dos Sussurros, leva água benta. E não aceita acordo nenhum que ofereçam pela janela.',
    ],
  },
  {
    // Referência: homem grandão de óculos, camiseta preta lisa (sem texto/
    // logo), calça azul-marinho justa e tênis.
    id: 'bento', name: 'Bento Siqueira', place: 'Motel Lua Crescente', actor: 'npc-bento',
    height: 1.92, radius: .46, mode: 'andar',
    // Atrás do balcão do escritório do motel.
    waypoints: [pt(16.1, 31.4), pt(16.1, 34.4)], pauseYaw: Math.PI / 2, speed: .75,
    floorY: floorOf(19, 33),
    lines: [
      'Quarto tem. O 4 eu não alugo: o hóspede de lá saiu em 87 e a TV continua ligando sozinha.',
      'Se ouvir passos no corredor de madrugada, não abre a porta. Hóspede de verdade bate e espera.',
      'Um sujeito pálido rondou o estacionamento ontem. Sorriu pra câmera. A câmera não gravou ele.',
      'Pra vampiro, estaca de madeira no peito. O resto só irrita. Aprendi isso do pior jeito: ouvindo.',
    ],
  },
  {
    // Referência: homem magro e alto, camisa branca de manga curta,
    // gravata listrada, calça escura justa e sapato preto.
    id: 'otavio', name: 'Otávio Lins', place: 'Delegacia de Ashwood', actor: 'npc-otavio',
    height: 1.88, radius: .38, mode: 'andar',
    // Sala da delegacia, entre as escrivaninhas e a porta (sem tapar o vão).
    waypoints: [pt(23.8, -152.4), pt(23.8, -147.6)], pauseYaw: -Math.PI / 2, speed: .85,
    floorY: floorOf(26, -150),
    lines: [
      'Sou o escrivão. Registro tudo: desaparecidos, gado sem coração, sino que toca sozinho. A pasta só cresce.',
      'No celeiro de Red Hollow as pegadas viram patas no meio do caminho. Eu vi as fotos. Não era urso.',
      'Lobisomem só cai com prata, caçador. Bala comum fecha a ferida antes de você recarregar.',
      'O policial lá fora não dorme direito desde o Marco 13. Se ele te mandar não seguir o sino, obedece.',
    ],
  },
  {
    // Referência: homem forte, camisa clara de manga enrolada, suspensórios
    // marrons, cinto largo, calça escura e botas pesadas.
    id: 'rui', name: 'Rui Barreto', place: 'Posto Estrela Cadente', actor: 'npc-rui',
    height: 1.84, radius: .44, mode: 'andar',
    // Pátio do posto, ao lado da ilha das bombas, fora da porta da loja.
    waypoints: [pt(20, 196.2), pt(20, 202.2)], pauseYaw: -Math.PI / 2, speed: .9,
    floorY: null,
    lines: [
      'Abastece e segue, parceiro. Quem para no Marco 13 depois da meia-noite costuma virar história.',
      'O trailer ali embaixo acende a luz sozinho. O dono sumiu faz um ano. A luz, não.',
      'Ouvi uivo vindo do celeiro de Red Hollow. Cachorro nenhum uiva daquele tamanho, te garanto.',
      'Se um pálido de casaco te pedir carona no posto… finge que não viu. E tranca a porta do carro.',
    ],
  },
  {
    // Referência: rapaz de chapéu de aba, regata branca, suspensórios
    // escuros, calça cáqui larga e botas marrons.
    id: 'davi', name: 'Davi Ferraz', place: 'Casa na Rota 13', actor: 'npc-davi',
    height: 1.76, radius: .4, mode: 'andar',
    // Varanda da casa leste (deck em x≈14,5–17,9), fora do vão da porta.
    waypoints: [pt(16.2, 82.2), pt(16.2, 89.8)], pauseYaw: -Math.PI / 2, speed: .85,
    floorY: terrainHeight(24, 86) + .43,
    lines: [
      'Moro aqui faz dois anos. A casa é boa. O quintal, depois da meia-noite, nem tanto.',
      'Uma mulher de vestido claro atravessa a estrada perto do motel. Os carros passam por ela. Por dentro.',
      'Fantasma some e volta perto da vítima. Se a luz do poste piscar, ela já está do seu lado.',
      'Sal grosso espanta fantasma e espírito. Minha varanda tem um fio de sal no degrau. Não pisa nele, tá?',
    ],
  },
  {
    // Referência: moça ruiva de cabelo ondulado longo, óculos de sol na
    // cabeça, camiseta cinza larga, jeans claro largo, bolsa de crochê e
    // sandálias marrons.
    id: 'marina', name: 'Marina Duarte', place: 'Capela de Santa Cinza', actor: 'npc-marina',
    height: 1.68, radius: .4, mode: 'andar',
    // Frente da capela, sem tapar a porta da torre (x≈29, z=-162).
    waypoints: [pt(24.5, -168), pt(24.5, -158.5)], pauseYaw: Math.PI / 2, speed: .85,
    floorY: null,
    lines: [
      'Venho acender vela na capela toda noite. O sineiro merece uma despedida decente, coitado.',
      'O cemitério fica logo ali. Se o sino tocar e você estiver entre as lápides, sai sem olhar pra trás.',
      'Espírito vingativo se prende a um objeto. Acha o objeto, acha o motivo. Sal e ferro fazem o resto.',
      'Meu óculos de sol é otimismo puro: nesta cidade, o amanhecer demora, mas chega. Quase sempre.',
    ],
  },
  {
    // Referência: rapaz de cabelo bagunçado, moletom verde com capuz e
    // bolso canguru, jeans cargo de barra dobrada e tênis bege (sem logo).
    id: 'enzo', name: 'Enzo Almeida', place: 'Hollow Creek', actor: 'npc-enzo',
    height: 1.78, radius: .4, mode: 'andar',
    // Calçada das casas do lado oeste da cidade, fora das portas.
    waypoints: [pt(-17.5, -110), pt(-17.5, -99)], pauseYaw: Math.PI / 2, speed: .95,
    floorY: null,
    lines: [
      'Moro na casa da esquina. De noite ouço passos na calçada e não tem ninguém. Já acostumei. Quase.',
      'Um pálido de casaco passou por aqui ontem, rápido demais pra ser gente. Estaca de madeira, né? Anotei.',
      'O mercado ali na frente fechou, mas a luz de dentro acende sozinha. O Theo jura que não é ele.',
      'Se for caçar no cemitério, leva lanterna boa. A minha apagou sozinha bem na hora do sino. Nunca mais.',
    ],
  },
  {
    // Referência: homem forte de regata branca justa, jeans azul largo,
    // cinto marrom e tênis preto — personagem original, só roupa/porte
    // inspirados na referência, sem identidade de franquia nem logos.
    id: 'andre', name: 'André Vieira', place: 'Motel Lua Crescente', actor: 'npc-andre',
    height: 1.86, radius: .44, mode: 'andar',
    // Calçada em frente aos quartos do motel, sem tapar as portas (x=25).
    waypoints: [pt(23, 43), pt(23, 60)], pauseYaw: -Math.PI / 2, speed: .9,
    floorY: null,
    lines: [
      'Tô de passagem, dormindo no motel. Acordo toda noite com passo no corredor e ninguém do outro lado.',
      'O Bento da recepção falou do quarto 4. Eu pedi o mais longe dele. Não sou bobo.',
      'Vi uma mulher de vestido claro atravessando a estrada sem olhar. O carro da frente passou por ela. Por dentro.',
      'Se a luz do poste piscar quando você passar, não para pra olhar. Segue andando e não responde se chamarem.',
    ],
  },
  {
    // Extra de época: senhor de flanela xadrez, jeans, botas e boné,
    // morador do trailer ao sul.
    id: 'horacio', name: 'Horácio Pires', place: 'Trailer do Viajante', actor: 'npc-horacio',
    height: 1.72, radius: .42, mode: 'andar',
    waypoints: [pt(-16, 227), pt(-16, 237)], pauseYaw: Math.PI / 2, speed: .7,
    floorY: null,
    lines: [
      'Moro nesse trailer faz vinte anos. A estrada muda, o Marco 13 não. Não faz acordo nenhum lá, ouviu?',
      'De madrugada um carro antigo passa sem farol, devagar. Não tem motorista. Eu já contei: não tem.',
      'O posto ali em cima é do Rui. Se precisar de gasolina e conselho, ele tem os dois. O conselho é grátis.',
      'Sal no degrau, ferro na gaveta, prata no bolso. É o kit de quem mora na Rota 13 e quer continuar morando.',
    ],
  },
  {
    // Extra de época: fazendeira/mecânica de macacão jeans, camiseta e
    // boné, cabelo preso — celeiro de Red Hollow.
    id: 'vera', name: 'Vera Campos', place: 'Celeiro de Red Hollow', actor: 'npc-vera',
    height: 1.7, radius: .42, mode: 'andar',
    // Frente do celeiro, sem tapar o portão (z=135, x=64).
    waypoints: [pt(58, 130.5), pt(70, 130.5)], pauseYaw: Math.PI, speed: .85,
    floorY: null,
    lines: [
      'Perdi três cabeças de gado esse mês. Intactas, sem coração. Não foi coiote, caçador. Não foi.',
      'As pegadas saem do celeiro humanas e viram patas na lama. Eu mesma medi: o bicho é grande.',
      'Lobisomem só respeita prata. Minha faca de prata fica no cinto desde que meu pai sumiu nessa estrada.',
      'Se for entrar no celeiro, entra de dia. De noite ele volta pra conferir o que deixou.',
    ],
  },
  {
    // Extra de época: viajante de mochila, flanela e botas, esperando
    // carona no Cruzamento do Marco 13 (que ninguém deveria aceitar).
    id: 'tomas', name: 'Tomás Ribeiro', place: 'Cruzamento do Marco 13', actor: 'npc-tomas',
    height: 1.8, radius: .42, mode: 'andar',
    waypoints: [pt(10, 263), pt(10, 275)], pauseYaw: -Math.PI / 2, speed: .8,
    floorY: null,
    lines: [
      'Tô esperando carona faz horas. Os carros passam, mas nenhum para. É como se não me vissem.',
      'Um sujeito de terno parou ontem e ofereceu tudo que eu quisesse. Eu corri. Meu avô me ensinou.',
      'Não faz acordo no Marco 13. Tá na placa, tá na boca do povo, tá no meu pesadelo de ontem.',
      'Se me der carona até o diner, pago o café. E conto o que eu vi na floresta dos ecos. Você vai querer ouvir.',
    ],
  },
];

export type Npc = {
  def: NpcDef;
  x: number; z: number; yaw: number;
  /** Rumo da cabeça em relação ao corpo (encarar jogador/ameaça). */
  headYaw: number;
  moving: boolean; speed: number; phase: number;
  pause: number; wpIndex: number; talks: number;
  /** Até quando está falando (tempo da sim) — gesto na cena. */
  talkUntil: number;
  /** Assustado com monstro perto (recua; sentado, só encolhe). */
  scared: boolean;
};

export function createNpcs(): Npc[] {
  return NPC_DEFS.map((def, i) => {
    const start = def.waypoints[0]!;
    return {
      def, x: start.x, z: start.z, yaw: def.pauseYaw, headYaw: 0,
      moving: false, speed: 0, phase: i * 1.7,
      // Pausas desencontradas: ninguém anda em sincronia.
      pause: 1 + i * 1.3, wpIndex: def.waypoints.length > 1 ? 1 : 0,
      talks: 0, talkUntil: 0, scared: false,
    };
  });
}

/** Distância em que o morador para a rotina e encara o jogador. */
export const NPC_NOTICE_RANGE = 4;
/** Distância em que o E/botão Ação oferece a conversa (alcança do balcão). */
export const NPC_TALK_RANGE = 3.2;

function dampAngle(current: number, target: number, rate: number, dt: number) {
  const delta = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return current + delta * (1 - Math.exp(-rate * dt));
}
const clampAngle = (a: number) =>
  Math.max(-1.15, Math.min(1.15, Math.atan2(Math.sin(a), Math.cos(a))));

export type NpcContext = {
  player: { x: number; z: number };
  partner: { x: number; z: number; riding?: boolean };
  monsters: { x: number; z: number; health: number }[];
  driving: boolean;
  car: { x: number; z: number };
  time: number;
};

/** Empurra `npc` para longe de (x,z) se estiver perto demais; true se mexeu. */
function separate(npc: Npc, x: number, z: number, min: number, speed: number, dt: number) {
  const dx = npc.x - x; const dz = npc.z - z;
  const d = Math.hypot(dx, dz);
  if (d >= min) return false;
  const nx = d > .01 ? dx / d : 1; const nz = d > .01 ? dz / d : 0;
  const step = Math.min(min - d, speed * dt);
  npc.x += nx * step; npc.z += nz * step;
  return true;
}

/**
 * Avança a rotina de todos os moradores. Muta a lista. Barato: 13 moradores,
 * separação só contra quem está perto (jogador/parceira/monstros/carro).
 */
export function stepNpcs(npcs: Npc[], ctx: NpcContext, dt: number) {
  if (!Number.isFinite(dt) || dt <= 0) return;
  for (const npc of npcs) {
    const def = npc.def;
    npc.phase += dt;
    npc.moving = false; npc.speed = 0; npc.scared = false;

    // Ameaça mais próxima: morador não fica empilhado em monstro — recua
    // (sentado, encolhe e encara; levantar da cadeira seria bug visual).
    let threat: { x: number; z: number } | null = null; let threatD = 3.4;
    for (const m of ctx.monsters) {
      if (m.health <= 0) continue;
      const d = Math.hypot(m.x - npc.x, m.z - npc.z);
      if (d < threatD) { threatD = d; threat = m; }
    }
    const pdx = ctx.player.x - npc.x; const pdz = ctx.player.z - npc.z;
    const playerD = Math.hypot(pdx, pdz);
    const talking = ctx.time < npc.talkUntil;

    if (def.mode === 'sentado') {
      // Sentado não sai do lugar: cabeça acompanha jogador/ameaça.
      const focus = threat ?? (playerD < NPC_NOTICE_RANGE && !ctx.driving ? ctx.player : null);
      const target = focus
        ? clampAngle(Math.atan2(focus.x - npc.x, focus.z - npc.z) - npc.yaw)
        : Math.sin(npc.phase * .4) * .3;
      npc.headYaw = dampAngle(npc.headYaw, target, 4, dt);
      npc.scared = threat !== null;
      continue;
    }

    let moved = false;
    if (threat) {
      npc.scared = true;
      moved = separate(npc, threat.x, threat.z, 2.6, 1.9, dt);
      npc.yaw = dampAngle(npc.yaw, Math.atan2(threat.x - npc.x, threat.z - npc.z), 6, dt);
    } else if (ctx.driving && Math.hypot(ctx.car.x - npc.x, ctx.car.z - npc.z) < 4.5) {
      // Carro chegando: sai da frente em vez de virar enfeite de capô.
      moved = separate(npc, ctx.car.x, ctx.car.z, 3.4, 2.3, dt);
      npc.yaw = dampAngle(npc.yaw, Math.atan2(ctx.car.x - npc.x, ctx.car.z - npc.z), 6, dt);
    } else if (!ctx.driving && playerD < 1.05) {
      // Jogador encostado: dá passagem (não espreme ninguém em parede).
      moved = separate(npc, ctx.player.x, ctx.player.z, 1.05, 1.5, dt);
      npc.yaw = dampAngle(npc.yaw, Math.atan2(pdx, pdz), 6, dt);
    } else if (!ctx.driving && (playerD < NPC_NOTICE_RANGE || talking)) {
      // Perto (ou falando): para a rotina e encara — conversa de cidade
      // pequena. A cabeça acompanha mesmo se o corpo já estiver virado.
      npc.yaw = dampAngle(npc.yaw, Math.atan2(pdx, pdz), 4.5, dt);
      npc.headYaw = dampAngle(npc.headYaw,
        clampAngle(Math.atan2(pdx, pdz) - npc.yaw), 5, dt);
    } else if (def.waypoints.length > 1) {
      if (npc.pause > 0) {
        npc.pause = Math.max(0, npc.pause - dt);
        npc.yaw = dampAngle(npc.yaw, def.pauseYaw, 3, dt);
        npc.headYaw = dampAngle(npc.headYaw, Math.sin(npc.phase * .45) * .35, 2.5, dt);
      } else {
        const target = def.waypoints[npc.wpIndex]!;
        const dx = target.x - npc.x; const dz = target.z - npc.z;
        const d = Math.hypot(dx, dz);
        if (d < .18) {
          npc.wpIndex = (npc.wpIndex + 1) % def.waypoints.length;
          npc.pause = 2.6 + (npc.phase % 2.2);
        } else {
          const step = Math.min(d, def.speed * dt);
          npc.x += dx / d * step; npc.z += dz / d * step;
          npc.yaw = dampAngle(npc.yaw, Math.atan2(dx, dz), 5, dt);
          npc.headYaw = dampAngle(npc.headYaw, 0, 3, dt);
          moved = true;
        }
      }
    }
    // Parceira acompanha o jogador: morador não empilha nela.
    if (!ctx.partner.riding) {
      moved = separate(npc, ctx.partner.x, ctx.partner.z, .95, 1.4, dt) || moved;
    }
    if (moved) {
      npc.moving = true;
      npc.speed = def.speed;
      // Colisão com o mundo depois de qualquer empurrão: parede/balcão/
      // prateleira sempre vencem, o morador desliza em vez de atravessar.
      resolveCollisions(npc, def.radius);
    }
  }
  // Morador × morador (hoje moram longe, mas a regra fica): empurra os dois.
  for (let i = 0; i < npcs.length; i++) for (let j = i + 1; j < npcs.length; j++) {
    const a = npcs[i]!; const b = npcs[j]!;
    if (a.def.mode === 'sentado' || b.def.mode === 'sentado') continue;
    const dx = b.x - a.x; const dz = b.z - a.z;
    const d = Math.hypot(dx, dz); const min = a.def.radius + b.def.radius + .25;
    if (d >= min || d < .0001) continue;
    const push = (min - d) / 2;
    a.x -= dx / d * push; a.z -= dz / d * push;
    b.x += dx / d * push; b.z += dz / d * push;
    resolveCollisions(a, a.def.radius);
    resolveCollisions(b, b.def.radius);
  }
}

/** Morador mais perto do jogador dentro do alcance de conversa, ou null. */
export function nearestNpc(npcs: Npc[], player: { x: number; z: number }): Npc | null {
  let best: Npc | null = null; let bestD = NPC_TALK_RANGE;
  for (const npc of npcs) {
    const d = Math.hypot(player.x - npc.x, player.z - npc.z);
    if (d < bestD) { bestD = d; best = npc; }
  }
  return best;
}

/**
 * Empurra o jogador para fora do corpo de cada morador (círculo XZ), igual
 * ao policial. Muta `player`; retorna true se houve contato. Quem chama
 * resolve a colisão com o mundo depois.
 */
export function resolveNpcPlayerCollisions(
  npcs: Npc[], player: { x: number; z: number }, playerRadius: number,
): boolean {
  let hit = false;
  for (const npc of npcs) {
    const dx = player.x - npc.x; const dz = player.z - npc.z;
    const min = npc.def.radius + playerRadius;
    const d = Math.hypot(dx, dz);
    if (d >= min) continue;
    hit = true;
    if (d < .0001) { player.x = npc.x - min; continue; }
    player.x = npc.x + dx / d * min;
    player.z = npc.z + dz / d * min;
  }
  return hit;
}

export function npcLine(npc: Npc) {
  const lines = npc.def.lines;
  return `${npc.def.name}: "${lines[((npc.talks % lines.length) + lines.length) % lines.length]}"`;
}

/** Duração da legenda pela extensão da fala (mesmo espírito da parceira). */
export function npcSpeechDuration(line: string) {
  return Math.max(3.2, Math.min(7.5, line.length / 17));
}

/** Conversa: devolve a fala, avança o rodízio e encara o jogador. */
export function talkToNpc(npc: Npc, player: { x: number; z: number }, time: number) {
  const line = npcLine(npc);
  npc.talks++;
  npc.talkUntil = time + npcSpeechDuration(line);
  if (npc.def.mode !== 'sentado') {
    npc.yaw = Math.atan2(player.x - npc.x, player.z - npc.z);
  }
  return line;
}
