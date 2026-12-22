// =====================================================================
//  PÁGINA PÚBLICA DE PARTIDOS (partidos/)
//  Genera partidos/datos.json, los escudos y un calendario .ics por equipo
//  a partir de los datos del club en Supabase. Lo ejecuta la tarea
//  automática .github/workflows/pagina-publica.yml y el resultado se
//  publica con GitHub Pages: las familias lo ven sin usuario ni contraseña
//  y sin gastar nada de Supabase.
//
//  SOLO se copia lo que ya es público en la federación o en el club:
//    · equipos (nombre y categoría), rivales, fechas, horas, pabellones,
//      resultados y sets (CalendarioPartidos.json)
//    · clasificación (PDF de la federación, Calendarios/<equipo>.pdf)
//    · horario de entrenamientos: día, hora y lugar (Horarios.json)
//    · entrenamientos y partidos anulados con su motivo, SIN quién lo anuló
//      (Historial/anulaciones_publicadas.json: lo publicado a mano con
//      «Publicar»; si no existe, Historial/anulaciones.json)
//    · comentarios que el club escribe para un entreno concreto (solo el
//      texto, SIN quién lo escribió; Historial/anulaciones.json)
//    · escudos (Escudos/escudos.json y sus imágenes)
//    · menú «Info» (Info/publicado.json y sus imágenes o PDF, que el club
//      sube y publica para las familias desde Dirección NVA) → partidos/info/
//    · avisos para las familias (Info/avisos.json: título, mensaje con formato,
//      equipos y periodo) → partidos/avisos.json
//  Nunca: jugadoras, entrenadores, delegados, correos ni usuarios.
//
//  Uso:
//    SUPABASE_URL=… SUPABASE_SECRET_KEY=… node .github/scripts/pagina-publica.mjs
//    node .github/scripts/pagina-publica.mjs --local <carpeta>   (pruebas: lee <carpeta>/<ruta>)
// =====================================================================
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";

const RAIZ = process.cwd();
const SALIDA = path.join(RAIZ, "partidos");
const BUCKET = "privado";
const URL_SB = (process.env.SUPABASE_URL || "https://avsovxrohruariydaned.supabase.co").replace(/\/$/, "");
// Clave secreta nueva (sb_secret_…) o, mientras exista, la service_role antigua (eyJ…)
const CLAVE = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const iLocal = process.argv.indexOf("--local");
const LOCAL = iLocal !== -1 ? path.resolve(process.argv[iLocal + 1] || ".") : "";
const ZONA = "Europe/Madrid";

if (!LOCAL && !CLAVE) {
  console.error("Falta el secreto SUPABASE_SECRET_KEY (GitHub › Settings › Secrets and variables › Actions).");
  process.exit(1);
}

// Código compartido con la app y las funciones de Supabase (lectura de los PDF de la federación)
for (const f of ["lectura-calendarios.js", "pdf-resultados.js"]) {
  vm.runInThisContext(fs.readFileSync(path.join(RAIZ, "supabase/functions/_shared", f), "utf8"), { filename: f });
}
const L = globalThis.nvaCalLectura;
const R = globalThis.nvaPdfResultados;

// ---------- Lectura de datos ----------
// Las claves nuevas no son JWT: van solo en «apikey». La antigua necesita además «Authorization».
const cabeceras = () => (CLAVE.startsWith("eyJ") ? { apikey: CLAVE, Authorization: `Bearer ${CLAVE}` } : { apikey: CLAVE });
async function leerTexto(ruta) {
  if (LOCAL) { const f = path.join(LOCAL, ruta); return fs.existsSync(f) ? fs.readFileSync(f, "utf8") : null; }
  const r = await fetch(`${URL_SB}/rest/v1/archivos?select=contenido&ruta=eq.${encodeURIComponent(ruta)}`, { headers: cabeceras() });
  if (!r.ok) throw new Error(`Supabase (${ruta}): ${r.status} ${await r.text()}`);
  const filas = await r.json();
  return filas.length ? filas[0].contenido : null;
}
async function leerJson(ruta, defecto) {
  const t = await leerTexto(ruta);
  if (!t) return defecto;
  try { return JSON.parse(t); } catch (e) { console.warn(`${ruta}: JSON no válido`); return defecto; }
}
async function leerBinario(ruta) {
  if (LOCAL) { const f = path.join(LOCAL, ruta); return fs.existsSync(f) ? new Uint8Array(fs.readFileSync(f)) : null; }
  const r = await fetch(`${URL_SB}/storage/v1/object/${BUCKET}/${ruta.split("/").map(encodeURIComponent).join("/")}`, { headers: cabeceras() });
  if (!r.ok) return null;
  return new Uint8Array(await r.arrayBuffer());
}

const CLAVE_DE = new Map();   // id publicado › clave del equipo en la app (lo rellena main)

// ---------- Utilidades ----------
const getTeamKey = t => (typeof t === "string" ? t : `${t.name} (${t.category})`);
const sinAcentos = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
const slug = t => sinAcentos(t).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "equipo";
const apos = t => String(t || "").replace(/([A-Za-zÀ-ÿ]),(?=[A-Za-zÀ-ÿ])/g, "$1'");
const jornadaDe = m => String(m.jornada || (((m.raw || "").match(/^\s*(\d{1,2})\s+\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}/) || [])[1] || ""));
const campoDe = m => apos(m.venue || "").trim();
const conHora = m => !!m.time && m.time !== "00:00";
const descansa = m => /DESCANS/i.test(m.rival || "") || /\bDESCANSA\b/i.test(m.raw || "");
const hoyMadrid = () => new Date().toLocaleDateString("sv-SE", { timeZone: ZONA });
const sumarDias = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
// Motivo de una anulación: solo los de la lista de la app (anulaciones.js).
// Cualquier otro texto no se publica, por si alguien escribiera algo personal.
const MOTIVOS_PUBLICOS = new Set(["Alerta meteorológica", "Instalación NO disponible", "Festivo", "Motivos sanitarios", "Otros eventos"]);
const motivoPublico = m => (MOTIVOS_PUBLICOS.has(m) ? m : "Sin motivo");
// Nombre de un club para mostrarlo (como las Stories): «Nou Vòlei Alzira» -> «NVA»
const limpiarClub = n => apos(n).replace(/nou\s+v[oò]le[iy]\s+alzira/gi, "NVA").replace(/\s+/g, " ").trim();

// Buscar el escudo de un rival: mismo criterio que historia-semana.js (similitud de nombres)
const IGNORAR = new Set(["CV", "CD", "CB", "CLUB", "DE", "DEL", "LA", "EL", "LES", "ELS", "VOLEI", "VOLEY", "VOLEIBOL", "VOLEYBOL", "C", "V"]);
function tokens(t) {
  const s = sinAcentos(t).replace(/NOU\s+VOLE[IY]\s+ALZIRA/g, "NVA").replace(/\bNVA\s+ALZIRA\b/g, "NVA");
  return s.replace(/[^A-Z0-9]+/g, " ").trim().split(" ").filter(w => w && !IGNORAR.has(w));
}
function distancia(a, b) {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
function similitud(a, b) {
  const ta = tokens(a), tb = tokens(b);
  if (!ta.length || !tb.length) return 0;
  if (ta.join(" ") === tb.join(" ")) return 1;
  const sueltos = x => x.filter(w => w.length === 1 || /^\d+$/.test(w)).sort().join(",");
  if (sueltos(ta) !== sueltos(tb)) return 0;
  const ca = ta.join(""), cb = tb.join("");
  const sc = 1 - distancia(ca, cb) / Math.max(ca.length, cb.length);
  if (sc >= 0.88) return sc;
  const [peq, gran] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  let ok = 0;
  peq.forEach(w => { if (gran.some(g => g === w || (w.length >= 5 && g.length >= 5 && distancia(w, g) <= 1))) ok++; });
  if (ok === peq.length && peq.length >= 2) return 0.85;
  const ratio = ok / gran.length;
  return ratio >= 0.8 ? ratio : 0;
}
const catBase = c => sinAcentos(c).split(/\s+/)[0] || "";
function buscarFicha(lista, nombre, categoria) {
  const base = catBase(categoria);
  let mejor = null, valor = 0;
  lista.forEach(f => {
    let v = similitud(nombre, f.equipo);
    if (v < 0.8) return;
    if (base && catBase(f.categoria) === base) v += 0.5;
    if (v > valor) { mejor = f; valor = v; }
  });
  return mejor;
}

// ---------- Escudos: se copian a partidos/escudos/ solo los que se usan ----------
const escudosUsados = new Map();   // ruta en Supabase -> nombre del archivo publicado
let sharp;   // undefined = sin probar; null = no está
async function cargarSharp() {
  if (sharp === undefined) {
    try { sharp = (await import("sharp")).default; }
    catch { sharp = null; console.log("sharp no está instalado: los escudos se publican sin reducir."); }
  }
  return sharp;
}
async function escudo(ruta) {
  if (!ruta) return "";
  if (escudosUsados.has(ruta)) return escudosUsados.get(ruta);
  const datos = await leerBinario(ruta);
  let nombre = "";
  if (datos && datos.length) {
    let ext = (path.extname(ruta) || ".png").toLowerCase();
    const huella = crypto.createHash("sha1").update(datos).digest("hex").slice(0, 8);
    // En la página se ven a 74 px: se publican en WebP de 240 px (unos 10-20 KB en vez de ~125 KB).
    // Si sharp no está o la imagen no se puede convertir, se publica la original.
    let salida = datos;
    const sh = await cargarSharp();
    if (sh) {
      try {
        salida = await sh(datos).resize(240, 240, { fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
        ext = ".webp";
      } catch (e) { console.log(`Escudo ${ruta}: no se pudo convertir a WebP (${e.message}); se publica el original.`); salida = datos; }
    }
    nombre = "escudos/" + slug(path.basename(ruta, path.extname(ruta))) + "-" + huella + ext;
    fs.mkdirSync(path.join(SALIDA, "escudos"), { recursive: true });
    if (!fs.existsSync(path.join(SALIDA, nombre))) fs.writeFileSync(path.join(SALIDA, nombre), salida);
  }
  escudosUsados.set(ruta, nombre);
  return nombre;
}

// ---------- Clasificación (PDF de la federación) ----------
let getDocumentProxy = null;
async function clasificacion(key, fed, team) {
  const pdf = await leerBinario(`Calendarios/${L.sanitizeFileName(key)}.pdf`);
  if (!pdf) return null;
  if (!getDocumentProxy) ({ getDocumentProxy } = await import("unpdf"));
  const lineas = (await L.pdfLines(await getDocumentProxy(pdf))).map(l => l.text.trim());
  const d = R.analizar(lineas);
  const filas = d.clasificacion.filter(f => f.nombre !== "DESCANSA");
  if (!filas.length) return null;
  const propio = R.equipoPropio(key, filas.map(f => f.nombre), fed, team);
  return {
    lineas,
    liga: d.titulo || "", fecha: d.impreso || "",
    filas: filas.map(f => ({ pos: f.pos, nombre: f.nombre, pj: f.pj, pg: f.pg, pp: f.pp, pg3: f.pg3, pg2: f.pg2, pp1: f.pp1, pp0: f.pp0, pts: f.pts, propio: f.nombre === propio || undefined }))
  };
}

// ---------- Cuadrante: el PDF «Partidos y Resultados» del equipo (el mismo que se sube a Drive) ----------
// Se dibuja con el código compartido pdf-resultados.js. El nombre del archivo lleva una huella de
// sus datos: solo se crea uno nuevo cuando cambian (así no hay un commit en cada ejecución).
let jsPDF = null, LOGO_PDF = null;
const cuadrantesUsados = new Set();
async function cuadrante(id, key, lineas, fed, team) {
  const huella = crypto.createHash("sha1").update(JSON.stringify([lineas, fed || "", team.name || "", team.category || ""])).digest("hex").slice(0, 10);
  const nombre = `cuadrantes/${id}-${huella}.pdf`;
  cuadrantesUsados.add(path.basename(nombre));
  const f = path.join(SALIDA, nombre);
  if (fs.existsSync(f)) return nombre;
  if (!jsPDF) ({ jsPDF } = await import("jspdf"));
  if (LOGO_PDF === null) {
    const m = fs.readFileSync(path.join(RAIZ, "supabase/functions/_shared/logo-pdf.ts"), "utf8").match(/"(data:image\/png;base64,[^"]+)"/);
    LOGO_PDF = m ? m[1] : "";
  }
  const pdf = R.pdfDeEquipo(jsPDF, key, lineas, LOGO_PDF || null, { fed, team });
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, Buffer.from(pdf.output("arraybuffer")));
  return nombre;
}

// ---------- Calendario .ics de cada equipo (para suscribirse) ----------
const icsTxt = s => String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
const plegar = l => { const out = []; while (l.length > 74) { out.push(l.slice(0, 74)); l = " " + l.slice(74); } out.push(l); return out.join("\r\n"); };
// Un calendario con nombre y partidos [{ eq, p }]; con conCategoria el título lleva la categoría (calendario de todo el club)
function ics(nombreCal, lista, conCategoria) {
  const ahora = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const lineas = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Nou Volei Alzira//Partidos//ES", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:" + icsTxt(nombreCal), "X-WR-TIMEZONE:Europe/Madrid", "REFRESH-INTERVAL;VALUE=DURATION:PT6H", "X-PUBLISHED-TTL:PT6H",
    "BEGIN:VTIMEZONE", "TZID:Europe/Madrid",
    "BEGIN:DAYLIGHT", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0200", "TZNAME:CEST", "DTSTART:19700329T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "END:DAYLIGHT",
    "BEGIN:STANDARD", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0100", "TZNAME:CET", "DTSTART:19701025T030000", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "END:STANDARD",
    "END:VTIMEZONE"];
  lista.forEach(({ eq, p }) => {
    const f = p.fecha.replace(/-/g, "");
    const titulo = (p.anulado ? "ANULADO · " : "") + (conCategoria && eq.categoria ? eq.categoria + " · " : "") + `${p.local} - ${p.visitante}` + (p.res ? ` (${p.res.l}-${p.res.v})` : "");
    lineas.push("BEGIN:VEVENT", "UID:" + crypto.createHash("sha1").update(eq.id + "|" + p.fecha + "|" + p.rival).digest("hex") + "@nva-partidos", "DTSTAMP:" + ahora);
    if (p.hora) {
      const [h, m] = p.hora.split(":").map(Number), fin = h * 60 + m + 120;
      lineas.push(`DTSTART;TZID=Europe/Madrid:${f}T${String(h).padStart(2, "0")}${String(m).padStart(2, "0")}00`,
        `DTEND;TZID=Europe/Madrid:${f}T${String(Math.floor(fin / 60) % 24).padStart(2, "0")}${String(fin % 60).padStart(2, "0")}00`);
    } else lineas.push(`DTSTART;VALUE=DATE:${f}`, `DTEND;VALUE=DATE:${sumarDias(p.fecha, 1).replace(/-/g, "")}`);
    lineas.push("SUMMARY:" + icsTxt("🏐 " + titulo));
    if (p.campo) lineas.push("LOCATION:" + icsTxt(p.campo));
    lineas.push("DESCRIPTION:" + icsTxt([conCategoria ? `${eq.nombre} · ${eq.categoria}` : "", p.jornada ? "Jornada " + p.jornada : "", p.hora ? "" : "Hora por confirmar", p.anulado ? "Anulado: " + p.anulado : ""].filter(Boolean).join("\n")));
    if (p.anulado) lineas.push("STATUS:CANCELLED");
    lineas.push("END:VEVENT");
  });
  lineas.push("END:VCALENDAR");
  return lineas.map(plegar).join("\r\n") + "\r\n";
}
// Todos los partidos del club; un partido entre dos equipos del club sale una sola vez (el del equipo local)
function partidosClub(equipos) {
  const out = [], vistos = new Set();
  equipos.forEach(eq => eq.partidos.forEach(p => out.push({ eq, p })));
  out.sort((a, b) => Number(b.p.casa) - Number(a.p.casa));
  return out.filter(({ p }) => {
    const k = [p.fecha, p.hora, sinAcentos(p.local).toLowerCase(), sinAcentos(p.visitante).toLowerCase()].join("|");
    if (vistos.has(k)) return false;
    vistos.add(k); return true;
  }).sort((a, b) => (a.p.fecha + (a.p.hora || "99")).localeCompare(b.p.fecha + (b.p.hora || "99")));
}

const ICS_CLUB = "todo-el-club.ics";

// ---------- Cambios de los partidos ----------
// Compara cada partido sin jugar con el publicado la vez anterior (mismo rival y
// jornada). Si cambia la fecha, la hora o el pabellón se guarda
// cambio = { antes: { fecha, hora, campo }, desde: día en que se vio }; se
// conserva mientras siga distinto de como estaba y la página avisa durante 7 días.
// Que se confirme una hora o un pabellón que faltaba no cuenta como cambio.
// Nombre del pabellón sin la pista o el campo: «PAB. X (PISTA 2)» y «PAB. X» son el mismo
const pabellon = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase()
    .replace(/\([^)]*\b(PISTA|CAMPO|CANCHA|PISTES?|CAMP)\b[^)]*\)/g, " ").replace(/\(\s*P\.?\s*\d[^)]*\)/g, " ").replace(/\bP\.\s*(EXTERIOR|INTERIOR)?\s*\d+\b/g, " ")
    .replace(/[·,\-–]?\s*\b(PISTA|CAMPO|CANCHA|PISTES?|CAMP)\b\s*(N[ºO°.]?\s*)?[0-9A-Z]{0,3}\b/g, " ")
    .replace(/[^A-Z0-9]+/g, " ").trim();
function marcarCambiosPartidos(partidos, viejo, hoy) {
  const antes = (viejo && viejo.partidos) || [];
  const usados = new Set();
  for (const p of partidos) {
    if (p.res) continue;
    const i = antes.findIndex((v, n) => !usados.has(n) && v.rival === p.rival && v.casa === p.casa && v.jornada === p.jornada);
    if (i === -1) continue;
    usados.add(i);
    const v = antes[i];
    const orig = (v.cambio && v.cambio.antes) || { fecha: v.fecha, hora: v.hora || "", campo: v.campo || "" };
    const distinto = (a, b) => !!a && !!b && a !== b;
    // Cambiar solo de pista o campo dentro del mismo pabellón no es un cambio (Vic, 2026-12-15)
    const ahoraDistinto = distinto(orig.fecha, p.fecha) || distinto(orig.hora, p.hora) || distinto(pabellon(orig.campo), pabellon(p.campo));
    if (!ahoraDistinto) continue;
    const otraVez = v.fecha !== p.fecha || (v.hora || "") !== p.hora || pabellon(v.campo) !== pabellon(p.campo);
    p.cambio = { antes: orig, desde: v.cambio && !otraVez ? v.cambio.desde : hoy };
  }
}

// ---------- Principal ----------
async function main() {
  const config = await leerJson("configuracion.json", {});
  const cp = await leerJson("CalendarioPartidos.json", { teams: {} });
  const hz = await leerJson("Horarios.json", {});
  // Anulaciones, cambios y comentarios de entrenos: solo lo publicado a mano con
  // «Publicar» en Modificar entrenamientos (copia en anulaciones_publicadas.json).
  // Mientras no exista esa copia se usa lo guardado, como antes.
  let anul = await leerJson("Historial/anulaciones_publicadas.json", null);
  if (anul) console.log(`Anulaciones: las publicadas${anul.publicado ? " el " + anul.publicado.t : ""}.`);
  else { anul = await leerJson("Historial/anulaciones.json", {}); console.log("Anulaciones: aún no hay copia publicada, se usan las guardadas."); }
  const esc = await leerJson("Escudos/escudos.json", {});
  const hoy = hoyMadrid();

  // Equipos del club en el orden de la app (sin repetidos)
  const vistos = new Map();
  (config.teams || []).forEach(t => { const k = getTeamKey(t); if (k && !vistos.has(k)) vistos.set(k, t); });
  Object.keys(cp.teams || {}).forEach(k => { if (!vistos.has(k)) vistos.set(k, { name: k.replace(/\s*\(.*\)\s*$/, ""), category: (k.match(/\(([^)]*)\)\s*$/) || [])[1] || "" }); });

  // Escudos de otros clubes
  const otros = [];
  (esc.clubes || []).forEach(c => {
    otros.push({ equipo: String(c.nombre || "").trim(), categoria: "", escudo: c.escudo || "" });
    (c.equipos || []).forEach(e => otros.push({ equipo: String(e.nombre || "").trim(), categoria: String(e.categoria || "").trim(), escudo: c.escudo || "" }));
  });
  const clubNva = Object.keys(esc.club || {}).map(k => ({ key: k, equipo: String((esc.club[k] || {}).nombre || k.replace(/\s*\(.*\)\s*$/, "")).trim(), categoria: String((esc.club[k] || {}).categoria || ""), escudo: (esc.club[k] || {}).escudo || "" }));

  // Pistas de entrenamiento
  const pistas = {};
  (hz.venues || []).forEach(v => (v.courts || []).forEach(c => { pistas[c.id] = String(v.name || "").trim() + ((v.courts || []).length > 1 && c.name ? " · " + String(c.name).trim() : ""); }));

  const anulEntrenos = anul.entrenos || {}, anulDias = anul.dias || {}, anulPartidos = anul.partidos || {}, anulCambios = anul.cambios || {}, anulComentarios = anul.comentarios || {}, anulComoPartido = anul.comoPartido || {};
  const desde = sumarDias(hoy, -14), hasta = sumarDias(hoy, 70);

  // Datos publicados la vez anterior: si un PDF no se puede leer, se mantiene su clasificación
  const archivo = path.join(SALIDA, "datos.json");
  let anterior = null;
  try { anterior = JSON.parse(fs.readFileSync(archivo, "utf8")); } catch (e) {}

  const equipos = [];
  const ids = new Set(["todo-el-club"]);
  const claveDe = CLAVE_DE;   // id publicado › clave del equipo en la app
  for (const [key, team] of vistos) {
    const fichaNva = clubNva.find(f => f.key === key);
    const nombre = (fichaNva && fichaNva.equipo) || team.name || key;
    const categoria = String(team.category || (fichaNva && fichaNva.categoria) || "").trim();
    let id = slug(`${nombre} ${categoria}`);
    while (ids.has(id)) id += "-2";
    ids.add(id);
    claveDe.set(id, key);

    // Partidos
    const datosCp = (cp.teams || {})[key] || {};
    const partidos = [];
    for (const m of (datosCp.matches || [])) {
      if (!m.date || !String(m.rival || "").trim() || descansa(m)) continue;   // sin rival: cabecera del PDF, no un partido
      const mk = L.moveKey(key, m);
      const casa = cp.homeOv && mk in cp.homeOv ? !!cp.homeOv[mk] : m.home !== false;
      const rival = limpiarClub(m.rival || "?");
      const res = L.parseResult(m.raw);
      const a = anulPartidos[`${key}|${m.date}|${m.rival || ""}`];
      const fr = buscarFicha(otros, rival, categoria) || buscarFicha(clubNva.filter(f => f.key !== key), rival, categoria);
      partidos.push({
        jornada: jornadaDe(m), fecha: m.date, hora: conHora(m) ? m.time : "",
        local: casa ? nombre : rival, visitante: casa ? rival : nombre, casa, rival,
        res: res ? { l: res.setsL, v: res.setsV } : null,
        sets: res && res.sets && res.sets.length ? res.sets.map(s => `${s.local}-${s.visitante}`) : [],
        campo: campoDe(m),
        anulado: a ? motivoPublico(a.motivo) : "",
        escudoRival: fr ? await escudo(fr.escudo) : ""
      });
    }
    partidos.sort((x, y) => (parseInt(x.jornada, 10) || 999) - (parseInt(y.jornada, 10) || 999) || (x.fecha + x.hora).localeCompare(y.fecha + y.hora));
    marcarCambiosPartidos(partidos, anterior && (anterior.equipos || []).find(x => x.id === id), hoy);

    // Entrenamientos (lunes a viernes) y los anulados de las próximas semanas
    const entrenos = ((hz.trainings || {})[key] || [])
      .filter(t => pistas[t.courtId] && Number(t.day) >= 1 && Number(t.day) <= 5 && t.start && t.end)
      .map(t => ({ dia: Number(t.day), ini: t.start, fin: t.end, lugar: pistas[t.courtId] }))
      .sort((a, b) => a.dia - b.dia || a.ini.localeCompare(b.ini));
    // Entrenamientos cambiados de pista, hora o día solo una fecha («Modificar entrenamientos»):
    // { de: fecha original, deIni: hora original, fecha, ini, fin, lugar }
    const cambios = [];
    Object.keys(anulCambios).forEach(k => {
      const p = k.split("|"), idT = p.pop(), de = p.pop(), eqK = p.join("|"), c = anulCambios[k] || {};
      const o = ((hz.trainings || {})[key] || []).find(t => String(t.id) === idT);
      if (eqK !== key || !o || !pistas[c.courtId] || !c.fecha || !c.start || !c.end) return;
      if ((de < desde && c.fecha < desde) || (de > hasta && c.fecha > hasta)) return;
      cambios.push({ de, deIni: o.start, fecha: c.fecha, ini: c.start, fin: c.end, lugar: pistas[c.courtId] });
    });
    // Comentarios de un entreno concreto («Modificar entrenamientos» › 💬): { de, deIni, texto }
    // (de = fecha original del entreno; sale también si se ha movido a otro día)
    const comentarios = [];
    Object.keys(anulComentarios).forEach(k => {
      const p = k.split("|"), idT = p.pop(), de = p.pop(), eqK = p.join("|"), c = anulComentarios[k] || {};
      const o = ((hz.trainings || {})[key] || []).find(t => String(t.id) === idT);
      const texto = String(c.texto || "").replace(/\s+/g, " ").trim().slice(0, 200);
      if (eqK !== key || !o || !texto) return;
      const fNueva = (anulCambios[k] || {}).fecha || de;
      if ((de < desde && fNueva < desde) || (de > hasta && fNueva > hasta)) return;
      comentarios.push({ de, deIni: o.start, texto });
    });
    // Entrenos que ese día son un partido («Modificar entrenamientos» › 🏐): { de, deIni, rival }
    const comoPartido = [];
    Object.keys(anulComoPartido).forEach(k => {
      const p = k.split("|"), idT = p.pop(), de = p.pop(), eqK = p.join("|"), c = anulComoPartido[k] || {};
      const o = ((hz.trainings || {})[key] || []).find(t => String(t.id) === idT);
      if (eqK !== key || !o) return;
      const fNueva = (anulCambios[k] || {}).fecha || de;
      if ((de < desde && fNueva < desde) || (de > hasta && fNueva > hasta)) return;
      comoPartido.push({ de, deIni: o.start, rival: String(c.rival || "").replace(/\s+/g, " ").trim().slice(0, 60) });
    });
    const anulados = {};
    Object.keys(anulDias).forEach(f => { if (f >= desde && f <= hasta) anulados[f] = motivoPublico((anulDias[f] || {}).motivo); });
    Object.keys(anulEntrenos).forEach(k => {
      const i = k.lastIndexOf("|"), eqK = k.slice(0, i), f = k.slice(i + 1);
      if (eqK === key && f >= desde && f <= hasta) anulados[f] = motivoPublico((anulEntrenos[k] || {}).motivo);
    });

    let clasif = null;
    try { clasif = await clasificacion(key, datosCp.fedName, team); }
    catch (e) {
      console.warn(`${key}: no se pudo leer la clasificación (${e.message})`);
      const viejo = anterior && (anterior.equipos || []).find(x => x.id === id);
      clasif = (viejo && viejo.clasificacion) || null;
    }

    if (!partidos.length) continue;   // solo los equipos que compiten (Vic, 2026-11-29)

    // Cuadrante (si el PDF de la federación no se puede leer, se mantiene el anterior)
    let cuad = "";
    try { if (clasif && clasif.lineas) cuad = await cuadrante(id, key, clasif.lineas, datosCp.fedName, team); }
    catch (e) { console.warn(`${key}: no se pudo crear el cuadrante (${e.message})`); }
    if (!cuad) {
      const viejo = anterior && (anterior.equipos || []).find(x => x.id === id);
      if (viejo && viejo.cuadrante && fs.existsSync(path.join(SALIDA, viejo.cuadrante))) { cuad = viejo.cuadrante; cuadrantesUsados.add(path.basename(cuad)); }
    }
    if (clasif) delete clasif.lineas;

    equipos.push({
      id, nombre, categoria,
      escudo: fichaNva ? await escudo(fichaNva.escudo) : "",
      partidos, clasificacion: clasif, cuadrante: cuad, entrenos, anulados, cambios, comentarios, comoPartido
    });
  }

  // Lo que cambia en cada ejecución (la hora) no fuerza una publicación nueva
  const contenido = { equipos };
  const huella = crypto.createHash("sha1").update(JSON.stringify(contenido)).digest("hex");
  fs.mkdirSync(path.join(SALIDA, "ics"), { recursive: true });
  if (anterior && anterior.huella === huella) { console.log("Sin cambios en los datos."); }
  else {
    fs.writeFileSync(archivo, JSON.stringify({ actualizado: new Date().toISOString(), huella, ...contenido }));
    console.log(`datos.json: ${equipos.length} equipos, ${equipos.reduce((n, e) => n + e.partidos.length, 0)} partidos.`);
  }
  // Calendarios .ics y limpieza de escudos y calendarios que ya no se usan
  // (enlaces fijos para suscribirse: uno por equipo y todo-el-club.ics; calendarios.json los lista para la app)
  const icsUsados = new Set(["calendarios.json"]);
  const escribirIcs = (n, t) => { icsUsados.add(n); const f = path.join(SALIDA, "ics", n);
    const viejo = fs.existsSync(f) ? fs.readFileSync(f, "utf8").replace(/DTSTAMP:\S+/g, "") : "";
    if (viejo !== t.replace(/DTSTAMP:\S+/g, "")) fs.writeFileSync(f, t); };
  const conPartidos = equipos.filter(e => e.partidos.length);
  equipos.forEach(e => escribirIcs(e.id + ".ics", ics(`${e.nombre} · ${e.categoria}`, e.partidos.map(p => ({ eq: e, p })), false)));
  escribirIcs(ICS_CLUB, ics("Nou Vòlei Alzira · Partidos", partidosClub(conPartidos), true));
  const indice = JSON.stringify({ club: ICS_CLUB, equipos: conPartidos.map(e => ({ clave: claveDe.get(e.id), id: e.id, nombre: `${e.nombre} · ${e.categoria}`, archivo: e.id + ".ics" })) }, null, 1) + "\n";
  const fIndice = path.join(SALIDA, "ics", "calendarios.json");
  if (!fs.existsSync(fIndice) || fs.readFileSync(fIndice, "utf8") !== indice) fs.writeFileSync(fIndice, indice);
  for (const n of fs.readdirSync(path.join(SALIDA, "ics"))) if (!icsUsados.has(n)) fs.unlinkSync(path.join(SALIDA, "ics", n));
  const escUsados = new Set([...escudosUsados.values()].filter(Boolean).map(n => path.basename(n)));
  const dirCua = path.join(SALIDA, "cuadrantes");
  if (fs.existsSync(dirCua)) for (const n of fs.readdirSync(dirCua)) if (!cuadrantesUsados.has(n)) fs.unlinkSync(path.join(dirCua, n));
  const dirEsc = path.join(SALIDA, "escudos");
  if (fs.existsSync(dirEsc)) for (const n of fs.readdirSync(dirEsc)) if (!escUsados.has(n)) fs.unlinkSync(path.join(dirEsc, n));
}

// ---------- Menú «Info» (Dirección NVA › Info de la página pública) ----------
// partidos/info/info.json: { botones: [{ titulo, icono, tipo, archivo }] } y los archivos.
// Cada archivo subido tiene un nombre nuevo: solo se descargan los que aún no están.
async function publicarInfo() {
  const dir = path.join(SALIDA, "info");
  // Solo lo que se publicó con «Publicar ahora» (Info/publicado.json), no lo que se está editando
  const d = await leerJson("Info/publicado.json", null);
  if (!d) { console.log("Info: todavía no se ha publicado."); }
  else if (d.visible === false) { console.log("Info: botón oculto."); }
  const usados = new Set(["info.json"]);
  const botones = [];
  for (const b of ((d && d.visible !== false && Array.isArray(d.botones)) ? d.botones : [])) {
    const ruta = String((b && b.archivo) || "");
    if (!b || b.mostrar === false) continue;   // casilla «mostrar» desmarcada
    if (!b.titulo || !/^Info\/archivos\/[^/]+\.(jpe?g|png|webp|gif|pdf)$/i.test(ruta)) continue;
    const ext = path.extname(ruta).toLowerCase();
    const nombre = slug(path.basename(ruta, ext)) + ext;
    const f = path.join(dir, nombre);
    if (!fs.existsSync(f)) {
      const datos = await leerBinario(ruta);
      if (!datos) { console.warn(`Info: no se pudo descargar ${ruta}`); continue; }
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(f, datos);
    }
    usados.add(nombre);
    botones.push({ titulo: String(b.titulo).slice(0, 60), icono: String(b.icono || "").slice(0, 8), tipo: ext === ".pdf" ? "pdf" : "imagen", archivo: "info/" + nombre });
  }
  fs.mkdirSync(dir, { recursive: true });
  const fInfo = path.join(dir, "info.json");
  const texto = JSON.stringify({ botones }, null, 1) + "\n";
  if (!fs.existsSync(fInfo) || fs.readFileSync(fInfo, "utf8") !== texto) fs.writeFileSync(fInfo, texto);
  for (const n of fs.readdirSync(dir)) if (!usados.has(n)) fs.unlinkSync(path.join(dir, n));
  console.log(`Info: ${botones.length} botones.`);
}

// ---------- Avisos (Dirección NVA › Info de la página pública › Avisos) ----------
// partidos/avisos.json: { avisos: [{ id, v, titulo, html, equipos: [id publicado], desde, hasta, imagen }] }
// imagen (opcional): Info/avisos/<archivo> → partidos/avisos/<archivo> (solo se descargan las nuevas).
// Se publican en cada ejecución (no hace falta «Publicar ahora»): cada aviso tiene su periodo
// y la página solo enseña los que están dentro. Los terminados no se publican.
// El HTML se vuelve a limpiar aquí: solo etiquetas sencillas, colores y enlaces https/mailto/tel.
const ETIQ_AVISO = { b: "b", strong: "b", i: "i", em: "i", u: "u", s: "s", strike: "s", del: "s", br: "br", p: "p", div: "p",
  ul: "ul", ol: "ol", li: "li", h1: "h3", h2: "h3", h3: "h3", h4: "h3", a: "a", span: "span", font: "span", blockquote: "blockquote" };
const FUERA_AVISO = new Set(["script", "style", "iframe", "object", "embed", "svg", "math", "template", "noscript", "textarea", "title", "head", "select", "button"]);
const entidades = t => String(t).replace(/&#x([0-9a-f]+);?/gi, (m, h) => String.fromCodePoint(parseInt(h, 16) || 32))
  .replace(/&#(\d+);?/g, (m, d) => String.fromCodePoint(+d || 32)).replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, "\u00a0").replace(/&amp;/g, "&");
const escHtml = t => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function colorAviso(attrs) {
  let c = attrs.color || ((attrs.style || "").match(/(?:^|;)\s*color\s*:\s*([^;]+)/i) || [])[1] || "";
  c = c.trim();
  const m = c.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (m) c = "#" + [m[1], m[2], m[3]].map(x => Math.min(255, +x).toString(16).padStart(2, "0")).join("");
  return /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(c) ? c.toUpperCase() : "";
}
function limpiarHtmlAviso(html) {
  let out = "", saltar = "";
  const pila = [];   // { de, a } etiqueta de origen y la que se escribió ("" = ninguna)
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|<|[^<]+/g;
  let m;
  while ((m = re.exec(String(html || "")))) {
    const [todo, cierre, nombre0, resto] = m;
    if (todo.startsWith("<!--")) continue;
    if (!nombre0) { if (!saltar) out += todo === "<" ? "&lt;" : escHtml(entidades(todo)); continue; }
    const nombre = nombre0.toLowerCase();
    if (saltar) { if (cierre && nombre === saltar) saltar = ""; continue; }
    if (FUERA_AVISO.has(nombre)) { if (!cierre && !/\/\s*$/.test(resto)) saltar = nombre; continue; }
    const nuevo = ETIQ_AVISO[nombre];
    if (!nuevo) continue;
    if (cierre) {
      let k = pila.length - 1;
      while (k >= 0 && pila[k].de !== nombre) k--;
      if (k < 0) continue;
      while (pila.length > k) { const e = pila.pop(); if (e.a) out += `</${e.a}>`; }
      continue;
    }
    if (nuevo === "br") { out += "<br>"; continue; }
    const attrs = {};
    String(resto || "").replace(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:=\s*("([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g, (x, n, v, a, b, c) => { attrs[n.toLowerCase()] = entidades(a ?? b ?? c ?? ""); return ""; });
    let abre = "";
    if (nuevo === "span") { const c = colorAviso(attrs); if (c) abre = `<span style="color:${c}">`; }
    else if (nuevo === "a") {
      const h = String(attrs.href || "").replace(/[\u0000-\u0020\u007f]+/g, "");
      if (/^(https?:|mailto:|tel:)/i.test(h)) abre = `<a href="${escHtml(h)}" target="_blank" rel="noopener">`;
    } else abre = `<${nuevo}>`;
    out += abre;
    pila.push({ de: nombre, a: abre ? nuevo : "" });
  }
  while (pila.length) { const e = pila.pop(); if (e.a) out += `</${e.a}>`; }
  return out.trim();
}
async function publicarAvisos() {
  const d = await leerJson("Info/avisos.json", null);
  const hoyStr = new Intl.DateTimeFormat("sv-SE", { timeZone: ZONA }).format(new Date());
  const idDe = new Map([...CLAVE_DE].map(([id, k]) => [k, id]));
  const fechaOk = f => /^\d{4}-\d{2}-\d{2}$/.test(String(f || ""));
  const avisos = [];
  const dirImg = path.join(SALIDA, "avisos"), imgUsadas = new Set();
  for (const a of ((d && Array.isArray(d.avisos)) ? d.avisos : [])) {
    if (!a || !a.titulo || !fechaOk(a.desde) || !fechaOk(a.hasta) || a.hasta < hoyStr) continue;
    const html = limpiarHtmlAviso(String(a.html || "").slice(0, 40000));
    const claves = Array.isArray(a.equipos) ? a.equipos : [];
    const equipos = claves.map(k => idDe.get(String(k))).filter(Boolean);
    if (claves.length && !equipos.length) { console.warn(`Aviso «${a.titulo}»: ninguno de sus equipos está en la página.`); continue; }
    const titulo = String(a.titulo).slice(0, 80);
    let imagen = "";
    const rImg = String(a.imagen || "");
    if (/^Info\/avisos\/[^/]+\.(jpe?g|png|webp)$/i.test(rImg)) {
      const ext = path.extname(rImg).toLowerCase(), nombre = slug(path.basename(rImg, ext)) + ext, f = path.join(dirImg, nombre);
      if (!fs.existsSync(f)) {
        const bin = await leerBinario(rImg);
        if (bin) { fs.mkdirSync(dirImg, { recursive: true }); fs.writeFileSync(f, bin); }
        else console.warn(`Aviso «${a.titulo}»: no se pudo descargar ${rImg}`);
      }
      if (fs.existsSync(f)) { imgUsadas.add(nombre); imagen = "avisos/" + nombre; }
    }
    const v = crypto.createHash("sha1").update(JSON.stringify([titulo, html, equipos, a.desde, a.hasta, imagen])).digest("hex").slice(0, 10);
    avisos.push({ id: String(a.id || v).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) || v, v, titulo, html, equipos, desde: a.desde, hasta: a.hasta, ...(imagen && { imagen }) });
  }
  avisos.sort((x, y) => (y.desde + y.hasta).localeCompare(x.desde + x.hasta));
  const f = path.join(SALIDA, "avisos.json");
  const texto = JSON.stringify({ avisos }, null, 1) + "\n";
  if (!fs.existsSync(f) || fs.readFileSync(f, "utf8") !== texto) fs.writeFileSync(f, texto);
  if (fs.existsSync(dirImg)) for (const n of fs.readdirSync(dirImg)) if (!imgUsadas.has(n)) fs.unlinkSync(path.join(dirImg, n));
  console.log(`Avisos: ${avisos.length}.`);
}

main()
  .then(() => publicarInfo().catch(e => console.warn("Info: no se pudo publicar", e.message)))
  .then(() => publicarAvisos().catch(e => console.warn("Avisos: no se pudieron publicar", e.message)))
  .catch(e => { console.error(e); process.exit(1); });
