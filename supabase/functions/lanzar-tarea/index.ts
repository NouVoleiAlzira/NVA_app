// Lanza la tarea automática (GitHub Actions) que corresponde a un archivo
// «solicitud» que la app acaba de guardar en Supabase.
//
// Antes, la app escribía ese archivo en el repositorio de datos y el propio
// push arrancaba el workflow. Ahora el archivo vive en Supabase, así que
// esta función comprueba que quien llama puede escribir en esa ruta y
// arranca el workflow con workflow_dispatch. El workflow lee la solicitud
// y guarda sus resultados en Supabase.
//
// Secretos necesarios (supabase secrets set ...):
//   GITHUB_TOKEN  token con permiso «Actions: write» sobre TAREAS_REPO
//   TAREAS_REPO   repositorio con los workflows (por defecto el repo privado de datos)
//   PAGINA_PUBLICA_TOKEN  (opcional) token con «Actions: write» sobre
//                 NouVoleiAlzira/NVA_app. Si no está se usa GITHUB_TOKEN, que
//                 entonces también debe tener ese permiso sobre NVA_app.
//
// Además de las solicitudes, «PaginaPublica» (botón «Actualizar página
// pública» de Control de registros) relanza la página pública de partidos
// (pagina-publica.yml en NVA_app) sin esperar a su hora. No guarda nada: el
// permiso se comprueba con una ruta de Dirección NVA › Control de registros.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { CLAVE_PUBLICA } from "../_shared/claves.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const WORKFLOWS: Record<string, string> = {
  "Reels/solicitud.json": "generar-reels.yml",
  "Reels/solicitud_historia.json": "generar-historias.yml",
  "Reels/publicar.json": "publicar-reels.yml",
  "Reels/musica/solicitud.json": "descargar-musica.yml",
};

// Tareas que no son un archivo «solicitud»
const ESPECIALES: Record<string, { workflow: string; repo: string; permiso: string; token: string }> = {
  "PaginaPublica": {
    workflow: "pagina-publica.yml",
    repo: "NouVoleiAlzira/NVA_app",
    permiso: "Historial/avisos.json",
    token: "PAGINA_PUBLICA_TOKEN",
  },
};

function respuesta(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  const { ruta } = await req.json().catch(() => ({}));
  const especial = typeof ruta === "string" && Object.hasOwn(ESPECIALES, ruta) ? ESPECIALES[ruta] : null;
  const workflow = especial ? especial.workflow : WORKFLOWS[ruta];
  if (!workflow) return respuesta(400, { error: "Ruta sin tarea asociada" });

  const comoUsuario = createClient(Deno.env.get("SUPABASE_URL")!, CLAVE_PUBLICA, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: usuario } = await comoUsuario.auth.getUser();
  const { data: puede } = await comoUsuario.rpc("puede_escribir", { p_ruta: especial ? especial.permiso : ruta, p_equipo: null });
  if (!usuario?.user || !puede) return respuesta(403, { error: "Sin permiso para lanzar esta tarea" });

  const repo = especial ? especial.repo : (Deno.env.get("TAREAS_REPO") ?? "NouVoleiAlzira/Registro_Entrenamientos");
  const token = (especial && Deno.env.get(especial.token)) || Deno.env.get("GITHUB_TOKEN");
  const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${workflow}/dispatches`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
    },
    // pagina-publica.yml no tiene entradas: GitHub rechaza (422) las que no conoce
    body: JSON.stringify(especial ? { ref: "main" } : { ref: "main", inputs: { ruta, solicitante: usuario.user.email ?? "" } }),
  });
  if (!r.ok) return respuesta(502, { error: `GitHub respondió ${r.status}`, detalle: await r.text() });
  return respuesta(200, { lanzada: workflow });
});
