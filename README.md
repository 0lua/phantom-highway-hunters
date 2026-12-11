# Estrada Sobrenatural — Caçador de Monstros

Jogo 3D em terceira pessoa de caça a monstros em estradas americanas
assombradas, inspirado no clima de séries de caçadores sobrenaturais, com
personagens e lore originais. Você é **Jack Mercer**: explore o condado de
Ashwood de carro clássico, investigue três casos, use o detector EMF e o
diário de caça, e enfrente cada criatura com a arma certa (sal, ferro,
faca de prata, estaca de madeira e água benta).

## Jogar

- **No celular ou computador (versão corrigida):**
  https://0lua.github.io/phantom-highway-hunters/
  No celular, o jogo pede tela cheia na horizontal ao iniciar; joystick
  virtual à esquerda para andar/correr, arrastar à direita para olhar ao
  redor e botões de atirar, arma, recarga, pular, lanterna, círculo de
  sal, diário e pausa.
- Versão original publicada no Lovable:
  https://phantom-highway-hunters.lovable.app

## Controles (teclado/mouse)

WASD mover · mouse câmera · Shift correr · Espaço pular · clique atirar ·
R recarregar · F lanterna · E interagir/entrar e sair do carro ·
1–5 ou Q trocar de arma · C círculo de sal · Tab diário · Esc pausa.

## Rodar localmente

Requer Node.js (ou Bun) — [instale com nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone https://github.com/0lua/phantom-highway-hunters.git
cd phantom-highway-hunters
npm i
npm run dev
```

Testes: `npm run test`. Build do Lovable/TanStack Start: `npm run build`.
Build estático do GitHub Pages: `npm run build:pages`.

> Os modelos 3D (`.glb`) são binários e não estão versionados neste
> repositório; o workflow `.github/workflows/pages.yml` baixa os três
> modelos do site público do jogo antes de compilar. Para rodar local com
> os modelos, baixe-os para `public/__l5e/assets-v1/<asset_id>/` conforme
> os arquivos `src/assets/models/*.glb.asset.json`.

## Built with

- TanStack Start
- TypeScript
- React
- Tailwind CSS
- Three.js / React Three Fiber

Este projeto foi criado com [Lovable](https://lovable.dev) e continua
editável no [editor do Lovable](https://lovable.dev); o código é do autor.
