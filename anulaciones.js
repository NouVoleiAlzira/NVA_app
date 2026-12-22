// ===== Anulaciones: entrenamientos y partidos que no se celebraron =====
// «Deselección entrenamientos»: modo del calendario semanal; tocar un
// entrenamiento o la cabecera de un día lo marca como anulado (rayas
// diagonales) y deja de contar en los avisos de registros.
// «Deselección partidos»: ventana para anular partidos sin registro.
// «Deselección equipos»: ventana para marcar equipos que no tienen que
// registrar sus entrenamientos (salen con un icono amarillo y no generan aviso).
// Al pulsar «Deselección entrenamientos» o «Deselección partidos» se pide el
// motivo (MOTIVOS); se guarda con cada anulación y sale en el calendario semanal.
// Se guarda en GitHub (Historial/anulaciones.json) para todos; cada cambio
// sale en el Historial de cambios con la opción de deshacerlo.
(function () {
  "use strict";
  const FILE = "Historial/anulaciones.json";
  const LS = "NVA_ANULACIONES";
  const DIAS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
  const MOTIVOS = [
    { valor: "Alerta meteorológica", texto: "Alerta meteorológica", ico: "🌧️" },
    { valor: "Instalación NO disponible", texto: "Instalación NO disponible", ico: "🚧" },
    { valor: "Festivo", texto: "Festivo", ico: "📅" },
    { valor: "Motivos sanitarios", texto: "Motivos sanitarios", ico: "🩺" },
    { valor: "Otros eventos", texto: "Otros eventos", ico: "🏆" }
  ];
  window.nvaMotivosAnulacion = MOTIVOS;
  const icoMotivo = m => { const x = MOTIVOS.find(o => o.valor === m); return x ? x.ico : ""; };
  window.nvaIcoMotivo = icoMotivo;
  function elegirMotivo(que, actual) {
    return nvaElegir("¿Por qué se " + que + "?", MOTIVOS, { titulo: "🚫 Motivo de la deselección", actual });
  }
  const conMotivo = m => m ? " (" + m + ")" : "";

  function lsGet(k, d) { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function gh() { try { return typeof ghSettings !== "undefined" ? ghSettings : null; } catch (e) { return null; } }
  const esc = escapeHtml, b64dec = b64_to_utf8, b64enc = utf8_to_b64;   // de app.js
  function ymd(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function fmt(f) { const d = new Date(f + "T12:00:00"); return DIAS[(d.getDay() + 6) % 7] + " " + d.getDate() + "/" + (d.getMonth() + 1); }
  function vacio() { return { entrenos: {}, dias: {}, partidos: {}, equipos: {}, cambios: {}, comentarios: {}, comoPartido: {}, deshechos: [], mod: {} }; }
  function norm(d) { d = Object.assign(vacio(), d || {}); ["entrenos", "dias", "partidos", "equipos", "cambios", "comentarios", "comoPartido", "mod"].forEach(k => { if (typeof d[k] !== "object" || !d[k] || Array.isArray(d[k])) d[k] = {}; }); if (!Array.isArray(d.deshechos)) d.deshechos = []; return d; }

  let datos = norm(lsGet(LS, null));
  const pkey = (team, date, rival) => team + "|" + date + "|" + (rival || "");

  window.nvaEntrenoAnulado = (team, date) => !!(datos.entrenos[team + "|" + date] || datos.dias[date]);
  window.nvaDiaAnulado = date => !!datos.dias[date];
  window.nvaPartidoAnulado = (team, date, rival) => !!datos.partidos[pkey(team, date, rival)];
  window.nvaEquipoDeselec = team => !!datos.equipos[team];
  window.nvaAccionDeshecha = id => datos.deshechos.indexOf(id) !== -1;
  // Motivo de un entrenamiento anulado (el suyo o el del día entero); "" si no tiene
  window.nvaMotivoEntreno = (team, date) => {
    const e = datos.entrenos[team + "|" + date], d = datos.dias[date];
    return (e && e.motivo) || (d && d.motivo) || "";
  };
  // Quién y cuándo anuló un entrenamiento (el suyo o el día entero), con su motivo
  window.nvaInfoAnulacion = (team, date) => {
    const e = datos.entrenos[team + "|" + date], d = datos.dias[date], x = e || d;
    return x ? { motivo: x.motivo || "", usuario: x.usuario || "", t: x.t || "", diaEntero: !e } : null;
  };
  // Partidos anulados entre dos fechas (aaaa-mm-dd), con su motivo
  window.nvaPartidosAnulados = (desde, hasta) => Object.keys(datos.partidos).map(k => {
    const [team, date, rival] = k.split("|");
    return { team, date, rival: rival || "", motivo: datos.partidos[k].motivo || "" };
  }).filter(p => p.date >= desde && p.date <= hasta).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

  // ---------- Entrenamientos modificados («Modificar entrenamientos») ----------
  // cambios["equipo|aaaa-mm-dd|idEntreno"] = { fecha, courtId, start, end, t, usuario }:
  // ese entrenamiento de Horarios.json, ese día, pasa a otra pista, hora o día.
  const ckey = (team, date, id) => team + "|" + date + "|" + id;
  window.nvaCambioEntreno = (team, date, id) => datos.cambios[ckey(team, date, id)] || null;
  // Entrenamientos de un equipo en una fecha, con los cambios aplicados.
  // lista = entrenamientos del equipo en Horarios.json ({ id, day, courtId, start, end }).
  // Cada uno: { id, day, courtId, start, end, de } (de = fecha original si se ha cambiado).
  window.nvaEntrenosDelDia = function (team, fecha, lista) {
    const dow = (new Date(fecha + "T12:00:00").getDay() + 6) % 7 + 1;
    const out = [];
    (lista || []).forEach(t => {
      if (Number(t.day) === dow && !datos.cambios[ckey(team, fecha, t.id)]) out.push(conPartido(Object.assign({}, t, { de: "" }), team, fecha));
    });
    Object.keys(datos.cambios).forEach(k => {
      const c = datos.cambios[k];
      if (!c || c.fecha !== fecha) return;
      const p = k.split("|"), id = p.pop(), de = p.pop(), eq = p.join("|");
      if (eq !== team || !(lista || []).some(t => String(t.id) === id)) return;
      out.push(conPartido({ id, day: dow, courtId: c.courtId, start: c.start, end: c.end, de }, team, de));
    });
    return out.sort((a, b) => a.start < b.start ? -1 : a.start > b.start ? 1 : 0);
  };
  // Entrenamientos (y partidos) que se registran como entrenamiento: sin los que son partido
  window.nvaEntrenosARegistrar = (team, fecha, lista) => window.nvaEntrenosDelDia(team, fecha, lista).filter(t => !t.partido);

  // ---------- Entrenamiento que es un partido ----------
  // comoPartido["equipo|aaaa-mm-dd|idEntreno"] = { rival, t, usuario }: ese día, a esa
  // hora, el equipo juega un partido (amistoso, torneo…) y no entrena. No se pide su
  // registro de entrenamiento. La fecha es la original del entreno (como en `cambios`).
  function conPartido(t, team, de) {
    const p = datos.comoPartido[ckey(team, de || t.de, t.id)];
    if (p) { t.partido = true; t.rival = p.rival || ""; }
    return t;
  }
  window.nvaEntrenoEsPartido = (team, date, id) => datos.comoPartido[ckey(team, date, id)] || null;
  // Lo convierte en partido (valor = { rival }) o vuelve a ser entrenamiento (null)
  window.nvaGuardarComoPartido = function (team, date, id, valor, texto) {
    const previo = datos.comoPartido[ckey(team, date, id)];
    aplicar({ tipo: "comoPartido", team, date, id, valor: valor ? { rival: String(valor.rival || "").replace(/\s+/g, " ").trim().slice(0, 60) } : null });
    anotar(texto, { tipo: "comoPartido", team, date, id, valor: previo ? { rival: previo.rival || "" } : null });
  };

  // Guarda (valor) o quita (null) el cambio de un entrenamiento y lo apunta en el Historial
  window.nvaGuardarCambioEntreno = function (team, date, id, valor, texto) {
    const previo = datos.cambios[ckey(team, date, id)] || null;
    const limpio = v => v ? { fecha: v.fecha, courtId: v.courtId, start: v.start, end: v.end } : null;
    aplicar({ tipo: "cambio", team, date, id, valor: limpio(valor) });
    anotar(texto, { tipo: "cambio", team, date, id, valor: limpio(previo) });
  };

  // Varios cambios de golpe (p. ej. todo un campo un día): una sola escritura
  // y una sola línea en el Historial, que los deshace todos juntos.
  // lista = [{ team, date, id, valor }]
  window.nvaGuardarCambiosEntrenos = function (lista, texto) {
    const limpio = v => v ? { fecha: v.fecha, courtId: v.courtId, start: v.start, end: v.end } : null;
    const ops = lista.map(x => ({ tipo: "cambio", team: x.team, date: x.date, id: x.id, valor: limpio(x.valor) }));
    const prev = lista.map(x => ({ tipo: "cambio", team: x.team, date: x.date, id: x.id, valor: limpio(datos.cambios[ckey(x.team, x.date, x.id)]) }));
    aplicar({ tipo: "lote", ops });
    anotar(texto, { tipo: "lote", ops: prev });
  };

  // ---------- Comentarios de un entrenamiento (salen en la página pública) ----------
  // comentarios["equipo|aaaa-mm-dd|idEntreno"] = { texto, t, usuario }; la fecha es la
  // original del entreno (como en `cambios`), así el comentario le sigue si se mueve.
  const MAX_COMENTARIO = 200;
  window.nvaMaxComentario = MAX_COMENTARIO;
  window.nvaComentarioEntreno = (team, date, id) => { const c = datos.comentarios[ckey(team, date, id)]; return (c && c.texto) || ""; };
  // Guarda (texto) o quita ("" / null) el comentario y lo apunta en el Historial
  window.nvaGuardarComentarioEntreno = function (team, date, id, texto, linea) {
    const limpio = v => { v = String(v || "").replace(/\s+/g, " ").trim().slice(0, MAX_COMENTARIO); return v || null; };
    const previo = window.nvaComentarioEntreno(team, date, id) || null;
    aplicar({ tipo: "comentario", team, date, id, valor: limpio(texto) });
    anotar(linea, { tipo: "comentario", team, date, id, valor: previo });
  };

  // Varios entrenos a la vez (todo un campo o un día): mismo comentario para todos, o
  // quitarlos (texto ""). lista = [{ team, date, id }]. Una línea en el Historial.
  window.nvaGuardarComentariosEntrenos = function (lista, texto, linea) {
    const limpio = v => { v = String(v || "").replace(/\s+/g, " ").trim().slice(0, MAX_COMENTARIO); return v || null; };
    const ops = lista.map(x => ({ tipo: "comentario", team: x.team, date: x.date, id: x.id, valor: limpio(texto) }));
    const prev = lista.map(x => ({ tipo: "comentario", team: x.team, date: x.date, id: x.id, valor: window.nvaComentarioEntreno(x.team, x.date, x.id) || null }));
    if (!ops.length) return;
    aplicar({ tipo: "lote", ops });
    anotar(linea, { tipo: "lote", ops: prev });
  };

  function redibujar() {
    try { if (typeof renderWeekCalendar === "function") renderWeekCalendar(); } catch (e) {}
    try { document.dispatchEvent(new Event("nva-anulaciones")); } catch (e) {}
  }

  // ---------- GitHub ----------
  function url(g, archivo) { return `https://api.github.com/repos/${g.user}/${g.repo}/contents/${archivo || FILE}`; }
  async function leer(g, archivo) {
    const r = await fetch(url(g, archivo), { headers: { Authorization: `token ${g.token}` }, cache: "no-store" });
    if (r.status === 404) return { sha: "", data: archivo ? null : vacio() };
    if (!r.ok) throw new Error("GET " + r.status);
    const j = await r.json();
    let data = archivo ? null : vacio();
    try { data = norm(JSON.parse(b64dec(j.content))); } catch (e) {}
    return { sha: j.sha, data };
  }
  // Aplica un cambio sobre la versión más reciente de GitHub (o solo en local si no hay conexión)
  let cola = Promise.resolve();
  function cambiar(fn, mensaje) {
    fn(datos); lsSet(LS, datos); redibujar(); avisarPendientes();
    cola = cola.then(async () => {
      const g = gh();
      if (!navigator.onLine || !g || !g.user || !g.token) return;
      for (let i = 0; i < 3; i++) {
        const { sha, data } = await leer(g);
        fn(data);
        const body = { message: mensaje, content: b64enc(JSON.stringify(data, null, 1)) };
        if (sha) body.sha = sha;
        const r = await fetch(url(g), { method: "PUT", headers: { Authorization: `token ${g.token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
        if (r.ok) { datos = data; lsSet(LS, datos); redibujar(); avisarPendientes(); return; }
        if (r.status !== 409 && r.status !== 422) return;
      }
    }).catch(() => {});
    return cola;
  }
  async function cargar() {
    const g = gh();
    if (!navigator.onLine || !g || !g.user || !g.token) return;
    try { datos = (await leer(g)).data; lsSet(LS, datos); redibujar(); } catch (e) {}
    avisarPendientes();
  }
  window.nvaRecargarAnulaciones = cargar;

  function quien(motivo) {
    const q = { t: new Date().toISOString(), usuario: window.nvaUsuario ? window.nvaUsuario() : "" };
    if (motivo) q.motivo = motivo;
    return q;
  }
  function anotar(texto, deshacer) { if (window.nvaRegistrar) window.nvaRegistrar("anulacion", texto, { deshacer }); }
  function nombreEquipo(k) { return k; }

  // ---------- Entrenamientos (calendario semanal) ----------
  let modo = false, motivoEntrenos = "";
  window.nvaModoAnular = () => modo;
  window.nvaToggleEntreno = function (team, date) {
    const k = team + "|" + date;
    if (datos.dias[date] && !datos.entrenos[k]) { alert("Todo el " + fmt(date) + " está anulado. Toca la cabecera del día para reactivarlo."); return; }
    const anular = !datos.entrenos[k];
    const motivo = anular ? motivoEntrenos : (datos.entrenos[k].motivo || "");
    aplicar({ tipo: "entreno", team, date, anular, motivo });
    anotar((anular ? "🚫 Entrenamiento anulado" + conMotivo(motivo) + ": " : "↩ Entrenamiento reactivado: ") + nombreEquipo(team) + " · " + fmt(date), { tipo: "entreno", team, date, anular: !anular, motivo });
  };
  window.nvaToggleDia = function (date) {
    const anular = !datos.dias[date];
    const motivo = anular ? motivoEntrenos : (datos.dias[date].motivo || "");
    aplicar({ tipo: "dia", date, anular, motivo });
    anotar((anular ? "🚫 Día anulado (todos los entrenamientos)" + conMotivo(motivo) + ": " : "↩ Día reactivado: ") + fmt(date), { tipo: "dia", date, anular: !anular, motivo });
  };
  function aplicar(op) {
    const fn = d => (op.tipo === "lote" ? op.ops : [op]).forEach(op => {
      const q = quien(op.anular ? op.motivo : "");
      marcarAutor(d, op, q);
      if (op.tipo === "entreno") { const k = op.team + "|" + op.date; if (op.anular) d.entrenos[k] = q; else delete d.entrenos[k]; }
      else if (op.tipo === "dia") { if (op.anular) d.dias[op.date] = q; else delete d.dias[op.date]; }
      else if (op.tipo === "equipo") { if (op.anular) d.equipos[op.team] = q; else delete d.equipos[op.team]; }
      else if (op.tipo === "cambio") { const k = ckey(op.team, op.date, op.id); if (op.valor) d.cambios[k] = Object.assign({}, op.valor, { t: q.t, usuario: q.usuario }); else delete d.cambios[k]; }
      else if (op.tipo === "comoPartido") { const k = ckey(op.team, op.date, op.id); if (op.valor) d.comoPartido[k] = { rival: op.valor.rival || "", t: q.t, usuario: q.usuario }; else delete d.comoPartido[k]; }
      else if (op.tipo === "comentario") { const k = ckey(op.team, op.date, op.id); if (op.valor) d.comentarios[k] = { texto: op.valor, t: q.t, usuario: q.usuario }; else delete d.comentarios[k]; }
      else if (op.tipo === "partido") { const k = pkey(op.team, op.date, op.rival); if (op.anular) d.partidos[k] = Object.assign({ equipo: op.equipo || op.team }, q); else delete d.partidos[k]; }
    });
    return cambiar(fn, "Anulaciones de registros");
  }

  // Anular (o reactivar) varios entrenamientos de golpe con un motivo:
  // lista = [{ team, date }]. Una sola escritura y una línea en el Historial.
  window.nvaAnularEntrenos = function (lista, motivo, anular, texto) {
    const ops = lista.map(x => ({ tipo: "entreno", team: x.team, date: x.date, anular, motivo: anular ? motivo : "" }));
    const prev = lista.map(x => { const p = datos.entrenos[x.team + "|" + x.date]; return { tipo: "entreno", team: x.team, date: x.date, anular: !!p, motivo: (p && p.motivo) || "" }; });
    if (ops.length === 1) aplicar(ops[0]); else aplicar({ tipo: "lote", ops });
    anotar(texto, ops.length === 1 ? prev[0] : { tipo: "lote", ops: prev });
  };
  // Anular (o reactivar) un día entero con un motivo
  window.nvaAnularDia = function (date, motivo, anular) {
    const p = datos.dias[date];
    if (!!p === anular) return;
    const m = anular ? motivo : ((p && p.motivo) || "");
    aplicar({ tipo: "dia", date, anular, motivo: m });
    anotar((anular ? "🚫 Día anulado (todos los entrenamientos)" + conMotivo(m) + ": " : "↩ Día reactivado: ") + fmt(date), { tipo: "dia", date, anular: !anular, motivo: m });
  };
  window.nvaElegirMotivo = elegirMotivo;

  // ---------- Cambios pendientes de publicar en la página pública ----------
  // La página pública (también la tarea automática de las 08:15, 14:15 y 21:15,
  // que sigue poniendo partidos y resultados) solo enseña las anulaciones,
  // cambios y comentarios de entrenos que se han publicado a mano con
  // «Publicar»: esa copia es Historial/anulaciones_publicadas.json.
  // Pendientes = diferencias entre lo guardado (de cualquier usuario) y esa copia.
  // Quién hizo cada cambio: mod["sección#clave"] = { t, usuario } (también al quitar).
  const FILE_PUB = "Historial/anulaciones_publicadas.json";
  const LS_PUBLICADAS = "NVA_ANULACIONES_PUBLICADAS";
  const SECCIONES = ["entrenos", "dias", "partidos", "cambios", "comentarios", "comoPartido"];   // «equipos» no sale en la página pública
  try { localStorage.removeItem("NVA_PUBLICAR"); } catch (e) {}   // contador anterior (por dispositivo)
  let publicadas = lsGet(LS_PUBLICADAS, null);
  function claveOp(op) {
    if (op.tipo === "entreno") return ["entrenos", op.team + "|" + op.date];
    if (op.tipo === "dia") return ["dias", op.date];
    if (op.tipo === "equipo") return ["equipos", op.team];
    if (op.tipo === "partido") return ["partidos", pkey(op.team, op.date, op.rival)];
    if (op.tipo === "cambio") return ["cambios", ckey(op.team, op.date, op.id)];
    if (op.tipo === "comentario") return ["comentarios", ckey(op.team, op.date, op.id)];
    if (op.tipo === "comoPartido") return ["comoPartido", ckey(op.team, op.date, op.id)];
    return null;
  }
  function marcarAutor(d, op, q) {
    const c = claveOp(op);
    if (!c) return;
    d.mod = d.mod || {};
    d.mod[c[0] + "#" + c[1]] = { t: q.t, usuario: q.usuario };
    // Solo lo de los últimos 120 días (para que el archivo no crezca sin fin)
    const lim = new Date(Date.now() - 120 * 864e5).toISOString();
    Object.keys(d.mod).forEach(k => { if (!d.mod[k] || (d.mod[k].t || "") < lim) delete d.mod[k]; });
  }
  const sinAutor = v => { if (!v || typeof v !== "object") return v; const o = Object.assign({}, v); delete o.t; delete o.usuario; return JSON.stringify(o); };
  // Diferencias entre lo guardado y lo publicado: [{ sec, k, valor (null = quitado), usuario, t }]
  function diferencias(vivo, pub) {
    if (!pub) return [];
    const out = [];
    SECCIONES.forEach(sec => {
      const a = vivo[sec] || {}, b = pub[sec] || {};
      new Set(Object.keys(a).concat(Object.keys(b))).forEach(k => {
        if (sinAutor(a[k]) === sinAutor(b[k])) return;
        const m = (vivo.mod || {})[sec + "#" + k] || a[k] || {};
        out.push({ sec, k, valor: a[k] || null, usuario: m.usuario || "", t: m.t || "" });
      });
    });
    return out.sort((x, y) => (x.t || "") < (y.t || "") ? -1 : 1);
  }
  function describir(x) {
    const p = x.k.split("|"), q = x.valor;
    if (x.sec === "dias") return (q ? "🚫 Día anulado: " : "↩ Día reactivado: ") + fmt(x.k);
    if (x.sec === "entrenos") return (q ? "🚫 Entreno anulado: " : "↩ Entreno reactivado: ") + p[0] + " · " + fmt(p[1]);
    if (x.sec === "partidos") return (q ? "🚫 Partido anulado: " : "↩ Partido reactivado: ") + p[0] + " · " + fmt(p[1]) + (p[2] ? " · " + p[2] : "");
    const eq = p.slice(0, -2).join("|"), f = p[p.length - 2];
    if (x.sec === "cambios") return (q ? "✏️ Entreno cambiado: " : "↩ Entreno a su horario: ") + eq + " · " + fmt(f) + (q ? " → " + fmt(q.fecha) + " " + q.start : "");
    if (x.sec === "comentarios") return (q ? "💬 Comentario: " : "💬 Comentario quitado: ") + eq + " · " + fmt(f);
    if (x.sec === "comoPartido") return (q ? "🏐 Entreno que es partido: " : "↩ Vuelve a ser entreno: ") + eq + " · " + fmt(f);
    return x.k;
  }
  function avisarPendientes() { try { document.dispatchEvent(new Event("nva-publicar")); } catch (e) {} }
  window.nvaPendientesPublicar = () => diferencias(datos, publicadas).length;
  async function cargarPublicadas() {
    const g = gh();
    if (!navigator.onLine || !g || !g.user || !g.token) return;
    try { const r = await leer(g, FILE_PUB); publicadas = r.data; lsSet(LS_PUBLICADAS, publicadas); } catch (e) {}
    avisarPendientes();
  }
  // Al volver a la app: lo que hayan guardado o publicado otros usuarios
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { cargar(); cargarPublicadas(); } });
  setInterval(() => { if (document.visibilityState === "visible") { cargar(); cargarPublicadas(); } }, 5 * 60 * 1000);
  window.nvaRecargarPublicadas = () => { cargar(); return cargarPublicadas(); };

  // Antes de publicar: guarda la copia publicada. Si hay cambios de otros
  // usuarios sin publicar, se pregunta si van también o solo los propios.
  // Devuelve false si se cancela o no se ha podido guardar.
  async function guardarPublicadas() {
    const g = gh();
    if (!g || !g.user || !g.token) return false;
    await cola;   // que se terminen de subir los cambios de este dispositivo
    const yo = window.nvaUsuario ? window.nvaUsuario() : "";
    for (let i = 0; i < 3; i++) {
      const vivo = (await leer(g)).data;
      const { sha, data: pub0 } = await leer(g, FILE_PUB);
      datos = vivo; lsSet(LS, datos);
      const difs = diferencias(vivo, pub0 || vacio());
      const otros = difs.filter(x => x.usuario !== yo);
      let lista = difs;
      if (i === 0 && otros.length && pub0) {   // la primera vez (sin copia) se publica todo sin preguntar
        const txt = otros.slice(0, 12).map(x => "• " + describir(x) + (x.usuario ? " (" + x.usuario + ")" : "")).join("\n") + (otros.length > 12 ? "\n… y " + (otros.length - 12) + " más" : "");
        const mios = difs.length - otros.length;
        const r = await nvaElegir("Hay " + otros.length + (otros.length === 1 ? " cambio de otro usuario" : " cambios de otros usuarios") + " sin publicar:\n\n" + txt + "\n\n¿Qué quieres publicar?", [
          { valor: "todo", texto: "Publicar todo (" + difs.length + ")", ico: "🔄" },
          ...(mios ? [{ valor: "mios", texto: "Solo los míos (" + mios + ")", ico: "👤" }] : [])
        ], { titulo: "Cambios de otros usuarios" });
        if (r !== "todo" && r !== "mios") return false;
        if (r === "mios") lista = difs.filter(x => x.usuario === yo);
        guardarPublicadas.eleccion = r;
      } else if (i > 0 && guardarPublicadas.eleccion === "mios") lista = difs.filter(x => x.usuario === yo);
      // Copia nueva: la publicada + los cambios elegidos (si no había copia, todo lo de ahora)
      let nueva;
      if (!pub0 || lista === difs) { nueva = JSON.parse(JSON.stringify(vivo)); }
      else {
        nueva = JSON.parse(JSON.stringify(pub0));
        lista.forEach(x => { nueva[x.sec] = nueva[x.sec] || {}; if (x.valor) nueva[x.sec][x.k] = x.valor; else delete nueva[x.sec][x.k]; });
      }
      nueva.equipos = vivo.equipos; nueva.deshechos = []; delete nueva.mod;
      nueva.publicado = { t: new Date().toISOString(), usuario: yo };
      const body = { message: "Anulaciones publicadas", content: b64enc(JSON.stringify(nueva, null, 1)) };
      if (sha) body.sha = sha;
      const r = await fetch(url(g, FILE_PUB), { method: "PUT", headers: { Authorization: `token ${g.token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (r.ok) { publicadas = norm(nueva); lsSet(LS_PUBLICADAS, publicadas); delete guardarPublicadas.eleccion; avisarPendientes(); return true; }
      if (r.status !== 409 && r.status !== 422) break;
    }
    delete guardarPublicadas.eleccion;
    nvaAviso("No se han podido guardar los cambios a publicar. Inténtalo otra vez en unos segundos.");
    return false;
  }

  function pintarMotivoEntrenos() {
    const el = document.getElementById("anulMotivo");
    if (el) el.textContent = icoMotivo(motivoEntrenos) + " " + motivoEntrenos;
  }
  window.nvaCambiarMotivoEntrenos = async function () {
    const m = await elegirMotivo("deseleccionan estos entrenamientos", motivoEntrenos);
    if (m) { motivoEntrenos = m; pintarMotivoEntrenos(); }
  };
  window.nvaDeselEntrenos = async function () {
    if (!modo) {
      const m = await elegirMotivo("deseleccionan estos entrenamientos");
      if (!m) return;
      motivoEntrenos = m; pintarMotivoEntrenos();
    }
    modo = !modo;
    document.getElementById("anulBarra").hidden = !modo;
    const btn = document.getElementById("btnDeselEntrenos");
    if (btn) btn.classList.toggle("anul-on", modo);
    if (modo) {
      try { if (typeof applySectionState === "function") applySectionState("wk", true); } catch (e) {}
      const c = document.getElementById("secHead_wk") || document.getElementById("wkCanvas");
      if (c) c.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  // ---------- Deshacer desde el Historial ----------
  window.nvaDeshacer = async function (e) {
    const op = e && e.extra && e.extra.deshacer;
    if (!op || window.nvaAccionDeshecha(e.id)) return;
    if (!await nvaConfirmar("¿Deshacer este cambio?\n\n" + e.texto)) return;
    cambiar(d => { if (d.deshechos.indexOf(e.id) === -1) d.deshechos.push(e.id); }, "Deshacer anulación");
    aplicar(op);
    anotar("↩ Deshecho: " + e.texto, null);
  };

  // ---------- Partidos ----------
  let semana = 0, motivoPartidos = "";
  function lunes(off) { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + 7 * off); return d; }
  function partidosSemana() {
    const l = lunes(semana), dom = new Date(l); dom.setDate(l.getDate() + 6);
    const a = ymd(l), b = ymd(dom);
    const cp = window.cpGetData ? window.cpGetData() : null;
    const out = [];
    Object.keys((cp && cp.teams) || {}).forEach(team => ((cp.teams[team] || {}).matches || []).forEach(m => {
      if (m.date >= a && m.date <= b && !/DESCANSA/i.test(m.rival || "")) out.push({ team, date: m.date, hora: m.time && m.time !== "00:00" ? m.time : "", rival: m.rival || "" });
    }));
    return out.sort((x, y) => (x.date + x.hora) < (y.date + y.hora) ? -1 : 1);
  }
  function registrado(p) {
    try { return window.nvaPartidoRegistrado(p.team, p.date, window.nvaNumPartidoCalendario(p.team, p.date, p.hora, p.rival)); } catch (e) { return false; }
  }
  function pintarPartidos() {
    document.querySelectorAll(".anul-sem").forEach(b => b.classList.toggle("on", Number(b.dataset.s) === semana));
    const l = lunes(semana), dom = new Date(l); dom.setDate(l.getDate() + 6);
    document.getElementById("anulSemTxt").textContent = "Del " + l.getDate() + "/" + (l.getMonth() + 1) + " al " + dom.getDate() + "/" + (dom.getMonth() + 1);
    const mp = document.getElementById("anulMotivoPartidos");
    if (mp) mp.textContent = icoMotivo(motivoPartidos) + " " + motivoPartidos;
    const lista = partidosSemana();
    const box = document.getElementById("anulPartidos");
    if (!lista.length) { box.innerHTML = '<p class="hist-vacio">No hay partidos en el calendario esta semana.</p>'; return; }
    box.innerHTML = lista.map((p, i) => {
      const reg = registrado(p), an = window.nvaPartidoAnulado(p.team, p.date, p.rival);
      const mot = an ? (datos.partidos[pkey(p.team, p.date, p.rival)].motivo || "") : "";
      return `<label class="anul-part${an ? " anul-si" : ""}${reg ? " anul-reg" : ""}"><input type="checkbox" data-i="${i}"${an ? " checked" : ""}${reg && !an ? " disabled" : ""}>
        <span><b>${esc(p.team)}</b><br>${esc(fmt(p.date))}${p.hora ? " " + esc(p.hora) : ""} · vs ${esc(p.rival)}${reg ? ' <em>✓ registrado</em>' : ""}${an ? ' <em class="anul-tag">ANULADO</em>' : ""}${mot ? ' <span class="anul-motivo">' + esc(icoMotivo(mot) + " " + mot) + "</span>" : ""}</span></label>`;
    }).join("");
    box.querySelectorAll("input").forEach(inp => inp.addEventListener("change", () => {
      const p = lista[Number(inp.dataset.i)], anular = inp.checked;
      const previo = datos.partidos[pkey(p.team, p.date, p.rival)];
      const motivo = anular ? motivoPartidos : ((previo && previo.motivo) || "");
      aplicar({ tipo: "partido", team: p.team, date: p.date, rival: p.rival, anular, motivo });
      anotar((anular ? "🚫 Partido anulado" + conMotivo(motivo) + ": " : "↩ Partido reactivado: ") + p.team + " · " + fmt(p.date) + " vs " + p.rival, { tipo: "partido", team: p.team, date: p.date, rival: p.rival, anular: !anular, motivo });
      pintarPartidos();
    }));
  }
  window.openDeselPartidos = async function () {
    const m = await elegirMotivo("deseleccionan estos partidos");
    if (!m) return;
    motivoPartidos = m; semana = 0;
    document.getElementById("modalDeselPartidos").classList.add("active"); pintarPartidos();
  };
  window.anulCambiarMotivoPartidos = async function () {
    const m = await elegirMotivo("deseleccionan estos partidos", motivoPartidos);
    if (m) { motivoPartidos = m; pintarPartidos(); }
  };
  window.closeDeselPartidos = function () { document.getElementById("modalDeselPartidos").classList.remove("active"); };
  window.anulSemana = function (s) { semana = s; pintarPartidos(); };

  // ---------- Equipos ----------
  function equipos() {
    try { return (appData.teams || []).map(t => getTeamKey(t)).filter(Boolean).sort((a, b) => a.localeCompare(b, "es")); } catch (e) { return []; }
  }
  function pintarEquipos() {
    const lista = equipos();
    const box = document.getElementById("deselEquipos");
    if (!lista.length) { box.innerHTML = '<p class="hist-vacio">No hay equipos.</p>'; return; }
    box.innerHTML = lista.map((t, i) => {
      const des = window.nvaEquipoDeselec(t);
      return `<label class="anul-part${des ? " anul-si" : ""}"><input type="checkbox" data-i="${i}"${des ? " checked" : ""}>
        <span><b>${esc(t)}</b>${des ? ' <em class="anul-tag">DESELECCIONADO</em>' : ""}</span></label>`;
    }).join("");
    box.querySelectorAll("input").forEach(inp => inp.addEventListener("change", () => {
      const team = lista[Number(inp.dataset.i)], anular = inp.checked;
      aplicar({ tipo: "equipo", team, anular });
      anotar((anular ? "🚫 Equipo deseleccionado: " : "↩ Equipo seleccionado de nuevo: ") + team, { tipo: "equipo", team, anular: !anular });
      pintarEquipos();
    }));
  }
  window.openDeselEquipos = function () { document.getElementById("modalDeselEquipos").classList.add("active"); pintarEquipos(); };
  window.closeDeselEquipos = function () { document.getElementById("modalDeselEquipos").classList.remove("active"); };

  // «Actualizar página pública»: relanza ya la tarea que genera
  // https://nouvoleialzira.github.io/NVA_app/partidos/ (horarios de entrenamiento,
  // partidos, anulaciones…) en vez de esperar a las 08:15, 14:15 o 21:15.
  // El token de GitHub está en el servidor (función lanzar-tarea), nunca aquí.
  let lanzandoPublica = false;
  // conEntrenos: botón «Publicar» de Modificar entrenamientos; publica también las
  // anulaciones, cambios y comentarios de entrenos (los avisos y la info, no).
  window.nvaActualizarPaginaPublica = async function (boton, conEntrenos) {
    if (lanzandoPublica) return;
    const sb = window.nva && window.nva.cliente;
    if (!sb || !navigator.onLine) { nvaAviso("Sin conexión: no se puede actualizar la página pública ahora."); return; }
    if (typeof offlineQueue !== "undefined" && offlineQueue.length) {
      nvaAviso("Hay cambios guardándose todavía. Espera unos segundos a que se suban y vuelve a pulsar.");
      return;
    }
    const btn = boton || document.getElementById("btnPaginaPublicaAct");
    lanzandoPublica = true;
    if (btn) { btn.disabled = true; btn.dataset.txt = btn.innerHTML; btn.innerHTML = "⏳ Actualizando..."; }
    let msg;
    try {
      if (conEntrenos && !await guardarPublicadas()) return;
      const { error } = await sb.functions.invoke("lanzar-tarea", { body: { ruta: "PaginaPublica" } });
      if (error) {
        let motivo = error.message || String(error);
        try { motivo = (await error.context.json()).error || motivo; } catch (e) { /* sin detalle */ }
        msg = "No se ha podido actualizar la página pública: " + motivo + ".";
      } else {
        msg = "✅ Actualizando la página pública.\n\nEn 2 o 3 minutos tendrá los horarios de entrenamiento, partidos y anulaciones de ahora. Si la tienes abierta, recárgala.";
      }
    } catch (e) {
      console.error(e);
      msg = "No se ha podido actualizar la página pública: error de conexión.";
    } finally {
      lanzandoPublica = false;
      if (btn) { btn.disabled = false; btn.innerHTML = btn.dataset.txt || btn.innerHTML; }
      // El texto guardado del botón aún llevaba el número de antes: se vuelve a pintar el contador
      avisarPendientes();
    }
    if (msg) nvaAviso(msg);
  };

  window.addEventListener("load", () => setTimeout(() => { cargar(); cargarPublicadas(); }, 800));
})();
