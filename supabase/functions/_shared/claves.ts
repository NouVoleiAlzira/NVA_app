// Claves de Supabase para las funciones.
//
// Supabase retira las claves antiguas (anon y service_role, JWT «eyJ…») a
// principios de 2027. Las nuevas son «sb_publishable_…» (pública) y
// «sb_secret_…» (secreta). Supabase las inyecta en SUPABASE_PUBLISHABLE_KEYS y
// SUPABASE_SECRET_KEYS como diccionario JSON por nombre ({"default": "sb_…"}).
// Si aún no existen, se usan las antiguas, así que el cambio no rompe nada.
function delDiccionario(variable: string): string {
  try {
    const d = JSON.parse(Deno.env.get(variable) ?? "");
    if (d && typeof d === "object") {
      const clave = d.default ?? Object.values(d)[0];
      if (typeof clave === "string" && clave) return clave;
    }
  } catch (_) { /* no está o no es JSON */ }
  return "";
}

/** Clave pública (antes «anon»): para actuar con la sesión de quien llama. */
export const CLAVE_PUBLICA = delDiccionario("SUPABASE_PUBLISHABLE_KEYS") || Deno.env.get("SUPABASE_ANON_KEY") || "";
/** Clave secreta (antes «service_role»): salta las reglas RLS. Solo en el servidor. */
export const CLAVE_SECRETA = delDiccionario("SUPABASE_SECRET_KEYS") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

/** Cabeceras para que una función se llame a sí misma. Las claves nuevas no son
 *  JWT: van solo en «apikey», nunca como «Authorization: Bearer». */
export function cabecerasPublicas(): Record<string, string> {
  const h: Record<string, string> = { apikey: CLAVE_PUBLICA };
  if (CLAVE_PUBLICA.startsWith("eyJ")) h.Authorization = `Bearer ${CLAVE_PUBLICA}`;
  return h;
}
