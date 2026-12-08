// ===== «Modificar entrenamientos» (Dirección NVA › Control de registros) =====
// Cambia un entrenamiento ya programado SOLO en una fecha concreta: otra
// pista o pabellón (p. ej. porque el campo no está disponible), otra hora u
// otro día de esa misma semana. El horario habitual (Horarios.json) no se
// toca. El cambio se guarda en Historial/anulaciones.json («cambios», ver
// anulaciones.js), sale en el calendario semanal con «CAMBIADO», en los
// avisos de registros pendientes, en la página pública y en el Historial de
// cambios (con «Deshacer»).
(function () {
  "use strict";
  const DIAS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes"];
  const MIN_SEM = -1, MAX_SEM = 8;
  let semana = 0, filtro = "", abierto = null;   // abierto = clave de la fila que se está editando

  const esc = s => escapeHtml(String(s == null ? "" : s));   // de app.js
  const ymd = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  function lunes(off) { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + 7 * off); return d; }
  function diasSemana() {
    const l = lunes(semana);
    return DIAS.map((n, i) => { const d = new Date(l); d.setDate(l.getDate() + i); return { n, f: ymd(d), corto: n + " " + d.getDate() + "/" + (d.getMonth() + 1) }; });
  }
  function fmt(f) { const d = new Date(f + "T12:00:00"); return ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"][d.getDay()] + " " + d.getDate() + "/" + (d.getMonth() + 1); }
  function lugar(courtId) {
    const ci = hzCourtInfo(courtId);
    if (!ci) return "Pista que ya no existe";
    return ci.venue.courts.length > 1 ? ci.venue.name + " · " + ci.court.name : ci.venue.name;
  }
  const equipos = () => Object.keys(hz.trainings || {}).filter(k => hzTeamsMap()[k] && (hz.trainings[k] || []).length).sort((a, b) => a.localeCompare(b, "es"));
  const original = (team, id) => (hz.trainings[team] || []).find(t => String(t.id) === String(id));

  // Entrenamientos de la semana con los cambios aplicados, por día
  function entrenosSemana() {
    const out = [];
    diasSemana().forEach(dia => equipos().forEach(team => {
      if (filtro && team !== filtro) return;
      window.nvaEntrenosDelDia(team, dia.f, hz.trainings[team]).forEach(t => {
        const de = t.de || dia.f, o = original(team, t.id);
        if (!o) return;
        out.push({ team, id: String(t.id), fecha: dia.f, de, courtId: t.courtId, start: t.start, end: t.end, cambiado: !!t.de, o, clave: team + "|" + de + "|" + t.id });
      });
    }));
    return out.sort((a, b) => (a.fecha + a.start + a.team) < (b.fecha + b.start + b.team) ? -1 : 1);
  }

  // Avisos del formulario: pista sin disponibilidad, solapes en la pista y en el equipo
  function avisos(e, v) {
    const out = [];
    const ci = hzCourtInfo(v.courtId);
    if (!ci) return out;
    const dow = (new Date(v.fecha + "T12:00:00").getDay() + 6) % 7 + 1;
    const s = hzT2M(v.start), en = hzT2M(v.end);
    if (!(en > s)) { out.push({ t: "w", m: "La hora de fin tiene que ser posterior a la de inicio." }); return out; }
    const av = hzAvail(ci.court, dow);
    if (!av.some(([a, b]) => s >= a && en <= b)) out.push({ t: "i", m: av.length
      ? "Fuera del horario habitual de la pista (" + av.map(x => hzM2T(x[0]) + "–" + hzM2T(x[1])).join(", ") + ")."
      : "La pista no suele estar disponible ese día." });
    equipos().forEach(team => window.nvaEntrenosDelDia(team, v.fecha, hz.trainings[team]).forEach(t => {
      if (team === e.team && String(t.id) === e.id && (t.de || v.fecha) === e.de) return;   // él mismo
      if (hzT2M(t.start) < en && hzT2M(t.end) > s) {
        if (team === e.team) out.push({ t: "w", m: "El equipo ya tiene otro entrenamiento a esa hora (" + t.start + "–" + t.end + ")." });
        else if (t.courtId === v.courtId) out.push({ t: "i", m: "Coincide en la misma pista con " + team + " (" + t.start + "–" + t.end + ")." });
      }
    }));
    return out;
  }

  function formHtml(e) {
    const dias = diasSemana();
    const dOpts = dias.map(d => `<option value="${d.f}"${d.f === e.fecha ? " selected" : ""}>${esc(d.corto)}</option>`).join("");
    return `<div class="me-form" data-clave="${esc(e.clave)}">
      <label class="me-campo"><span>Día</span><select class="app-select" data-k="fecha" aria-label="Día">${dOpts}</select></label>
      <label class="me-campo"><span>Pabellón y pista</span><select class="app-select" data-k="courtId" aria-label="Pabellón y pista">${hzCourtOptions(e.courtId)}</select></label>
      <div class="me-horas">
        <label class="me-campo"><span>Inicio</span><select class="app-select" data-k="start" aria-label="Hora de inicio">${hzTimeOpts(HZ_MIN, HZ_MAX - 15, e.start, "Inicio")}</select></label>
        <label class="me-campo"><span>Fin</span><select class="app-select" data-k="end" aria-label="Hora de fin">${hzTimeOpts(HZ_MIN + 15, HZ_MAX, e.end, "Fin")}</select></label>
      </div>
      <div class="me-avisos"></div>
      <div class="me-botones">
        <button class="hist-chip on" data-acc="guardar">💾 Guardar cambio</button>
        ${e.cambiado ? `<button class="hist-chip" data-acc="restaurar">↩ Horario habitual</button>` : ""}
        <button class="hist-chip" data-acc="cancelar">Cancelar</button>
      </div>
    </div>`;
  }

  function pintar() {
    const box = document.getElementById("meLista");
    if (!box) return;
    document.getElementById("meSemPrev").disabled = semana <= MIN_SEM;
    document.getElementById("meSemNext").disabled = semana >= MAX_SEM;
    const dias = diasSemana();
    const cual = semana === 0 ? "Esta semana" : semana === 1 ? "Próxima semana" : semana === -1 ? "Semana anterior" : "Dentro de " + semana + " semanas";
    document.getElementById("meSemTxt").innerHTML = `<small>${cual}</small>Del ${esc(dias[0].corto.replace("Lunes ", ""))} al ${esc(dias[4].corto.replace("Viernes ", ""))}`;
    const sel = document.getElementById("meEquipo");
    const eqs = equipos();
    sel.innerHTML = `<option value="">Todos los equipos</option>` + eqs.map(k => `<option value="${esc(k)}"${k === filtro ? " selected" : ""}>${esc(k)}</option>`).join("");
    if (!eqs.length) { box.innerHTML = '<p class="hist-vacio">No hay horarios de entrenamiento. Créalos en «Horarios de entrenamiento».</p>'; return; }
    const lista = entrenosSemana();
    if (!lista.length) { box.innerHTML = '<p class="hist-vacio">No hay entrenamientos esta semana.</p>'; return; }
    let h = "", dia = "";
    lista.forEach((e, i) => {
      if (e.fecha !== dia) { dia = e.fecha; h += `<div class="hist-dia">${esc(fmt(dia))}</div>`; }
      const anul = window.nvaEntrenoAnulado && window.nvaEntrenoAnulado(e.team, e.fecha);
      const antes = e.cambiado ? `<div class="me-antes">Antes: ${esc(e.de !== e.fecha ? fmt(e.de) + " · " : "")}${esc(e.o.start)}–${esc(e.o.end)} · ${esc(lugar(e.o.courtId))}</div>` : "";
      h += `<div class="me-fila${e.cambiado ? " me-cambiado" : ""}${anul ? " anul-si" : ""}" data-i="${i}">
        <button class="me-linea" data-acc="abrir" aria-expanded="${abierto === e.clave}">
          <span class="me-txt"><b>${esc(e.team)}</b>
            <span class="me-hora">${esc(e.start)}–${esc(e.end)} · ${esc(lugar(e.courtId))}</span>
            ${e.cambiado ? '<em class="me-tag">✏️ CAMBIADO</em>' : ""}${anul ? ' <em class="anul-tag">ANULADO</em>' : ""}
            ${antes}</span>
          <span class="me-ico" aria-hidden="true">${abierto === e.clave ? "▴" : "✏️"}</span>
        </button>
        ${abierto === e.clave ? formHtml(e) : ""}
      </div>`;
    });
    box.innerHTML = h;
    box.querySelectorAll(".me-fila").forEach(fila => {
      const e = lista[Number(fila.dataset.i)];
      fila.querySelector('[data-acc="abrir"]').addEventListener("click", () => { abierto = abierto === e.clave ? null : e.clave; pintar(); });
      const form = fila.querySelector(".me-form");
      if (!form) return;
      const valor = () => { const v = {}; form.querySelectorAll("select[data-k]").forEach(s => { v[s.dataset.k] = s.value; }); return v; };
      const revisar = () => {
        const v = valor();
        form.querySelector(".me-avisos").innerHTML = avisos(e, v).map(a => `<div class="${a.t === "w" ? "hz-warn" : "hz-info"}">${a.t === "w" ? "⚠️" : "ℹ️"} ${esc(a.m)}</div>`).join("");
      };
      form.querySelectorAll("select").forEach(s => s.addEventListener("change", () => {
        // Al cambiar el inicio, el fin se mueve para mantener la duración
        if (s.dataset.k === "start") {
          const dur = hzT2M(e.end) - hzT2M(e.start), fin = form.querySelector('[data-k="end"]');
          const nuevo = hzM2T(Math.min(hzT2M(s.value) + (dur > 0 ? dur : 90), HZ_MAX));
          if (!Array.from(fin.options).some(o => o.value === nuevo)) fin.insertAdjacentHTML("beforeend", `<option value="${nuevo}">${nuevo}</option>`);
          fin.value = nuevo;
        }
        revisar();
      }));
      revisar();
      form.querySelector('[data-acc="cancelar"]').addEventListener("click", () => { abierto = null; pintar(); });
      const rest = form.querySelector('[data-acc="restaurar"]');
      if (rest) rest.addEventListener("click", () => guardar(e, null));
      form.querySelector('[data-acc="guardar"]').addEventListener("click", () => {
        const v = valor();
        if (!v.courtId || !v.start || !v.end) { nvaAviso("Elige el pabellón y pista, y las horas de inicio y fin."); return; }
        if (!(hzT2M(v.end) > hzT2M(v.start))) { nvaAviso("La hora de fin tiene que ser posterior a la de inicio."); return; }
        // Si vuelve a quedar como el horario habitual, el cambio se quita
        const igual = v.fecha === e.de && v.courtId === e.o.courtId && v.start === e.o.start && v.end === e.o.end;
        guardar(e, igual ? null : v);
      });
    });
    const ab = box.querySelector(".me-form");
    if (ab) ab.scrollIntoView({ block: "nearest" });
  }

  function guardar(e, v) {
    if (!navigator.onLine) nvaAviso("Sin conexión: el cambio se ve en este dispositivo, pero no se guardará para los demás hasta que vuelvas a guardarlo con conexión.");
    const desc = (f, s, en, c) => fmt(f) + " " + s + "–" + en + " · " + lugar(c);
    const antes = desc(e.fecha, e.start, e.end, e.courtId);
    const texto = v
      ? "✏️ Entrenamiento modificado: " + e.team + " · " + antes + " → " + desc(v.fecha, v.start, v.end, v.courtId)
      : "↩ Entrenamiento vuelve a su horario habitual: " + e.team + " · " + desc(e.de, e.o.start, e.o.end, e.o.courtId);
    window.nvaGuardarCambioEntreno(e.team, e.de, e.id, v, texto);
    abierto = null;
    pintar();
  }

  // «Cambiar todo un campo»: todos los entrenamientos de un pabellón o pista
  // un día de la semana pasan a otro (mismas horas). Un solo cambio en el
  // Historial, que se deshace entero.
  window.meCampoDia = async function () {
    const dias = diasSemana();
    // Entrenamientos de cada día (con los cambios ya hechos), de todos los equipos
    const delDia = f => {
      const out = [];
      equipos().forEach(team => window.nvaEntrenosDelDia(team, f, hz.trainings[team]).forEach(t => out.push({ team, id: String(t.id), de: t.de || f, courtId: t.courtId, start: t.start, end: t.end })));
      return out;
    };
    const opcDias = dias.map(d => ({ d, n: delDia(d.f).length })).filter(x => x.n);
    if (!opcDias.length) { nvaAviso("No hay entrenamientos esta semana."); return; }
    const f = await nvaElegir("¿Qué día?", opcDias.map(x => ({ valor: x.d.f, texto: x.d.corto + " · " + x.n + " entrenamiento" + (x.n > 1 ? "s" : ""), ico: "📅" })), { titulo: "🏟️ Cambiar todo un campo" });
    if (!f) return;
    const lista = delDia(f);
    // Origen: cada pista con entrenamientos y, si el pabellón tiene varias, el pabellón entero
    const origen = [];
    hz.venues.forEach(v => {
      const usadas = v.courts.filter(c => lista.some(t => t.courtId === c.id));
      if (!usadas.length) return;
      const n = ids => lista.filter(t => ids.indexOf(t.courtId) >= 0).length;
      if (v.courts.length > 1 && usadas.length > 1) origen.push({ valor: "v:" + v.id, texto: v.name + " (todas las pistas) · " + n(v.courts.map(c => c.id)), ico: "🏟️" });
      usadas.forEach(c => origen.push({ valor: "c:" + c.id, texto: lugar(c.id) + " · " + n([c.id]), ico: "📍" }));
    });
    const o = await nvaElegir("¿Qué campo deja de estar disponible el " + fmt(f) + "?", origen, { titulo: "🏟️ Cambiar todo un campo" });
    if (!o) return;
    const venueO = o.startsWith("v:") ? hz.venues.find(v => "v:" + v.id === o) : null;
    const pistasO = venueO ? venueO.courts.map(c => c.id) : [o.slice(2)];
    // Destino: otra pista o, si el origen es un pabellón entero, otro pabellón (pista 1 → pista 1…)
    const destino = [];
    hz.venues.forEach(v => {
      if (venueO && v.id !== venueO.id && v.courts.length > 1) destino.push({ valor: "v:" + v.id, texto: v.name + " (misma pista)", ico: "🏟️" });
      v.courts.forEach(c => { if (pistasO.indexOf(c.id) < 0) destino.push({ valor: "c:" + c.id, texto: lugar(c.id), ico: "📍" }); });
    });
    if (!destino.length) { nvaAviso("No hay otro pabellón o pista. Añádelos en «Horarios de entrenamiento»."); return; }
    const nombreO = venueO ? venueO.name : lugar(pistasO[0]);
    const dst = await nvaElegir("¿A dónde pasan los entrenamientos de " + nombreO + " el " + fmt(f) + "?", destino, { titulo: "🏟️ Cambiar todo un campo" });
    if (!dst) return;
    const venueD = dst.startsWith("v:") ? hz.venues.find(v => "v:" + v.id === dst) : null;
    const pistaDe = courtId => {
      if (!venueD) return dst.slice(2);
      const i = venueO.courts.findIndex(c => c.id === courtId);
      return (venueD.courts[i] || venueD.courts[0]).id;
    };
    const afect = lista.filter(t => pistasO.indexOf(t.courtId) >= 0);
    const nombreD = venueD ? venueD.name : lugar(dst.slice(2));
    const detalle = afect.map(t => "· " + t.team + " " + t.start + "–" + t.end + " → " + lugar(pistaDe(t.courtId))).join("\n");
    if (!await nvaConfirmar("Los " + afect.length + " entrenamientos de " + nombreO + " del " + fmt(f) + " pasan a " + nombreD + ", a la misma hora:\n\n" + detalle)) return;
    const cambios = afect.map(t => {
      const o = original(t.team, t.id), v = { fecha: f, courtId: pistaDe(t.courtId), start: t.start, end: t.end };
      const igual = o && v.fecha === t.de && v.courtId === o.courtId && v.start === o.start && v.end === o.end;
      return { team: t.team, date: t.de, id: t.id, valor: igual ? null : v };
    });
    if (!navigator.onLine) nvaAviso("Sin conexión: el cambio se ve en este dispositivo, pero no se guardará para los demás hasta que vuelvas a guardarlo con conexión.");
    window.nvaGuardarCambiosEntrenos(cambios, "🏟️ Campo cambiado el " + fmt(f) + ": " + nombreO + " → " + nombreD + " (" + afect.length + " entrenamiento" + (afect.length > 1 ? "s" : "") + ": " + afect.map(t => t.team).join(", ") + ")");
    abierto = null;
    pintar();
  };

  window.openModEntrenos = function () {
    if (typeof hz === "undefined" || !window.nvaEntrenosDelDia) { nvaAviso("Los horarios todavía se están cargando. Inténtalo en unos segundos."); return; }
    semana = 0; abierto = null;
    document.getElementById("modalModEntrenos").classList.add("active");
    pintar();
  };
  window.closeModEntrenos = function () { abierto = null; document.getElementById("modalModEntrenos").classList.remove("active"); };
  window.meSemana = function (paso) { semana = Math.max(MIN_SEM, Math.min(MAX_SEM, semana + paso)); abierto = null; pintar(); };
  window.meFiltro = function (v) { filtro = v; abierto = null; pintar(); };

  // Si llegan cambios de otro dispositivo mientras está abierta, se repinta (sin cerrar el formulario)
  document.addEventListener("nva-anulaciones", () => {
    const m = document.getElementById("modalModEntrenos");
    if (m && m.classList.contains("active") && !abierto) pintar();
  });
})();
