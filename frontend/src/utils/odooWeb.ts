export type OdooWebLang = "es" | "en" | "pt" | "fr" | "it";

export function getOdooWebBaseUrl(): string {
  const internalUrl = import.meta.env.SSR ? import.meta.env.ODOO_URL : "";
  const publicUrl = import.meta.env.PUBLIC_ODOO_URL || "";
  return (internalUrl || publicUrl || "http://localhost:8069").replace(/\/$/, "");
}

function getOdooPublicBaseUrl(): string {
  return (import.meta.env.PUBLIC_ODOO_URL || import.meta.env.ODOO_URL || "http://localhost:8069").replace(/\/$/, "");
}

export function getOdooDatabaseName(): string {
  return (import.meta.env.PUBLIC_ODOO_DB || import.meta.env.ODOO_DB_NAME || "").trim();
}

export function getOdooWebLang(lang: string): OdooWebLang {
  if (lang === "en" || lang === "pt" || lang === "fr" || lang === "it") return lang;
  return "es";
}

export function buildLocalizedSlugs(slug: string): Record<OdooWebLang, string> {
  return {
    es: slug,
    en: slug,
    pt: slug,
    fr: slug,
    it: slug,
  };
}

const odooJsonCache = new Map<string, { data: any; expiresAt: number }>();
// En desarrollo 10s para navegacion rapida y refresco agil; en produccion 30s
const CACHE_TTL_MS = import.meta.env.DEV ? 10 * 1000 : 30 * 1000;

export async function fetchOdooWebJson(path: string, options?: { ttlMs?: number }) {
  const baseUrl = getOdooWebBaseUrl();
  if (!baseUrl) {
    throw new Error("ODOO_URL no esta configurada");
  }
  const databaseName = getOdooDatabaseName();
  const cacheKey = `${baseUrl}|${databaseName}|${path}`;
  const now = Date.now();
  const cached = odooJsonCache.get(cacheKey);

  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  const headers: Record<string, string> = {};
  if (databaseName) {
    headers["X-Odoo-Database"] = databaseName;
  }
  const response = await fetch(`${baseUrl}${path}`, { headers });
  if (!response.ok) {
    throw new Error(`Error Odoo ${response.status}`);
  }
  const data = await response.json();
  const ttl = options?.ttlMs ?? CACHE_TTL_MS;
  if (ttl > 0) {
    odooJsonCache.set(cacheKey, { data, expiresAt: now + ttl });
  }
  return data;
}

/**
 * Anchos que acepta /incas/public/image?w=... (Odoo devuelve WebP redimensionado).
 * Usa el más cercano al tamaño en pantalla: 400 tarjetas, 800 secciones, 1920 fondos.
 */
export type OdooImageWidth = 160 | 400 | 800 | 1200 | 1920;

export function getOdooMediaUrl(media: any, width?: OdooImageWidth): string | null {
  const url = typeof media === "string" ? media : media?.url;
  if (!url || typeof url !== "string") return null;
  const publicBaseUrl = getOdooPublicBaseUrl();
  const databaseName = getOdooDatabaseName();

  try {
    // Fuerza el host publico para que las imagenes no hereden localhost o hosts internos.
    const parsedUrl = new URL(url, `${publicBaseUrl}/`);
    const publicBase = new URL(publicBaseUrl);

    if (parsedUrl.pathname === "/web/image") {
      parsedUrl.protocol = publicBase.protocol;
      parsedUrl.host = publicBase.host;
    }

    if (parsedUrl.pathname === "/web/image" && databaseName && !parsedUrl.searchParams.has("db")) {
      parsedUrl.searchParams.set("db", databaseName);
    }

    if (width && parsedUrl.pathname === "/incas/public/image") {
      parsedUrl.searchParams.set("w", String(width));
    }

    return parsedUrl.toString();
  } catch {
    return url;
  }
}
