/* =====================================================================
   Calendario de partidos › Calendario de encuentros para Outlook
   Solo suscripción: enlaces fijos de la página pública (partidos/ics/,
   los publica la tarea pagina-publica.yml 3 veces al día). Outlook, Google
   o el móvil revisan el enlace y mueven, cambian o anulan los partidos
   solos. La ventana (suscribir-calendario.js) deja marcar los equipos que
   se quieran y da los pasos para cada calendario.
   (La descarga de un .ics fijo se quitó: al reimportarlo, Outlook no
   borraba los partidos cambiados.)
   ===================================================================== */
(function () {
  "use strict";

  // calendarios.json: { club: "todo-el-club.ics", equipos: [{ clave, id, nombre, archivo }] }
  window.icsSuscribir = async function () {
    const base = new URL("partidos/ics/", document.baseURI);
    let indice = null;
    try {
      const r = await fetch(new URL("calendarios.json", base), { cache: "no-cache" });
      if (r.ok) indice = await r.json();
    } catch (e) {}
    if (!indice) { nvaAviso("❌ No se pudo leer la lista de calendarios de la página pública. Prueba otra vez en un momento."); return; }
    const cals = [{ id: "todo-el-club", nombre: "⭐ Todo el club", url: new URL(indice.club || "todo-el-club.ics", base).href }]
      .concat((indice.equipos || []).map(e => ({ id: e.id, nombre: e.nombre, url: new URL(e.archivo, base).href })));
    nvaSuscribirCalendario({ calendarios: cals, elegidos: [] });
  };
})();
