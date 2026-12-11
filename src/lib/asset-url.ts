// Resolve URLs absolutas de assets (ex.: /__l5e/assets-v1/...) respeitando
// a base do deploy. No Lovable a base é "/" e a URL fica igual; no GitHub
// Pages a base é "/phantom-highway-hunters/" e o prefixo é aplicado.
export function assetUrl(url: string): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  return url.startsWith("/") ? `${base}${url}` : url;
}
