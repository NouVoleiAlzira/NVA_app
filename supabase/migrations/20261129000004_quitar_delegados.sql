-- =====================================================================
-- Quitar la Página de delegados y el rol «Delegado»
--
-- La Página de delegados se sustituye por la página pública de partidos
-- (partidos/, sin login). Este script deshace lo que añadieron
-- 20261121000001 … 20261121000005 (delegados).
--
-- QUÉ CAMBIA
--   1) Usuarios con rol «Delegado»: pasan a rol «Lectura» y se DESACTIVAN
--      (ya no pueden entrar). No se borra su cuenta: si hace falta, se
--      quitan del todo en Opciones › Usuarios y permisos › «Quitar usuario»,
--      o se reactivan marcando «Activo» (entonces verían la app como Lectura).
--   2) puede_leer() vuelve a ser la de antes de los delegados: ya nadie lee
--      configuracion.json, anulaciones, CalendarioPartidos.json, los PDF de
--      Calendarios/ ni DrivePDFs/enlaces.json «por ser delegado». Los demás
--      roles leen lo mismo que antes, según sus secciones.
--   3) Se borran de Permisos por rol la sección «Página de delegados» y sus
--      subsecciones (Calendario, Partidos, Clasificación, Cuadrante) y sus
--      permisos en todos los roles.
--   4) Se borra el rol «Delegado» (y sus permisos).
--
-- QUÉ NO SE BORRA
--   · Ningún dato del club: registros, partidos, anulaciones (con su motivo),
--     PDFs, escudos… siguen igual.
--   · La lista de delegados guardada en configuracion.json (nombres, correos y
--     equipos) la borra la app sola la próxima vez que el propietario abra
--     Opciones.
--
-- Al final sale la lista de usuarios que se han desactivado (si no había
-- ninguno, «No rows returned»). Todo se hace de una vez: si algo falla, no
-- cambia nada. Se puede ejecutar más de una vez.
-- =====================================================================

-- 1) Usuarios con rol Delegado → Lectura y desactivados
drop table if exists pg_temp.delegados_desactivados;
create temporary table delegados_desactivados as
  select id, nombre, email, activo as estaba_activo
    from public.perfiles where rol = 'delegado';

update public.perfiles
   set rol = 'lectura', activo = false, equipos = '{}'
 where rol = 'delegado';

-- 2) puede_leer: la misma de 20261115000003_escudos.sql
create or replace function public.puede_leer(p_ruta text)
returns boolean
language sql stable security definer set search_path = public as $$
  select case
           when p_ruta in ('Historial/avisos.json', 'Horarios.json') or p_ruta like 'Escudos/%'
             then exists (select 1 from public.perfiles where id = auth.uid() and activo)
           else public.acceso_menu(split_part(public.menu_de_ruta(p_ruta), '.', 1)) in ('lectura', 'escritura')
         end
$$;

-- 3) Sección «Página de delegados» y sus subsecciones (sus permisos se borran en cascada)
delete from public.menus where padre = 'delegados';
delete from public.menus where id = 'delegados';

-- 4) Rol «Delegado» (sus permisos se borran en cascada)
delete from public.roles where id = 'delegado';

select nombre, email, estaba_activo from delegados_desactivados order by nombre;
