-- =====================================================================
-- Los partidos del calendario los lee cualquier usuario activo
--
-- El Reporte Kilometraje (y el registro de partido de cada equipo) sacan
-- los partidos de CalendarioPartidos.json. Hasta ahora solo lo podía leer
-- quien tuviera «Ver» o «Editar» en la sección «Calendario de partidos».
-- Un entrenador sin esa sección no recibía ningún partido: su kilometraje
-- salía vacío (en el móvil del propietario sí salían).
--
-- Ahora CalendarioPartidos.json lo lee cualquier usuario activo, igual que
-- Horarios.json y los escudos. Son los mismos datos que ya enseña la página
-- pública de partidos. Escribirlo sigue igual (solo con «Editar»).
-- Se puede ejecutar más de una vez.
-- =====================================================================

create or replace function public.puede_leer(p_ruta text)
returns boolean
language sql stable security definer set search_path = public as $$
  select case
           when p_ruta in ('Historial/avisos.json', 'Horarios.json', 'CalendarioPartidos.json') or p_ruta like 'Escudos/%'
             then exists (select 1 from public.perfiles where id = auth.uid() and activo)
           else public.acceso_menu(split_part(public.menu_de_ruta(p_ruta), '.', 1)) in ('lectura', 'escritura')
         end
$$;
