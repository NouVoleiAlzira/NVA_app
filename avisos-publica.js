// =====================================================================
//  DIRECCIÓN NVA › INFO DE LA PÁGINA PÚBLICA › AVISOS
//  Avisos para las familias en la página pública de partidos (partidos/):
//  título + mensaje con texto enriquecido (negrita, cursiva, colores,
//  listas, enlaces…), para uno o varios equipos (o todo el club) y con
//  un periodo (desde - hasta, los dos días incluidos).
//  - En la página pública cada aviso sale UNA vez en una ventana al abrir
//    (a quien tiene ese equipo como favorito o elegido; a quien no ha
//    elegido equipo, todos) y queda en el menú ℹ️ › «Avisos» mientras dura
//    el periodo; con algún aviso activo el botón ℹ️ lleva un punto rojo.
//  - Se guarda en Info/avisos.json (misma carpeta y permiso que la Info,
//    «direccion.info»: no hace falta SQL):
//      { version, actualizado, avisos: [{ id, titulo, html, equipos: [teamKey], desde, hasta, imagen, cambiado }] }
//    equipos vacío = todo el club. imagen (opcional): Info/avisos/<id>-<t>.jpg|png|webp, una por
//    aviso, que sale debajo del texto (Vic, 2026-12-20: opción A). Cada imagen nueva lleva otro
//    nombre: la tarea solo descarga las que no tiene.
//  - La tarea .github/workflows/pagina-publica.yml lo publica en cada
//    ejecución (8:15, 14:15, 21:15) en partidos/avisos.json, con los ids de
//    equipo de la página y el HTML limpio. «Publicar ahora» la relanza ya.
//  Usa de app.js: ghSettings, utf8_to_b64, b64_to_utf8, escapeHtml, appData, getTeamKey.
//  Usa de anulaciones.js: nvaActualizarPaginaPublica.
// =====================================================================
(function () {
  "use strict";

  const FILE = "Info/avisos.json";
  const MAX_HTML = 20000;
  const DIR_IMG = "Info/avisos";
  const MAX_LADO = 1600;               // px del lado mayor de la imagen
  const MAX_IMG = 900 * 1024;          // una imagen más grande se recomprime
  // «Normal» se aplica como un color más (si no, al escribir se sigue con el último color elegido)
  // y al guardar se quita: ese texto queda sin color, con el de siempre.
  const NORMAL = "#E9EEFB";
  const COLORES = [[NORMAL, "Normal"], ["#F5C518", "Amarillo"], ["#FF5900", "Naranja"], ["#FF4D5E", "Rojo"], ["#34C784", "Verde"], ["#5AA9FF", "Azul"]];

  const esc = (s) => escapeHtml(String(s == null ? "" : s));
  const $ = (id) => document.getElementById(id);
  const api = (ruta) => `https://api.github.com/repos/${ghSettings.user}/${ghSettings.repo}/contents/${ruta.split("/").map(encodeURIComponent).join("/")}`;
  const uid = () => "a" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const puedeEditar = () => !window.nva || !window.nva.perfil || window.nva.acceso("direccion.info") === "escritura";
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const hoy = () => ymd(new Date());
  const sumar = (f, n) => { const d = new Date(f + "T12:00:00"); d.setDate(d.getDate() + n); return ymd(d); };
  const corta = (f) => { const d = new Date(f + "T12:00:00"); return `${["dom", "lun", "mar", "mié", "jue", "vie", "sáb"][d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`; };
  const fechaOk = (f) => /^\d{4}-\d{2}-\d{2}$/.test(String(f || ""));

  let datos = null;     // { avisos: [...] }
  let sha = "";
  let editando = null;  // null = cerrado · {} = nuevo · { id… } = modificar
  let ocupado = false;
  let imagen = null;    // en el formulario: { b64, ext, url } imagen nueva · "" quitada · null sin tocar
  const vistas = {};    // ruta -> URL blob (miniaturas)

  // ---------- Texto enriquecido: solo etiquetas sencillas y seguras ----------
  // (la tarea de la página pública vuelve a limpiarlo, y la página también)
  const ETIQ = { B: "b", STRONG: "b", I: "i", EM: "i", U: "u", S: "s", STRIKE: "s", DEL: "s", BR: "br", P: "p", DIV: "p",
    UL: "ul", OL: "ol", LI: "li", H1: "h3", H2: "h3", H3: "h3", H4: "h3", A: "a", SPAN: "span", FONT: "span", BLOCKQUOTE: "blockquote" };
  const FUERA = /^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|SVG|MATH|TEMPLATE|NOSCRIPT|TEXTAREA|TITLE|HEAD|SELECT|BUTTON|IMG|VIDEO|AUDIO|CANVAS|FORM|INPUT|META|LINK)$/;
  function colorDe(el) {
    let c = el.getAttribute("color") || (el.style && el.style.color) || "";
    c = String(c).trim();
    const m = c.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (m) c = "#" + [m[1], m[2], m[3]].map(x => Math.min(255, +x).toString(16).padStart(2, "0")).join("");
    c = /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(c) ? c.toUpperCase() : "";
    return c === NORMAL ? "" : c;
  }
  function enlace(h) {
    const v = String(h || "").replace(/[\u0000-\u0020\u007f]+/g, "");
    return /^(https?:|mailto:|tel:)/i.test(v) ? v : "";
  }
  function limpiar(html) {
    const t = document.createElement("template");
    t.innerHTML = String(html || "");
    const copiar = (de, a) => {
      de.childNodes.forEach(n => {
        if (n.nodeType === 3) { a.appendChild(document.createTextNode(n.nodeValue)); return; }
        if (n.nodeType !== 1) return;
        const tag = n.tagName.toUpperCase();
        if (FUERA.test(tag)) return;
        const nuevo = ETIQ[tag];
        if (!nuevo) { copiar(n, a); return; }
        let el;
        if (nuevo === "span") {
          const c = colorDe(n);
          if (!c) { copiar(n, a); return; }
          el = document.createElement("span"); el.style.color = c;
        } else if (nuevo === "a") {
          const h = enlace(n.getAttribute("href"));
          if (!h) { copiar(n, a); return; }
          el = document.createElement("a"); el.setAttribute("href", h); el.setAttribute("target", "_blank"); el.setAttribute("rel", "noopener");
        } else el = document.createElement(nuevo);
        // Negrita/colores hechos con estilos (p. ej. al pegar): se pasan a etiquetas
        if (nuevo !== "span" && nuevo !== "br") {
          const c = colorDe(n);
          if (c) { const s = document.createElement("span"); s.style.color = c; el.appendChild(s); copiar(n, s); a.appendChild(el); return; }
        }
        if (nuevo !== "br") copiar(n, el);
        a.appendChild(el);
      });
    };
    const caja = document.createElement("div");
    copiar(t.content, caja);
    return caja.innerHTML.replace(/(<br>\s*)+$/, "").trim();
  }
  const soloTexto = (html) => { const d = document.createElement("div"); d.innerHTML = html; return (d.textContent || "").replace(/\s+/g, " ").trim(); };

  // ---------- Equipos ----------
  function equipos() {
    try { return (appData.teams || []).map(t => getTeamKey(t)).filter(Boolean).sort((a, b) => a.localeCompare(b, "es")); } catch (e) { return []; }
  }
  const nombreEquipos = (l) => !l || !l.length ? "Todo el club" : l.length <= 2 ? l.join(", ") : `${l.slice(0, 2).join(", ")} y ${l.length - 2} más`;

  // ---------- Lectura y guardado ----------
  function normalizar(d) {
    const out = { version: 1, actualizado: String((d && d.actualizado) || ""), avisos: [] };
    ((d && Array.isArray(d.avisos)) ? d.avisos : []).forEach(a => {
      if (!a || !a.titulo || !fechaOk(a.desde) || !fechaOk(a.hasta)) return;
      out.avisos.push({ id: String(a.id || uid()), titulo: String(a.titulo).slice(0, 80), html: String(a.html || ""),
        equipos: Array.isArray(a.equipos) ? a.equipos.map(String) : [], desde: a.desde, hasta: a.hasta,
        imagen: /^Info\/avisos\/[^/]+\.(jpe?g|png|webp)$/i.test(a.imagen || "") ? a.imagen : "", cambiado: String(a.cambiado || "") });
    });
    return out;
  }
  async function leer() {
    const r = await fetch(api(FILE), { cache: "no-store" });
    if (r.status === 404) { datos = normalizar({}); sha = ""; return; }
    if (!r.ok) throw new Error(`No se pudieron leer los avisos (${r.status})`);
    const j = await r.json();
    sha = j.sha || "";
    datos = normalizar(JSON.parse(b64_to_utf8(j.content || "") || "{}"));
  }
  async function guardar() {
    datos.actualizado = new Date().toISOString();
    const cuerpo = { message: "Avisos de la página pública", content: utf8_to_b64(JSON.stringify(datos, null, 2)), ...(sha && { sha }) };
    const r = await fetch(api(FILE), { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
    if (!r.ok) {
      if (r.status === 403) throw new Error("No tienes permiso para cambiar los avisos de la página pública (hace falta «Editar» en Info de la página pública).");
      let m = ""; try { m = (await r.json()).message || ""; } catch (e) {}
      throw new Error(`No se pudieron guardar los avisos${m ? ": " + m : ` (${r.status})`}.`);
    }
    sha = ((await r.json()).content || {}).sha || "";
  }

  // ---------- Imagen del aviso ----------
  const aDataUrl = (blob) => new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = mal; r.readAsDataURL(blob); });
  const cargarImg = (url) => new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => mal(new Error("La imagen no se puede leer")); i.src = url; });
  async function prepararImagen(f) {
    const tipo = f.type || "", ext0 = (String(f.name || "").split(".").pop() || "").toLowerCase();
    if (!/^image\//.test(tipo) && !/^(jpe?g|png|webp|gif|heic)$/.test(ext0)) throw new Error("Elige una imagen (JPG, PNG o WebP).");
    const url = await aDataUrl(f);
    const img = await cargarImg(url);
    const lado = Math.max(img.naturalWidth, img.naturalHeight);
    const ext = /jpe?g/.test(tipo) ? "jpg" : /png/.test(tipo) ? "png" : /webp/.test(tipo) ? "webp" : "";
    if (ext && lado <= MAX_LADO && f.size <= MAX_IMG) return { b64: url.split(",")[1], ext, url };
    const k = Math.min(1, MAX_LADO / lado);
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    const jpg = c.toDataURL("image/jpeg", 0.85);
    return { b64: jpg.split(",")[1], ext: "jpg", url: jpg };
  }
  async function subirImagen(ruta, b64) {
    const r = await fetch(api(ruta), { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: "Aviso " + ruta, content: b64 }) });
    if (!r.ok) throw new Error(r.status === 403 ? "No tienes permiso para subir la imagen del aviso." : `No se pudo subir la imagen (${r.status}).`);
  }
  async function borrarImagen(ruta) {
    if (!ruta) return;
    try { await fetch(api(ruta), { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: "Borrar " + ruta }) }); }
    catch (e) { console.warn("Avisos: no se pudo borrar", ruta, e); }
  }
  async function vistaDe(ruta) {
    if (!ruta || vistas[ruta]) return vistas[ruta] || "";
    try {
      const r = await fetch(api(ruta), { cache: "no-store", headers: { Accept: "application/vnd.github.raw" } });
      if (r.ok) vistas[ruta] = URL.createObjectURL(await r.blob());
    } catch (e) { /* sin miniatura */ }
    return vistas[ruta] || "";
  }
  async function cargarVistas() {
    await Promise.all(datos.avisos.filter(a => a.imagen && !vistas[a.imagen]).map(a => vistaDe(a.imagen)));
  }
  async function alElegirImagen(ev) {
    const f = ev.target.files && ev.target.files[0];
    if (!f) return;
    try { imagen = await prepararImagen(f); }
    catch (e) { nvaAviso("❌ " + (e.message || e)); return; }
    pintarImagenForm();
  }
  function pintarImagenForm() {
    const caja = $("apImagen");
    if (!caja || !editando) return;
    const url = imagen ? imagen.url : imagen === "" ? "" : (editando.imagen ? vistas[editando.imagen] || "" : "");
    const hay = imagen ? true : imagen === "" ? false : !!editando.imagen;
    caja.innerHTML = hay
      ? `${url ? `<img src="${esc(url)}" alt="Imagen del aviso">` : `<div class="ip-vacio">🖼️ Imagen adjunta</div>`}
         <div class="ip-linea"><button type="button" class="btn-pdf-mode" data-a="imagen" style="flex:1;margin:0;">🔄 Cambiar imagen</button>
         <button type="button" class="btn-pdf-mode" data-a="sin-imagen" style="flex:1;margin:0;">🗑️ Quitar imagen</button></div>`
      : `<button type="button" class="btn-pdf-mode" data-a="imagen" style="margin:0;">📎 Adjuntar imagen</button>
         <p class="ip-nota" style="margin-top:4px;">Opcional. Sale debajo del texto y se puede ampliar.</p>`;
  }

  // ---------- Ventana ----------
  function crearVentana() {
    const m = document.createElement("div");
    m.className = "modal-backdrop"; m.id = "modalAvisosPublica";
    m.addEventListener("click", ev => { if (ev.target === m) window.closeAvisosPublica(); });
    m.innerHTML = `
      <div class="modal-box ip-box">
        <div class="modal-header">
          <div class="modal-title">📢 Avisos de la página pública</div>
          <button class="btn-close-modal" onclick="closeAvisosPublica()" aria-label="Cerrar">✕</button>
        </div>
        <p class="ip-txt">Cada aviso sale <b>una vez</b> en una ventana al abrir la página pública, a las familias de los equipos elegidos, y queda en <b>ℹ️ › Avisos</b> (con un punto rojo) mientras dura el periodo.</p>
        <div id="apLista"></div>
        <div id="apForm"></div>
        <div class="ip-estado" id="apEstado" aria-live="polite"></div>
        <button class="btn-pdf-mode2" id="apPublicar" style="margin:10px 0 0;">🔄 Publicar ahora en la página pública</button>
        <p class="ip-nota">Los avisos guardados se publican solos en la siguiente actualización de la página (8:15, 14:15 y 21:15). «Publicar ahora» lo hace ya.</p>
        <input type="file" id="apArchivo" accept="image/*" style="display:none">
      </div>`;
    document.body.appendChild(m);
    $("apArchivo").addEventListener("change", alElegirImagen);
    m.addEventListener("click", alPulsar);
    m.addEventListener("change", alCambiar);
    $("apPublicar").addEventListener("click", ev => publicar(ev.currentTarget));
    return m;
  }
  const setEstado = (t) => { const n = $("apEstado"); if (n) n.textContent = t || ""; };

  function estadoDe(a) {
    const h = hoy();
    if (a.hasta < h) return { t: "Terminado", c: "ap-fin" };
    if (a.desde > h) return { t: "Programado", c: "ap-prog" };
    return { t: "Activo", c: "ap-act" };
  }

  function pintar() {
    const lista = $("apLista"), form = $("apForm");
    if (!lista) return;
    const edita = puedeEditar();
    $("apPublicar").hidden = !edita;
    const orden = datos.avisos.slice().sort((a, b) => (b.desde + b.hasta).localeCompare(a.desde + a.hasta));
    lista.innerHTML = !orden.length ? `<p class="ip-vacio">Todavía no hay avisos.</p>` : orden.map(a => {
      const e = estadoDe(a), txt = soloTexto(a.html);
      return `<div class="ip-fila ap-fila${e.c === "ap-fin" ? " ip-oculta" : ""}" data-id="${esc(a.id)}">
        ${a.imagen ? `<div class="ip-ver ap-mini">${vistas[a.imagen] ? `<img src="${esc(vistas[a.imagen])}" alt="">` : "<span>🖼️</span>"}</div>` : ""}
        <div class="ip-nom"><b>${esc(a.titulo)}</b>
          <small><span class="ap-estado ${e.c}">${e.t}</span> ${esc(corta(a.desde))}${a.hasta !== a.desde ? " - " + esc(corta(a.hasta)) : ""} · ${esc(nombreEquipos(a.equipos))}</small>
          ${txt ? `<small class="ap-extracto">${esc(txt.slice(0, 110))}${txt.length > 110 ? "…" : ""}</small>` : ""}</div>
        ${edita ? `<div class="ip-acc"><button type="button" data-a="editar" aria-label="Modificar">✏️</button><button type="button" data-a="borrar" aria-label="Eliminar">🗑️</button></div>` : ""}
      </div>`;
    }).join("");
    if (!edita) { form.innerHTML = `<p class="ip-nota">Solo puedes ver los avisos: para cambiarlos hace falta «Editar» en Info de la página pública.</p>`; return; }
    if (!editando) { form.innerHTML = `<button class="btn-pdf-mode" data-a="nuevo" style="margin:10px 0 0;">➕ Nuevo aviso</button>`; return; }
    const a = editando, todos = !a.equipos || !a.equipos.length, eqs = equipos();
    form.innerHTML = `
      <div class="ip-form">
        <div class="ip-form-tit">${a.id ? "✏️ Modificar aviso" : "➕ Nuevo aviso"}</div>
        <label for="apTitulo">Título</label>
        <input type="text" id="apTitulo" class="app-input" maxlength="80" placeholder="Ej: Cambio de horario en Navidad" value="${esc(a.titulo || "")}">
        <label id="apMsgLbl">Mensaje</label>
        <div id="apEditor" class="ap-editor" contenteditable="true" role="textbox" aria-multiline="true" aria-labelledby="apMsgLbl" data-vacio="Escribe aquí el aviso…">${limpiar(a.html || "")}</div>
        <!-- Barra debajo del texto: el menú del sistema al seleccionar sale encima y la tapaba -->
        <div class="ap-barra" role="toolbar" aria-label="Formato del texto">
          <button type="button" data-f="bold" aria-label="Negrita" title="Negrita"><b>N</b></button>
          <button type="button" data-f="italic" aria-label="Cursiva" title="Cursiva"><i>C</i></button>
          <button type="button" data-f="underline" aria-label="Subrayado" title="Subrayado"><u>S</u></button>
          <button type="button" data-f="strikeThrough" aria-label="Tachado" title="Tachado"><s>T</s></button>
          <button type="button" data-f="titulo" aria-label="Título dentro del mensaje" title="Título">H</button>
          <button type="button" data-f="insertUnorderedList" aria-label="Lista con puntos" title="Lista">•≡</button>
          <button type="button" data-f="insertOrderedList" aria-label="Lista numerada" title="Lista numerada">1.</button>
          <button type="button" data-f="enlace" aria-label="Enlace" title="Enlace">🔗</button>
          <button type="button" data-f="limpiar" aria-label="Quitar formato" title="Quitar formato">⌫</button>
          <span class="ap-colores" role="group" aria-label="Color del texto">${COLORES.map(([c, n]) =>
            `<button type="button" data-color="${c}" aria-label="Color ${n}" title="${n}" style="--c:${c}"></button>`).join("")}</span>
        </div>
        <label>Imagen</label>
        <div id="apImagen" class="ap-imagen"></div>
        <div class="ip-linea" style="margin-top:6px;">
          <label style="flex:1;margin:0;">Desde<input type="date" id="apDesde" class="app-input" value="${esc(a.desde || hoy())}" style="margin:4px 0 0;"></label>
          <label style="flex:1;margin:0;">Hasta (incluido)<input type="date" id="apHasta" class="app-input" value="${esc(a.hasta || sumar(hoy(), 7))}" style="margin:4px 0 0;"></label>
        </div>
        <label>Equipos</label>
        <label class="anul-part ap-eq-todos"><input type="checkbox" id="apTodos"${todos ? " checked" : ""}><span><b>🏐 Todo el club</b></span></label>
        <div class="ap-equipos" id="apEquipos"${todos ? " hidden" : ""}>
          ${eqs.length ? eqs.map((t, i) => `<label class="anul-part"><input type="checkbox" data-eq="${i}"${!todos && a.equipos.indexOf(t) !== -1 ? " checked" : ""}><span><b>${esc(t)}</b></span></label>`).join("")
            : `<p class="ip-vacio">No hay equipos.</p>`}
        </div>
        <div class="ip-linea" style="margin-top:10px;">
          <button type="button" class="btn-pdf-mode" data-a="cancelar" style="flex:1;margin:0;">Cancelar</button>
          <button type="button" class="btn-pdf-mode2" data-a="guardar" style="flex:1;margin:0;">💾 Guardar</button>
        </div>
      </div>`;
    pintarImagenForm();
    const ed = $("apEditor");
    ed.addEventListener("paste", alPegar);
    // Que los botones de formato no quiten el foco del editor (y la selección)
    form.querySelector(".ap-barra").addEventListener("mousedown", ev => { if (ev.target.closest("button")) ev.preventDefault(); });
  }

  function alPegar(ev) {
    const cd = ev.clipboardData;
    if (!cd) return;
    ev.preventDefault();
    const html = cd.getData("text/html");
    if (html) document.execCommand("insertHTML", false, limpiar(html));
    else document.execCommand("insertText", false, cd.getData("text/plain") || "");
  }

  async function formato(f, color) {
    const ed = $("apEditor");
    if (!ed) return;
    ed.focus();
    try { document.execCommand("styleWithCSS", false, false); } catch (e) {}
    if (color !== undefined) { document.execCommand("foreColor", false, color || NORMAL); return; }
    if (f === "titulo") {
      const blq = String(document.queryCommandValue("formatBlock") || "").toLowerCase();
      document.execCommand("formatBlock", false, blq === "h3" ? "<p>" : "<h3>");
      return;
    }
    if (f === "limpiar") { document.execCommand("removeFormat", false, null); document.execCommand("unlink", false, null); return; }
    if (f === "enlace") {
      const sel = window.getSelection();
      const rango = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
      const url = await nvaPreguntar("Dirección del enlace (https://…):", "https://");
      if (!url) return;
      const limpio = enlace(/^[a-z]+:/i.test(url.trim()) ? url.trim() : "https://" + url.trim());
      if (!limpio || limpio === "https://") { nvaAviso("Esa dirección no vale. Escribe una que empiece por https://"); return; }
      ed.focus();
      if (rango) { sel.removeAllRanges(); sel.addRange(rango); }
      if (rango && !rango.collapsed) document.execCommand("createLink", false, limpio);
      else document.execCommand("insertHTML", false, `<a href="${esc(limpio)}">${esc(limpio)}</a>`);
      return;
    }
    document.execCommand(f, false, null);
  }

  // ---------- Acciones ----------
  async function conOcupado(txt, fn) {
    if (ocupado) return;
    if (!navigator.onLine) { nvaAviso("Sin conexión: los avisos de la página pública solo se pueden cambiar con conexión."); return; }
    ocupado = true; setEstado(txt);
    try { await fn(); }
    catch (e) { console.error(e); setEstado(""); nvaAviso("❌ " + (e.message || e)); }
    finally { ocupado = false; }
  }

  function alCambiar(ev) {
    if (ev.target.id === "apTodos") { const b = $("apEquipos"); if (b) b.hidden = ev.target.checked; }
  }

  async function alPulsar(ev) {
    const fb = ev.target.closest("[data-f],[data-color]");
    if (fb) { ev.preventDefault(); return formato(fb.dataset.f, fb.hasAttribute("data-color") ? fb.dataset.color : undefined); }
    const b = ev.target.closest("[data-a]");
    if (!b || b.disabled) return;
    const a = b.dataset.a;
    const fila = b.closest(".ap-fila");
    const av = fila ? datos.avisos.find(x => x.id === fila.dataset.id) : null;
    if (a === "imagen") { $("apArchivo").value = ""; $("apArchivo").click(); return; }
    if (a === "sin-imagen") { imagen = ""; pintarImagenForm(); return; }
    if (a === "nuevo") { editando = { equipos: [] }; imagen = null; pintar(); setTimeout(() => $("apTitulo") && $("apTitulo").focus(), 50); return; }
    if (a === "editar" && av) { editando = JSON.parse(JSON.stringify(av)); imagen = null; pintar(); $("apForm").scrollIntoView({ block: "nearest", behavior: "smooth" }); return; }
    if (a === "cancelar") { editando = null; imagen = null; pintar(); return; }
    if (a === "guardar") return guardarForm();
    if (a === "borrar" && av) {
      if (!await nvaConfirmar(`¿Eliminar el aviso «${av.titulo}»?\n\nDejará de verse en la página pública en la siguiente actualización.`)) return;
      await conOcupado("Eliminando…", async () => {
        const antes = datos.avisos.slice();
        datos.avisos = datos.avisos.filter(x => x.id !== av.id);
        try { await guardar(); } catch (e) { datos.avisos = antes; pintar(); throw e; }
        await borrarImagen(av.imagen);
        if (editando && editando.id === av.id) { editando = null; imagen = null; }
        pintar(); setEstado("✓ Aviso eliminado. Pulsa «Publicar ahora» para quitarlo ya de la página pública.");
      });
    }
  }

  async function guardarForm() {
    const titulo = ($("apTitulo").value || "").trim();
    const html = limpiar($("apEditor").innerHTML);
    const desde = $("apDesde").value, hasta = $("apHasta").value;
    const todos = $("apTodos").checked, eqs = equipos();
    const elegidos = todos ? [] : Array.from(document.querySelectorAll("#apEquipos input[data-eq]:checked")).map(i => eqs[+i.dataset.eq]).filter(Boolean);
    if (!titulo) { nvaAviso("Escribe el título del aviso."); return; }
    if (!soloTexto(html)) { nvaAviso("Escribe el mensaje del aviso."); return; }
    if (html.length > MAX_HTML) { nvaAviso("El mensaje es demasiado largo."); return; }
    if (!fechaOk(desde) || !fechaOk(hasta)) { nvaAviso("Elige las fechas «Desde» y «Hasta»."); return; }
    if (hasta < desde) { nvaAviso("La fecha «Hasta» no puede ser anterior a «Desde»."); return; }
    if (!todos && !elegidos.length) { nvaAviso("Elige al menos un equipo, o marca «Todo el club»."); return; }
    const nuevo = !editando.id;
    await conOcupado(imagen ? "Subiendo la imagen…" : "Guardando…", async () => {
      const id = editando.id || uid(), vieja = editando.imagen || "";
      let ruta = imagen === "" ? "" : vieja;
      if (imagen) {
        ruta = `${DIR_IMG}/${id}-${Date.now().toString(36)}.${imagen.ext}`;
        await subirImagen(ruta, imagen.b64);
        vistas[ruta] = imagen.url;
        setEstado("Guardando…");
      }
      const av = { id, titulo, html, equipos: elegidos, desde, hasta, imagen: ruta, cambiado: new Date().toISOString() };
      const antes = datos.avisos.slice();
      const i = datos.avisos.findIndex(x => x.id === av.id);
      if (i >= 0) datos.avisos[i] = av; else datos.avisos.push(av);
      try { await guardar(); }
      catch (e) { datos.avisos = antes; if (imagen) await borrarImagen(ruta); throw e; }
      if (vieja && vieja !== ruta) await borrarImagen(vieja);
      editando = null; imagen = null;
      pintar();
      setEstado(`✓ Aviso ${nuevo ? "creado" : "modificado"}. Saldrá en la siguiente actualización de la página, o pulsa «Publicar ahora».`);
    });
  }

  async function publicar(boton) {
    if (editando && !await nvaConfirmar("Hay un aviso a medias sin guardar: no se publicará. ¿Publicar igualmente lo que ya está guardado?", { si: "Publicar", no: "Volver" })) return;
    if (window.nvaActualizarPaginaPublica) await window.nvaActualizarPaginaPublica(boton);
  }

  // ---------- Abrir / cerrar ----------
  window.openAvisosPublica = async function () {
    const m = $("modalAvisosPublica") || crearVentana();
    editando = null; imagen = null;
    m.classList.add("active");
    $("apLista").innerHTML = `<p class="ip-vacio">Cargando…</p>`; $("apForm").innerHTML = ""; setEstado("");
    try { await leer(); }
    catch (e) { $("apLista").innerHTML = `<p class="ip-vacio">No se han podido leer los avisos. ${esc(e.message || "")}</p>`; return; }
    pintar();
    await cargarVistas();
    if (m.classList.contains("active")) { if (editando) pintarImagenForm(); else pintar(); }
  };
  window.closeAvisosPublica = function () {
    const m = $("modalAvisosPublica");
    if (m) m.classList.remove("active");
    editando = null; imagen = null;
  };
})();
