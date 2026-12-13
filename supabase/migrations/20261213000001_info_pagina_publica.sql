-- =====================================================================
-- Dirección NVA › «Info de la página pública»
--
-- Botones del menú «Info» (ℹ️) de la página pública de partidos: cada
-- botón abre una imagen o un PDF (p. ej. «Señales arbitrales»).
-- Se guardan en la carpeta Info/:
--   Info/info.json            lista de botones (tabla archivos)
--   Info/archivos/<nombre>    las imágenes y PDF (Storage, bucket privado)
-- La tarea de la página pública (pagina-publica.yml) los copia a
-- partidos/info/ en GitHub Pages: las familias no leen nada de Supabase.
--
-- Nivel inicial de cada rol: el que tiene en «PDFs Resultados en Drive»
-- (también de Dirección NVA). Se cambia en Opciones › Permisos por rol.
-- Leer: como el resto de Dirección NVA (nivel de la sección).
-- =====================================================================

insert into public.menus (id, nombre, orden, padre) values
  ('direccion.info', 'Info de la página pública', 67, 'direccion')
on conflict (id) do update set nombre = excluded.nombre, orden = excluded.orden, padre = excluded.padre;

insert into public.permisos_rol (rol, menu, acceso)
select pr.rol, 'direccion.info', pr.acceso
from public.permisos_rol pr
where pr.menu = 'direccion.drive'
on conflict (rol, menu) do nothing;

insert into public.rutas_menu (prefijo, menu) values
  ('Info/', 'direccion.info')
on conflict (prefijo) do update set menu = excluded.menu;

-- Comprobación: debe salir una fila con «Info/ → direccion.info»
select prefijo, menu from public.rutas_menu where prefijo = 'Info/';
