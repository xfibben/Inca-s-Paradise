export type OdooWebLang = "es" | "en" | "pt" | "fr" | "it";

/**
 * Lee una variable de entorno del proceso Node en tiempo de ejecución (solo en SSR).
 * `import.meta.env.X` se sustituye al compilar, así que las variables que el contenedor
 * define al arrancar (p. ej. ODOO_URL=http://odoo:8069) no llegaban al código.
 */
function readServerEnv(name: string): string {
  if (!import.meta.env.SSR) return "";
  const value = (globalThis as any).process?.env?.[name];
  return typeof value === "string" ? value.trim() : "";
}

/** URL para llamadas servidor→Odoo: red interna de Docker si existe. */
export function getOdooWebBaseUrl(): string {
  const internalUrl = readServerEnv("ODOO_URL") || (import.meta.env.SSR ? import.meta.env.ODOO_URL : "");
  const publicUrl = readServerEnv("PUBLIC_ODOO_URL") || import.meta.env.PUBLIC_ODOO_URL || "";
  return (internalUrl || publicUrl || "http://localhost:8069").replace(/\/$/, "");
}

/** URL pública de Odoo (la que ve el navegador, p. ej. para imágenes). */
export function getOdooPublicBaseUrl(): string {
  return (
    readServerEnv("PUBLIC_ODOO_URL") ||
    import.meta.env.PUBLIC_ODOO_URL ||
    readServerEnv("ODOO_URL") ||
    import.meta.env.ODOO_URL ||
    "http://localhost:8069"
  ).replace(/\/$/, "");
}

export function getOdooDatabaseName(): string {
  return (
    readServerEnv("PUBLIC_ODOO_DB") ||
    import.meta.env.PUBLIC_ODOO_DB ||
    readServerEnv("ODOO_DB_NAME") ||
    import.meta.env.ODOO_DB_NAME ||
    ""
  ).trim();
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

type OdooJsonCacheEntry = { data: any; freshUntil: number; staleUntil: number };

const odooJsonCache = new Map<string, OdooJsonCacheEntry>();
const odooJsonInFlight = new Map<string, Promise<any>>();
// Datos "frescos": en desarrollo 10 s; en producción 5 min.
const CACHE_TTL_MS = import.meta.env.DEV ? 10 * 1000 : 5 * 60 * 1000;
// Pasado el TTL se sigue sirviendo la copia guardada (hasta 24 h) mientras se refresca
// en segundo plano, para que ninguna visita espere a Odoo (picos de 3–6 s).
const CACHE_STALE_MS = import.meta.env.DEV ? 10 * 1000 : 24 * 60 * 60 * 1000;
const ODOO_FETCH_TIMEOUT_MS = 20 * 1000;

async function requestOdooJson(baseUrl: string, databaseName: string, path: string) {
  const headers: Record<string, string> = {};
  if (databaseName) {
    headers["X-Odoo-Database"] = databaseName;
  }
  const response = await fetch(`${baseUrl}${path}`, {
    headers,
    signal: AbortSignal.timeout(ODOO_FETCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Error Odoo ${response.status}`);
  }
  return response.json();
}

function refreshOdooJson(cacheKey: string, baseUrl: string, databaseName: string, path: string, ttl: number) {
  const pending = odooJsonInFlight.get(cacheKey);
  if (pending) return pending;

  const promise = requestOdooJson(baseUrl, databaseName, path)
    .then((data) => {
      if (ttl > 0) {
        const now = Date.now();
        odooJsonCache.set(cacheKey, {
          data,
          freshUntil: now + ttl,
          staleUntil: now + Math.max(ttl, CACHE_STALE_MS),
        });
      }
      return data;
    })
    .finally(() => {
      odooJsonInFlight.delete(cacheKey);
    });
  odooJsonInFlight.set(cacheKey, promise);
  return promise;
}

export async function fetchOdooWebJson(path: string, options?: { ttlMs?: number }) {
  const baseUrl = getOdooWebBaseUrl();
  if (!baseUrl) {
    throw new Error("ODOO_URL no esta configurada");
  }
  const databaseName = getOdooDatabaseName();
  const cacheKey = `${baseUrl}|${databaseName}|${path}`;
  const ttl = options?.ttlMs ?? CACHE_TTL_MS;
  const now = Date.now();
  const cached = ttl > 0 ? odooJsonCache.get(cacheKey) : undefined;

  if (cached && cached.freshUntil > now) {
    return cached.data;
  }

  if (cached && cached.staleUntil > now) {
    // Copia caducada pero utilizable: se devuelve ya y se refresca sin bloquear.
    refreshOdooJson(cacheKey, baseUrl, databaseName, path, ttl).catch((error) => {
      console.error(`[odooWeb] Error refrescando ${path}:`, error);
    });
    return cached.data;
  }

  try {
    return await refreshOdooJson(cacheKey, baseUrl, databaseName, path, ttl);
  } catch (error) {
    // Si Odoo falla y hay una copia antigua, mejor mostrarla que romper la página.
    if (cached) return cached.data;
    throw error;
  }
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
      // Odoo lo ignora; solo cambia la URL para que nginx no reutilice las copias
      // guardadas antes de que funcionara la conversión a WebP.
      parsedUrl.searchParams.set("f", "webp");
    }

    return parsedUrl.toString();
  } catch {
    return url;
  }
}
