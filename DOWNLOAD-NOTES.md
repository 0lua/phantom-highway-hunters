# Phantom Highway Hunters — notas de download e linha de base

Data: 2026-12-11
Projeto Lovable: `a0668322-d244-4757-96c5-f282f6cd5b04` (ref `HEAD`)
Destino local: `~/workspace/projects/phantom-highway-hunters/`
Nada foi alterado no Lovable e nada foi publicado. Só leitura (`list_files`/`read_file`) + download público dos assets.

## Como foi baixado

Script Python chamando a CLI do conector Lovable:

```bash
/opt/hatch/bin/lovable call-tool --name list_files --arguments-json '{"project_id":"a0668322-d244-4757-96c5-f282f6cd5b04"}'
# paginação por cursor: 3 páginas (50 + 50 + 9), seguindo pagination.next_cursor até has_more=false
/opt/hatch/bin/lovable call-tool --name read_file --arguments-json '{"project_id":"...","path":"..."}'
# texto extraído de result.content[0].text e salvo exatamente como retornado (UTF-8)
```

## Totais

- Arquivos listados no Lovable: **109**
- Arquivos de texto baixados via `read_file`: **108** (0 erros)
- Arquivos binários na listagem: **1** (`public/favicon.ico`) — recuperado via curl, ver abaixo
- Arquivos faltantes ao final: **nenhum**
- Extras locais (não estavam na listagem, são os binários referenciados pelos `.asset.json`): 3 arquivos `.glb` em `src/assets/models/`

### Estrutura baixada (contagem por pasta, dos 109 listados)

| Pasta | Arquivos |
|---|---|
| (raiz) | 14 |
| `.lovable/` + `.lovable/plan/` | 2 |
| `public/` | 2 |
| `src/` | 5 |
| `src/assets/identidade/` | 2 |
| `src/assets/models/` | 4 |
| `src/components/ui/` | 46 |
| `src/game/` (+ `audio/`, `scene/`, `sim/`, `ui/`) | 3 + 1 + 8 + 5 + 6 = 23 |
| `src/hooks/` | 1 |
| `src/lib/` | 4 |
| `src/routes/` | 3 |
| `src/test/` | 2 |
| `src/types/` | 1 |

Raiz inclui: `package.json`, `bun.lock`, `bunfig.toml`, `vite.config.ts`, `vitest.config.ts`,
`tsconfig.json`, `eslint.config.js`, `components.json`, `AGENTS.md`, `README.md`, `roadmap.md`,
`.gitignore`, `.prettierrc`, `.prettierignore`.

## Binários e `.asset.json`

O `read_file` **não entrega binário íntegro**: para `public/favicon.ico` ele devolveu o conteúdo
como texto com caracteres de substituição (U+FFFD), ou seja, corrompido. Por isso nenhum binário
foi salvo a partir do `read_file`; todos foram baixados com `curl` do site publicado
(`https://phantom-highway-hunters.lovable.app`), que é público.

### Modelos 3D (`.glb`)

Os `.glb` não aparecem na listagem de arquivos do projeto; eles existem só como referência nos
`.asset.json` em `src/assets/models/`. Conteúdo de cada um (baixado via `read_file`, salvo no projeto):

`src/assets/models/abandoned-building.glb.asset.json`
```json
{
  "version": 1,
  "asset_id": "1f7aac36-1f6b-4e7a-ab52-8d682f23a11a",
  "project_id": "a0668322-d244-4757-96c5-f282f6cd5b04",
  "url": "/__l5e/assets-v1/1f7aac36-1f6b-4e7a-ab52-8d682f23a11a/abandoned-building.glb",
  "r2_key": "a/v1/a0668322-d244-4757-96c5-f282f6cd5b04/1f7aac36-1f6b-4e7a-ab52-8d682f23a11a/abandoned-building.glb",
  "original_filename": "abandoned-building.glb",
  "size": 79936,
  "content_type": "model/gltf-binary",
  "created_at": "2026-12-09T04:30:23Z"
}
```

`src/assets/models/classic-car.glb.asset.json`
```json
{
  "version": 1,
  "asset_id": "08817b8d-2c39-4302-9362-7921e17888bd",
  "project_id": "a0668322-d244-4757-96c5-f282f6cd5b04",
  "url": "/__l5e/assets-v1/08817b8d-2c39-4302-9362-7921e17888bd/classic-car.glb",
  "r2_key": "a/v1/a0668322-d244-4757-96c5-f282f6cd5b04/08817b8d-2c39-4302-9362-7921e17888bd/classic-car.glb",
  "original_filename": "classic-car.glb",
  "size": 5422412,
  "content_type": "model/gltf-binary",
  "created_at": "2026-12-09T04:30:31Z"
}
```

`src/assets/models/forest-trees.glb.asset.json`
```json
{
  "version": 1,
  "asset_id": "0afa859f-bb25-4494-8cca-8e20eb606794",
  "project_id": "a0668322-d244-4757-96c5-f282f6cd5b04",
  "url": "/__l5e/assets-v1/0afa859f-bb25-4494-8cca-8e20eb606794/forest-trees.glb",
  "r2_key": "a/v1/a0668322-d244-4757-96c5-f282f6cd5b04/0afa859f-bb25-4494-8cca-8e20eb606794/forest-trees.glb",
  "original_filename": "forest-trees.glb",
  "size": 56868,
  "content_type": "model/gltf-binary",
  "created_at": "2026-12-09T04:30:22Z"
}
```

Como o código carrega: importa o `.asset.json` e passa o campo `url` (caminho relativo
`/__l5e/assets-v1/...`, servido pela hospedagem do Lovable) para o `useGLTF` do `@react-three/drei`:

- `src/game/scene/Vehicle.tsx`: `import carAsset from '@/assets/models/classic-car.glb.asset.json'` → `useGLTF(carAsset.url)`
- `src/game/scene/World.tsx`: `forest-trees` e `abandoned-building` idem → `useGLTF(forestAsset.url)`, `useGLTF(buildingAsset.url)`

Download dos binários (todos HTTP 200, `model/gltf-binary`, tamanho **exatamente** o `size` do
`.asset.json`, magic `glTF` conferido com `file`):

```bash
curl -o src/assets/models/abandoned-building.glb https://phantom-highway-hunters.lovable.app/__l5e/assets-v1/1f7aac36-1f6b-4e7a-ab52-8d682f23a11a/abandoned-building.glb  # 79.936 bytes
curl -o src/assets/models/classic-car.glb        https://phantom-highway-hunters.lovable.app/__l5e/assets-v1/08817b8d-2c39-4302-9362-7921e17888bd/classic-car.glb        # 5.422.412 bytes
curl -o src/assets/models/forest-trees.glb       https://phantom-highway-hunters.lovable.app/__l5e/assets-v1/0afa859f-bb25-4494-8cca-8e20eb606794/forest-trees.glb       # 56.868 bytes
```

⚠️ **Atenção para rodar localmente:** os `.glb` foram salvos ao lado dos `.asset.json`, mas o código
não os importa — ele busca a URL `/__l5e/...` em tempo de execução. No build local essa rota **não
existe** (`.output/public/` não tem `__l5e/`; o JS compilado continua referenciando `/__l5e/...`).
Ou seja: num preview local, carro/árvores/prédio tendem a não carregar até servir os arquivos nesse
caminho (ex.: copiar para `public/__l5e/assets-v1/<asset_id>/`) ou trocar o carregamento para import
local. Isso é decisão da fase 1 — aqui nada foi alterado.

### Favicon

```bash
curl -o public/favicon.ico https://phantom-highway-hunters.lovable.app/favicon.ico  # HTTP 200, 20.373 bytes
```

`file` confirma: MS Windows icon, 1 ícone 256×256 com PNG. Referenciado em `src/routes/__root.tsx`
(`{ rel: "icon", href: "/favicon.ico", ... }`). Ressalva: veio do site **publicado**, então é o
favicon da versão publicada; não há tamanho de referência no projeto para conferir byte a byte com o
HEAD (o `read_file` corrompe binário). Os `.glb`, em compensação, conferem exatamente com o `size`
dos `.asset.json` do HEAD.

## Linha de base (antes de qualquer mudança)

Ambiente: Node v24.22.1, npm 10.9.4, bun 1.4.4. Há `bun.lock` no projeto → gerenciador é o **bun**
(não npm/pnpm).

### 1. Instalação

```bash
bun install
```
Resultado: **ok** — 575 pacotes instalados em 48s. `bun.lock` e `package.json` não foram
modificados pela instalação (timestamps anteriores ao install).

### 2. Testes existentes

```bash
bun run test   # vitest run
```
Resultado: **passou tudo** — 3 arquivos de teste, **32 testes, 32 passed, 0 failed** (exit 0, ~7,1s):
- `src/game/sim/input.test.ts` — 2 testes ✓
- `src/game/sim/engine.test.ts` — 29 testes ✓
- `src/test/app-routing.test.tsx` — 1 teste ✓
- Único aviso: `THREE_CJS_DEPRECATED` (require do three depreciado), sem impacto.

### 3. Build de produção

```bash
bun run build  # vite build (TanStack Start + Nitro, preset cloudflare-module)
```
Resultado: **ok** (exit 0). Client: 2.478 módulos; `routes-*.js` 1.176,66 kB (gzip 323,04 kB),
`index-*.js` 339,77 kB (gzip 108,70 kB), CSS 101,88 kB (gzip 18,16 kB). SSR e Nitro também ok.
Saída em `.output/` (2,6 MB), incluindo `favicon.ico` e `robots.txt` copiados de `public/`.
Avisos (não erros): chunk > 500 kB; plugin `vite-tsconfig-paths` detectado (Vite novo resolve
paths nativamente); `inlineDynamicImports` ignorado no ambiente Nitro.

## Bloqueios / observações

- Nenhum bloqueio para baixar, instalar, testar e buildar. Linha de base **verde**: 32/32 testes, build ok.
- Único ponto de atenção é o carregamento dos modelos via `/__l5e/...` fora da hospedagem do
  Lovable (ver acima) — afeta preview/teste visual local, não testes unitários nem build.
- A pasta local não é um repositório git (`git status` → "not a git repository").
- `node_modules/` ocupa ~547 MB após o install.
