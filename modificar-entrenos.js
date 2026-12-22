// ===== «Modificar entrenamientos» (Dirección NVA › Control de registros) =====
// Un solo botón para todo lo que se cambia de una semana concreta. Abre el
// calendario semanal a pantalla completa (en el móvil se pide girar a
// horizontal), con zoom (− / +, pellizco con dos dedos o Ctrl + rueda).
// Se toca en el calendario:
//   · un entrenamiento → cambiar pista, hora o día (también arrastrándolo),
//     volver a su horario habitual, anularlo o reactivarlo;
//   · la cabecera de un pabellón o pista → mover todos sus entrenamientos de
//     ese día a otro sitio, o anularlos;
//   · la cabecera de un día → anular o reactivar el día entero.
// Arriba: semana, filtro de equipo, zoom, 🏐 Partidos (anular partidos),
// 👥 Equipos (equipos que no registran) y 🔄 Publicar (página pública, con
// los cambios aún sin publicar).
// Solo cambia esa fecha: el horario habitual (Horarios.json) no se toca. Todo
// se guarda en Historial/anulaciones.json (ver anulaciones.js) y sale en el
// Historial de cambios con «Deshacer».
(function () {
  "use strict";
  const DIAS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes"];
  const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  const MIN_SEM = -1, MAX_SEM = 8, ZMIN = 1, ZMAX = 4;
  const ALTO = 1500;     // alto lógico del dibujo (sin título, para que se vea más grande)
  let semana = 0, filtro = "", zoom = 1;
  let sel = null;        // { tipo: "entreno", e } | { tipo: "campo", day, fecha, courts, nombre } | { tipo: "dia", day, fecha }
  let vista = "";        // "" (acciones) | "cambiar" | "mover"
  let fantasma = null;   // { day, courtId, s, e, texto } sitio nuevo mientras se cambia
  let form = null;       // valores del formulario de cambio { fecha, courtId, start, end }
  let dib = null;        // geometría del último dibujo
  let abierto = false, pantalla = false, sinGiro = false, arrastrando = null, sinClick = false;

  const $ = id => document.getElementById(id);
  const esc = s => escapeHtml(String(s == null ? "" : s));   // de app.js
  const ymd = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  function lunes(off) { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + 7 * off); return d; }
  const fechaDia = day => { const d = lunes(semana); d.setDate(d.getDate() + day - 1); return ymd(d); };
  const dayDe = f => (new Date(f + "T12:00:00").getDay() + 6) % 7 + 1;
  function fmt(f) { const d = new Date(f + "T12:00:00"); return ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"][d.getDay()] + " " + d.getDate() + "/" + (d.getMonth() + 1); }
  function lugar(courtId) {
    const ci = hzCourtInfo(courtId);
    if (!ci) return "Pista que ya no existe";
    return ci.venue.courts.length > 1 ? ci.venue.name + " · " + ci.court.name : ci.venue.name;
  }
  const equipos = () => Object.keys(hz.trainings || {}).filter(k => hzTeamsMap()[k] && (hz.trainings[k] || []).length).sort((a, b) => a.localeCompare(b, "es"));
  const original = (team, id) => (hz.trainings[team] || []).find(t => String(t.id) === String(id));
  const anulado = (team, f) => !!(window.nvaEntrenoAnulado && window.nvaEntrenoAnulado(team, f));
  const sinConexion = () => { if (!navigator.onLine) nvaAviso("Sin conexión: el cambio se ve en este dispositivo, pero no se guardará para los demás hasta que vuelvas a guardarlo con conexión."); };

  // Entrenamientos de un día (con los cambios aplicados), de todos los equipos
  function delDia(f) {
    const out = [];
    equipos().forEach(team => window.nvaEntrenosDelDia(team, f, hz.trainings[team]).forEach(t => {
      const o = original(team, t.id);
      if (!o) return;
      const de = t.de || f;
      out.push({ team, id: String(t.id), fecha: f, de, courtId: t.courtId, start: t.start, end: t.end, cambiado: !!t.de, partido: !!t.partido, rival: t.rival || "", o, clave: team + "|" + de + "|" + t.id });
    }));
    return out.sort((a, b) => (a.start + a.team) < (b.start + b.team) ? -1 : 1);
  }
  const mismoEntreno = (a, b) => a && b && a.team === b.team && a.id === b.id && a.de === b.de;

  // ---------- Ventana ----------
  function crear() {
    const ov = document.createElement("div");
    ov.id = "edFull"; ov.className = "ed-full";
    ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true"); ov.setAttribute("aria-label", "Modificar entrenamientos");
    ov.innerHTML = `
      <div class="ed-barra">
        <button type="button" class="ed-red" data-a="semAnt" aria-label="Semana anterior">‹</button>
        <div class="ed-sem" id="edSem" aria-live="polite"></div>
        <button type="button" class="ed-red" data-a="semSig" aria-label="Semana siguiente">›</button>
        <select class="app-select ed-equipo" id="edEquipo" aria-label="Equipo"></select>
        <button type="button" class="ed-red" data-a="zMenos" aria-label="Alejar">−</button>
        <button type="button" class="ed-red" data-a="zMas" aria-label="Acercar">+</button>
        <button type="button" class="ed-pil" data-a="partidos">🏐 Partidos</button>
        <button type="button" class="ed-pil" data-a="equipos">👥 Equipos</button>
        <span class="ed-hueco"></span>
        <button type="button" class="ed-pil ed-publicar" id="edPublicar" data-a="publicar">🔄 Publicar</button>
        <button type="button" class="ed-red ed-x" data-a="cerrar" aria-label="Cerrar">✕</button>
      </div>
      <div class="ed-cuerpo">
        <div class="ed-area" id="edArea"><canvas id="edCanvas" class="ed-canvas"></canvas></div>
        <div class="ed-panel" id="edPanel"></div>
      </div>`;
    document.body.appendChild(ov);
    ov.querySelector(".ed-barra").addEventListener("click", ev => {
      const b = ev.target.closest("[data-a]");
      if (!b) return;
      const a = b.dataset.a;
      if (a === "semAnt" || a === "semSig") { semana = Math.max(MIN_SEM, Math.min(MAX_SEM, semana + (a === "semAnt" ? -1 : 1))); limpiar(); pintar(); }
      else if (a === "zMenos" || a === "zMas") { const r = $("edArea").getBoundingClientRect(); ponerZoom(zoom * (a === "zMas" ? 1.4 : 1 / 1.4), r.left + r.width / 2, r.top + r.height / 2); }
      else if (a === "partidos") window.openDeselPartidos();
      else if (a === "equipos") window.openDeselEquipos();
      else if (a === "publicar") window.nvaActualizarPaginaPublica(b, true);
      else if (a === "cerrar") window.closeModEntrenos();
    });
    $("edEquipo").addEventListener("change", e => { filtro = e.target.value; pintar(); });
    const cv = $("edCanvas"), area = $("edArea");
    cv.addEventListener("click", tocar);
    cv.addEventListener("pointerdown", arrastreInicio);
    cv.addEventListener("pointermove", arrastreMover);
    cv.addEventListener("pointerup", arrastreFin);
    cv.addEventListener("pointercancel", () => { if (arrastrando) { arrastrando = null; fantasma = null; dibujar(); } });
    // El dedo sobre el entreno elegido lo arrastra (no desplaza la vista)
    cv.addEventListener("touchstart", ev => { if (ev.touches.length === 1 && sobreElegido(ev.touches[0].clientX, ev.touches[0].clientY)) ev.preventDefault(); }, { passive: false });
    // Pellizco con dos dedos = zoom; Ctrl + rueda en el ordenador
    let pinza = null;
    const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    area.addEventListener("touchstart", ev => { if (ev.touches.length === 2) { pinza = { d: dist(ev.touches), z: zoom }; ev.preventDefault(); } }, { passive: false });
    area.addEventListener("touchmove", ev => {
      if (!pinza || ev.touches.length !== 2) return;
      ev.preventDefault();
      ponerZoom(pinza.z * dist(ev.touches) / pinza.d, (ev.touches[0].clientX + ev.touches[1].clientX) / 2, (ev.touches[0].clientY + ev.touches[1].clientY) / 2);
    }, { passive: false });
    area.addEventListener("touchend", ev => { if (ev.touches.length < 2) pinza = null; });
    area.addEventListener("wheel", ev => { if (!ev.ctrlKey) return; ev.preventDefault(); ponerZoom(zoom * (ev.deltaY < 0 ? 1.15 : 1 / 1.15), ev.clientX, ev.clientY); }, { passive: false });
    return ov;
  }

  // ---------- Dibujo ----------
  function opciones() {
    const mon = lunes(semana), fri = new Date(mon); fri.setDate(mon.getDate() + 4);
    const area = $("edArea");
    const W = area.clientHeight > 0 ? ALTO * area.clientWidth / area.clientHeight : 0;
    const fx = x => fechaDia(x.day);
    return {
      subtitle: `Semana del ${mon.getDate()} ${MESES[mon.getMonth()]} al ${fri.getDate()} ${MESES[fri.getMonth()]} ${fri.getFullYear()}`,
      dayLabels: [0, 1, 2, 3, 4].map(i => { const d = new Date(mon); d.setDate(mon.getDate() + i); return String(d.getDate()); }),
      _mon: mon, W: Math.min(W, 2970 * 2.2), H: ALTO, sinTitulo: true,
      anulado: x => anulado(x.key, fx(x)),
      motivo: x => window.nvaMotivoEntreno ? window.nvaMotivoEntreno(x.key, fx(x)) : "",
      diaAnulado: day => !!(window.nvaDiaAnulado && window.nvaDiaAnulado(fechaDia(day))),
      atenuar: x => !!filtro && x.key !== filtro,
      resaltar: x => sel && sel.tipo === "entreno" && x.key === sel.e.team && String(x.id) === sel.e.id && (x.de || fx(x)) === sel.e.de,
      colResaltada: sel && sel.tipo === "campo" ? { day: sel.day, courts: sel.courts } : null,
      diaResaltado: sel && sel.tipo === "dia" ? sel.day : 0,
      fantasma,
      hits: [], dayHits: [], courtHits: [], colGeo: [], geo: {}
    };
  }
  function dibujar() {
    const cv = $("edCanvas");
    if (!cv) return;
    const o = opciones();
    hzDrawSchedule(cv, o);
    dib = o;
    tamano();
  }
  // Tamaño en pantalla: a zoom 1 cabe entero; con zoom se desplaza con el dedo
  function tamano() {
    const cv = $("edCanvas"), area = $("edArea");
    if (!cv.width) return;
    const base = Math.min(area.clientWidth, area.clientHeight * cv.width / cv.height);
    cv.style.width = Math.round(base * zoom) + "px";
    cv.style.height = Math.round(base * zoom * cv.height / cv.width) + "px";
  }
  function ponerZoom(z, cx, cy) {
    const cv = $("edCanvas"), area = $("edArea");
    const r = caja(cv), q = loc(cx, cy);
    const fx = (q.x - r.left) / r.width, fy = (q.y - r.top) / r.height;
    zoom = Math.max(ZMIN, Math.min(ZMAX, z));
    tamano();
    const r2 = caja(cv);
    area.scrollLeft += r2.left + fx * r2.width - q.x;
    area.scrollTop += r2.top + fy * r2.height - q.y;
  }
  // ---------- Ventana girada 90° con CSS ----------
  // Si el móvil no deja bloquear el giro en horizontal (no se pide pantalla
  // completa para que Chrome no saque su aviso), en vertical la ventana se
  // gira 90° con CSS. Los toques se pasan a las coordenadas de la ventana.
  const VERTICAL = "(orientation: portrait) and (max-width: 900px)";
  const girada = () => abierto && sinGiro && window.matchMedia && matchMedia(VERTICAL).matches;
  function ponerGiro() {
    const g = girada();
    document.body.classList.toggle("ed-girada", g);
    document.body.classList.toggle("nva-girada", g);
  }
  // Punto de la pantalla -> coordenadas dentro de la ventana (sin girar)
  function loc(cx, cy) {
    if (!girada()) return { x: cx, y: cy };
    const o = $("edFull").getBoundingClientRect();
    return { x: cy - o.top, y: o.right - cx };
  }
  // Rectángulo de un elemento en esas mismas coordenadas
  function caja(el) {
    const r = el.getBoundingClientRect();
    if (!girada()) return r;
    const o = $("edFull").getBoundingClientRect();
    return { left: r.top - o.top, top: o.right - r.right, width: r.height, height: r.width };
  }
  // Al abrir se ve el calendario entero (zoom 1), también si el móvil aún estaba en vertical al calcularlo
  function zoomInicial() {
    const area = $("edArea");
    zoom = 1;
    tamano();
    area.scrollLeft = 0; area.scrollTop = 0;
  }
  function pintar() {
    if (!abierto) return;
    $("edSem").innerHTML = (() => {
      const cual = semana === 0 ? "Esta semana" : semana === 1 ? "Próxima semana" : semana === -1 ? "Semana anterior" : "Dentro de " + semana + " semanas";
      const l = lunes(semana), v = new Date(l); v.setDate(l.getDate() + 4);
      return `<small>${cual}</small>${l.getDate()}/${l.getMonth() + 1} – ${v.getDate()}/${v.getMonth() + 1}`;
    })();
    document.querySelector('#edFull [data-a="semAnt"]').disabled = semana <= MIN_SEM;
    document.querySelector('#edFull [data-a="semSig"]').disabled = semana >= MAX_SEM;
    const eqs = equipos();
    if (filtro && eqs.indexOf(filtro) < 0) filtro = "";
    $("edEquipo").innerHTML = `<option value="">Todos los equipos</option>` + eqs.map(k => `<option value="${esc(k)}"${k === filtro ? " selected" : ""}>${esc(k)}</option>`).join("");
    refrescarSel();
    dibujar();
    panel();
    pintarPublicar();
  }
  // Tras un cambio, lo elegido se vuelve a buscar (puede haberse movido)
  function refrescarSel() {
    if (!sel || sel.tipo !== "entreno") return;
    const e = sel.e;
    let nuevo = null;
    for (let d = 1; d <= 5 && !nuevo; d++) nuevo = delDia(fechaDia(d)).find(x => x.team === e.team && x.id === e.id && x.de === e.de) || null;
    if (!nuevo) {   // ha vuelto a su horario habitual (de = fecha original)
      for (let d = 1; d <= 5 && !nuevo; d++) nuevo = delDia(fechaDia(d)).find(x => x.team === e.team && x.id === e.id && x.fecha === e.de && !x.cambiado) || null;
    }
    if (nuevo) sel.e = nuevo; else limpiar();
  }
  function limpiar() { sel = null; vista = ""; fantasma = null; form = null; }

  // ---------- Toques ----------
  function punto(clientX, clientY) {
    const cv = $("edCanvas"), r = caja(cv), q = loc(clientX, clientY);
    return { x: (q.x - r.left) * cv.width / r.width, y: (q.y - r.top) * cv.height / r.height };
  }
  function dentro(px, py, pts) {
    let ins = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
      if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi) + xi)) ins = !ins;
    }
    return ins;
  }
  const enCaja = (p, h) => p.x >= h.x && p.x <= h.x + h.w && p.y >= h.y && p.y <= h.y + h.h;
  function entrenoEn(p) {
    if (!dib) return null;
    for (let i = dib.hits.length - 1; i >= 0; i--) {
      const h = dib.hits[i];
      if (dentro(p.x, p.y, h.pts)) {
        const f = fechaDia(h.day);
        return delDia(f).find(e => e.team === h.key && e.id === String(h.sesion.id) && e.de === (h.sesion.de || f)) || null;
      }
    }
    return null;
  }
  function sobreElegido(cx, cy) {
    if (!sel || sel.tipo !== "entreno" || vista === "mover") return false;
    const e = entrenoEn(punto(cx, cy));
    return mismoEntreno(e, sel.e);
  }
  function tocar(ev) {
    if (sinClick) { sinClick = false; return; }
    if (!dib) return;
    const p = punto(ev.clientX, ev.clientY);
    const ch = dib.courtHits.find(h => enCaja(p, h) && h.courts.length);
    if (ch) { elegir({ tipo: "campo", day: ch.day, fecha: fechaDia(ch.day), courts: ch.courts, nombre: ch.nombre }); return; }
    const dh = dib.dayHits.find(h => enCaja(p, h));
    if (dh) { elegir({ tipo: "dia", day: dh.day, fecha: fechaDia(dh.day) }); return; }
    const e = entrenoEn(p);
    if (e) { elegir({ tipo: "entreno", e }); return; }
    if (vista !== "cambiar") { limpiar(); dibujar(); panel(); }
  }
  function elegir(s) {
    if (vista === "cambiar" && s.tipo === "entreno" && sel && mismoEntreno(s.e, sel.e)) return;
    sel = s; vista = ""; fantasma = null; form = null;
    dibujar(); panel();
  }

  // Arrastrar el entreno elegido a otra pista u hora
  function arrastreInicio(ev) {
    if (ev.pointerType === "mouse" && ev.button !== 0) return;
    if (!sobreElegido(ev.clientX, ev.clientY)) return;
    const p = punto(ev.clientX, ev.clientY), g = dib.geo;
    const s0 = hzT2M(form ? form.start : sel.e.start);
    arrastrando = { x: ev.clientX, y: ev.clientY, movido: false, off: g.rangeStart + (p.y - g.bodyY) / g.rowH * 30 - s0 };
    try { ev.target.setPointerCapture(ev.pointerId); } catch (e) {}
  }
  let rafArr = 0;
  function arrastreMover(ev) {
    if (!arrastrando) return;
    if (!arrastrando.movido && Math.hypot(ev.clientX - arrastrando.x, ev.clientY - arrastrando.y) < 8) return;
    arrastrando.movido = true;
    const p = punto(ev.clientX, ev.clientY), g = dib.geo, e = sel.e;
    const col = dib.colGeo.find(c => p.x >= c.x && p.x < c.x + c.w);
    if (!col) return;
    const dur = hzT2M(form ? form.end : e.end) - hzT2M(form ? form.start : e.start);
    let s = Math.round((g.rangeStart + (p.y - g.bodyY) / g.rowH * 30 - arrastrando.off) / 15) * 15;
    s = Math.max(HZ_MIN, Math.min(HZ_MAX - dur, s));
    form = { fecha: fechaDia(col.day), courtId: col.courtId, start: hzM2T(s), end: hzM2T(s + dur) };
    fantasma = { day: col.day, courtId: col.courtId, s, e: s + dur, texto: hzLabelParts(hzTeamsMap()[e.team], e.team).suf || e.team };
    if (!rafArr) rafArr = requestAnimationFrame(() => { rafArr = 0; dibujar(); });
  }
  function arrastreFin() {
    if (!arrastrando) return;
    const movido = arrastrando.movido;
    arrastrando = null;
    if (!movido) return;
    sinClick = true; setTimeout(() => { sinClick = false; }, 400);
    vista = "cambiar";
    dibujar(); panel();
  }

  // ---------- Panel lateral ----------
  function boton(acc, txt, clase) { return `<button type="button" class="ed-btn ${clase || ""}" data-acc="${acc}">${txt}</button>`; }
  function panel() {
    const pn = $("edPanel");
    if (!pn) return;
    let h = "";
    if (!sel) {
      h = `<h3>✏️ Modificar entrenamientos</h3>
        <p class="ed-txt">Toca en el calendario un entreno, la cabecera de un pabellón o pista, o la de un día.</p>
        <ul class="ed-ayuda"><li><b>Un entreno</b>: cambiar pista, hora o día, anularlo o marcarlo como partido.</li>
        <li><b>La cabecera de un pabellón o pista</b>: mover o anular todos sus entrenos ese día.</li>
        <li><b>La cabecera de un día</b>: anular o reactivar el día entero.</li></ul>
        <p class="ed-txt">Con − / + o con dos dedos haces zoom. Solo cambia esa semana: el horario habitual no se toca.</p>`;
    } else if (sel.tipo === "entreno") h = vista === "cambiar" ? panelCambiar() : panelEntreno();
    else if (sel.tipo === "campo") h = vista === "mover" ? panelMover() : panelCampo();
    else h = panelDia();
    pn.innerHTML = h;
    pn.scrollTop = 0;
    pn.querySelectorAll("[data-acc]").forEach(b => b.addEventListener("click", () => accion(b.dataset.acc)));
    if (vista === "cambiar") enlazarCambiar();
    if (vista === "mover") enlazarMover();
  }
  function panelEntreno() {
    const e = sel.e, an = anulado(e.team, e.fecha), diaAn = window.nvaDiaAnulado && window.nvaDiaAnulado(e.fecha);
    const mot = an && window.nvaMotivoEntreno ? window.nvaMotivoEntreno(e.team, e.fecha) : "";
    const com = window.nvaComentarioEntreno ? window.nvaComentarioEntreno(e.team, e.de, e.id) : "";
    const antes = e.cambiado ? `<div class="ed-antes">Antes: ${esc(e.de !== e.fecha ? fmt(e.de) + " · " : "")}${esc(e.o.start)}–${esc(e.o.end)} · ${esc(lugar(e.o.courtId))}</div>` : "";
    return `<h3>${esc(e.team)}</h3>
      <div class="ed-txt">${esc(fmt(e.fecha))} · ${esc(e.start)}–${esc(e.end)}<br>${esc(lugar(e.courtId))}</div>
      ${e.partido ? `<div class="ed-tag ed-tag-p">🏐 PARTIDO${e.rival ? " · vs " + esc(e.rival) : ""}</div>` : ""}${e.cambiado ? '<div class="ed-tag ed-tag-c">✏️ CAMBIADO</div>' : ""}${an ? `<div class="ed-tag ed-tag-a">🚫 ANULADO${mot ? " · " + esc((window.nvaIcoMotivo ? window.nvaIcoMotivo(mot) + " " : "") + mot) : ""}</div>` : ""}${antes}
      ${com ? `<div class="ed-comentario">💬 ${esc(com)}</div>` : ""}
      ${boton("cambiar", "✏️ Cambiar pista, hora o día", "azul")}
      ${e.partido ? boton("aEntreno", "🏋️ Volver a ser entrenamiento") + boton("rivalPartido", "🏐 Cambiar el rival") : boton("aPartido", "🏐 Es un partido (no se registra)")}
      ${boton("comentario", com ? "💬 Cambiar el comentario" : "💬 Añadir un comentario")}
      ${com ? boton("quitarComentario", "🗑️ Quitar el comentario") : ""}
      ${e.cambiado ? boton("habitual", "↩ Volver a su horario habitual") : ""}
      ${an ? (diaAn ? `<div class="ed-txt">Está anulado todo el ${esc(fmt(e.fecha))}: para reactivarlo toca la cabecera del día.</div>` : boton("reactivar", "✅ Quitar la anulación", "verde")) : boton("anular", "🚫 Anular este entreno", "peligro")}
      ${boton("filtro", filtro === e.team ? "👥 Ver todos los equipos" : "📅 Ver solo este equipo")}
      <p class="ed-txt ed-pie">Solo cambia este día. También puedes arrastrar el entreno a otra pista u hora.</p>`;
  }
  function panelCambiar() {
    const e = sel.e, v = form || { fecha: e.fecha, courtId: e.courtId, start: e.start, end: e.end };
    form = v;
    const dOpts = [1, 2, 3, 4, 5].map(d => { const f = fechaDia(d); return `<option value="${f}"${f === v.fecha ? " selected" : ""}>${esc(fmt(f))}</option>`; }).join("");
    return `<h3>✏️ Cambiar · ${esc(e.team)}</h3>
      <div class="ed-txt">Ahora: ${esc(fmt(e.fecha))} · ${esc(e.start)}–${esc(e.end)} · ${esc(lugar(e.courtId))}</div>
      <label class="ed-campo"><span>Día</span><select class="app-select" data-k="fecha" aria-label="Día">${dOpts}</select></label>
      <label class="ed-campo"><span>Pabellón y pista</span><select class="app-select" data-k="courtId" aria-label="Pabellón y pista">${hzCourtOptions(v.courtId)}</select></label>
      <div class="ed-horas">
        <label class="ed-campo"><span>Inicio</span><select class="app-select" data-k="start" aria-label="Hora de inicio">${hzTimeOpts(HZ_MIN, HZ_MAX - 15, v.start, "Inicio")}</select></label>
        <label class="ed-campo"><span>Fin</span><select class="app-select" data-k="end" aria-label="Hora de fin">${hzTimeOpts(HZ_MIN + 15, HZ_MAX, v.end, "Fin")}</select></label>
      </div>
      <div class="ed-avisos" id="edAvisos"></div>
      <div class="ed-fila">${boton("guardar", "💾 Guardar", "rojo")}${boton("volver", "Cancelar")}</div>`;
  }
  function enlazarCambiar() {
    const pn = $("edPanel"), e = sel.e;
    const revisar = () => {
      $("edAvisos").innerHTML = avisos(e, form).map(a => `<div class="${a.t === "w" ? "hz-warn" : a.t === "ok" ? "ed-ok" : "hz-info"}">${a.t === "w" ? "⚠️" : a.t === "ok" ? "✓" : "ℹ️"} ${esc(a.m)}</div>`).join("");
      const s = hzT2M(form.start), en = hzT2M(form.end);
      const igual = form.fecha === e.fecha && form.courtId === e.courtId && form.start === e.start && form.end === e.end;
      fantasma = !igual && form.courtId && en > s ? { day: dayDe(form.fecha), courtId: form.courtId, s, e: en, texto: hzLabelParts(hzTeamsMap()[e.team], e.team).suf || e.team } : null;
      dibujar();
    };
    pn.querySelectorAll("select[data-k]").forEach(s => s.addEventListener("change", () => {
      const k = s.dataset.k;
      if (k === "start") {   // el fin se mueve para mantener la duración
        const dur = hzT2M(form.end) - hzT2M(form.start), fin = pn.querySelector('[data-k="end"]');
        const nuevo = hzM2T(Math.min(hzT2M(s.value) + (dur > 0 ? dur : 90), HZ_MAX));
        if (!Array.from(fin.options).some(o => o.value === nuevo)) fin.insertAdjacentHTML("beforeend", `<option value="${nuevo}">${nuevo}</option>`);
        fin.value = nuevo; form.end = nuevo;
      }
      form[k] = s.value;
      revisar();
    }));
    revisar();
  }
  // Avisos del cambio: pista sin disponibilidad, solapes en la pista y en el equipo
  function avisos(e, v) {
    const out = [];
    const ci = hzCourtInfo(v.courtId);
    if (!ci) return out;
    const s = hzT2M(v.start), en = hzT2M(v.end);
    if (!(en > s)) return [{ t: "w", m: "La hora de fin tiene que ser posterior a la de inicio." }];
    const av = hzAvail(ci.court, dayDe(v.fecha));
    if (!av.some(([a, b]) => s >= a && en <= b)) out.push({ t: "i", m: av.length
      ? "Fuera del horario habitual de la pista (" + av.map(x => hzM2T(x[0]) + "–" + hzM2T(x[1])).join(", ") + ")."
      : "La pista no suele estar disponible ese día." });
    let choque = false;
    delDia(v.fecha).forEach(t => {
      if (mismoEntreno(t, e)) return;
      if (hzT2M(t.start) < en && hzT2M(t.end) > s) {
        if (t.team === e.team) out.push({ t: "w", m: "El equipo ya tiene otro entrenamiento a esa hora (" + t.start + "–" + t.end + ")." });
        else if (t.courtId === v.courtId) { choque = true; out.push({ t: "i", m: "Coincide en la misma pista con " + t.team + " (" + t.start + "–" + t.end + ")." }); }
      }
    });
    if (!choque && !out.length) out.push({ t: "ok", m: "Pista libre a esa hora." });
    return out;
  }
  function panelCampo() {
    const lista = delDia(sel.fecha).filter(t => sel.courts.indexOf(t.courtId) >= 0);
    const todosAn = lista.length && lista.every(t => anulado(t.team, t.fecha));
    const filas = lista.map(t => `<div class="ed-item${anulado(t.team, t.fecha) ? " ed-item-a" : ""}"><b>${esc(t.team)}</b><span>${esc(t.start)}–${esc(t.end)}${sel.courts.length > 1 ? " · " + esc(lugar(t.courtId)) : ""}${anulado(t.team, t.fecha) ? " · ANULADO" : ""}${comDe(t) ? " · 💬" : ""}</span></div>`).join("");
    return `<h3>🏟️ ${esc(sel.nombre)}</h3>
      <div class="ed-txt">${esc(fmt(sel.fecha))} · ${lista.length ? lista.length + " entreno" + (lista.length > 1 ? "s" : "") : "sin entrenos"}</div>
      ${filas}
      ${lista.length ? boton("mover", "🏟️ Mover todo a otro sitio", "azul") : ""}
      ${lista.length ? (todosAn ? boton("reactivarCampo", "✅ Quitar las anulaciones", "verde") : boton("anularCampo", "🚫 Anular todo " + (sel.courts.length > 1 ? "el pabellón" : "el campo"), "peligro")) : ""}
      ${bloqueComentarioGrupo(lista)}
      <p class="ed-txt ed-pie">Tocando la cabecera del día (${esc(DIAS[sel.day - 1].toUpperCase())}) eliges el día entero.</p>`;
  }
  function destinos() {
    const out = [];
    const venueO = sel.courts.length > 1 ? (hzCourtInfo(sel.courts[0]) || {}).venue : null;
    hz.venues.forEach(v => {
      if (venueO && v.id !== venueO.id && v.courts.length > 1) out.push({ valor: "v:" + v.id, texto: v.name + " (misma pista)" });
      v.courts.forEach(c => { if (sel.courts.indexOf(c.id) < 0) out.push({ valor: "c:" + c.id, texto: lugar(c.id) }); });
    });
    return { out, venueO };
  }
  function panelMover() {
    const { out } = destinos();
    if (!form || !form.dst) form = { dst: out.length ? out[0].valor : "" };
    return `<h3>🏟️ Mover · ${esc(sel.nombre)}</h3>
      <div class="ed-txt">${esc(fmt(sel.fecha))}: todos sus entrenos pasan a otro sitio, a la misma hora.</div>
      ${out.length ? `<label class="ed-campo"><span>¿A dónde?</span><select class="app-select" data-k="dst" aria-label="¿A dónde?">${out.map(o => `<option value="${esc(o.valor)}"${o.valor === form.dst ? " selected" : ""}>${esc(o.texto)}</option>`).join("")}</select></label>` : '<div class="hz-warn">No hay otro pabellón o pista. Añádelos en «Horarios de entrenamiento».</div>'}
      <div id="edMoverLista"></div>
      <div class="ed-fila">${out.length ? boton("guardarMover", "💾 Guardar", "rojo") : ""}${boton("volver", "Cancelar")}</div>`;
  }
  function pistaDestino(courtId) {
    const { venueO } = destinos();
    if (!form.dst.startsWith("v:")) return form.dst.slice(2);
    const venueD = hz.venues.find(v => "v:" + v.id === form.dst);
    const i = venueO ? venueO.courts.findIndex(c => c.id === courtId) : 0;
    return (venueD.courts[i] || venueD.courts[0]).id;
  }
  function enlazarMover() {
    const pn = $("edPanel");
    const lista = () => delDia(sel.fecha).filter(t => sel.courts.indexOf(t.courtId) >= 0);
    const ver = () => {
      const box = $("edMoverLista");
      if (box && form.dst) box.innerHTML = lista().map(t => `<div class="ed-item"><b>${esc(t.team)}</b><span>${esc(t.start)}–${esc(t.end)} → ${esc(lugar(pistaDestino(t.courtId)))}</span></div>`).join("");
    };
    const s = pn.querySelector('select[data-k="dst"]');
    if (s) s.addEventListener("change", () => { form.dst = s.value; ver(); });
    ver();
  }
  function panelDia() {
    const lista = delDia(sel.fecha), an = window.nvaDiaAnulado && window.nvaDiaAnulado(sel.fecha);
    const mot = an && window.nvaMotivoEntreno && lista.length ? window.nvaMotivoEntreno(lista[0].team, sel.fecha) : "";
    return `<h3>📅 ${esc(fmt(sel.fecha))}</h3>
      <div class="ed-txt">${lista.length} entreno${lista.length === 1 ? "" : "s"} ese día</div>
      ${an ? `<div class="ed-tag ed-tag-a">🚫 DÍA ANULADO${mot ? " · " + esc((window.nvaIcoMotivo ? window.nvaIcoMotivo(mot) + " " : "") + mot) : ""}</div>` : ""}
      ${an ? boton("reactivarDia", "✅ Reactivar el día", "verde") : boton("anularDia", "🚫 Anular el día entero", "peligro")}
      ${bloqueComentarioGrupo(lista)}
      <p class="ed-txt ed-pie">Por ejemplo un festivo o una alerta meteorológica: no se pedirá el registro de ningún entreno de ese día.</p>`;
  }

  // Comentarios de varios entrenos (campo o día): el común si todos tienen el mismo
  const comDe = t => window.nvaComentarioEntreno ? window.nvaComentarioEntreno(t.team, t.de, t.id) : "";
  function comentarioGrupo(lista) {
    const cs = lista.map(comDe), con = cs.filter(Boolean);
    return { comun: con.length === cs.length && con.every(c => c === con[0]) ? con[0] || "" : "", alguno: con.length };
  }
  function bloqueComentarioGrupo(lista) {
    if (!lista.length) return "";
    const g = comentarioGrupo(lista);
    return `${g.comun ? `<div class="ed-comentario">💬 ${esc(g.comun)}</div>` : g.alguno ? `<div class="ed-txt">💬 ${g.alguno} de ${lista.length} con comentario</div>` : ""}
      ${boton("comentarioGrupo", g.alguno ? "💬 Cambiar el comentario (a todos)" : "💬 Añadir un comentario (a todos)")}
      ${g.alguno ? boton("quitarComentarioGrupo", "🗑️ Quitar los comentarios") : ""}`;
  }
  const listaGrupo = () => sel.tipo === "campo" ? delDia(sel.fecha).filter(t => sel.courts.indexOf(t.courtId) >= 0) : delDia(sel.fecha);
  const nombreGrupo = () => sel.tipo === "campo" ? sel.nombre + " · " + fmt(sel.fecha) : fmt(sel.fecha) + " (día entero)";

  // Partido del equipo ese día en el Calendario de partidos (el más cercano a la hora del entreno)
  function partidoCalendario(e) {
    const cp = window.cpGetData ? window.cpGetData() : null;
    const ms = (((cp && cp.teams) || {})[e.team] || {}).matches || [];
    const hoy = ms.filter(m => m.date === e.fecha && String(m.rival || "").trim() && !/DESCANSA/i.test(m.rival || ""));
    if (!hoy.length) return null;
    const ini = hzT2M(e.start);
    const dist = m => { const h = m.time && m.time !== "00:00" ? hzT2M(m.time) : NaN; return isNaN(h) ? 9999 : Math.abs(h - ini); };
    const m = hoy.slice().sort((x, y) => dist(x) - dist(y))[0];
    return { rival: String(m.rival).replace(/\s+/g, " ").trim().slice(0, 60), hora: m.time && m.time !== "00:00" ? m.time : "" };
  }

  // ---------- Acciones ----------
  async function accion(a) {
    const e = sel && sel.e;
    if (a === "cambiar") { vista = "cambiar"; form = null; panel(); return; }
    if (a === "volver") { vista = ""; form = null; fantasma = null; dibujar(); panel(); return; }
    if (a === "filtro") { filtro = filtro === e.team ? "" : e.team; pintar(); return; }
    if (a === "habitual") { guardarCambio(e, null); return; }
    if (a === "comentario") {
      const previo = window.nvaComentarioEntreno(e.team, e.de, e.id);
      const t = await nvaPreguntar("Comentario para el entreno de " + e.team + " del " + fmt(e.fecha) + ". Sale en la página pública, en Entrenos (máximo " + window.nvaMaxComentario + " letras).", previo, { titulo: "💬 Comentario del entreno" });
      if (t == null) return;
      const limpio = String(t).replace(/\s+/g, " ").trim().slice(0, window.nvaMaxComentario);
      if (limpio === previo) return;
      sinConexion();
      window.nvaGuardarComentarioEntreno(e.team, e.de, e.id, limpio,
        (limpio ? "💬 Comentario en el entreno: " + e.team + " · " + fmt(e.fecha) + ": «" + limpio + "»" : "💬 Comentario quitado: " + e.team + " · " + fmt(e.fecha)));
      panel(); return;
    }
    if (a === "comentarioGrupo" || a === "quitarComentarioGrupo") {
      const lista = listaGrupo();
      if (!lista.length) return;
      const nom = nombreGrupo();
      let t = "";
      if (a === "comentarioGrupo") {
        t = await nvaPreguntar("Comentario para los " + lista.length + " entrenos de " + nom + ". Sale en la página pública, en Entrenos de cada equipo (máximo " + window.nvaMaxComentario + " letras).", comentarioGrupo(lista).comun, { titulo: "💬 Comentario de los entrenos" });
        if (t == null) return;
        t = String(t).replace(/\s+/g, " ").trim().slice(0, window.nvaMaxComentario);
      } else if (!await nvaConfirmar("¿Quitar los comentarios de los entrenos de " + nom + "?")) return;
      sinConexion();
      window.nvaGuardarComentariosEntrenos(lista.map(x => ({ team: x.team, date: x.de, id: x.id })), t,
        t ? "💬 Comentario en los entrenos de " + nom + ": «" + t + "» (" + lista.map(x => x.team).join(", ") + ")" : "💬 Comentarios quitados: " + nom);
      panel(); return;
    }
    if (a === "aPartido") {
      // Si el equipo tiene ese día un partido en el Calendario de partidos, el rival se pone solo
      const cal = partidoCalendario(e);
      if (cal) {
        sinConexion();
        window.nvaGuardarComoPartido(e.team, e.de, e.id, { rival: cal.rival },
          "🏐 Entreno convertido en partido (vs " + cal.rival + ", del Calendario de partidos): " + e.team + " · " + fmt(e.fecha) + " " + e.start);
        pintar(); return;
      }
    }
    if (a === "aPartido" || a === "rivalPartido") {
      const t = await nvaPreguntar("El entreno de " + e.team + " del " + fmt(e.fecha) + " (" + e.start + "–" + e.end + ") es un partido: no se pedirá su registro de entrenamiento. Rival (opcional):", e.rival || "", { titulo: "🏐 Es un partido" });
      if (t == null) return;
      const rival = String(t).replace(/\s+/g, " ").trim().slice(0, 60);
      if (a === "rivalPartido" && rival === e.rival) return;
      sinConexion();
      window.nvaGuardarComoPartido(e.team, e.de, e.id, { rival },
        "🏐 Entreno convertido en partido" + (rival ? " (vs " + rival + ")" : "") + ": " + e.team + " · " + fmt(e.fecha) + " " + e.start);
      pintar(); return;
    }
    if (a === "aEntreno") {
      sinConexion();
      window.nvaGuardarComoPartido(e.team, e.de, e.id, null, "🏋️ Vuelve a ser entrenamiento: " + e.team + " · " + fmt(e.fecha) + " " + e.start);
      pintar(); return;
    }
    if (a === "quitarComentario") {
      if (!await nvaConfirmar("¿Quitar el comentario del entreno de " + e.team + " del " + fmt(e.fecha) + "?")) return;
      sinConexion();
      window.nvaGuardarComentarioEntreno(e.team, e.de, e.id, "", "💬 Comentario quitado: " + e.team + " · " + fmt(e.fecha));
      panel(); return;
    }
    if (a === "guardar") {
      const v = form;
      if (!v.courtId || !v.start || !v.end) { nvaAviso("Elige el pabellón y pista, y las horas de inicio y fin."); return; }
      if (!(hzT2M(v.end) > hzT2M(v.start))) { nvaAviso("La hora de fin tiene que ser posterior a la de inicio."); return; }
      const igual = v.fecha === e.de && v.courtId === e.o.courtId && v.start === e.o.start && v.end === e.o.end;
      guardarCambio(e, igual ? null : { fecha: v.fecha, courtId: v.courtId, start: v.start, end: v.end });
      return;
    }
    if (a === "anular") {
      const m = await window.nvaElegirMotivo("anula este entrenamiento");
      if (!m) return;
      sinConexion();
      window.nvaAnularEntrenos([{ team: e.team, date: e.fecha }], m, true, "🚫 Entrenamiento anulado (" + m + "): " + e.team + " · " + fmt(e.fecha));
      pintar(); return;
    }
    if (a === "reactivar") {
      sinConexion();
      window.nvaAnularEntrenos([{ team: e.team, date: e.fecha }], "", false, "↩ Entrenamiento reactivado: " + e.team + " · " + fmt(e.fecha));
      pintar(); return;
    }
    if (a === "anularCampo" || a === "reactivarCampo") {
      const lista = delDia(sel.fecha).filter(t => sel.courts.indexOf(t.courtId) >= 0);
      const anular = a === "anularCampo";
      const afect = lista.filter(t => anulado(t.team, t.fecha) !== anular);
      const unicos = afect.filter((t, i) => afect.findIndex(x => x.team === t.team) === i);
      if (!unicos.length) return;
      let m = "";
      if (anular) { m = await window.nvaElegirMotivo("anulan los entrenamientos de " + sel.nombre + " el " + fmt(sel.fecha)); if (!m) return; }
      sinConexion();
      const nombres = unicos.map(t => t.team).join(", ");
      window.nvaAnularEntrenos(unicos.map(t => ({ team: t.team, date: t.fecha })), m, anular,
        anular ? "🚫 Entrenamientos anulados (" + m + "): " + sel.nombre + " · " + fmt(sel.fecha) + " (" + nombres + ")"
               : "↩ Entrenamientos reactivados: " + sel.nombre + " · " + fmt(sel.fecha) + " (" + nombres + ")");
      pintar(); return;
    }
    if (a === "mover") { vista = "mover"; form = null; panel(); return; }
    if (a === "guardarMover") {
      const lista = delDia(sel.fecha).filter(t => sel.courts.indexOf(t.courtId) >= 0);
      if (!lista.length || !form.dst) return;
      const nombreD = form.dst.startsWith("v:") ? hz.venues.find(v => "v:" + v.id === form.dst).name : lugar(form.dst.slice(2));
      const cambios = lista.map(t => {
        const v = { fecha: sel.fecha, courtId: pistaDestino(t.courtId), start: t.start, end: t.end };
        const igual = v.fecha === t.de && v.courtId === t.o.courtId && v.start === t.o.start && v.end === t.o.end;
        return { team: t.team, date: t.de, id: t.id, valor: igual ? null : v };
      });
      sinConexion();
      window.nvaGuardarCambiosEntrenos(cambios, "🏟️ Campo cambiado el " + fmt(sel.fecha) + ": " + sel.nombre + " → " + nombreD + " (" + lista.length + " entrenamiento" + (lista.length > 1 ? "s" : "") + ": " + lista.map(t => t.team).join(", ") + ")");
      limpiar(); pintar(); return;
    }
    if (a === "anularDia") {
      const m = await window.nvaElegirMotivo("anula todo el " + fmt(sel.fecha));
      if (!m) return;
      sinConexion();
      window.nvaAnularDia(sel.fecha, m, true);
      pintar(); return;
    }
    if (a === "reactivarDia") { sinConexion(); window.nvaAnularDia(sel.fecha, "", false); pintar(); }
  }
  function guardarCambio(e, v) {
    sinConexion();
    const desc = (f, s, en, c) => fmt(f) + " " + s + "–" + en + " · " + lugar(c);
    const texto = v
      ? "✏️ Entrenamiento modificado: " + e.team + " · " + desc(e.fecha, e.start, e.end, e.courtId) + " → " + desc(v.fecha, v.start, v.end, v.courtId)
      : "↩ Entrenamiento vuelve a su horario habitual: " + e.team + " · " + desc(e.de, e.o.start, e.o.end, e.o.courtId);
    window.nvaGuardarCambioEntreno(e.team, e.de, e.id, v, texto);
    vista = ""; form = null; fantasma = null;
    pintar();
  }

  // ---------- Publicar (página pública) ----------
  function pintarPublicar() {
    const n = window.nvaPendientesPublicar ? window.nvaPendientesPublicar() : 0;
    const b = $("edPublicar");
    if (b && !b.disabled) { b.innerHTML = "🔄 Publicar" + (n ? ` <span class="ed-num">${n}</span>` : ""); b.classList.toggle("ed-pendiente", n > 0); }
    const g = $("meBadge");
    if (g) { g.textContent = n; g.hidden = !n; }
  }
  document.addEventListener("nva-publicar", pintarPublicar);
  window.addEventListener("load", () => setTimeout(pintarPublicar, 1000));

  // ---------- Abrir / cerrar ----------
  window.openModEntrenos = async function () {
    if (typeof hz === "undefined" || !window.nvaEntrenosDelDia) { nvaAviso("Los horarios todavía se están cargando. Inténtalo en unos segundos."); return; }
    if (!equipos().length) { nvaAviso("No hay horarios de entrenamiento. Créalos en «Horarios de entrenamiento»."); return; }
    semana = 0; zoom = 1; sinGiro = false; limpiar();
    if (window.nvaRecargarPublicadas) window.nvaRecargarPublicadas();
    if (!$("edFull")) crear();
    abierto = true;
    document.body.classList.add("ed-abierta");
    pintar();
    zoomInicial();
    // En el móvil: en horizontal (sin pedir pantalla completa, para que no salga el aviso de Chrome)
    if (window.matchMedia && matchMedia("(pointer: coarse)").matches) {
      sinGiro = !(await nvaPonerHorizontal());   // sin giro: la ventana se gira con CSS
      ponerGiro(); dibujar(); zoomInicial();
      setTimeout(() => { if (abierto) { dibujar(); zoomInicial(); } }, 300);
    }
  };
  window.closeModEntrenos = function () {
    if (!abierto) return;
    abierto = false; limpiar();
    ponerGiro();
    const ov = $("edFull");
    if (ov) ov.remove();
    document.body.classList.remove("ed-abierta");
    try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (e) {}
    if (pantalla && document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    pantalla = false;
  };
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && pantalla && abierto) { pantalla = false; window.closeModEntrenos(); } });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && abierto && !document.querySelector(".nva-dlg, .nva-sel, .modal-backdrop.active")) window.closeModEntrenos(); });
  let tRes = null;
  window.addEventListener("resize", () => { if (!abierto) return; clearTimeout(tRes); tRes = setTimeout(() => { ponerGiro(); dibujar(); }, 120); });

  // Si llegan cambios (de este u otro dispositivo) se repinta, sin cerrar el formulario
  document.addEventListener("nva-anulaciones", () => {
    if (!abierto) return;
    if (vista) { dibujar(); return; }
    refrescarSel(); dibujar(); panel();
  });
})();
