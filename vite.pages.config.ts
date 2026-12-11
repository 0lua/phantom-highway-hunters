// Build estático para o GitHub Pages (https://0lua.github.io/phantom-highway-hunters/).
// Não substitui o vite.config.ts do Lovable/TanStack Start.
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsConfigPaths from "vite-tsconfig-paths";

export default defineConfig({
  base: "/phantom-highway-hunters/",
  plugins: [react(), tailwindcss(), tsConfigPaths()],
  build: {
    outDir: "dist-pages",
    emptyOutDir: true,
  },
});
