// ===== Mensaje de aviso: entrenamientos y partidos sin registrar =====
// Dirección elige días (esta semana o la anterior); se revisa, para cada
// entrenador, qué entrenamientos (según Horarios.json) y partidos (según el
// calendario) de sus equipos no tienen registro. Los avisos se guardan en
// GitHub (Historial/avisos.json) y le salen a cada entrenador del equipo al
// abrir la app con su usuario (el usuario que se llama igual que el entrenador).
// Con «Aviso automático» marcado, además, a cada entrenador le sale al abrir la
// app lo que le falta por registrar de la semana anterior y de esta (sin hoy).
(function () {
  "use strict";
  const AV_FILE = "Historial/avisos.json";
  const DIAS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

  function gh() { try { return typeof ghSettings !== "undefined" ? ghSettings : null; } catch (e) { return null; } }
  const esc = escapeHtml, b64dec = b64_to_utf8, b64enc = utf8_to_b64;   // de app.js
  function ymd(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function fmt(f) { const d = new Date(f + "T12:00:00"); return DIAS[(d.getDay() + 6) % 7] + " " + d.getDate() + "/" + (d.getMonth() + 1); }
  function sanit(n) { return typeof sanitizeFileName === "function" ? sanitizeFileName(n) : String(n || "general").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9_-]/g, "_"); }
  function coaches() { try { return (typeof appData !== "undefined" && appData.coaches) || []; } catch (e) { return []; } }
  function equiposDe(c) {
    try { if (typeof getCoachTeamEntries === "function") return getCoachTeamEntries(c); } catch (e) {}
    return (c.teams || []).map(t => ({ teamKey: t, name: t }));
  }
  // El entrenador de un usuario es el que se llama igual (los nombres de usuario no se repiten)
  function norm(s) { return String(s || "").toLowerCase().replace(/\s+/g, " ").trim(); }
  function coachDeUsuario(p) {
    const n = norm(p && p.nombre);
    return n ? coaches().find(c => norm(c.name) === n) || null : null;
  }
  // Ids de los entrenadores que tienen usuario (solo quien gestiona usuarios puede verlos todos)
  let conUsuario = null;
  async function cargarConUsuario() {
    conUsuario = null;
    try {
      const sb = window.nva && window.nva.cliente;
      if (!sb) return;
      const { data, error } = await sb.from("perfiles").select("nombre,activo");
      if (error || !data || data.length < 2) return;
      conUsuario = new Set();
      data.filter(p => p.activo).forEach(p => { const c = coachDeUsuario(p); if (c) conUsuario.add(String(c.id)); });
    } catch (e) {}
  }

  // Entrenamientos y partidos anulados y equipos deseleccionados (anulaciones.js) no cuentan
  function anulE(team, date) { return !!((window.nvaEntrenoAnulado && window.nvaEntrenoAnulado(team, date)) || (window.nvaEquipoDeselec && window.nvaEquipoDeselec(team))); }
  function anulP(team, date, rival) { return !!(window.nvaPartidoAnulado && window.nvaPartidoAnulado(team, date, rival)); }
  function url(g, path) { return `https://api.github.com/repos/${g.user}/${g.repo}/contents/${path}`; }

  // Devuelve el fichero JSON (o null si no existe)
  async function leer(g, path) {
    const r = await fetch(url(g, path), { headers: { Authorization: `token ${g.token}` }, cache: "no-store" });
    if (r.status === 404) return { sha: "", data: null };
    if (!r.ok) throw new Error("GET " + r.status);
    const j = await r.json();
    let data = null;
    if (j.content) { try { data = JSON.parse(b64dec(j.content)); } catch (e) {} }
    else if (j.download_url) { try { data = await (await fetch(j.download_url, { cache: "no-store" })).json(); } catch (e) {} }
    return { sha: j.sha, data };
  }

  // ¿Está registrado? Entrenamiento: existe el fichero. Partido: existe y tiene jugadores
  // (la carga automática de resultados crea ficheros de partido sin jugadores).
  // Si el equipo juega 2 partidos ese día, cada uno tiene su registro (…_2.json el 2.º);
  // a los alevines (varios partidos seguidos) les vale un solo registro para todo el día.
  function numPartido(it) {
    if (window.cpIsAlevin && window.cpIsAlevin(it.team)) return 1;
    return window.nvaNumPartidoCalendario ? window.nvaNumPartidoCalendario(it.team, it.date, it.hora, it.rival || "") : 1;
  }
  async function registrado(g, it) {
    const n = it.tipo === "match" ? numPartido(it) : 1;
    const path = it.tipo === "match" ? `Partidos/Partidos_${sanit(it.team)}_${it.date}${n > 1 ? "_" + n : ""}.json` : `registros/Entrenamientos_${sanit(it.team)}_${it.date}.json`;
    const { data } = await leer(g, path);
    if (!data) return false;
    return it.tipo !== "match" || (Array.isArray(data.jugadores) && data.jugadores.length > 0);
  }
  async function enLotes(arr, fn, n) {
    const out = new Array(arr.length); let i = 0;
    await Promise.all(Array.from({ length: Math.min(n, arr.length) }, async () => { while (i < arr.length) { const k = i++; out[k] = await fn(arr[k]); } }));
    return out;
  }

  // Entrenamientos (según Horarios.json) y partidos (según el calendario) de
  // esos equipos esos días que no están registrados: { teamKey: [items] }
  async function sinRegistrar(g, equipos, fechas) {
    const hz = ((await leer(g, "Horarios.json")).data || {}).trainings || {};
    let cp = window.cpGetData ? window.cpGetData() : null;
    if (!cp || !cp.teams || !Object.keys(cp.teams).length) cp = (await leer(g, "CalendarioPartidos.json")).data || {};
    const teams = cp.teams || {};
    const porEquipo = {};
    const tareas = [];
    equipos.forEach(e => {
      if (porEquipo[e.teamKey]) return;
      const items = porEquipo[e.teamKey] = [];
      fechas.forEach(f => {
        const dow = (new Date(f + "T12:00:00").getDay() + 6) % 7 + 1;   // 1 = lunes
        // Con los entrenamientos modificados («Modificar entrenamientos»): otro día, otra hora…
        const tr = window.nvaEntrenosDelDia ? window.nvaEntrenosDelDia(e.teamKey, f, hz[e.teamKey])
          : (hz[e.teamKey] || []).filter(t => Number(t.day) === dow).sort((a, b) => a.start < b.start ? -1 : 1);
        if (tr.length && !anulE(e.teamKey, f)) items.push({ tipo: "train", team: e.teamKey, equipo: e.name, date: f, hora: tr[0].start });
        ((teams[e.teamKey] || {}).matches || []).filter(m => m.date === f && !/DESCANSA/i.test(m.rival || "") && !anulP(e.teamKey, f, m.rival || "")).forEach(m =>
          items.push({ tipo: "match", team: e.teamKey, equipo: e.name, date: f, hora: m.time && m.time !== "00:00" ? m.time : "", rival: m.rival || "" }));
      });
      tareas.push(...items);
    });
    const ok = await enLotes(tareas, it => registrado(g, it).catch(() => true), 6);
    const falta = new Set(tareas.filter((t, i) => !ok[i]));
    Object.keys(porEquipo).forEach(k => { porEquipo[k] = porEquipo[k].filter(it => falta.has(it)); });
    return porEquipo;
  }
  function ordenar(items) { return items.sort((a, b) => (a.date + (a.hora || "")) < (b.date + (b.hora || "")) ? -1 : 1); }

  // Contenido de una carpeta (lista vacía si no existe)
  async function listar(g, path) {
    const r = await fetch(url(g, path), { headers: { Authorization: `token ${g.token}` }, cache: "no-store" });
    if (r.status === 404) return [];
    if (!r.ok) throw new Error("GET " + r.status);
    const j = await r.json();
    return Array.isArray(j) ? j : [];
  }
  async function leerListado(g, f) {
    if (f.path) return (await leer(g, f.path)).data;
    return null;
  }

  // ---------- Kilometraje sin marcar ----------
  // Partido jugado (días ya pasados, no anulado) que no está marcado (✔) en
  // ningún reporte de kilometraje guardado (Kilometraje/km_<entrenador>_<AAAA-MM>.json
  // o _<desde>_<hasta>.json). Cuenta la última versión de cada reporte, y vale
  // también si lo marcó un sustituto. Id de cada fila: equipo|fecha|hora|rival.
  function rangoKm(n) {
    let m = /_(\d{4}-\d{2})\.json$/.exec(n);
    if (m) return [m[1] + "-01", m[1] + "-31"];
    m = /_(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})\.json$/.exec(n);
    return m ? [m[1], m[2]] : null;
  }
  // Ids de los partidos marcados en algún reporte que toque esas fechas
  async function kmMarcados(g, fechas) {
    const desde = fechas.reduce((a, b) => a < b ? a : b), hasta = fechas.reduce((a, b) => a > b ? a : b);
    const nombres = (await listar(g, "Kilometraje")).map(f => f.name || "").filter(n => {
      if (!n.startsWith("km_")) return false;
      const r = rangoKm(n); return !!r && r[0] <= hasta && r[1] >= desde;
    });
    const docs = await enLotes(nombres, n => leer(g, "Kilometraje/" + n).then(x => x.data).catch(() => null), 6);
    const ultimo = new Map();   // coach|id -> { guardado, sel }
    docs.forEach(d => {
      if (!d || !Array.isArray(d.filas)) return;
      const quien = Array.isArray(d.coaches) ? String(d.coaches[0]) : "";
      d.filas.forEach(f => {
        if (!f || f.evento || !f.id) return;
        const k = quien + "|" + f.id, prev = ultimo.get(k);
        if (!prev || (d.guardado || "") > prev.guardado) ultimo.set(k, { guardado: d.guardado || "", sel: !!f.sel, id: f.id });
      });
    });
    const out = new Set();
    ultimo.forEach(v => { if (v.sel) out.add(v.id); });
    return out;
  }
  async function kmSinMarcar(g, coach, fechas, marcados) {
    if (!marcados) marcados = await kmMarcados(g, fechas);
    let cp = window.cpGetData ? window.cpGetData() : null;
    if (!cp || !cp.teams || !Object.keys(cp.teams).length) cp = (await leer(g, "CalendarioPartidos.json")).data || {};
    const hoy = ymd(new Date()), fset = new Set(fechas.filter(f => f < hoy)), out = [];
    equiposDe(coach).forEach(e => (((cp.teams || {})[e.teamKey] || {}).matches || []).forEach(m => {
      if (!fset.has(m.date) || /DESCANSA/i.test(m.rival || "") || anulP(e.teamKey, m.date, m.rival || "")) return;
      if (marcados.has(e.teamKey + "|" + m.date + "|" + m.time + "|" + m.rival)) return;
      out.push({ tipo: "km", team: e.teamKey, equipo: e.name, date: m.date, hora: m.time && m.time !== "00:00" ? m.time : "", rival: m.rival || "" });
    }));
    return out;
  }

  // ---------- Registros de otro entrenador pendientes de aceptar ----------
  async function propuestasDe(g, coach, perfilId) {
    const out = [];
    for (const f of await listar(g, "Propuestas")) {
      if (!f.name || !f.name.endsWith(".json")) continue;
      let p = null;
      try { p = await leerListado(g, f); } catch (e) {}
      if (!p || p.estado || !p.registro || !p.archivo || (window.nvaEsRutaDeRegistro && !window.nvaEsRutaDeRegistro(p.archivo))) continue;
      if (perfilId && p.autor && p.autor.id === perfilId) continue;
      const suyos = window.nvaEntrenadoresDelEquipo ? window.nvaEntrenadoresDelEquipo(p.registro.equipo) : [];
      if (!suyos.some(c => String(c.id) === String(coach.id))) continue;
      out.push({ tipo: "propuesta", team: p.registro.equipo, equipo: p.registro.equipo, date: p.registro.fecha || "", hora: "",
        texto: window.nvaTextoPropuesta ? window.nvaTextoPropuesta(p) : "Registro de otro entrenador", path: f.path, enviada: p.enviada || "" });
    }
    return out;
  }

  // «Aviso automático»: se guarda en el mismo fichero que los avisos
  async function guardarAvisos(g, cambiar) {
    for (let intento = 0; intento < 3; intento++) {
      const { sha, data } = await leer(g, AV_FILE);
      const nuevo = Object.assign({}, data || {}, { automatico: !!(data && data.automatico), avisos: (data && data.avisos) || {} });
      cambiar(nuevo);
      const body = { message: "Avisos de registros pendientes", content: b64enc(JSON.stringify(nuevo, null, 1)) };
      if (sha) body.sha = sha;
      const r = await fetch(url(g, AV_FILE), { method: "PUT", headers: { Authorization: `token ${g.token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (r.ok) return true;
      if (r.status !== 409 && r.status !== 422) return false;
    }
    return false;
  }

  // Configuración del aviso automático: semanas (0 esta, -1 anterior,
  // -2 hace dos) y tipos (train, match, propuesta, km)
  const SEMANAS_DEF = [0, -1], TIPOS = ["train", "match", "propuesta", "km"];
  function cfgDe(data) {
    const d = data || {};
    return {
      semanas: Array.isArray(d.semanas) ? d.semanas.map(Number).filter(n => [0, -1, -2].includes(n)) : SEMANAS_DEF.slice(),
      tipos: Array.isArray(d.tipos) ? d.tipos.filter(t => TIPOS.includes(t)) : TIPOS.slice()
    };
  }
  function controlesCfg() { return [document.getElementById("avAuto"), ...document.querySelectorAll("#modalAvisos .av-cfg-sem, #modalAvisos .av-tipo input")]; }
  async function cargarAutomatico() {
    const ctr = controlesCfg();
    ctr.forEach(x => { x.disabled = true; });
    const g = gh();
    if (!navigator.onLine || !g || !g.user || !g.token) return;
    try {
      const data = (await leer(g, AV_FILE)).data || {}, cfg = cfgDe(data);
      document.getElementById("avAuto").checked = !!data.automatico;
      document.querySelectorAll("#modalAvisos .av-cfg-sem").forEach(b => b.classList.toggle("on", cfg.semanas.includes(Number(b.dataset.s))));
      document.querySelectorAll("#modalAvisos .av-tipo input").forEach(i => { i.checked = cfg.tipos.includes(i.value); });
      ctr.forEach(x => { x.disabled = false; });
    } catch (e) {}
  }
  async function guardarCfg(cambiar, deshacer) {
    const g = gh(), ctr = controlesCfg();
    ctr.forEach(x => { x.disabled = true; });
    let ok = false;
    try { ok = !!g && await guardarAvisos(g, cambiar); } catch (e) {}
    ctr.forEach(x => { x.disabled = false; });
    if (!ok) { deshacer(); alert("❌ No se pudo guardar el cambio. Inténtalo de nuevo."); }
  }
  window.avAutomatico = function (chk) {
    const valor = chk.checked;
    guardarCfg(d => { d.automatico = valor; }, () => { chk.checked = !valor; });
  };
  window.avCfgSemana = function (b) {
    b.classList.toggle("on");
    const sem = [...document.querySelectorAll("#modalAvisos .av-cfg-sem.on")].map(x => Number(x.dataset.s));
    guardarCfg(d => { d.semanas = sem; }, () => b.classList.toggle("on"));
  };
  window.avCfgTipo = function (chk) {
    const tipos = [...document.querySelectorAll("#modalAvisos .av-tipo input:checked")].map(x => x.value);
    guardarCfg(d => { d.tipos = tipos; }, () => { chk.checked = !chk.checked; });
  };

  // ---------- Ventana de Dirección: configuración del aviso automático ----------
  window.openAvisos = function () {
    document.getElementById("modalAvisos").classList.add("active");
    cargarAutomatico();
  };
  window.closeAvisos = function () { document.getElementById("modalAvisos").classList.remove("active"); };

  // ---------- Control de registros › Registros pendientes ----------
  // openRegistrosPendientes (app.js) pide aquí la parte de «sin registrar»:
  // días a revisar, entrenamientos y partidos sin registrar agrupados por
  // entrenador y el envío del aviso a los marcados. Se revisa al abrir y cada
  // vez que se cambian los días.
  let semana = 0;              // 0 = esta semana, -1 = la anterior
  let resultado = null;        // { coachId: { nombre, items: [] } }
  let raiz = null, vuelta = 0, tRevisar = null;
  function lunes(off) { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + 7 * off); return d; }
  const $ = sel => raiz.querySelector(sel);

  window.nvaPendientesSinRegistrar = function (cont) {
    raiz = cont; semana = 0;
    cont.innerHTML = `<div class="av-semanas">
        <button class="hist-chip av-sem" data-s="-2">◀◀ Hace 2 semanas</button>
        <button class="hist-chip av-sem" data-s="-1">◀ Semana anterior</button>
        <button class="hist-chip av-sem on" data-s="0">Esta semana</button>
      </div>
      <div class="av-dias"></div>
      <div class="hist-estado av-estado"></div>
      <div class="rp-grupo"><div class="rp-grupo-tit">🏃 Entrenamientos sin registrar</div><div class="av-res" data-tipo="train"></div></div>
      <div class="rp-grupo"><div class="rp-grupo-tit">🏐 Partidos sin registrar</div><div class="av-res" data-tipo="match"></div></div>
      <div class="rp-grupo"><div class="rp-grupo-tit">🚗 Kilometraje sin marcar</div><div class="av-res" data-tipo="km"></div></div>
      <button class="btn-pdf-mode2 av-enviar" style="margin-top:8px;" hidden>📨 Enviar aviso a los marcados</button>
      <div class="av-hecho"></div>`;
    cont.querySelectorAll(".av-sem").forEach(b => b.onclick = () => { semana = Number(b.dataset.s); pintarDias(); revisar(); });
    $(".av-dias").addEventListener("change", () => { clearTimeout(tRevisar); tRevisar = setTimeout(revisar, 600); });
    $(".av-enviar").onclick = enviar;
    pintarDias();
    revisar();
  };

  function pintarDias() {
    const l = lunes(semana), hoy = ymd(new Date());
    raiz.querySelectorAll(".av-sem").forEach(b => b.classList.toggle("on", Number(b.dataset.s) === semana));
    $(".av-dias").innerHTML = DIAS.map((n, i) => {
      const d = new Date(l); d.setDate(l.getDate() + i);
      const f = ymd(d), fut = f > hoy;
      return `<label class="av-dia${fut ? " av-fut" : ""}"><input type="checkbox" value="${f}"${fut ? " disabled" : " checked"}><span>${n}<small>${d.getDate()}/${d.getMonth() + 1}</small></span></label>`;
    }).join("");
  }

  async function revisar() {
    const mia = ++vuelta, r0 = raiz;
    const vigente = () => mia === vuelta && r0 === raiz && r0.isConnected;
    const est = $(".av-estado");
    raiz.querySelectorAll(".av-res").forEach(d => { d.innerHTML = ""; });
    $(".av-enviar").hidden = true;
    $(".av-hecho").innerHTML = "";
    resultado = null;
    const fechas = [...raiz.querySelectorAll(".av-dias input:checked")].map(i => i.value);
    if (!fechas.length) { est.textContent = "Elige al menos un día."; return; }
    const g = gh();
    if (!navigator.onLine || !g || !g.user || !g.token) { est.textContent = "Hace falta conexión con GitHub."; return; }
    est.textContent = "Revisando registros…";
    try {
      const porEquipo = await sinRegistrar(g, coaches().flatMap(equiposDe), fechas);
      let marc = new Set();
      try { marc = await kmMarcados(g, fechas); } catch (e) {}
      if (!vigente()) return;
      const res = {};
      for (const c of coaches()) {
        const items = [];
        equiposDe(c).forEach(e => items.push(...(porEquipo[e.teamKey] || [])));
        try { items.push(...await kmSinMarcar(g, c, fechas, marc)); } catch (e) {}
        res[c.id] = { nombre: c.name, items: ordenar(items) };
      }
      await cargarConUsuario();
      if (!vigente()) return;
      resultado = res;
      pintarResultado();
      est.textContent = "";
    } catch (e) { if (vigente()) est.textContent = "No se pudo revisar: " + e.message; }
  }

  function lineaItem(it) {
    if (it.tipo === "propuesta") return "🔁 Pendiente de que lo aceptes · " + (it.texto || it.equipo);
    return ({ match: "🏐 Partido", km: "🚗 Sin marcar en Kilometraje", train: "🏃 Entrenamiento" }[it.tipo] || "🏃 Entrenamiento") + " · " + it.equipo + " · " + fmt(it.date) + (it.hora ? " " + it.hora : "") + (it.rival ? " vs " + it.rival : "");
  }
  function lineaCorta(it) {
    return it.equipo + " · " + fmt(it.date) + (it.hora ? " " + it.hora : "") + (it.rival ? " vs " + it.rival : "");
  }

  function pintarResultado() {
    const ids = Object.keys(resultado);
    let hay = false;
    const VACIO = { train: "Todos los entrenamientos de esos días están registrados.", match: "Todos los partidos de esos días están registrados.",
      km: "Todos los partidos jugados esos días están marcados en algún reporte de kilometraje." };
    ["train", "match", "km"].forEach(tipo => {
      const con = ids.filter(id => resultado[id].items.some(it => it.tipo === tipo));
      let html = con.length ? "" : `<p class="hist-vacio">✅ ${VACIO[tipo]}</p>`;
      con.forEach(id => {
        const r = resultado[id], its = r.items.filter(it => it.tipo === tipo);
        html += `<div class="av-coach"><label class="av-coach-head"><input type="checkbox" data-id="${esc(id)}" checked> <b>${esc(r.nombre)}</b> · ${its.length} ${tipo === "km" ? "sin kilometraje" : "sin registrar"}${!conUsuario || conUsuario.has(String(id)) ? "" : ' <span class="av-sin">(sin usuario en la app)</span>'}</label><ul>${its.map(it => `<li>${esc(lineaCorta(it))}</li>`).join("")}</ul></div>`;
      });
      raiz.querySelector(`.av-res[data-tipo="${tipo}"]`).innerHTML = html;
      if (con.length) hay = true;
    });
    $(".av-enviar").hidden = !hay;
  }

  async function enviar() {
    const est = $(".av-estado"), btn = $(".av-enviar"), r0 = raiz;
    const g = gh();
    // Por entrenador, lo marcado en cada grupo (entrenamientos y/o partidos)
    const sel = {};
    raiz.querySelectorAll(".av-res input[data-id]:checked").forEach(i => {
      const tipo = i.closest(".av-res").dataset.tipo;
      (sel[i.dataset.id] = sel[i.dataset.id] || []).push(...resultado[i.dataset.id].items.filter(it => it.tipo === tipo));
    });
    const idsSel = Object.keys(sel);
    if (!idsSel.length) { est.textContent = "No hay ningún entrenador marcado."; return; }
    est.textContent = "Enviando avisos…";
    btn.disabled = true;
    try {
      const creado = new Date().toISOString();
      if (await guardarAvisos(g, d => idsSel.forEach(id => { d.avisos[id] = { creado, nombre: resultado[id].nombre, items: ordenar(sel[id]) }; }))) {
        const nombresSel = idsSel.map(id => resultado[id].nombre).join(", ");
        est.textContent = "";
        btn.hidden = true;
        const hecho = r0.querySelector(".av-hecho");
        hecho.innerHTML = `<div style="margin-top:10px;padding:14px;border-radius:10px;background:#dcfce7;color:#14532d;border:1px solid #86efac;text-align:center;font-size:1em;">✅ <b>Aviso enviado</b><br>Para: ${esc(nombresSel)}.<br>Les saldrá al abrir la app con su usuario.</div>`;
        hecho.scrollIntoView({ block: "nearest" });
        alert("✅ Aviso enviado a: " + nombresSel);
        return;
      }
      est.textContent = "";
      alert("❌ No se pudo enviar el aviso. Inténtalo de nuevo.");
    } catch (e) { est.textContent = ""; alert("❌ No se pudo enviar el aviso: " + e.message); }
    finally { btn.disabled = false; }
  }

  // ---------- Al abrir la app: aviso al entrenador del usuario que ha entrado ----------
  // window.nvaAvisoAlAbrir se resuelve cuando ya se ha comprobado (y, si
  // había que avisar, ya está abierta la ventana): así otros avisos de
  // arranque (p. ej. propuestas de registro) esperan y no se ponen encima.
  let finAviso;
  window.nvaAvisoAlAbrir = new Promise(r => { finAviso = r; setTimeout(r, 30000); });
  async function comprobarAlAbrir() {
    try { await comprobarAlAbrirInner(); } finally { finAviso(); }
  }
  async function comprobarAlAbrirInner() {
    try { if (sessionStorage.getItem("nvaAvisoVisto")) return; } catch (e) {}
    const g = gh();
    if (!navigator.onLine || !g || !g.user || !g.token) return;
    try {
      if (window.nva && window.nva.listo) await window.nva.listo;
      if (window.nvaRecargarAnulaciones) await window.nvaRecargarAnulaciones();
      const c = coachDeUsuario(window.nva && window.nva.perfil);
      if (!c) return;
      const { data } = await leer(g, AV_FILE);
      const av = data && data.avisos && data.avisos[c.id];
      let pend = [];
      const clave = it => [it.tipo, it.team, it.date, it.hora || "", it.rival || "", it.path || ""].join("|");
      if (av && (av.items || []).length) {
        const regs = av.items.filter(it => it.tipo === "train" || it.tipo === "match");
        const ok = await enLotes(regs, it => registrado(g, it).catch(() => false), 6);
        pend = regs.filter((it, i) => !ok[i] && !(it.tipo === "match" ? anulP(it.team, it.date, it.rival || "") : anulE(it.team, it.date)));
        // Kilometraje: los que siguen sin marcar
        const kms = av.items.filter(it => it.tipo === "km");
        if (kms.length) {
          try {
            const siguen = new Set((await kmSinMarcar(g, c, [...new Set(kms.map(it => it.date))])).map(clave));
            pend.push(...kms.filter(it => siguen.has(clave(it))));
          } catch (e) {}
        }
      }
      // Aviso automático: semanas y tipos elegidos en «Mensaje de aviso» (sin contar hoy)
      if (data && data.automatico) {
        const cfg = cfgDe(data), hoy = ymd(new Date()), fechas = [];
        cfg.semanas.forEach(off => { const d = lunes(off); for (let i = 0; i < 7; i++) { if (ymd(d) < hoy) fechas.push(ymd(d)); d.setDate(d.getDate() + 1); } });
        fechas.sort();
        const ya = new Set(pend.map(clave));
        const meter = arr => arr.forEach(it => { if (!ya.has(clave(it))) { ya.add(clave(it)); pend.push(it); } });
        if (fechas.length && (cfg.tipos.includes("train") || cfg.tipos.includes("match"))) {
          const porEquipo = await sinRegistrar(g, equiposDe(c), fechas);
          meter(Object.values(porEquipo).flat().filter(it => cfg.tipos.includes(it.tipo)));
        }
        if (fechas.length && cfg.tipos.includes("km")) { try { meter(await kmSinMarcar(g, c, fechas)); } catch (e) {} }
        if (cfg.tipos.includes("propuesta")) { try { meter(await propuestasDe(g, c, window.nva && window.nva.perfil && window.nva.perfil.id)); } catch (e) {} }
      }
      if (!pend.length) return;
      ordenar(pend);
      document.getElementById("avAvisoTxt").innerHTML =
        `<p><b>${esc(c.name || av.nombre || "")}</b>, tienes pendiente:</p><ul>${pend.map(it => `<li>${esc(lineaItem(it))}</li>`).join("")}</ul><p>Por favor, ponlo al día lo antes posible. ¡Gracias!</p>`;
      document.getElementById("modalAvisoEntrenador").classList.add("active");
      try { sessionStorage.setItem("nvaAvisoVisto", "1"); } catch (e) {}
    } catch (e) {}
  }
  window.closeAvisoEntrenador = function () { document.getElementById("modalAvisoEntrenador").classList.remove("active"); };
  window.addEventListener("load", () => setTimeout(comprobarAlAbrir, 2500));
  // ---------- «Pendiente» en el historial de entrenamientos/partidos ----------
  // Entrenamientos (según Horarios.json, con los modificados) o partidos (según el
  // calendario) de un equipo, desde el 1 de septiembre de la temporada hasta ayer,
  // que no tienen registro en este dispositivo (ya sincronizado al abrir el historial).
  // Partidos: con jugadores/as; a los alevines les vale un registro para todo el día.
  // tipo: "train" | "match". Devuelve [{ date, hora, rival, n }] del más reciente al más antiguo.
  window.nvaPendientesEquipo = async function (team, tipo) {
    const hoy = new Date(); hoy.setHours(12, 0, 0, 0);
    const ini = new Date(hoy.getMonth() >= 7 ? hoy.getFullYear() : hoy.getFullYear() - 1, 8, 1, 12);
    const fechas = [];
    for (const d = new Date(ini); d < hoy; d.setDate(d.getDate() + 1)) fechas.push(ymd(d));
    const out = [];
    if (tipo === "match") {
      const cp = window.cpGetData ? window.cpGetData() : null;
      const ms = ((cp && cp.teams && cp.teams[team]) || {}).matches || [];
      const alevin = window.cpIsAlevin && window.cpIsAlevin(team);
      const hechos = new Set();
      ms.filter(m => m.date && m.date >= fechas[0] && m.date < ymd(hoy) && !/DESCANSA/i.test(m.rival || "") && !anulP(team, m.date, m.rival || ""))
        .sort((a, b) => (a.date + (a.time || "")) < (b.date + (b.time || "")) ? -1 : 1)
        .forEach(m => {
          const hora = m.time && m.time !== "00:00" ? m.time : "";
          const n = alevin ? 1 : (window.nvaNumPartidoCalendario ? window.nvaNumPartidoCalendario(team, m.date, hora || m.time, m.rival || "") : 1);
          if (window.nvaPartidoRegistrado && window.nvaPartidoRegistrado(team, m.date, n)) return;
          if (alevin && hechos.has(m.date)) { out.find(x => x.date === m.date).rival += " · " + (m.rival || ""); return; }   // un solo registro el día
          hechos.add(m.date);
          out.push({ date: m.date, hora, rival: m.rival || "", n });
        });
    } else {
      const g = gh();
      let hz = {};
      try { if (g && g.user && g.repo) hz = ((await leer(g, "Horarios.json")).data || {}).trainings || {}; } catch (e) {}
      fechas.forEach(f => {
        const dow = (new Date(f + "T12:00:00").getDay() + 6) % 7 + 1;
        const tr = window.nvaEntrenosDelDia ? window.nvaEntrenosDelDia(team, f, hz[team])
          : (hz[team] || []).filter(t => Number(t.day) === dow).sort((a, b) => a.start < b.start ? -1 : 1);
        if (!tr.length || anulE(team, f)) return;
        if (window.nvaEntrenoRegistrado && window.nvaEntrenoRegistrado(team, f)) return;
        out.push({ date: f, hora: tr[0].start || "", rival: "", n: 1 });
      });
    }
    return out.reverse();
  };
  window.nvaFechaLarga = fmt;
})();
