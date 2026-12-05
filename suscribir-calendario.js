/* =====================================================================
   Suscribirse al calendario de partidos (lo usan la app y la página
   pública partidos/).
   Los calendarios .ics fijos los publica la tarea pagina-publica.yml en
   partidos/ics/ (uno por equipo y todo-el-club.ics). Quien se suscribe
   recibe solo los cambios (fecha, hora, campo, anulados): al importar
   un archivo .ics, en cambio, Outlook copia los partidos una vez y no
   los vuelve a tocar.

   window.nvaSuscribirCalendario({ calendarios: [{ id, nombre, url }], elegidos: [id] })
   abre la ventana: se marcan los equipos que se quieran (o todo el club)
   y sale un enlace por cada uno, para copiar, con los pasos para Outlook,
   Google e iPhone. Cada equipo llega como un calendario aparte.
   En la app usa sus ventanas (nvaAviso); en la página pública, una propia.
   ===================================================================== */
(function () {
  "use strict";

  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const UA = navigator.userAgent || "";
  const ANDROID = /android/i.test(UA);
  const APPLE = /iphone|ipad|ipod|macintosh/i.test(UA);

  function estilos() {
    if (document.getElementById("nvaSusEstilos")) return;
    const s = document.createElement("style");
    s.id = "nvaSusEstilos";
    s.textContent = `
.nva-sus{text-align:left;font-size:.92rem;line-height:1.4;color:inherit;white-space:normal}
.nva-dlg-txt:has(.nva-sus){max-height:70vh;text-align:left}
.nva-sus p{margin:0 0 10px}
.nva-sus .sus-tit{font-weight:800;margin:4px 0 6px}
.nva-sus .sus-lista{display:flex;flex-direction:column;gap:6px;margin:0 0 12px}
.nva-sus .sus-opc{display:flex;align-items:center;gap:10px;padding:9px 10px;border-radius:10px;border:1px solid rgba(233,238,250,.18);background:rgba(233,238,250,.05);cursor:pointer;font-weight:600}
.nva-sus .sus-opc input{width:20px;height:20px;margin:0;flex:none;accent-color:#F5C518}
.nva-sus .sus-opc:has(input:checked){border-color:rgba(245,197,24,.75);background:rgba(245,197,24,.1)}
.nva-sus .sus-vacio{opacity:.8;font-size:.86rem;margin:0 0 10px}
.nva-sus .sus-cal{border:1px solid rgba(233,238,250,.16);border-radius:12px;padding:10px;margin:0 0 10px;background:rgba(233,238,250,.05)}
.nva-sus .sus-nom{font-weight:800;margin-bottom:6px}
.nva-sus .sus-url{display:block;width:100%;box-sizing:border-box;font:inherit;font-size:.78rem;padding:7px 8px;border-radius:8px;border:1px solid rgba(233,238,250,.2);background:rgba(0,0,0,.25);color:inherit;user-select:all;-webkit-user-select:all}
.nva-sus .sus-btns{display:flex;gap:6px;margin-top:8px;flex-wrap:wrap}
.nva-sus .sus-btns button{flex:1 1 130px;min-height:38px;border-radius:10px;border:1px solid rgba(156,187,255,.55);background:rgba(59,103,236,.35);color:#fff;font:inherit;font-weight:700;font-size:.86rem;cursor:pointer;padding:6px 8px}
.nva-sus .sus-btns button.sec{background:rgba(255,255,255,.06);border-color:rgba(233,238,250,.25)}
.nva-sus .sus-ojo{border:1px solid rgba(255,216,102,.5);background:rgba(255,216,102,.1);color:#FFD866;border-radius:10px;padding:8px 10px;margin:0 0 10px;font-size:.86rem}
.nva-sus details{border-top:1px solid rgba(233,238,250,.12);padding:8px 0}
.nva-sus summary{cursor:pointer;font-weight:800}
.nva-sus ol{margin:8px 0 2px;padding-left:22px}
.nva-sus li{margin:3px 0}
.nva-sus .sus-pie{font-size:.8rem;opacity:.8;margin-top:8px}
.nva-sus a{color:#9CBBFF}
.nva-sus-fondo{position:fixed;inset:0;z-index:9999;background:rgba(4,10,30,.72);display:flex;align-items:center;justify-content:center;padding:14px}
.nva-sus-caja{width:100%;max-width:480px;max-height:92vh;overflow:auto;background:linear-gradient(180deg,#1A3278,#132662);border:1px solid rgba(233,238,250,.18);border-radius:18px;padding:16px;color:#E9EEFA;box-shadow:0 20px 60px rgba(0,0,0,.5)}
.nva-sus-caja h2{margin:0 0 10px;font-size:1.1rem}
.nva-sus-cerrar{display:block;width:100%;margin-top:12px;min-height:42px;border-radius:12px;border:1px solid rgba(233,238,250,.25);background:rgba(255,255,255,.08);color:#fff;font:inherit;font-weight:800;cursor:pointer}`;
    document.head.appendChild(s);
  }

  async function copiar(texto, boton) {
    let ok = false;
    try { await navigator.clipboard.writeText(texto); ok = true; } catch (e) {
      const t = document.createElement("textarea");
      t.value = texto; t.style.position = "fixed"; t.style.opacity = "0";
      document.body.appendChild(t); t.select();
      try { ok = document.execCommand("copy"); } catch (e2) {}
      t.remove();
    }
    if (boton) {
      const antes = boton.dataset.txt || boton.textContent;
      boton.dataset.txt = antes;
      boton.textContent = ok ? "✔ Copiado" : "Mantén pulsado el enlace para copiarlo";
      setTimeout(() => { boton.textContent = antes; }, 2500);
    }
  }
  // Abre la app de calendario del dispositivo con la suscripción ya puesta
  function abrirEnCalendario(url) {
    const webcal = url.replace(/^https?:/, "webcal:");
    if (ANDROID) window.open("https://calendar.google.com/calendar/render?cid=" + encodeURIComponent(webcal), "_blank", "noopener");
    else location.href = webcal;
  }

  function tarjeta(c) {
    return `<div class="sus-cal">
        <div class="sus-nom">📅 ${esc(c.nombre)}</div>
        <input class="sus-url" type="text" readonly value="${esc(c.url)}" aria-label="Enlace del calendario ${esc(c.nombre)}">
        <div class="sus-btns">
          <button type="button" data-sus="copiar" data-id="${esc(c.id)}">📋 Copiar enlace</button>
          <button type="button" class="sec" data-sus="abrir" data-id="${esc(c.id)}">📲 ${ANDROID ? "Abrir en Google Calendar" : APPLE ? "Abrir en Calendario" : "Abrir en mi calendario"}</button>
        </div></div>`;
  }

  function contenido(calendarios, elegidos) {
    estilos();
    const nodo = document.createElement("div");
    nodo.className = "nva-sus";
    const marcados = new Set(elegidos.filter(id => calendarios.some(c => c.id === id)));
    const conLista = calendarios.length > 1;
    nodo.innerHTML = `
      <p>Con la <b>suscripción</b> tu calendario se actualiza solo: si un partido cambia de día, de hora o de campo, se mueve, y si se anula, se marca. No hace falta volver a descargar nada.</p>
      <div class="sus-ojo">⚠️ Si antes importaste un archivo .ics, borra esos partidos (o ese calendario) para que no salgan repetidos.</div>
      ${conLista ? `<div class="sus-tit">1. Marca los equipos que quieras</div>
      <div class="sus-lista">${calendarios.map(c => `<label class="sus-opc"><input type="checkbox" value="${esc(c.id)}"${marcados.has(c.id) ? " checked" : ""}><span>${esc(c.nombre)}</span></label>`).join("")}</div>
      <div class="sus-tit">2. Suscríbete a cada uno</div>` : ""}
      <div class="sus-enlaces"></div>
      <details name="nvaSus" open>
        <summary>Outlook en el navegador o el nuevo Outlook</summary>
        <ol>
          <li>Pulsa <b>📋 Copiar enlace</b>.</li>
          <li>Abre <a href="https://outlook.live.com/calendar/" target="_blank" rel="noopener">Outlook</a> (outlook.com, Hotmail o Microsoft 365) y ve a <b>Calendario</b>.</li>
          <li>Pulsa <b>Agregar calendario</b> (en el panel de la izquierda).</li>
          <li>Elige <b>Suscribirse desde la web</b>.</li>
          <li>Pega el enlace, ponle un nombre (por ejemplo el del equipo) y pulsa <b>Importar</b>.</li>
        </ol>
      </details>
      <details name="nvaSus">
        <summary>Outlook clásico del ordenador (Windows)</summary>
        <ol>
          <li>Pulsa <b>📋 Copiar enlace</b>.</li>
          <li>En Outlook ve a <b>Calendario</b> y, en la pestaña <b>Inicio</b>, pulsa <b>Agregar calendario › Desde Internet…</b></li>
          <li>Pega el enlace y pulsa <b>Aceptar</b>.</li>
          <li>Cuando pregunte si quieres agregar el calendario y suscribirte, pulsa <b>Sí</b>.</li>
        </ol>
      </details>
      <details name="nvaSus">
        <summary>Outlook en el móvil</summary>
        <ol>
          <li>La app de Outlook del móvil no deja suscribirse desde ella.</li>
          <li>Hazlo una vez en el navegador, con la misma cuenta, siguiendo los pasos de «Outlook en el navegador».</li>
          <li>El calendario aparecerá solo en la app del móvil (en el menú de calendarios, actívalo si no se ve).</li>
        </ol>
      </details>
      <details name="nvaSus">
        <summary>Google Calendar</summary>
        <ol>
          <li><b>En Android:</b> pulsa <b>📲 Abrir en Google Calendar</b> y luego <b>Añadir</b>.</li>
          <li><b>En el ordenador:</b> copia el enlace, abre <a href="https://calendar.google.com/" target="_blank" rel="noopener">calendar.google.com</a>, pulsa <b>+</b> junto a «Otros calendarios» › <b>Desde URL</b>, pega el enlace y pulsa <b>Añadir calendario</b>.</li>
          <li>Si en el móvil no aparece: app Google Calendar › Ajustes › el calendario nuevo › activa <b>Sincronizar</b>.</li>
        </ol>
      </details>
      <details name="nvaSus">
        <summary>iPhone, iPad o Mac</summary>
        <ol>
          <li>Pulsa <b>📲 Abrir en Calendario</b> y luego <b>Suscribirse</b>.</li>
          <li>Si no se abre: copia el enlace y ve a <b>Ajustes › Calendario › Cuentas › Añadir cuenta › Otra › Añadir calendario suscrito</b>, pega el enlace y pulsa <b>Siguiente</b> y <b>Guardar</b>.</li>
        </ol>
      </details>
      <p class="sus-pie">Los cambios no llegan al instante: el club publica los partidos a las 08:15, 14:15 y 21:15, Outlook revisa el calendario cada pocas horas y Google puede tardar hasta un día.</p>`;
    const caja = nodo.querySelector(".sus-enlaces");
    function pintarEnlaces() {
      const lista = conLista ? calendarios.filter(c => marcados.has(c.id)) : calendarios;
      caja.innerHTML = !lista.length ? `<p class="sus-vacio">Marca uno o varios equipos y aquí saldrá su enlace.</p>`
        : lista.map(tarjeta).join("") + (lista.length > 1 ? `<p class="sus-vacio">Cada equipo llega como un calendario aparte, con su nombre (puedes darle un color a cada uno): repite los pasos con cada enlace.</p>` : "");
      caja.querySelectorAll(".sus-url").forEach(i => i.addEventListener("focus", () => i.select()));
    }
    nodo.querySelectorAll(".sus-opc input").forEach(inp => inp.addEventListener("change", () => {
      if (inp.checked) marcados.add(inp.value); else marcados.delete(inp.value);
      pintarEnlaces();
    }));
    pintarEnlaces();
    nodo.addEventListener("click", e => {
      const b = e.target.closest("[data-sus]");
      if (!b) return;
      const c = calendarios.find(x => x.id === b.dataset.id);
      if (!c) return;
      if (b.dataset.sus === "copiar") copiar(c.url, b);
      else abrirEnCalendario(c.url);
    });
    return nodo;
  }

  // Ventana propia (página pública, que no tiene las ventanas de la app)
  function ventanaPropia(nodo) {
    const fondo = document.createElement("div");
    fondo.className = "nva-sus-fondo";
    fondo.setAttribute("role", "dialog");
    fondo.setAttribute("aria-modal", "true");
    fondo.setAttribute("aria-label", "Suscribirse al calendario");
    const caja = document.createElement("div");
    caja.className = "nva-sus-caja";
    caja.innerHTML = "<h2>📲 Suscribirse al calendario</h2>";
    caja.appendChild(nodo);
    const cerrarBtn = document.createElement("button");
    cerrarBtn.type = "button"; cerrarBtn.className = "nva-sus-cerrar"; cerrarBtn.textContent = "Cerrar";
    caja.appendChild(cerrarBtn);
    fondo.appendChild(caja);
    const previo = document.activeElement;
    const cerrar = () => { fondo.remove(); document.removeEventListener("keydown", tecla); document.body.style.overflow = ""; if (previo && previo.focus) previo.focus(); };
    const tecla = (e) => { if (e.key === "Escape") cerrar(); };
    fondo.addEventListener("click", e => { if (e.target === fondo) cerrar(); });
    cerrarBtn.addEventListener("click", cerrar);
    document.addEventListener("keydown", tecla);
    document.body.appendChild(fondo);
    document.body.style.overflow = "hidden";
    cerrarBtn.focus({ preventScroll: true });
    caja.scrollTop = 0;
  }

  // opc: { calendarios: [{ id, nombre, url }], elegidos: [id] } (o directamente la lista de calendarios)
  window.nvaSuscribirCalendario = function (opc) {
    if (Array.isArray(opc)) opc = { calendarios: opc };
    const lista = ((opc && opc.calendarios) || []).filter(c => c && c.url).map((c, i) => Object.assign({ id: "cal" + i }, c));
    if (!lista.length) return;
    const nodo = contenido(lista, (opc && opc.elegidos) || []);
    if (typeof window.nvaAviso === "function") window.nvaAviso("", { titulo: "📲 Suscribirse al calendario", nodo, si: "Cerrar" });
    else ventanaPropia(nodo);
  };
})();
