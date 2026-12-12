# Infraestrutura de modelos GLB reais

Personagens procedurais continuam sendo o padrão. Quando um GLB gerado
(image-to-3D) for registrado em `models.ts`, o ator passa a renderizar o
modelo real com skinning gerado em runtime — sem mudar assinatura externa
(`draw(m)` / `useFrame` próprio) e com o procedural de reserva durante o
carregamento e em caso de erro.

## Arquivos

- `models.ts` — registro por ator (`cacador`, `parceira`, `vampiro`,
  `lobisomem`, `fantasma`, `demonio`, `policial`, `carro`):
  `{ url, loadUrl?, height, yawOffset, armPose?, tint?, skinned?,
  fitLength?, sockets? }`. `url: null` = procedural. O cabeçalho do arquivo
  explica como registrar um modelo novo em 3 passos (base64 preguiçoso é o
  caminho que funciona no GitHub Pages, cujo push é snapshot só-texto;
  asset do Lovable via `assetUrl` também funciona).
- `skin.ts` — puro e testável: 13 ossos (hips/torso/chest/neck/head,
  shoulder/elbow L/R, thigh/shin L/R), pesos por região (altura relativa +
  lateralidade, transições suaves, soma 1), normalização (altura ou
  comprimento, pés no chão, centrado) e `applyPose` com parâmetros
  normalizados (`phase`, `amp`, `lean`, `attack`, `dash`, `spasm`,
  `airborne`, `bob`, `headTilt`, `headYaw`, `armSpread`, `crouch`).
- `GlbActor.tsx` — carrega com `useGLTF` (meshopt/draco do drei),
  normaliza pela caixa envolvente exata já girada pelo `yawOffset`,
  `castShadow`, `frustumCulled=false`, geometria preparada compartilhada
  entre instâncias (cache), esqueleto novo por instância, materiais
  clonados só com mutação (`tint`/`mutableMaterial`/`setOpacity`), sockets
  `maoDireita`/`maoEsquerda`/`costas`/`cabeca` (filhos via
  `children={{ maoDireita: <primitive … /> }}`).
- `GlbBoundary.tsx` — Suspense + ErrorBoundary: procedural visível desde o
  1º frame; erro de GLB nunca derruba o Canvas.
- `glb.test.ts` — pesos/regiões, hierarquia, normalização, registro null =
  fallback, base64, pose e fronteira.

## Atores ligados

Vampiro, lobisomem, fantasma/espírito, possuído/demônio, policial e
parceira já estão atrás do registro: sem modelo, renderizam exatamente o
procedural de antes (nem montam o caminho GLB); com modelo, convertem o
estado atual para `GlbPose`. Perdas conhecidas no caminho GLB: névoa/halo/
correntes/sino do fantasma, fumacinha/brilho do possuído, mandíbula/cauda
do lobisomem, balanço de cabelo da parceira e cor de variante do lobisomem
(só a escala da variante é aplicada).

## Padrão para caçador e carro (não ligados ainda)

Não são mecânicos: o caçador tem poses por arma e o carro tem rodas que
giram/esterçam e faróis. O registro e o `GlbActor` já suportam os dois:

- **Caçador** (`cacador`, height 1.86): mesmo invólucro dos outros atores
  em `Player.tsx` (procedural vira `PlayerProcedural`); no `draw(s)` do
  caminho GLB, posição/yaw de `s.player`, pose com `phase`/`amp` do andar,
  `airborne` do pulo e `attack` da ação; armas procedurais de
  `buildHunter(p).refs.weapons` penduradas no socket:
  `<GlbActor actor="cacador">{{ maoDireita: <primitive object={weapon} /> }}</GlbActor>`
  e `backGun` em `costas`, alternando `visible` como hoje. Falta mapear as
  poses por arma (`POSES`) para braços — hoje `GlbPose` só tem alcance
  genérico de ataque; provavelmente exige parâmetros novos de braço.
- **Carro** (`carro`, `skinned: false`, `fitLength: 5.5`): malha rígida
  normalizada pelo comprimento; no `draw(s)` aplicar o mesmo
  transform/inclinação de terreno de `Vehicle.tsx` e manter os spotlights
  procedurais como overlay. Rodas do GLB não giram/esterçam (sem ossos de
  roda) — aceitar ou gerar o modelo com rodas separadas nomeadas.

## Limitações do skinning genérico

- Assume personagem de pé, frente +Z (corrigível com `yawOffset`), braços
  para baixo/A/T (declarar em `armPose`; o eixo do balanço muda).
- Região por altura/lateralidade: capa, saia e barra longa seguem o
  quadril; acessórios grandes (chapéu largo, arma na mão do modelo) podem
  deformar estranho. Sem dedos, mandíbula, cauda ou cabelo animado.
- Malha estática apenas: GLB já com esqueleto é tratado pela geometria em
  pose de bind; `InstancedMesh` dentro do GLB perde as instâncias.
- Geometrias preparadas ficam em cache pela sessão (limitado ao registro);
  materiais clonados são descartados no unmount, os compartilhados não.

## Peso morto: classic-car.glb (documentado, não removido)

Nenhum código importa `classic-car.glb` (só `CREDITS.md`, o
`.asset.json` e uma string de teste): o carro procedural de `Vehicle.tsx`
o substituiu. Não foi removido porque a remoção local não resolve: o
workflow de Pages baixa o arquivo do Lovable para `public/__l5e/…` a cada
build (5,2 MB mortos no artefato) e o asset é gerenciado pelo Lovable
(`src/assets/models/`). Limpeza de verdade = tirar o download do workflow
+ remover o asset no Lovable, decisão do coordenador.
