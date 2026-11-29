-- =====================================================================
-- «PDFs Resultados en Drive» vuelve de «Entrenamientos y Partidos» a
-- «Dirección NVA», al final (debajo de «Control de registros»).
--
-- · Nueva subsección direccion.drive; cada rol conserva el nivel propio
--   que tenía en informes.drive (— / Ver / Editar).
-- · Como en toda subsección, el nivel efectivo es el menor entre el suyo y
--   el de su sección: ahora manda «Dirección NVA» en lugar de
--   «Entrenamientos y Partidos».
-- · Sus datos (DrivePDFs/) pasan a depender de direccion.drive, así que
--   «Actualizar vínculos» y «Programar Autom.» los cambia quien pueda
--   editar esta subsección.
-- =====================================================================

insert into public.menus (id, nombre, orden, padre) values
  ('direccion.drive', 'PDFs Resultados en Drive', 66, 'direccion')
on conflict (id) do update set nombre = excluded.nombre, orden = excluded.orden, padre = excluded.padre;

insert into public.permisos_rol (rol, menu, acceso)
select pr.rol, 'direccion.drive', pr.acceso
from public.permisos_rol pr
where pr.menu = 'informes.drive'
on conflict (rol, menu) do update set acceso = excluded.acceso;

insert into public.rutas_menu (prefijo, menu) values
  ('DrivePDFs/', 'direccion.drive')
on conflict (prefijo) do update set menu = excluded.menu;

delete from public.menus where id = 'informes.drive';   -- borra también sus permisos
