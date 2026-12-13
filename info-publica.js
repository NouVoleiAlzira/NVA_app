// =====================================================================
//  DIRECCIÓN NVA › INFO DE LA PÁGINA PÚBLICA
//  Botones del menú «ℹ️ Info» de la página pública de partidos
//  (partidos/): cada botón abre una imagen o un PDF.
//  - Se guarda en la carpeta Info/:
//      Info/info.json             { version, actualizado, botones: [{ id, titulo, icono, tipo, archivo }] }
//      Info/archivos/<id>-<t>.<ext>  la imagen (jpg/png/webp) o el PDF
//      Info/publicado.json        copia de lo anterior al pulsar «Publicar ahora»
//    Cada archivo nuevo lleva otro nombre: la tarea de la página pública
//    solo descarga los que aún no tiene (no gasta Supabase de más).
//  - «visible»: el interruptor de arriba muestra u oculta el botón ℹ️.
//  - La tarea .github/workflows/pagina-publica.yml copia Info/publicado.json
//    a partidos/info/. Solo cambia al pulsar «Publicar ahora» (Vic, 2026-12-13):
//    las ejecuciones de las 8:15, 14:15 y 21:15 publican la misma copia.
//  - La primera vez ofrece crear «Señales arbitrales» y «Normas básicas»
//    con las imágenes de info-inicial/.
//  Usa de app.js: ghSettings, utf8_to_b64, b64_to_utf8, escapeHtml.
//  Usa de anulaciones.js: nvaActualizarPaginaPublica.
// =====================================================================
(function () {
  "use strict";

  const INFO_FILE = "Info/info.json";
  const PUBLICADO = "Info/publicado.json";
  const DIR = "Info/archivos";
  const MAX_LADO = 2000;               // px del lado mayor de una imagen
  const MAX_IMG = 1.5 * 1024 * 1024;   // una imagen más grande se recomprime
  const MAX_PDF = 15 * 1024 * 1024;    // PDF: como mucho 15 MB
  const INICIALES = [
    { titulo: "Señales arbitrales", icono: "🧑‍⚖️", url: "info-inicial/senales-arbitrales.jpg" },
    { titulo: "Normas básicas", icono: "📘", url: "info-inicial/normas-basicas.jpg" }
  ];

  const esc = (s) => escapeHtml(String(s == null ? "" : s));
  const $ = (id) => document.getElementById(id);
  const api = (ruta) => `https://api.github.com/repos/${ghSettings.user}/${ghSettings.repo}/contents/${ruta.split("/").map(encodeURIComponent).join("/")}`;
  const uid = () => "i" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const puedeEditar = () => !window.nva || !window.nva.perfil || window.nva.acceso("direccion.info") === "escritura";

  let datos = null;       // null = aún no existe Info/info.json
  let sha = "";           // versión de Info/info.json leída
  let editando = null;    // null = cerrado · {} = nuevo · { id… } = modificar
  let elegido = null;     // { b64, ext, tipo, nombre } del archivo elegido en el formulario
  let ocupado = false;
  let publicado = null;   // huella de lo publicado (null = nunca)
  const miniaturas = {};  // ruta -> URL blob (para ver la imagen)

  function normalizar(d) {
    const out = { version: 1, actualizado: String((d && d.actualizado) || ""), visible: !(d && d.visible === false), botones: [] };
    ((d && Array.isArray(d.botones)) ? d.botones : []).forEach(b => {
      if (!b || !b.titulo || !b.archivo) return;
      out.botones.push({ id: String(b.id || uid()), titulo: String(b.titulo).slice(0, 60), icono: String(b.icono || "").slice(0, 8),
        tipo: b.tipo === "pdf" ? "pdf" : "imagen", archivo: String(b.archivo), mostrar: b.mostrar !== false });
    });
    return out;
  }

  // ---------- Lectura y guardado ----------
  async function leer() {
    const r = await fetch(api(INFO_FILE), { cache: "no-store" });
    if (r.status === 404) { datos = null; sha = ""; return; }
    if (!r.ok) throw new Error(`No se pudo leer la Info (${r.status})`);
    const j = await r.json();
    sha = j.sha || "";
    datos = normalizar(JSON.parse(b64_to_utf8(j.content || "")));
    publicado = null;
    try {
      const rp = await fetch(api(PUBLICADO), { cache: "no-store" });
      if (rp.ok) publicado = huella(normalizar(JSON.parse(b64_to_utf8((await rp.json()).content || ""))));
    } catch (e) { /* sin copia publicada */ }
  }
  const huella = (d) => JSON.stringify({ v: d.visible, b: d.botones.map(b => [b.titulo, b.icono, b.tipo, b.archivo, b.mostrar !== false]) });
  const sinPublicar = () => !!datos && huella(datos) !== publicado;

  async function mensajeError(r, que) {
    if (r.status === 403) return `No tienes permiso para cambiar la Info de la página pública. Si eres el propietario, falta ejecutar en Supabase el SQL 20261213000001_info_pagina_publica.sql.`;
    let m = ""; try { m = (await r.json()).message || ""; } catch (e) {}
    return `No se pudo guardar ${que}${m ? ": " + m : ` (${r.status})`}.`;
  }

  async function guardarJson() {
    datos.actualizado = new Date().toISOString();
    const cuerpo = { message: "Info de la página pública", content: utf8_to_b64(JSON.stringify(datos, null, 2)), ...(sha && { sha }) };
    const r = await fetch(api(INFO_FILE), { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
    if (!r.ok) throw new Error(await mensajeError(r, "la lista de botones"));
    sha = ((await r.json()).content || {}).sha || "";
  }

  // «Publicar ahora»: copia la Info a Info/publicado.json y relanza la tarea de la página pública
  async function publicar(boton) {
    if (!datos) { nvaAviso("Todavía no hay Info que publicar."); return; }
    await conOcupado("Publicando…", async () => {
      let shaP = "";
      try { const g = await fetch(api(PUBLICADO), { cache: "no-store" }); if (g.ok) shaP = (await g.json()).sha || ""; } catch (e) {}
      const copia = { version: 1, publicado: new Date().toISOString(), visible: datos.visible, botones: datos.botones };
      const r = await fetch(api(PUBLICADO), { method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Publicar la Info", content: utf8_to_b64(JSON.stringify(copia, null, 2)), ...(shaP && { sha: shaP }) }) });
      if (!r.ok) throw new Error(await mensajeError(r, "la Info publicada"));
      publicado = huella(datos);
      pintar(); setEstado("");
    });
    if (publicado === huella(datos) && window.nvaActualizarPaginaPublica) await window.nvaActualizarPaginaPublica(boton);
  }

  async function subirArchivo(ruta, b64) {
    const r = await fetch(api(ruta), { method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Info " + ruta, content: b64 }) });
    if (!r.ok) throw new Error(await mensajeError(r, "el archivo"));
  }

  async function borrarArchivo(ruta) {
    try { await fetch(api(ruta), { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: "Borrar " + ruta }) }); }
    catch (e) { console.warn("Info: no se pudo borrar", ruta, e); }
  }

  // ---------- Archivos: imagen (se reduce si es muy grande) o PDF ----------
  const aDataUrl = (blob) => new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = mal; r.readAsDataURL(blob); });
  const medidas = (url) => new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => mal(new Error("La imagen no se puede leer")); i.src = url; });

  async function preparar(blob, nombre) {
    const tipo = blob.type || "";
    const ext0 = (String(nombre || "").split(".").pop() || "").toLowerCase();
    if (tipo === "application/pdf" || ext0 === "pdf") {
      if (blob.size > MAX_PDF) throw new Error("El PDF es demasiado grande (máximo 15 MB).");
      return { b64: (await aDataUrl(blob)).split(",")[1], ext: "pdf", tipo: "pdf", nombre };
    }
    if (!/^image\//.test(tipo) && !/^(jpe?g|png|webp|gif)$/.test(ext0)) throw new Error("Elige una imagen (JPG, PNG o WebP) o un PDF.");
    const url = await aDataUrl(blob);
    const img = await medidas(url);
    const lado = Math.max(img.naturalWidth, img.naturalHeight);
    const ext = /jpe?g/.test(tipo) || /^jpe?g$/.test(ext0) ? "jpg" : /png/.test(tipo) || ext0 === "png" ? "png" : /webp/.test(tipo) || ext0 === "webp" ? "webp" : "";
    if (ext && lado <= MAX_LADO && blob.size <= MAX_IMG) return { b64: url.split(",")[1], ext, tipo: "imagen", nombre };
    // Demasiado grande (o GIF): JPG de 2000 px como mucho
    const k = Math.min(1, MAX_LADO / lado);
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    return { b64: c.toDataURL("image/jpeg", 0.86).split(",")[1], ext: "jpg", tipo: "imagen", nombre };
  }

  // ---------- Ventana ----------
  function crearVentana() {
    const m = document.createElement("div");
    m.className = "modal-backdrop"; m.id = "modalInfoPublica";
    m.addEventListener("click", ev => { if (ev.target === m) window.closeInfoPublica(); });
    m.innerHTML = `
      <div class="modal-box ip-box">
        <div class="modal-header">
          <div class="modal-title">ℹ️ Info de la página pública</div>
          <button class="btn-close-modal" onclick="closeInfoPublica()" aria-label="Cerrar">✕</button>
        </div>
        <label class="ip-switch" id="ipVisibleFila"><span><b>Mostrar el botón ℹ️ en la página pública</b><small id="ipVisibleTxt"></small></span>
          <input type="checkbox" id="ipVisible" role="switch"><span class="ip-sw" aria-hidden="true"></span></label>
        <p class="ip-txt">Botones del menú <b>ℹ️</b> de la página pública. Cada botón abre una imagen o un PDF.</p>
        <div id="ipLista"></div>
        <div id="ipForm"></div>
        <div class="ip-estado" id="ipEstado" aria-live="polite"></div>
        <button class="btn-pdf-mode2" id="ipPublicar" style="margin:10px 0 0;">🔄 Publicar ahora en la página pública</button>
        <p class="ip-nota" id="ipPendiente"></p>
        <input type="file" id="ipArchivo" accept="image/*,application/pdf,.pdf" style="display:none">
      </div>`;
    document.body.appendChild(m);
    m.addEventListener("click", ev => { if (trasArrastre) { ev.preventDefault(); ev.stopPropagation(); return; } alPulsar(ev); }, true);
    const lista = m.querySelector("#ipLista");
    lista.addEventListener("pointerdown", alBajar);
    lista.addEventListener("pointermove", alMover);
    lista.addEventListener("pointerup", alSoltar);
    lista.addEventListener("pointercancel", alSoltar);
    // Mientras se arrastra, el dedo no desplaza la ventana
    lista.addEventListener("touchmove", ev => { if (arr) ev.preventDefault(); }, { passive: false });
    lista.addEventListener("contextmenu", ev => { if (inicio || arr) ev.preventDefault(); });
    $("ipArchivo").addEventListener("change", alElegirArchivo);
    $("ipPublicar").addEventListener("click", ev => publicar(ev.currentTarget));
    $("ipVisible").addEventListener("change", cambiarVisible);
    return m;
  }

  function setEstado(t) { const n = $("ipEstado"); if (n) n.textContent = t || ""; }

  function pintar() {
    const lista = $("ipLista"), form = $("ipForm");
    if (!lista) return;
    const edita = puedeEditar();
    $("ipPublicar").hidden = !edita;
    const vis = !datos || datos.visible;
    $("ipVisible").checked = vis; $("ipVisible").disabled = !edita || !datos;
    $("ipVisibleTxt").textContent = !datos ? "Crea primero los botones" : vis ? "Visible para las familias" : "Oculto: no sale en la página pública";
    const pend = $("ipPendiente");
    if (pend) {
      pend.className = "ip-nota" + (sinPublicar() ? " ip-pend" : "");
      pend.textContent = !datos ? "" : sinPublicar() ? "⚠️ Hay cambios sin publicar: no se verán en la página pública hasta que pulses «Publicar ahora»."
        : "✓ La página pública tiene esta Info. Los cambios solo se publican al pulsar «Publicar ahora».";
    }
    if (!datos || !datos.botones.length) {
      lista.innerHTML = `<p class="ip-vacio">Todavía no hay botones${datos ? "" : " (la Info no se ha creado aún)"}.</p>
        ${edita ? `<button class="btn-pdf-mode2" data-a="iniciales" style="margin-bottom:10px;">✨ Crear «Señales arbitrales» y «Normas básicas»</button>` : ""}`;
    } else {
      lista.innerHTML = (edita && datos.botones.length > 1 ? `<p class="ip-ayuda">Mantén pulsado un botón y arrástralo para cambiar el orden.</p>` : "") + datos.botones.map((b, i) => `
        <div class="ip-fila${b.mostrar === false ? " ip-oculta" : ""}" data-id="${esc(b.id)}">
          <label class="ip-check" title="Mostrar en el menú Info"><input type="checkbox" data-a="mostrar" ${b.mostrar === false ? "" : "checked"} ${edita ? "" : "disabled"} aria-label="Mostrar «${esc(b.titulo)}» en el menú Info"><span aria-hidden="true"></span></label>
          <button type="button" class="ip-ver" data-a="ver" title="Ver">${b.tipo === "imagen" && miniaturas[b.archivo]
            ? `<img src="${esc(miniaturas[b.archivo])}" alt="">` : `<span>${b.tipo === "pdf" ? "📄" : "🖼️"}</span>`}</button>
          <div class="ip-nom"><b>${esc(b.icono ? b.icono + " " : "")}${esc(b.titulo)}</b><small>${b.tipo === "pdf" ? "PDF" : "Imagen"}${b.mostrar === false ? " · no se muestra" : ""}</small></div>
          ${edita ? `<div class="ip-acc">
            <button type="button" data-a="editar" aria-label="Modificar">✏️</button>
            <button type="button" data-a="borrar" aria-label="Eliminar">🗑️</button>
          </div>` : ""}
        </div>`).join("");
    }
    if (!edita) { form.innerHTML = `<p class="ip-nota">Solo puedes ver la Info: para cambiarla hace falta «Editar» en esta sección.</p>`; return; }
    if (!editando) { form.innerHTML = `<button class="btn-pdf-mode" data-a="nuevo" style="margin:10px 0 0;">➕ Añadir botón</button>`; return; }
    const b = editando.id ? editando : null;
    form.innerHTML = `
      <div class="ip-form">
        <div class="ip-form-tit">${b ? "✏️ Modificar botón" : "➕ Nuevo botón"}</div>
        <label for="ipTitulo">Nombre del botón</label>
        <div class="ip-linea">
          <input type="text" id="ipIcono" class="app-input ip-icono" maxlength="8" placeholder="🏐" value="${esc(b ? b.icono : "")}" aria-label="Icono (opcional)">
          <input type="text" id="ipTitulo" class="app-input" maxlength="60" placeholder="Ej: Señales arbitrales" value="${esc(b ? b.titulo : "")}">
        </div>
        <label>Imagen o PDF</label>
        <button type="button" class="btn-pdf-mode" data-a="archivo" style="margin-bottom:4px;">📎 ${b ? "Cambiar el archivo" : "Elegir imagen o PDF"}</button>
        <div class="ip-elegido">${elegido ? "✓ " + esc(elegido.nombre || "Archivo elegido") : b ? "Se mantiene el archivo actual" : "Ningún archivo elegido"}</div>
        <div class="ip-linea" style="margin-top:10px;">
          <button type="button" class="btn-pdf-mode" data-a="cancelar" style="flex:1;margin:0;">Cancelar</button>
          <button type="button" class="btn-pdf-mode2" data-a="guardar" style="flex:1;margin:0;">💾 Guardar</button>
        </div>
      </div>`;
  }

  async function cargarMiniaturas() {
    if (!datos) return;
    await Promise.all(datos.botones.filter(b => b.tipo === "imagen" && !miniaturas[b.archivo]).map(async b => {
      try { miniaturas[b.archivo] = URL.createObjectURL(await bajar(b.archivo)); } catch (e) { /* sin miniatura */ }
    }));
  }
  // Descarga «raw»: la app guarda una copia en el dispositivo por versión (como los escudos)
  async function bajar(ruta) {
    const r = await fetch(api(ruta), { cache: "no-store", headers: { Accept: "application/vnd.github.raw" } });
    if (!r.ok) throw new Error("No se pudo abrir el archivo");
    return r.blob();
  }

  // ---------- Acciones ----------
  async function conOcupado(txt, fn) {
    if (ocupado) return;
    if (!navigator.onLine) { nvaAviso("Sin conexión: la Info de la página pública solo se puede cambiar con conexión."); return; }
    ocupado = true; setEstado(txt);
    try { await fn(); }
    catch (e) { console.error(e); setEstado(""); nvaAviso("❌ " + (e.message || e)); return; }
    finally { ocupado = false; }
  }

  async function alPulsar(ev) {
    const b = ev.target.closest("[data-a]");
    if (!b || b.disabled) return;
    const a = b.dataset.a;
    const fila = b.closest(".ip-fila");
    const i = fila && datos ? datos.botones.findIndex(x => x.id === fila.dataset.id) : -1;
    const bt = i >= 0 ? datos.botones[i] : null;
    if (a === "ver" && bt) return ver(bt);
    if (a === "nuevo") { editando = {}; elegido = null; pintar(); setTimeout(() => $("ipTitulo") && $("ipTitulo").focus(), 50); return; }
    if (a === "editar" && bt) { editando = Object.assign({}, bt); elegido = null; pintar(); return; }
    if (a === "cancelar") { editando = null; elegido = null; pintar(); return; }
    if (a === "archivo") { $("ipArchivo").value = ""; $("ipArchivo").click(); return; }
    if (a === "guardar") return guardarForm();
    if (a === "iniciales") return crearIniciales();
    if (a === "mostrar" && bt) {
      const si = b.checked;
      await conOcupado("Guardando…", async () => {
        bt.mostrar = si;
        try { await guardarJson(); } catch (e) { bt.mostrar = !si; pintar(); throw e; }
        pintar(); setEstado(`✓ «${bt.titulo}» ${si ? "se mostrará" : "no se mostrará"} en el menú Info. Pulsa «Publicar ahora» para que se vea el cambio.`);
      });
      return;
    }
    if (a === "borrar" && bt) {
      if (!await nvaConfirmar(`¿Eliminar el botón «${bt.titulo}» de la página pública?\n\nSe borra también su ${bt.tipo === "pdf" ? "PDF" : "imagen"}.`)) return;
      await conOcupado("Eliminando…", async () => {
        const viejo = datos.botones.slice();
        datos.botones.splice(i, 1);
        try { await guardarJson(); } catch (e) { datos.botones = viejo; pintar(); throw e; }
        await borrarArchivo(bt.archivo);
        if (editando && editando.id === bt.id) { editando = null; elegido = null; }
        pintar(); setEstado("✓ Botón eliminado. Pulsa «Publicar ahora» para quitarlo de la página pública.");
      });
    }
  }

  async function cambiarVisible(ev) {
    const si = ev.target.checked;
    if (!datos) { ev.target.checked = true; return; }
    await conOcupado("Guardando…", async () => {
      datos.visible = si;
      try { await guardarJson(); } catch (e) { datos.visible = !si; pintar(); throw e; }
      pintar(); setEstado(si ? "✓ Botón ℹ️ visible. Pulsa «Publicar ahora» para que salga." : "✓ Botón ℹ️ oculto. Pulsa «Publicar ahora» para quitarlo de la página pública.");
    });
  }

  // ---------- Ordenar: mantener pulsado un botón y arrastrarlo ----------
  const ESPERA = 350;   // ms pulsado antes de poder arrastrar
  let arr = null;       // { fila, filas, alturas, ini, y0, desde, hasta, id }
  let tPulsado = null, inicio = null, trasArrastre = false;

  function alBajar(ev) {
    const fila = ev.target.closest(".ip-fila");
    if (!fila || !puedeEditar() || ocupado || editando || ev.button > 0) return;
    if (ev.target.closest(".ip-check, .ip-acc")) return;
    if (!datos || datos.botones.length < 2) return;
    inicio = { x: ev.clientX, y: ev.clientY, fila, id: ev.pointerId };
    clearTimeout(tPulsado);
    tPulsado = setTimeout(() => empezar(ev.pointerId), ESPERA);
  }
  function empezar(pid) {
    if (!inicio) return;
    const filas = Array.from($("ipLista").querySelectorAll(".ip-fila"));
    const fila = inicio.fila, desde = filas.indexOf(fila);
    if (desde < 0) return;
    arr = { fila, filas, rects: filas.map(f => f.getBoundingClientRect()), y0: inicio.y, desde, hasta: desde };
    fila.classList.add("ip-arrastrando");
    $("ipLista").classList.add("ip-ordenando");
    try { fila.setPointerCapture(pid); } catch (e) {}
    if (navigator.vibrate) try { navigator.vibrate(15); } catch (e) {}
  }
  function alMover(ev) {
    if (!arr) {
      if (inicio && Math.hypot(ev.clientX - inicio.x, ev.clientY - inicio.y) > 8) { clearTimeout(tPulsado); inicio = null; }   // es un desplazamiento
      return;
    }
    ev.preventDefault();
    const dy = ev.clientY - arr.y0, r = arr.rects[arr.desde];
    arr.fila.style.transform = `translateY(${dy}px)`;
    const centro = r.top + r.height / 2 + dy;
    let hasta = arr.desde;
    arr.rects.forEach((q, k) => {
      if (k < arr.desde && centro < q.top + q.height / 2) hasta = Math.min(hasta, k);
      if (k > arr.desde && centro > q.top + q.height / 2) hasta = Math.max(hasta, k);
    });
    arr.hasta = hasta;
    const paso = r.height + 8;
    arr.filas.forEach((f, k) => {
      if (k === arr.desde) return;
      const mueve = arr.desde < hasta ? (k > arr.desde && k <= hasta ? -paso : 0) : (k >= hasta && k < arr.desde ? paso : 0);
      f.style.transform = mueve ? `translateY(${mueve}px)` : "";
    });
  }
  async function alSoltar() {
    clearTimeout(tPulsado); inicio = null;
    if (!arr) return;
    const { desde, hasta, filas } = arr;
    arr = null; trasArrastre = true; setTimeout(() => { trasArrastre = false; }, 50);
    filas.forEach(f => { f.style.transform = ""; f.classList.remove("ip-arrastrando"); });
    $("ipLista").classList.remove("ip-ordenando");
    if (desde === hasta) return;
    await conOcupado("Guardando el orden…", async () => {
      const viejo = datos.botones.slice();
      const [m] = datos.botones.splice(desde, 1);
      datos.botones.splice(hasta, 0, m);
      pintar();
      try { await guardarJson(); } catch (e) { datos.botones = viejo; pintar(); throw e; }
      setEstado("✓ Orden guardado. Pulsa «Publicar ahora» para verlo en la página pública.");
    });
  }

  async function alElegirArchivo(ev) {
    const f = ev.target.files && ev.target.files[0];
    if (!f) return;
    try { elegido = await preparar(f, f.name); }
    catch (e) { elegido = null; nvaAviso("❌ " + (e.message || e)); }
    // Sin nombre todavía: se propone el del archivo
    const tit = $("ipTitulo") ? $("ipTitulo").value : "", ico = $("ipIcono") ? $("ipIcono").value : "";
    pintar();
    if ($("ipIcono")) $("ipIcono").value = ico;
    if ($("ipTitulo")) $("ipTitulo").value = tit || (elegido ? String(f.name).replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim().slice(0, 60) : "");
  }

  async function guardarForm() {
    const titulo = ($("ipTitulo").value || "").trim();
    const icono = ($("ipIcono").value || "").trim();
    if (!titulo) { nvaAviso("Escribe el nombre del botón."); return; }
    const nuevo = !editando.id;
    if (nuevo && !elegido) { nvaAviso("Elige la imagen o el PDF que abrirá el botón."); return; }
    await conOcupado(elegido ? "Subiendo el archivo…" : "Guardando…", async () => {
      if (!datos) datos = normalizar({});
      const id = editando.id || uid();
      let archivo = editando.archivo || "", tipo = editando.tipo || "imagen", viejo = "";
      if (elegido) {
        viejo = archivo;
        archivo = `${DIR}/${id}-${Date.now().toString(36)}.${elegido.ext}`;
        tipo = elegido.tipo;
        await subirArchivo(archivo, elegido.b64);
      }
      const b = { id, titulo, icono, tipo, archivo };
      const antes = datos.botones.slice();
      const i = datos.botones.findIndex(x => x.id === id);
      if (i >= 0) datos.botones[i] = b; else datos.botones.push(b);
      setEstado("Guardando…");
      try { await guardarJson(); }
      catch (e) { datos.botones = antes; if (elegido) await borrarArchivo(archivo); throw e; }
      if (viejo && viejo !== archivo) await borrarArchivo(viejo);
      editando = null; elegido = null;
      await cargarMiniaturas();
      pintar(); setEstado(`✓ ${nuevo ? "Botón añadido" : "Botón modificado"}. Pulsa «Publicar ahora» para verlo en la página pública.`);
    });
  }

  async function crearIniciales() {
    await conOcupado("Creando los botones…", async () => {
      if (!datos) datos = normalizar({});
      const antes = datos.botones.slice(), subidos = [];
      try {
        for (const x of INICIALES) {
          const r = await fetch(x.url, { cache: "no-cache" });
          if (!r.ok) throw new Error("No se encuentra la imagen de «" + x.titulo + "»");
          const p = await preparar(await r.blob(), x.url);
          const id = uid();
          const archivo = `${DIR}/${id}-${Date.now().toString(36)}.${p.ext}`;
          await subirArchivo(archivo, p.b64);
          subidos.push(archivo);
          datos.botones.push({ id, titulo: x.titulo, icono: x.icono, tipo: p.tipo, archivo });
        }
        await guardarJson();
      } catch (e) {
        datos.botones = antes;
        for (const s of subidos) await borrarArchivo(s);
        throw e;
      }
      await cargarMiniaturas();
      pintar(); setEstado("✓ Botones creados. Pulsa «Publicar ahora» para verlos ya en la página pública.");
    });
  }

  async function ver(b) {
    // Se abre la ventana antes de descargar: el navegador no bloquea la pestaña nueva
    const w = window.open("", "_blank");
    try {
      const blob = await bajar(b.archivo);
      const url = URL.createObjectURL(blob.type ? blob : new Blob([blob], { type: b.tipo === "pdf" ? "application/pdf" : "image/jpeg" }));
      if (w) w.location.href = url; else location.href = url;
    } catch (e) { if (w) w.close(); nvaAviso("❌ " + (e.message || e)); }
  }

  // ---------- Abrir / cerrar ----------
  window.openInfoPublica = async function () {
    const m = $("modalInfoPublica") || crearVentana();
    editando = null; elegido = null;
    m.classList.add("active");
    $("ipLista").innerHTML = `<p class="ip-vacio">Cargando…</p>`; $("ipForm").innerHTML = ""; setEstado("");
    try { await leer(); }
    catch (e) { $("ipLista").innerHTML = `<p class="ip-vacio">No se ha podido leer la Info. ${esc(e.message || "")}</p>`; return; }
    pintar();
    await cargarMiniaturas();
    if (m.classList.contains("active") && !editando) pintar();
  };
  window.closeInfoPublica = function () {
    const m = $("modalInfoPublica");
    if (m) m.classList.remove("active");
    editando = null; elegido = null;
  };
})();
