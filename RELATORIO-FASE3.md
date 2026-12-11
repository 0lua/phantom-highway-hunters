# Phantom Highway Hunters / Estrada Sobrenatural — Relatório da Fase 3

**Fase 3 + correções do feedback do Paulo** ("mapa bem paia, personagens
feios, casas sem física, tudo sem vida, não consigo trocar de arma e estão
bugadas na minha mão" + "as criaturas também estão horríveis").
Feita só no projeto local. **Nada publicado, nada alterado no Lovable,
nenhum crédito gasto, nenhum push.** O coordenador publica depois.

Linha de base confirmada antes de mexer: **testes 41/41**, `bun run build`
ok, `bun run build:pages` ok.

## 1. Bugs de arma — diagnóstico e correção

**Por que não trocava de arma no toque (3 causas somadas):**

1. A barra de armas do HUD estava com `pointer-events: none` no celular
   (regra da Fase 1 "HUD só leitura") **e** embaixo da zona de mira
   (toque z-25 acima do HUD z-20): tocar nela não fazia nada.
2. O botão **Arma** ficava `disabled` durante a recarga (até 2,1 s na
   espingarda); botão desabilitado tem `pointer-events: none`, então o
   toque caía na zona de mira e a câmera mexia — sensação de botão quebrado.
3. Não havia retorno visual ao trocar.

**Correção:** troca centralizada em `equipWeapon`/`cycleWeapon`
(`src/game/sim/engine.ts`), usada por botão Arma, barra do HUD, diário e
teclado (1–5 e novo **Q**). Trocar durante a recarga funciona e cancela a
recarga. A barra do HUD voltou a ser tocável (HUD z-26, só os botões da
barra interceptam; joystick/mira intactos), botões de toque com z-index
explícito acima das zonas, e cada troca mostra aviso ("Faca de prata
equipada.") + clique sonoro.

**Por que as armas ficavam bugadas na mão:** as 5 dividiam um grupo com
rotação **invertida** (`rotation [-0.9, 0, 0]`: apontavam para trás/cima)
e os canos/estaca eram cilindros verticais. Agora cada arma é modelada
apontando +Z a partir do punho, ancorada na mão direita (braço com
cotovelo) com pose própria: espingarda de sal com as duas mãos, revólver
de ferro estendido, faca de prata em guarda, estaca erguida, frasco de
água benta segurado pelo gargalo. Recuo, golpe, arremesso e recarga
animados; flash na ponta do cano.

## 2. Física/colisão

Novo `src/game/sim/world.ts`: **fonte única** de posições do mundo —
renderização desenha a partir dela e a simulação colide com os colisores
derivados (caixas com rotação + círculos no plano XZ, empurrão iterativo,
barato para celular; ~400 colisores). Sem React/Three, como manda o
`AGENTS.md`.

- Jogador, carro (dois círculos frente/traseira; bater perde velocidade) e
  monstros não atravessam casas, prédios, diner, motel, celeiro, casa
  assombrada (+torre/varanda), muros/grades/lápides/mausoléu do cemitério,
  árvores, postes, placas, cercas, carros abandonados, pedras, silo,
  capela e caixa d'água.
- Monstro desliza ao redor do obstáculo em vez de ficar preso de frente
  para a parede; ataque não atravessa parede.
- **Tiro respeita obstáculo**: segmento jogador→criatura testado contra os
  colisores; parede no meio bloqueia e avisa ("O tiro bateu num
  obstáculo. Mude de posição.").
- **Câmera** encurta o braço ao bater em parede e nunca fica abaixo do
  terreno.
- Monstros dos casos agora nascem fora dos prédios (lobisomem na porta do
  celeiro, possuído no quintal; antes nasciam dentro e saíam atravessando).
  Save antigo com jogador dentro de parede é empurrado para fora ao carregar.

## 3. Personagens remodelados (prioridade visual)

Geometria procedural leve (elipsoides, segmentos afunilados, espinhos;
dentes/garras/pelos em `InstancedMesh`), sem modelos externos novos.

- **Mercer** (`Player.tsx` reescrito): proporções melhores, jaqueta de
  couro marrom-escuro com gola levantada/lapelas/bolsos, camiseta, jeans
  azul desbotado, botas, rosto com cabelo espetado/barba por fazer,
  coldre, bolsa de sal, EMF e lanterna no ombro. Andar/correr com joelho
  e balanço, poses por arma interpoladas, recarga com mão trabalhando.
- **Lobisomem** (`Werewolf.tsx` reescrito): fera bípede curvada, peito
  enorme, juba, focinho longo com mandíbula que abre e presas, orelhas
  pontudas, braços longos com garras, pernas digitígradas, cauda
  articulada. As 4 variações mudam pelagem/olhos/escala **e proporção**
  (alfa massudo, pálido magro).
- **Vampiro** (`Vampire.tsx` reescrito): alto e pálido, rosto alongado,
  pico de viúva, olhos vermelhos, presas, gola alta, capa com forro vinho
  que abre no avanço, unhas-garra, desliza inclinado.
- **Fantasma / espírito / possuído** (`Monsters.tsx` reescrito, antes um
  cone para os três): fantasma de mortalha translúcida em farrapos com
  olhos/boca ocos e braços alcançando; espírito curvado com correntes e o
  sino enferrujado na mão, olhos âmbar; possuído humano "errado", cabeça
  torta em espasmos, olhos totalmente negros, sorriso com dentes demais,
  veias escuras e rachaduras de enxofre.

## 4. Mapa com vida

- **Texturas procedurais em canvas 512** (`scene/textures.ts`): grama/terra
  com manchas, asfalto com remendos/rachaduras/poeira, tábuas com veio e
  pregos, tijolo, telha, siding com escorrido, pedra, trilha com sulcos.
- **Cidade variada**: 8 casas procedurais (tamanhos, siding/tijolo/reboco,
  telhado de duas águas/hip, varanda, chaminé, janelas acesas e apagadas,
  algumas lacradas) + 3 prédios abandonados .glb variados, rua asfaltada,
  capela com torre sineira e caixa d'água "ASHWOOD".
- **Diner** com toldo listrado, estacionamento demarcado, caçamba,
  engradados, barris e neon piscando. **Motel Lua Crescente** novo
  (quartos com portas/janelas acesas e apagadas, escritório, letreiro neon
  piscando, máquina de gelo, piscina) — **só visual/placa**: a regra do
  projeto (`AGENTS.md`) é salvar somente no diner, então não mexi no save
  (formato v1 intacto). Entra no mapa/diário como local nomeado.
- **Cemitério** com grade de ferro e portão, lápides variadas/cruzes,
  velas, mausoléu da Família Vale. **Casa assombrada** com torre, varanda
  torta, janelas lacradas e uma janela vermelha que pisca sozinha.
  **Celeiro** com porta em X, silo, fardos, cocho e luz acesa.
- **Estrada**: postes de luz acesos (3 luzes reais perto do jogador que
  **piscam quando fantasma/espírito está perto**), fiação, placas
  (Rota 13, Marco 13, Hollow Creek, Santa Cinza, Red Hollow, Motel),
  refletores, faixas gastas, cercas de fazenda (algumas quebradas), 6
  carros abandonados (capô aberto, ferrugem), pedras, mato/arbustos
  instanciados, árvores mortas, trilhas de terra ligando diner, motel,
  cemitério, casa, celeiro, floresta e capela, névoa baixa deslizando,
  lua com halo/cratera e 700 estrelas. Vaga-lumes e neblina já existiam.

Mantidos: 3 casos, vampiro/estaca, lobisomens, carro dirigível,
HUD/diário/áudio/salvamento, toque + horizontal da Fase 1, desktop,
textos pt-BR. Personagens/lore originais, sem nomes/marcas da série.

## 5. Evidências

| Verificação | Antes | Depois |
|---|---|---|
| Testes (`bun run test`) | 41/41 | **55/55** (6 arquivos; 14 novos em `src/game/sim/fase3.test.ts`) |
| Build produção (`bun run build`) | ok | **ok** |
| Build Pages (`bun run build:pages`) | ok | **ok** (JS 1,54 MB / gzip 436 KB) |
| Tipos (`tsc --noEmit`) | 0 erros | **0 erros** |
| Lint (arquivos alterados) | estilo compacto pré-existente | **0 erros fora do Prettier** (formatação compacta é o estilo atual do projeto inteiro) |
| Dev local | — | `GET /` 200; `classic-car.glb` 200 (5.422.412 bytes) |
| `docs/` | só texto | **só texto** (conferido com `file`): `index.html`, `robots.txt`, `.nojekyll`, `assets/*.js`, `assets/*.css` — sem `.glb`/`.ico` |

Testes novos cobrem: ciclo das 5 armas e volta ao início, equipar direto,
troca durante recarga, empurrão caixa/círculo/cerca, jogador × parede do
diner, carro × motel, monstro × muro do cemitério (240 passos sem entrar
no muro), ninguém nasce dentro de obstáculo, toda pista alcançável sem
entrar em parede, tiro bloqueado por parede e acerto mudando de posição,
segmento de câmera, motel como local, e regra de URL dos modelos.

**Correção extra:** `src/lib/asset-url.ts` agora resolve os `.glb` do site
público do Lovable quando a base não é `/` (GitHub Pages). Antes o
`docs/` publicado tinha um **patch manual no bundle** para isso e o fonte
gerava URL quebrada no Pages; agora `build:pages` já sai certo (conferido:
o bundle de `docs/` contém a origem do Lovable). Dev local e Lovable
continuam usando a rota local.

Um teste existente foi ajustado (`engine.test.ts`, círculo de sal): o
jogador/demônio estavam posicionados **dentro** da Casa dos Sussurros, o
que deixou de ser alcançável com colisão; mudou para o quintal, mesma
regra testada.

## 6. Limitações honestas

- **Sem navegador headless nesta máquina** (igual à Fase 1): não deu para
  capturar tela nem conferir console/FPS. Visual, poses e desempenho
  precisam da confirmação no celular do Paulo (checklist abaixo). As
  poses das armas foram calculadas por geometria, não vistas renderizadas.
- Colisão é 2D (plano XZ): não dá para subir em varanda/telhado; pulo não
  passa por cima de cerca/muro baixo. Carro usa 2 círculos (cantos podem
  raspar visualmente em manobra apertada).
- Monstros deslizam ao redor de obstáculos, mas sem pathfinding de
  verdade: podem demorar a contornar um prédio grande.
- Mais objetos = mais draw calls (instanciados onde repete). Se o FPS
  cair no aparelho, cortar primeiro: mato/arbustos, depois sombras.
- Motel não salva (regra do projeto); se o Paulo quiser, é uma mudança
  pequena e separada (interação + texto), sem tocar no formato do save.

## 7. Checklist curto de teste no celular

1. Novo Jogo na horizontal. **Arma**: toque várias vezes — deve ciclar
   sal → ferro → prata → estaca → água benta, com aviso na tela e a arma
   **na mão** mudando de verdade. Toque também na **barra de armas** no
   topo: deve equipar direto.
2. Atire com sal/ferro (flash na ponta do cano), recarregue e troque de
   arma **no meio da recarga**: tem que trocar na hora.
3. Ande contra a parede do diner, uma casa e uma árvore: **não atravessa**
   mais. Entre no carro e bata devagar num poste/parede: para e perde
   velocidade.
4. Veja o motel à direita depois do diner (letreiro piscando), os postes
   acesos e a cidade de Hollow Creek com casas diferentes.
5. Vá ao cemitério: grade, portão, lápides, mausoléu — e o espírito com
   sino/correntes. Atire nele com uma parede/lápide no meio: o tiro bate
   no obstáculo.
6. Enfrente o lobisomem do celeiro (faca de prata) e repare na mandíbula/
   garras; se achar o vampiro na cidade, estaca nele.
7. Perto de fantasma, os postes piscam. Salve no diner, saia e continue:
   progresso volta normal.

## 8. Arquivos para o manifesto de publicação

Sem `.github/workflows/*`, sem binários (`.glb`/`.ico`). `docs/robots.txt`
e `docs/.nojekyll` **não** mudaram de conteúdo (fora da lista).

**Novos:**
- `RELATORIO-FASE3.md`
- `src/game/sim/world.ts`
- `src/game/sim/fase3.test.ts`
- `src/game/scene/rig.tsx`
- `src/game/scene/props.tsx`
- `src/game/scene/textures.ts`
- `docs/assets/index-CukreDdj.js`
- `docs/assets/styles-B5mtZh6u.css`

**Alterados:**
- `README.md`
- `docs/index.html`
- `src/lib/asset-url.ts`
- `src/styles.css`
- `src/game/sim/content.ts`
- `src/game/sim/engine.ts`
- `src/game/sim/engine.test.ts`
- `src/game/scene/Player.tsx`
- `src/game/scene/Monsters.tsx`
- `src/game/scene/Werewolf.tsx`
- `src/game/scene/Vampire.tsx`
- `src/game/scene/World.tsx`
- `src/game/scene/Scene.tsx`
- `src/game/scene/palette.ts`
- `src/game/ui/TouchControls.tsx`
- `src/game/ui/HUD.tsx`
- `src/game/ui/Journal.tsx`
- `src/game/ui/Menu.tsx`

**Removidos (build antigo de `docs/`):**
- `docs/assets/index-C_FrvNkl.js`
- `docs/assets/styles-CrtPTGCs.css`
