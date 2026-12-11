// Resolve URLs de assets do Lovable (ex.: /__l5e/assets-v1/.../*.glb).
//
// - No Lovable e no dev local a base é "/": a URL fica como está (a
//   hospedagem do Lovable serve a rota; localmente, public/__l5e/...).
// - No GitHub Pages a base é "/phantom-highway-hunters/" e os .glb NÃO vão
//   no repositório (docs/ é só texto): os modelos carregam do site público
//   do jogo no Lovable. Antes isso era um patch manual no bundle de docs/;
//   agora é regra do código, então build:pages já sai certo.
export const LOVABLE_ASSET_ORIGIN = "https://phantom-highway-hunters.lovable.app";

export function resolveAssetUrl(url: string, baseUrl: string): string {
  if (!url.startsWith("/")) return url;
  const base = baseUrl.replace(/\/$/, "");
  if (base === "") return url;
  return `${LOVABLE_ASSET_ORIGIN}${url}`;
}

export function assetUrl(url: string): string {
  return resolveAssetUrl(url, import.meta.env.BASE_URL);
}
