# Phantom Highway Hunters / Estrada Sobrenatural — Relatório da Fase 1

**Fase 1: celular jogável na horizontal.** Feita só no projeto local
(`~/workspace/projects/phantom-highway-hunters/`). Nada foi alterado no
Lovable, nada foi publicado, nenhuma conta foi mexida.

## O que foi baixado antes (resumo) e linha de base

Detalhes completos em `DOWNLOAD-NOTES.md`. Resumo:

- 108 arquivos de texto baixados do projeto Lovable (0 erros) + `public/favicon.ico`
  e os 3 modelos 3D (`.glb`: carro clássico de 5,4 MB, árvores e prédio
  abandonado) baixados do site público, com tamanho conferido byte a byte.
- Não faltou nenhum arquivo.
- Linha de base antes da Fase 1: `bun install` ok, **testes 32/32**, build de
  produção ok. Gerenciador: **bun**.
- Ponto de atenção: o código carrega os modelos pela rota
  `/__l5e/assets-v1/<id>/...`, que só existe na hospedagem do Lovable. Localmente
  o carro/árvores/prédio não apareceriam. Resolvido nesta fase (ver abaixo).

## A escolha principal (retrato × horizontal)

O jogo é feito para a horizontal. A regra implementada:

- **Controles de toque aparecem sempre que houver toque** (`any-pointer: coarse`),
  sem depender da trava de orientação — era esse o defeito principal: antes eles
  só existiam em `@media (orientation: landscape) and (pointer: coarse)`, então
  se a trava falhasse, o jogo começava sem joystick.
- Ao tocar em **Novo Jogo / Continuar / tentar de novo / voltar à caçada**, o jogo
  pede **tela cheia + trava na horizontal** a partir desse toque.
- Se o navegador não travar (ex.: iPhone/Safari não permite) e o aparelho estiver
  **em retrato durante a partida, o jogo PAUSA** e mostra "Gire o aparelho para
  jogar" — a simulação nunca roda escondida atrás do aviso. Ao girar para a
  horizontal, **retoma sozinho** de onde parou.
- Girar para retrato **no meio do jogo** pausa do mesmo jeito; **sair da tela
  cheia** no meio da caçada também pausa (o botão "Voltar à caçada" pede a
  horizontal de novo).
- Menu, diário, tela de caso encerrado e tela de morte continuam usáveis em
  retrato; no menu aparece só um aviso discreto embaixo.
- Pausa manual do jogador nunca é desfeita pela rotação.

## Mudanças arquivo a arquivo

### Modelos 3D locais (carro/árvores/prédio visíveis fora do Lovable)
- **Novos: `public/__l5e/assets-v1/<id>/classic-car.glb`, `forest-trees.glb`,
  `abandoned-building.glb`** — cópias dos modelos nos mesmos caminhos que o
  código já pede. Foi a opção menos invasiva: **nenhuma linha de código de
  carregamento mudou**, funciona localmente (o Vite copia `public/` para o build)
  e continua funcionando de volta no Lovable (lá a rota é servida pela hospedagem;
  se o arquivo de `public/` for servido, é o mesmo arquivo). Custo: ~5,6 MB
  duplicados no projeto (os originais seguem em `src/assets/models/`).

### Orientação e pausa
- **Novo `src/game/sim/orientation.ts`** — decisão pura (sem React/Three, como
  manda o `AGENTS.md` do projeto): dado toque/retrato/estado do jogo, decide
  bloquear com aviso, pausar ou retomar.
- **`src/game/ui/Orientation.tsx`** (reescrito) — `requestLandscape()` agora
  retorna se conseguiu; um "guardião" vigia rotação, redimensionamento e saída
  de tela cheia e aplica a decisão; aviso de retrato só aparece com o jogo
  pausado atrás; aviso discreto no menu.
- **`src/game/store.ts`** — novos estados `orientationBlocked` /
  `autoPausedByOrientation` e ação `applyOrientation`; iniciar partida limpa a
  marca de pausa automática.
- **`src/game/ui/Menu.tsx`** — "Voltar à caçada" (pausa) também pede a
  horizontal a partir do toque; texto de controles atualizado com os botões novos.
  (Novo Jogo/Continuar/renascer já pediam e continuam pedindo.)

### Controles de toque
- **`src/game/ui/TouchControls.tsx`** (reescrito, reaproveitando a lógica boa de
  multi-touch) — **joystick fixo e visível** no canto inferior esquerdo
  (empurrar até a borda = correr, com destaque visual; dirigindo = acelerar/
  frear e virar); **arrastar na metade direita gira a câmera**; botões grandes
  (64 px) para **Atirar, Arma, Recarga, Ação/Interagir** (com o texto da ação,
  ex.: "Entrar no carro"), **Pular, Lanterna, Sal** (com contagem de círculos),
  **Diário e Pausa**. Dirigindo, os botões que não fazem sentido (atirar, pular,
  sal…) ficam apagados e a Ação vira "Sair do carro". As zonas ignoram o mouse,
  para notebook com tela de toque não quebrar o desktop.
- **`src/styles.css`** — bloco de toque/orientação refeito: controles em
  `any-pointer: coarse` (qualquer orientação), joystick fixo, grade de botões,
  **z-index corrigido** (toque z 25 acima do HUD z 20, abaixo de diálogos z 30 e
  do aviso z 100) e, no celular, **HUD só leitura** (botões do HUD não roubam
  mais a área do joystick/mira). Desktop (`pointer: fine`) continua sem
  controles de toque.
- **`src/game/controls.ts`** — novos `touchJump` (botão Pular) e offset de
  câmera dirigindo.

### Olhar ao redor dirigindo
- **`src/game/sim/input.ts`** — funções puras novas: `lookDrag` (a pé),
  `cameraOffsetDrag` (dirigindo: desloca a câmera ao redor do carro, com
  limites, sem girar o carro) e `decayCameraOffset` (**ao soltar, a câmera
  volta suavemente para trás do carro** — decisão documentada aqui e no código).
  Sensibilidade do arraste virou constante nomeada (`TOUCH_LOOK_SENSITIVITY`),
  um pouco mais rápida que antes.
- **`src/game/scene/Scene.tsx`** — câmera usa o offset dirigindo (toque e
  também mouse com pointer lock); pulo por toque entra no input; offset zera ao
  sair do carro/nova partida.

### Ícones das 5 armas
- **Novo `src/game/ui/weaponIcons.ts`** — sal = grãos brilhando (Sparkles),
  ferro = mira (Crosshair), prata = lâmina (Slice), estaca = ponta (Cone),
  água benta = frasco (FlaskConical). Antes: sal era chama, ferro e prata
  dividiam a mira e estaca era machado. HUD, diário e inventário usam o mesmo
  mapa (`HUD.tsx`/`Journal.tsx` só trocaram o import).

### Lanterna (e faróis) de verdade
- **`src/game/scene/Scene.tsx`** — a lanterna já era um spotlight, mas fraco
  demais (intensidade 65 com queda quadrática: a 10 m quase sumia). Agora:
  intensidade 280, alcance 62, queda mais suave, **cone de feixe visível**
  seguindo o olhar do personagem e um brilho local ao redor dele. Liga/desliga
  por **F** e pelo botão **Lanterna** (que mostra o estado aceso/apagado).
- **`src/game/scene/Vehicle.tsx`** — faróis do carro reforçados do mesmo jeito
  (60 → 220), para dirigir à noite enxergando a estrada.

### Testes novos
- `src/game/sim/orientation.test.ts` (5 testes), `src/game/ui/weaponIcons.test.ts`
  (1) e 3 testes novos em `src/game/sim/input.test.ts` (olhar a pé, offset
  dirigindo com limites, retorno suave da câmera).

Nada do conteúdo foi removido: 3 casos, vampiro/estaca, lobisomens, carro, HUD,
diário, áudio e salvamento continuam como estavam (a simulação em
`src/game/sim/engine.ts`/`content.ts` não foi tocada).

## Resultados (números)

| Verificação | Antes | Depois |
|---|---|---|
| Testes (`bun run test`) | 32/32 | **41/41** (5 arquivos, 9 testes novos) |
| Build de produção (`bun run build`) | ok | **ok** (exit 0) |
| Tipos (`tsc --noEmit`) | 1 erro pré-existente em `Orientation.tsx` | **0 erros** (corrigido de passagem) |
| Modelos no build local | rota `/__l5e/...` inexistente | **presentes em `.output/public/__l5e/...`** (5,2 MB + 56 KB + 80 KB) |

Verificação local servindo o projeto (`bun run dev`, porta 5173) + `curl`:

- Página inicial: **HTTP 200**.
- `classic-car.glb`: **200, 5.422.412 bytes** (`model/gltf-binary`);
  `forest-trees.glb`: 200, 56.868 bytes; `abandoned-building.glb`: 200, 79.936 bytes.
- O CSS/JS do build contém as regras novas (`any-pointer:coarse`, aviso de
  retrato, joystick fixo).

**Limitações honestas da verificação:**

- **Não há navegador headless utilizável nesta máquina** (o Chrome presente é o
  do agente de navegador e não sobe em modo headless comum), então **não foi
  possível capturar tela nem conferir o console do navegador** aqui. O
  `vite preview` do build também não funciona neste projeto (preset
  Cloudflare/Nitro: ele procura `dist/server/server.js`); a verificação foi pelo
  servidor de desenvolvimento + build + testes. Ou seja: menu/jogo abrindo sem
  erro de console e o visual dos controles **precisam da confirmação no aparelho
  do Paulo** (checklist abaixo) — toque de verdade, trava de orientação e tela
  cheia só existem no celular.
- Em notebook com tela de toque (mouse + toque), os controles de toque aparecem
  durante a partida; as zonas ignoram o mouse, mas podem cobrir botões do HUD
  sob elas. No celular e no desktop comum isso não acontece.

## Como devolver ao Lovable depois (sem publicar nada agora)

1. **Caminho recomendado — GitHub sync:** o Paulo conecta o projeto
   *Phantom Highway Hunters* no Lovable à conta GitHub **0lua** dele
   (Configurações do projeto → Git → GitHub → Add account/Connect). Isso cria o
   repositório. Depois, os arquivos alterados desta fase são commitados nesse
   repositório (inclusive os `.glb` de `public/__l5e/...` e os novos arquivos) e
   o Lovable sincroniza de volta para o editor. Só publicar quando o Paulo pedir.
2. **Alternativa — colar/importar o código:** levar os arquivos alterados
   (lista na seção "Mudanças arquivo a arquivo") para o projeto no Lovable pelo
   editor. Os `.glb` em `public/__l5e/...` são binários: se esse caminho não
   aceitar binário, eles podem ficar de fora **no Lovable** (lá a rota já é
   servida pela hospedagem), mas aí o projeto volta a não rodar localmente com
   os modelos.
3. Em qualquer caminho: rodar os testes (41/41) e conferir no celular antes de
   publicar.

## Checklist de teste para o Paulo no celular

Pré-requisito: o jogo precisa estar acessível no celular (depois de devolver ao
Lovable e publicar, ou por um link de teste local). Passos curtos:

1. **Abrir** o jogo com o celular **em pé**: o menu aparece com um aviso embaixo
   pedindo para girar. Toque em **Novo Jogo**.
2. O jogo deve entrar em **tela cheia na horizontal** sozinho. Se não girar,
   gire o aparelho na mão: o aviso some e o jogo começa.
3. **Andar:** arraste o **joystick** (canto inferior esquerdo). Empurre até a
   borda: o personagem **corre**.
4. **Mirar:** arraste o dedo na **metade direita** da tela: a câmera gira.
5. **Atirar:** botão **Atirar** (canto direito). **Arma** troca de arma (confira
   os ícones novos no HUD), **Recarga** recarrega.
6. **Pular, Lanterna, Sal:** teste os três botões — a lanterna tem que mostrar
   um **feixe de luz** na estrada à noite; o Sal mostra quantos círculos restam.
7. **Ação:** chegue perto do carro e toque em **Ação** ("Entrar no carro").
   **Dirija** com o joystick e **arraste na direita para olhar ao redor** do
   carro; ao soltar, a câmera volta para trás do carro.
8. **Diário** e **Pausa:** abra e feche os dois pelos botões.
9. **Girar no meio:** com o jogo rodando, vire o celular **em pé** — o jogo tem
   que **pausar com o aviso** (nada andando atrás). Volte para a horizontal:
   **retoma sozinho**.
10. Saia da tela cheia (gesto/botão voltar): o jogo pausa; **Voltar à caçada**
    retoma na horizontal.

Se algo falhar, anote em qual passo e o que apareceu na tela.

## Plano da Fase 3 (mapa / gráficos / texturas) — só plano, não implementado

Baseado no código baixado. Ordem por impacto × custo no celular:

1. **Colisão simples** *(impacto alto, custo baixo)* — hoje não há colisão
   nenhuma: personagem e carro atravessam prédios, árvores e o diner (a
   simulação só limita o mundo a ±390). Adicionar caixas/círculos de colisão
   nos prédios e marcos principais dentro de `src/game/sim` (testável, sem
   React/Three). É o que mais muda a sensação de "mundo de verdade".
2. **Otimizar o carro de 5,4 MB** *(impacto alto no carregamento, custo baixo
   de desempenho)* — é 97% do peso dos modelos. Reduzir geometria/texturas do
   `.glb` (ex.: glTF-Transform: simplificar malha, comprimir com Draco/meshopt,
   texturas menores) mirando < 1,5 MB. Carrega muito mais rápido no 4G e não
   muda o visual de longe. Atenção: testar se o Lovable serve o formato
   comprimido igual.
3. **Estrada mais cheia** *(impacto médio-alto, custo médio)* — hoje a estrada é
   um plano com textura procedural e 220 árvores instanciadas espalhadas.
   Adicionar postes com luz (poucos, só perto), placas, cercas, pedras e mato
   via `InstancedMesh` (como as árvores já fazem) ao longo da Rota 13, com
   distância de desenho limitada. Instâncias são baratas; luzes dinâmicas,
   não — limitar a 2–4 luzes reais e fingir o resto com material emissivo.
4. **Cidade variada** *(impacto médio, custo médio)* — Hollow Creek são 3 clones
   do mesmo prédio abandonado. Variar escala/rotação/cor, misturar caixas
   procedurais com letreiros (o `Label` já existe) e 1–2 modelos novos leves.
   Cuidado com sombras: cada prédio novo com `castShadow` pesa; manter o mapa
   de sombra em 1024 e a área em ±45 como está.
5. **Texturas procedurais melhores** *(impacto médio, custo baixo)* — o chão/
   asfalto já usam canvas 256×256 com ruído. Subir para 512, adicionar faixas
   da estrada gastas, rachaduras, terra/mato em camadas e normal/bump simples
   gerado no canvas. Custo quase zero em tempo de execução (gera uma vez).
6. **Capa/logo/ícone** *(impacto visual alto no menu, custo zero no jogo)* —
   `src/assets/identidade/config.ts` está todo `null` (menu usa texto
   procedural). Gerar capa, logo e ícone no clima da série e preencher a
   config — o código já sabe usar. Também serve de ícone quando o jogo for
   instalável (Fase 2).
7. **Orçamento de desempenho no celular** *(regra para tudo acima)* — manter
   `dpr` máximo 1,3 (já está), sombras 1024, evitar luzes dinâmicas novas além
   de lanterna/faróis, preferir instâncias e materiais compartilhados, e medir
   FPS no aparelho do Paulo a cada item. Se cair, cortar primeiro: sombras de
   objetos distantes, depois densidade de árvores/mato.
