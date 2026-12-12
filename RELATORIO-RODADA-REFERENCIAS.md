# Rodada das referências — 2026-12-11

Rodada a partir do feedback do Paulo após testar a Fase 3 no celular: travamento ao
trocar de arma, personagem estranho, travamento intermitente de movimento, pedidos de
entradas/interiores, mais lugares/casas e carro funcional — com referências visuais
dele para caçador, carro, vampiro, lobisomem, fantasma, demônio e policial.

## Bugs corrigidos

### Travamento ao trocar de arma
A simulação nunca bloqueava o movimento; o problema era a camada de toque: cada zona
guardava um único `pointerId` e um cancelamento/perda de captura (segurar o joystick e
tocar em Arma/HUD com outro dedo) zerava o movimento e nenhum `pointermove` seguinte
era aceito até soltar e tocar de novo. Correção: máquina de ponteiros
(`TouchPointerTracker` em `sim/input.ts`) — dedo de botão nunca rouba/zera
joystick/mira, cancelamento segura o vetor com graça e re-adquire sem novo toque,
segundo dedo de reserva assume ao soltar. `blur` não zera mais o toque.

### Travamento intermitente ("às vezes para e não se mexe, às vezes volta")
Causas encontradas e corrigidas: graça de cancelamento curta demais (800 ms → 2,5 s,
com dedo novo/reserva substituindo o órfão na hora), toque nascido fora das zonas
nunca adotado, reuso de `pointerId` matando a reserva, falta de `visibilitychange`,
estados presos na store (pausa de orientação obsoleta desfazendo pausa manual etc.,
com `recover()` + watchdog de 1 s), colisão em canto sem saída (`unstickPosition` com
espiral até ponto livre, movimento a pé em sub-passos com deslize) e NaN envenenando
posição/timers para sempre (sanitização). Nenhum estado bloqueia o movimento por
tempo indefinido.

## Remodelações pelas referências do Paulo
- **Caçador (Mercer)**: cabelo preto curto cacheado, óculos, barba, jaqueta de couro
  escura com gola levantada e costuras, camiseta preta, pingente, bandoleira fina com
  espingarda nas costas (some quando ela está na mão), adaga no quadril, pochetes,
  jeans azul escuro, botas marrons, tatuagem na mão.
- **Carro**: sedan clássico americano anos 60 preto brilhante procedural (substitui o
  .glb que flutuava), grade cromada, faróis duplos, para-choques/friso cromados,
  rodas que giram/esterçam, lanternas retangulares; sem emblemas/placas. Funcional:
  entrar/sair pela porta, acelerar/frear/ré/freio de mão, direção suavizada, colisão
  com 5 círculos, faróis à noite, som de motor V8, velocímetro, toque dirigindo.
- **Vampiro**: low-poly pálido azulado, olhos vermelhos, orelhas pontudas, gola alta
  vermelha, capa com forro vermelho e barra rasgada, babado, colete vermelho, adaga,
  calça xadrez sutil, botas altas, garras. Fraqueza à estaca mantida.
- **Lobisomem**: bípede musculoso ereto, pelagem cinza espetada em camadas, cabeça de
  lobo com olhos vermelhos, peito/abdômen bege definidos, cinto e tanga de couro
  rasgada, pernas digitígradas, cauda grossa — nas 4 variações (cinzento, marrom,
  alfa maior, pálido). Fraqueza à prata mantida.
- **Fantasma = espírito**: homem magro e triste translúcido azul-esverdeado, cabelo
  castanho bagunçado, olheiras, camisa social de mangas enroladas, gravata frouxa,
  calça cinza, flutuando com fumaça espectral e fade ao piscar. O espírito usa o
  mesmo corpo com correntes e sino como acessório (mesma criatura, como o Paulo
  pediu); nomes/fraquezas (sal/ferro) mantidos para não quebrar casos/saves.
- **Demônio possuído**: homem enorme e musculoso, regata vermelha, cinto com fivela
  prateada, calça marrom, botas de combate, dentes cerrados, **olhos pretos** (ajuste
  do Paulo) com fumacinha vermelha, contorção de possuído. Círculo de sal e água
  benta mantidos.
- **Policial NPC novo**: uniforme azul com quepe, barba/cavanhaque, botões duplos,
  bandoleira com cartucheira, luvas grandes, botas altas com espora (sem
  logos/insígnias). Patrulha o quintal da delegacia, encara o jogador e conversa
  (E/botão Ação) com falas rotativas em pt-BR.

## Mundo: entradas, interiores e lugares novos
21 interiores exploráveis com porta de verdade (vão + colisão ao redor) e móveis:
diner, motel (7 quartos + escritório), Casa dos Sussurros, celeiro, capela e 10
casas. Lugares novos com entrada/interior/placa: Posto Estrela Cadente, Mercado
Hollow, Delegacia de Ashwood e Trailer do Viajante. Casas: 8 → 15. Câmera encurta
dentro dos interiores; uma única luz interior segue o jogador (custo fixo).

## Evidências
- `npm test`: **120/120** (11 arquivos) — inclui regressões de troca de arma andando/
  correndo/durante recarga, recuperação de travamento, carro (21), interiores
  (entrar pelas 28 portas) e policial (6).
- `npx tsc --noEmit`: limpo. `npm run build` e `npm run build:pages`: OK; `docs/`
  atualizado com o build jogável.
- Prévias frente/costas renderizadas do modelo real do jogo (software, sem
  navegador): caçador, carro, vampiro, lobisomem, fantasma, demônio e policial em
  `~/workspace/your_files/` (`cacador-*.png`, `carro-*.png`, `vampiro-*.png`,
  `lobisomem-*.png`, `fantasma-*.png`, `demonio-*.png`, `policial-*.png`).

## Limitações honestas
- Visual/desempenho final só no celular do Paulo (sem navegador nesta rodada):
  conferir fluidez com interiores/criaturas novas e brilho do fantasma/fumaça.
- Interiores de um andar; prédios .glb abandonados e mausoléu continuam sólidos.
- Se o dedo sair e o evento de soltar se perder, o personagem anda até 2,5 s
  sozinho (preço da graça longa); tocar no joystick retoma na hora.
- O `classic-car.glb` antigo continua no repositório sem uso.

## Checklist de teste (celular, horizontal)
1. Trocar de arma andando e correndo, sem soltar o joystick — não pode travar.
2. Andar bastante, girar o aparelho, trocar de app e voltar — personagem não pode
   ficar preso; se parar, tocar/mexer o joystick resolve na hora.
3. Visual do caçador de frente e de costas (óculos, barba, espingarda nas costas).
4. Entrar no diner, num quarto do motel, na casa assombrada, no posto, no mercado,
   na delegacia e no trailer; falar com o policial na delegacia.
5. Dirigir o carro novo: entrar/sair, acelerar, frear, ré, freio de mão, faróis à
   noite, bater de leve numa casa.
6. Ver vampiro, lobisomem, fantasma/espírito e demônio de olhos pretos.

## Parceira + refação de qualidade visual
- **Parceira (segunda caçadora)**: cabelo castanho longo ondulado com franja, camisa
  xadrez vermelha/laranja aberta, regata marrom, colar, cinto com fivela redonda
  prateada, jeans skinny, botas marrons. Nasce no diner, acompanha o jogador
  (~3 m, corre para alcançar, para quando ele para, desvia de paredes/monstro,
  reaparece se ficar presa), vai no banco do carona (escondida atrás do vidro opaco
  e desce pela porta do passageiro) e conversa com falas pt-BR (E/Ação).
- **Qualidade**: Paulo rejeitou as primeiras prévias (blocky, bolinhas, boneco).
  Todos os modelos foram refeitos com geometria suave esculpida (lofts/tubos/
  superfícies paramétricas, smooth shading, texturas procedurais, PBR), proporções
  humanas normais e prévias de estúdio conferidas visualmente, com rodadas de refino
  nos defeitos apontados (gola-funil, cabelo-tentáculo, regata-faixa, rosto cartoon).
  Cena com ACES/HDR, lua com sombras, pool de luzes dos lugares, céu em gradiente,
  fog e materiais com bump/rugosidade.
- Testes finais: **131/131** (12 arquivos), tsc limpo, builds OK.
- Limitação honesta: é 3D estilizado bem-feito procedural, não fotorrealismo nível
  avatar renderizado; desempenho final (modelos ~25–32 mil tris, parceira ~73 mil)
  precisa do teste no celular do Paulo.
