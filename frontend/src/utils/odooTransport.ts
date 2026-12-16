import { fetchOdooWebJson, getOdooDatabaseName, getOdooWebBaseUrl } from "./odooWeb";

export type OdooTransportLang = "es" | "en" | "pt" | "fr" | "it";

export { getOdooDatabaseName };

export function getOdooTransportBaseUrl(): string {
  return getOdooWebBaseUrl();
}

export function getOdooTransportLang(lang: string): OdooTransportLang {
  if (lang === "en" || lang === "pt" || lang === "fr" || lang === "it") return lang;
  return "es";
}

export function buildLocalizedSlugs(slug: string): Record<OdooTransportLang, string> {
  return {
    es: slug,
    en: slug,
    pt: slug,
    fr: slug,
    it: slug,
  };
}

// Misma lógica de conexión y caché que el resto de llamadas a Odoo.
export async function fetchOdooTransportJson(path: string, options?: { ttlMs?: number }) {
  return fetchOdooWebJson(path, options);
}
