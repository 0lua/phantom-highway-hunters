# Rodada MODELOS 3D REAIS — relatório (2026-12-11/12)

Objetivo: converter as imagens de referência do Paulo em modelos 3D reais
(GLB texturizado) via geradores image-to-3D gratuitos e integrá-los ao jogo,
substituindo os personagens procedurais por código que ele rejeitou.
Autorização dele: "Pode enviar minhas imagens pro gerador 3D" (só essas
imagens, só para esse fim).

## Resultado honesto

**Nenhum GLB foi obtido nesta rodada.** Todas as lanes gratuitas sem conta
acessíveis por API estavam fora do ar, com cota anônima esgotada ou travadas.
O que ficou pronto: recortes limpos das 8 referências, infraestrutura completa
de integração de GLB no jogo (testada, com fallback procedural) e o plano
concreto abaixo para gerar os modelos. Nada foi publicado nesta rodada; o
link jogável continua na versão anterior (a publicação da rodada de
referências já estava pendente de aprovação do push).

## Tentativas de geração (evidência)

| Lane | Resultado |
|---|---|
| three.ws Forge `/api/forge` (grátis, multi-view, rig) | HTTP 530 (fora do ar) em todas as checagens |
| HF Space `trellis-community/TRELLIS` (TRELLIS v1 texturizado, anônimo) | Upload + preprocess OK; geração falhou 2× (multi-view frente/costas e vista única) com erro genérico — cota ZeroGPU anônima é 120 s/dia (~1 modelo/dia) e aparentemente já estava consumida/indisponível para esta VM |
| codepawl free-3d-assets (TRELLIS.2, 5/dia) | Job do caçador aceito (`34a837559336`), mas ficou `queued` por 10+ min sem processar (processador do dono offline) |
| 3D Valley (TRELLIS.2 grátis sem conta) | Só pela página web (navegador); API exige conta + créditos |
| Hunyuan3D 2.1 HF | Anônimo só forma sem textura; texturizado exige PRO |
| microsoft/TRELLIS.2 oficial | Geração fundida em 240 s — rejeitada sem PRO |
| TripoSR / Stable Fast 3D / TripoSG | Spaces quebrados |

Script reutilizável da lane HF: `modelos-3d/gerar_trellis.py`
(`python3 modelos-3d/gerar_trellis.py saida.glb frente.png [costas.png]`).

## Recortes prontos

`referencias-recortes/` — 16 PNGs conferidos visualmente (frente/costas de
caçador, parceira, vampiro, lobisomem, fantasma, demônio, policial; carro
frente/traseira da miniatura em fundo branco). Observações: lobisomem já vem
cortado nas bordas na referência original; carro em resolução baixa.

## Infraestrutura de integração (pronta e testada)

`src/game/scene/glb/`:
- `models.ts` — registro dos 8 atores, todos `url: null` (= procedural,
  jogo visualmente idêntico hoje). Carregador base64→Blob URL incluído.
- `skin.ts` — skinning gerado em runtime por região (13 ossos), pesos
  suaves somando 1, pose normalizada (andar/correr/atacar/dash/espasmo).
- `GlbActor.tsx` — carrega/normaliza GLB, sockets (mão direita/esquerda,
  costas, cabeça), geometria compartilhada entre instâncias.
- `GlbBoundary.tsx` — Suspense + ErrorBoundary; erro de GLB nunca derruba
  o jogo, procedural aparece desde o 1º frame.
- Ligados atrás do registro: vampiro, policial, lobisomem, fantasma/
  espírito (fade), demônio (espasmo) e parceira. Caçador e carro com
  suporte pronto e padrão documentado em `src/game/scene/glb/README.md`
  (armas no socket da mão; carro rígido por comprimento + faróis overlay).
- Hospedagem no Pages: base64 preguiçoso (chunk lazy) recomendado, pois o
  push é snapshot só-texto; alternativa asset do Lovable via `assetUrl`.
- Testes: **145/145** (14 novos), `tsc` limpo, `build` e `build:pages` OK,
  `docs/` atualizado localmente. Sem push, sem workflow, Lovable intacto.

## Plano concreto para gerar os modelos (próxima rodada)

1. **Navegador ao vivo (agente pai)**: 3D Valley
   (https://3dvalley.com/tools/create/image-to-3d) — TRELLIS.2 grátis sem
   conta, cota diária própria; MeshShift (1 modelo grátis/dia sem conta);
   free.ai web. Cada lane rende ~1 modelo/dia — priorizar caçador,
   parceira, lobisomem, vampiro, fantasma, demônio, policial, carro,
   usando os recortes de `referencias-recortes/`.
2. **Retestar three.ws** (`GET https://three.ws/api/forge?health=1`): se
   voltar, é a lane de lote (multi-view frente/costas + rig gratuito).
3. **HF TRELLIS**: 1 modelo/dia via `modelos-3d/gerar_trellis.py` quando a
   cota anônima resetar (24 h após o 1º uso). Conta HF gratuita (se o Paulo
   aprovar criar) sobe para 5 min/dia (~2 modelos/dia).
4. Ao obter cada GLB: otimizar (`npx -y @gltf-transform/cli optimize
   --compress meshopt --texture-compress webp --texture-size 1024
   --simplify`), conferir visualmente frente/costas, registrar em
   `models.ts` (3 passos no README), gerar prévias novas em
   `~/workspace/your_files/` e só então publicar (push pode gerar cartão de
   aprovação para o Paulo).

## Limitações honestas

- Fidelidade: image-to-3D inventa costas/lados ocultos; multi-view
  frente/costas melhora muito quando a lane aceita.
- Animação sem rig completo: skinning por região não articula dedos,
  mandíbula, cauda nem cabelo; capa segue o quadril. Rig de verdade só se
  a lane do three.ws voltar ou com serviço de auto-rig.
- Desempenho final só o celular do Paulo confirma.
- Prévias em `~/workspace/your_files/` continuam sendo as procedurais
  rejeitadas — só serão substituídas quando houver modelo real para mostrar.

## Atualização 2026-12-12 — caçador e parceira reais integrados

Dois modelos baixados pelo navegador (lanes gratuitas, imagens autorizadas
pelo Paulo) foram conferidos visualmente contra as referências, otimizados
e integrados ao jogo:

### Caçador (3D Valley / TRELLIS.2)
- Bruto: 198.858 tris, 7,9 MB, textura 2048. Visual conferido frente/
  costas/lado: fiel à referência (óculos, barba, jaqueta de couro,
  bandoleira, espingarda nas costas, adaga, pochetes, jeans, botas).
- Otimizado (`modelos-3d/cacador-otimizado.glb`): **48.294 tris, 914 KB**
  (simplify 0,2 + meshopt + textura webp 1024). Render da versão decimada
  conferido: sem perda visual perceptível.
- No jogo: substitui o procedural (fallback mantido), altura 1,86 m,
  skinning por região, poses por arma (armR/armL explícitos no GlbPose),
  armas procedurais no socket da mão direita, flash/slash reaproveitados.
  A espingarda já vem modelada nas costas do GLB (backGun procedural
  desligado nesse caminho — ela aparece mesmo com a espingarda na mão).

### Parceira (MeshShift figurine)
- Bruto: 63.132 tris, 1,4 MB, **sem textura** (cinza de estatueta) e
  sobre base redonda. Forma fiel (cabelo longo, camisa aberta, mãos nos
  bolsos, pernas cruzadas da referência).
- Tratamento (`modelos-3d/colorir_parceira.py`): base removida por
  recorte de altura, cores projetadas das referências frente/costas
  (UV ortográfico por normal, fundo estendido nas bordas), decimação e
  reprojeção do UV, normais geradas.
- Otimizado (`modelos-3d/parceira-otimizada.glb`): **59.238 tris,
  418 KB** (meshopt + webp). Frente/costas conferidas: xadrez vermelho,
  regata marrom, fivela, jeans e botas fiéis; laterais com leve
  esticamento de textura (limite da projeção).
- No jogo: substitui a procedural (fallback mantido), acompanha o
  jogador, some no banco do carona e conversa como antes.

### Entrega dos arquivos
Base64 preguiçoso em `src/game/scene/glb/data/{cacador,parceira}.ts`
(string única — concatenação estoura a memória do bundler), chunks
separados no build do Pages (caçador ~1,22 MB, parceira ~0,56 MB antes
de gzip). Testes 145/145, tsc limpo, builds normal e Pages OK,
`docs/` atualizado.

### Limitações honestas
- Skinning por região (sem rig): mãos no quadril do caçador e pernas
  cruzadas/mãos nos bolsos da parceira deformam de forma aproximada ao
  andar/atirar; conferir no celular.
- Desempenho: caçador+parceira somam ~108 mil tris; só o aparelho do
  Paulo confirma a fluidez.
- Restam procedurais: vampiro, lobisomem, fantasma/espírito, demônio,
  policial e carro — aguardando lanes gratuitas gerarem os GLBs.

## Correção 2026-12-11/12 — figuras deformadas nos prints do celular

Prints reais do Paulo mostraram uma figura explodida (cone translúcido,
bola de luz laranja, mancha branca), uma figurinha minúscula ao lado e
halos de poste como discos marrons sólidos.

**Causa raiz (provada por simulação/render offline): overflow de
quantização.** Os GLBs otimizados trazem posição em int16 normalizado
(`KHR_mesh_quantization`, faixa -1..1, escala real no nó). O
`prepareModel` aplicava a matriz de normalização (metros, altura
1,86/1,68 m) escrevendo de volta no mesmo atributo int16: qualquer
coordenada acima de 1 m estourava e virava negativa (wrap), rasgando o
modelo — tronco/cabeça deslocados formavam o cone/borrão, as pernas
restantes pareciam uma figurinha, e a lanterna estourava o resto em
bola laranja/mancha branca. As duas figuras eram partes dos mesmos
modelos GLB (caçador e parceira), não um modelo antigo sobreposto: o
fallback procedural é substituído pelo Suspense quando o GLB carrega.
Render offline reproduzindo a transformação: parceira invertida/
esticada antes; caçador (1,86 m) e parceira (1,68 m) íntegros depois
(`cena-antes-bug.png` / `cena-depois-fix.png` na biblioteca).

**Correções:**
- `GlbActor.prepareModel` desquantiza todos os atributos quantizados
  para Float32 (`floatAttributeValues` em `skin.ts`) antes de aplicar a
  matriz de normalização. Teste de regressão em `glb.test.ts`.
- Parceira: altura 1,74 → 1,68 m; fallback procedural movido para fora
  do grupo posicionado (dentro, ele somava o deslocamento duas vezes
  durante o carregamento). Só um modelo aparece por vez.
- Halos dos postes: removida a esfera aditiva de silhueta dura (disco
  marrom sólido); ficam cabeça emissiva, poça de luz no asfalto e a luz
  pontual real.
- Lanterna: feixe some nas duas pontas (antes o ápice junto ao jogador
  era o ponto mais brilhante, um cone sólido), origem do spotlight
  1,4 m à frente do jogador, intensidade 265 → 150 e glow 6 → 2,2 —
  sem estourar o modelo em mancha branca/laranja.

**Evidências:** testes 146/146, `tsc` limpo, builds normal e Pages OK,
`docs/` atualizado com o novo build. Limitação: sem navegador/EGL
nesta máquina para capturar o jogo rodando; a verificação visual foi o
render offline com a mesma transformação de normalização do jogo —
confirmação final é no celular do Paulo.

## Névoa e pernas da parceira — 2026-12-11 (feedback do Paulo)

Prints do Paulo: névoa lavando a cena (cinza-esverdeada, sem contraste) e
parceira andando com as pernas cruzadas (pose da referência).

**Névoa refeita** (`Scene.tsx`, `palette.ts`):
- Fog global: cor azul-marinho profundo (antes clara/esverdeada) e
  densidade 0,0072 → 0,0039 à noite (chuva 0,0082) — só fecha o horizonte.
- Névoa visível agora é localizada e baixa: `GroundMist`, bancos
  horizontais suaves perto do chão ao redor do jogador (1 InstancedMesh,
  alpha radial + deriva no shader, some perto da câmera/longe/de dia,
  engrossa na chuva) e bancos fixos ~2× mais densos no cemitério, casa
  assombrada e floresta.
- Noite com contraste: exposição 1,18 → 1,12, ambiente/hemisfério/IBL
  contidos, saturação e contraste leves no FilmPass; céu escuro com
  estrelas/lua e luz quente de diner/postes recortando.

**Pernas da parceira** (`skin.ts: uncrossLegs`, `models.ts`, `GlbActor.tsx`):
- Medido na geometria: pernas em tesoura (coxa L z=+0,017 vira canela
  z=-0,014; R o contrário) convergindo p/ x≈±0,04-0,06.
- `uncrossLegs` desloca cada faixa de altura das pernas para linhas
  retas x=±0,084 m, z≈+0,015 (centroides medidos depois: x ±0,076-0,085,
  z +0,011..+0,020 em todas as faixas), suavizado e sumindo no quadril;
  pesos de skinning calculados sobre a geometria já corrigida.
- Pivô coxa/canela alinhado ao centro real da perna (`legBoneX: .05`;
  padrão .09 mantido p/ o caçador de postura aberta) — sem órbita que
  cruza ao balançar. Teste de regressão em `glb.test.ts`.
- Limite honesto: mãos nos bolsos e textura riscada continuam; a
  regeneração com rig no Tripo substituirá o modelo.

**Evidências:** testes 147/147, `tsc` limpo, builds normal e Pages OK,
`docs/` atualizado. Render offline de conferência (software, sem EGL;
mesma matemática de fog e descruzamento, modelos reais andando):
`cena-nevoa.png` na biblioteca, script em
`modelos-3d/render_cena_nevoa.py`. Confirmação final no celular.

## Correção visual (vídeo do Paulo, 2026-12-11 21:52)

- **Cone azulado gigante + bola laranja + mancha branca**: era o halo do
  fantasma — `blob(1, 5, 5)` com scale `[.46, 1.12, .4]` gerava oval de
  ~11 m de altura ao redor da criatura; a bola/mancha eram cabeça/chão
  estourados pela lanterna (150) e poste (85). Halo agora tem raio
  unitário (altura humana, opacidade .028), brilho do chão .055,
  lanterna 58, postes 34, pool de lugares ×0,42, exposição 1,0 e limiar
  de glow do FilmPass 0,82→1,18. Emissivos de janela/neon/farol capados.
- **Parceira andando bugada**: novo parâmetro `soft` em `applyPose`
  escala balanço/dobra dos membros; parceira usa amp ≤.42 + soft .38,
  fase casada com a velocidade (passada 0,75 m, sem deslizar) e bob/
  balanço lateral do corpo inteiro. Caçador: amp .5/.72 + soft .5.
- **Interior estourado**: luz interior 42→13 (quente; demais 8–10),
  posicionada no centro do lugar em vez de colada na cabeça do jogador;
  emissivo de móveis/janelas reduzido — texturas de parede/chão voltam
  a aparecer.
- Testes 148/148 (novo teste do `soft`), tsc limpo, builds normal e
  Pages OK. Render offline não rodou nesta máquina (sem trimesh);
  conferência visual final no celular do Paulo.

## Correção profunda (print do Paulo, 2026-12-11 22:03) + monstros se movem

- **Entidade do print identificada: o possuído/demônio** (braços
  musculosos, regata vermelha). A bola laranja gigante era a fumacinha
  aditiva dos olhos + pointLight no rosto; a base branca, banco de névoa
  baixa claro + lanterna estourando no chão/pernas. Correção na raiz:
  removidos fumacinha e luz do demônio, halo/brilho/faíscas do
  fantasma/espírito, emissivo de olhos de vampiro/lobisomem reduzido,
  névoa baixa bem mais sutil/escura e lanterna 58→32. Criaturas limpas,
  sem efeito de glow.
- **Pernas da parceira**: descruzamento reconstruído forte em
  `uncrossLegs` (remapeamento completo para linhas retas ±0,062·altura,
  z=0), pivô alinhado, animação mais rígida (soft .22, amp ≤.34).
- **Monstros se movem**: antes só perseguiam investigados e perto; no
  resto, estátuas. Agora patrulham o território (órbita por espécie),
  sem investigação aproximam até ~7 m sem atacar, investigados
  perseguem/atacam com busca de caminho em grade quando muro/cerca
  bloqueia (antes prendiam no meio da parede). Testes de regressão em
  `monsters-move.test.ts`.
- Prova visual: `cena-diner-fix.png` na biblioteca (render offline com
  caçador/parceira reais, demônio e espírito procedurais exportados do
  jogo): sem bola laranja, sem base branca, pernas retas.

## Criaturas paradas/empilhadas + pernas refeitas (print do Paulo, 2026-12-11 22:14)

- **Causa provada por simulação do loop real** (`step()` de `engine.ts`):
  a patrulha rodava e os spawns já eram longe do diner (mín. 104 m);
  o problema era perto do jogador. "Assombrar" congelava a ~7 m (alvo =
  própria posição; 0,00 m percorridos no 2º minuto simulado), não havia
  separação monstro×jogador/parceira (jogador atravessando chegou a
  0,12 m do monstro e 1,32 m da parceira), sem coleira territorial,
  patrulha travando em parede e rigs nascendo na origem (estrada do
  diner). Correção: assombrar circula em anel de 7,5 m, separação
  física mínima (lobisomem 1,90 m do jogador / 1,77 m da parceira),
  coleira de 55 m com retorno ao território, perseguição circulando no
  alcance, patrulha contínua com BFS mais fino, rigs nascem na posição
  do monstro. Depois: patrulha 213–628 m em 5 min, maxStill ≤ 0,35 s,
  assombrar 139,86 m no 2º minuto sem encostar.
- **Pernas da parceira refeitas do zero** (`glb/legs.ts`): geometria
  nova de coxa/canela/pé proporcionais, jeans skinny limpo e botas
  marrons por cor de vértice (sem textura riscada), recorte da malha
  original abaixo do quadril (21.072 triângulos removidos), passada
  alternando sem torção. Caçador conferido, sem alteração. Prova:
  `parceira-pernas.png` na biblioteca (frente/lado parada e andando).
- Testes 164/164, tsc limpo, builds normal e Pages OK.

## Grama/chão/casas + câmera GTA + dupla (pedidos do Paulo, 2026-12-11 22:24)

- **Grama e chão**: 9.786 tufos instanciados balançando ao vento
  (acostamento, quintais, cemitério, cercas; nunca em pista/interior),
  LOD por chunks até ~105 m; chão com textura de terra/capim/cascalho,
  manchas instanciadas, asfalto gasto com remendos e acostamento de
  cascalho dos dois lados; trilhas de terra até a porta de cada casa.
  Prova: `cena-grama-casas.png` na biblioteca.
- **Casas maiores**: 15 casas ×1,35 (12,2–16,2 m, beiral 6,6–8,4 m,
  2 andares, porta 1,2×2,9 m, pé-direito 3,45 m); mercado, delegacia,
  casa assombrada e prédios abandonados maiores; colisores/interiores
  derivados da mesma fonte. Interior segue um cômodo (2º andar é
  fachada).
- **Câmera estilo GTA** (`sim/camera.ts`): atrás do ombro (braço
  3,95 m, offset 0,78 m, FOV 62°), atraso elástico, mira por cima do
  ombro segurando Atirar (2,2 m, FOV 50°), colisão/teto respeitados,
  free-look no arraste sem virar o personagem + recentralização suave,
  carro com câmera que abre com a velocidade. Atenção: no toque,
  arrastar não vira mais o Mercer — virar é pelo joystick.
- **Dupla**: spawn lado a lado olhando na mesma direção, slot próximo
  ao lado/atrás, falas contextuais pt-BR com cooldown em legenda
  própria (carro, monstro, pista, caso, lugar assombrado,
  amanhecer/anoitecer), gestos de cabeça/corpo para o foco.
- Testes 208/208, tsc limpo, builds normal e Pages OK.

## Rodada jogabilidade/animação/NPCs (2026-12-11 noite)
- Controles Free Fire: joystick flutuante, Atirar 96px em arco, mira no arraste; andar 1,7 m/s, correr 4,3 m/s com rampa suave.
- Monstros presentes: territórios nas rotas, patrulha cruzando a estrada, EMF 50-60m, refúgio do diner; simulação: encontro em 13s (sul) / 53s (norte).
- Animação viva: braços afastados (causa raiz armness corrigida), poses por arma, idle com respiração, parceira idem, pernas dela intactas.
- Lanterna: dois spots seguindo mira (yaw+pitch), centro quente longo sem estourar, tremulação perto de fantasma.
- Modo travado com mira (Travar/T/botão direito) e primeira pessoa com viewmodel de mãos/arma (Câmera/V).
- 13 NPCs moradores (10 referências + 3 extras de época), rotina, falas pt-BR, gestos com mãos/cabeça, medo de monstro.
- Testes 246/246, tsc limpo, builds OK. Publicado: código 2100066, build f6ade24 (index-BJmuGhvh.js), link ?v=6 verificado 200.

## Atualização 2026-12-12 — lobisomem real (Tripo) integrado

- Modelo gerado no Tripo a partir da referência do Paulo (295.688 tris,
  textura 2K, 10,3 MB), baixado após ele logar no navegador.
- Conferência visual frente/costas contra a referência: fiel (pelagem
  cinza, olhos vermelhos, peito claro musculoso, cinto com fivela, tanga
  de couro marrom, cauda). Defeito achado pelo Paulo e confirmado na
  malha: braço esquerdo cotoco, sem mão/garra. Corrigido espelhando o
  braço bom (`modelos-3d/corrigir_braco_lobisomem.py`): os dois braços
  completos com garras no render de prova.
- Otimizado (`modelos-3d/lobisomem-otimizado.glb`): **52.469 tris,
  505 KB** (simplify 0,18 + meshopt + textura webp 1024), registrado
  via base64 preguiçoso (`src/game/scene/glb/data/lobisomem.ts`).
- No jogo: substitui o procedural (fallback mantido), altura base
  2,75 m × escala da variante (cinzento 2,34 m, alfa 3,03 m), variantes
  com tint leve, andar/atacar/investida pelo skinning por região
  (amp .8, soft .7), olhos vermelhos da textura, sem glow.
- Prévias novas em `~/workspace/your_files/lobisomem-frente.png` e
  `lobisomem-costas.png` (render offline do modelo simplificado).
- Limitação: skinning por região não articula mandíbula/cauda/dedos;
  desempenho final só o celular do Paulo confirma.
- Correção v8 (2026-12-12): Paulo viu o braço reconstruído
  desproporcional. Causa: corte v7 (x .135/y .62) deixava resíduo do
  cotoco e o ombro original mais grosso. Corte ampliado (x .12/y .74,
  braço inteiro + ombro espelhados): bícep 0,076→0,090 igual ao
  original (0,090), antebraço/garra largX iguais (0,082/0,069), ponta
  da garra na mesma altura. Otimizado: 53.887 tris, 514 KB. Prévias
  frente/costas atualizadas; publicado ?v=8.
- Correção v9 (2026-12-12): Paulo viu a v8 e disse "tá do mesmo
  jeito" — e estava: espelhar só triângulos com centroide x>.12 deixava
  a superfície interna do braço bom fora da cópia, que nascia fina e
  vertical ao lado do original cheio e afastado. Agora os DOIS braços
  são reconstruídos da região inteira do braço bom (centroide x>.085,
  .42<y<.80; x>.125 abaixo, mão/garra), removendo a região dos dois
  lados e inserindo original + espelhada com largura ×.93 a partir da
  borda. Render de frente/costas conferido: braços, ombros e garras
  simétricos. Otimizado: 52.392 tris, 497 KB. Publicado ?v=9.

## Correção de textura/material dos 3 modelos (2026-12-12, sem regenerar)

Feedback do Paulo (v9): lobisomem "ainda meio estranho" + bugs de textura
dos personagens. Renders frente/costas/lado dos GLBs otimizados
(decodificados do meshopt; rasterizador com z-buffer/textura
interpolada em `modelos-3d/render_previas.py`) confirmaram:
parceira com cabelo riscado horizontal, jaqueta do caçador cinza
desbotada com adaga cinza clara, lobisomem facetado/brilhante com
tanga/cinto vermelho-vivo. Causas medidas: projeção ortográfica da
parceira (laterais amostram uma linha vertical da referência), mapa
metallic-roughness do caçador com metalness ~0,34–0,46 lavando a
jaqueta e o do lobisomem com roughness ~0,06 (quase espelho), além do
simplify 0,18 do lobisomem (52 mil tris).

Correções em `modelos-3d/corrigir_texturas.py` (reprodutível, sem
regenerar nem gastar lane):
- **Parceira**: faces de cabelo com UV cilíndrico (ângulo × altura)
  para retalho de fios verticais ondulados pintado ao lado da textura
  (331→491 px de largura); franja/rosto/xadrez/regata intactos, pernas
  não tocadas (rebuildLegs continua mandando). Riscos horizontais do
  cabelo sumiram frente/costas/lado. 59.238 tris, 418→437 KB.
- **Caçador**: footprint UV da jaqueta repintado para couro
  marrom-escuro preservando vincos, lâminas escurecidas para aço,
  metallicFactor 0 / roughness 0,68 / mapa RM removido.
  48.294 tris, 914→645 KB.
- **Lobisomem**: reotimizado do bruto de braço corrigido com
  simplify-ratio 0,30/erro 0,001 (52.392→87.320 tris, 497→655 KB),
  normais suavizadas por posição, tanga/cinto para couro marrom,
  peito claro com blur seletivo, pelagem dessaturada para cinza,
  metallic 0 / roughness 0,92 / normal 0,7 / mapa RM removido.
Base64 re-embutido em `src/game/scene/glb/data/*.ts` (conferido
byte a byte), prévias frente/costas atualizadas em `~/workspace/
your_files/` (parceira com pernas refeitas, como no jogo), GLBs
validados sem erros, tsc limpo, glb.test 30/30. Suíte completa:
248/250 com 2 timeouts em monsters-move sob carga paralela; o arquivo
reexecutado sozinho passou 10/10 (flaky, sem relação com os modelos).
Nada publicado nesta rodada.

Limites que só regeneração resolve: laterais do tronco/braços da
parceira continuam esticadas/riscadas pela projeção (xadrez de lado),
franja com leve banda, mãos nos bolsos deformam ao andar; caçador com
óculos grossos e adaga grande modelada; lobisomem mantém o estilo
low-poly facetado da própria referência (juba/tanga/cauda em placas),
focinho rosado de lado e sem articulação de mandíbula/cauda/dedos.
