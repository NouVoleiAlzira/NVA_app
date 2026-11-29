-- =====================================================================
-- Seguridad (auditoría 2026-11-29)
--
-- 1) Rutas con «..»
--    Una ruta como 'registros/../.github/reels/supabase_sync.py' empieza por
--    'registros/', así que un entrenador podía guardarla. Las tareas de reels
--    (repositorio NVA_app_Data) bajan TODOS los archivos de la tabla al disco
--    con su ruta, así que ese archivo pisaba el programa de la tarea y se
--    ejecutaba con la clave secreta de Supabase. Ahora nadie (ni la app ni el
--    Storage) puede escribir rutas con «..», «.», «\», que empiecen por «/» o
--    con caracteres de control. El programa de las tareas también lo rechaza.
--
-- 2) Historial de cambios
--    anotar_historial() guardaba lo que mandara el usuario tal cual: se podía
--    poner otro autor y un «id» con código que se ejecutaba al abrir el
--    historial (botón «Deshacer»). Ahora el autor lo pone el servidor y el id
--    solo admite letras y números.
--
-- No cambia ningún permiso de los que ya se usan. Se puede ejecutar varias veces.
-- =====================================================================

create or replace function public.ruta_segura(p_ruta text)
returns boolean
language sql immutable as $$
  select p_ruta is not null
     and length(p_ruta) between 1 and 500
     and left(p_ruta, 1) <> '/'
     and position(E'\\' in p_ruta) = 0
     and p_ruta !~ '(^|/)\.\.?(/|$)'
     and p_ruta !~ '[[:cntrl:]]'
$$;

-- La misma función de antes (20261025000002) + ruta_segura()
create or replace function public.puede_escribir(p_ruta text, p_equipo text default null)
returns boolean
language sql stable security definer set search_path = public as $$
  select public.ruta_segura(p_ruta)
     and public.acceso_menu(public.menu_de_ruta(p_ruta)) = 'escritura'
     and (
       p_equipo is null
       or not exists (select 1 from public.perfiles p join public.roles r on r.id = p.rol
                       where p.id = auth.uid() and r.restringir_equipos)
       or p_equipo = any (public.mis_equipos())
     )
$$;

-- También frena a la clave secreta (tareas y funciones). «not valid»: no
-- revisa las filas que ya existen (ver la consulta del final).
alter table public.archivos drop constraint if exists archivos_ruta_segura;
alter table public.archivos add constraint archivos_ruta_segura check (public.ruta_segura(ruta)) not valid;

-- Historial: el autor lo pone el servidor y el id solo letras y números
create or replace function public.anotar_historial(p_mes text, p_items jsonb)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_ruta    text;
  v_items   jsonb;
  v_ids     text[];
  v_nuevos  jsonb;
  v_usuario text;
begin
  select case when coalesce(btrim(nombre), '') <> '' then nombre || ' (' || email || ')' else email end
    into v_usuario
    from public.perfiles where id = auth.uid() and activo;
  if v_usuario is null then
    raise exception 'No tienes permiso para anotar en el historial' using errcode = '42501';
  end if;
  if p_mes is null or p_mes !~ '^\d{4}-\d{2}$' then
    raise exception 'Mes no válido: %', p_mes using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 500 then
    raise exception 'Lista de acciones no válida' using errcode = '22023';
  end if;

  v_ruta := 'Historial/historial_' || p_mes || '.json';
  perform pg_advisory_xact_lock(hashtext(v_ruta));

  select coalesce(contenido::jsonb -> 'items', '[]'::jsonb) into v_items
    from public.archivos where ruta = v_ruta;
  v_items := coalesce(v_items, '[]'::jsonb);
  select coalesce(array_agg(e ->> 'id'), '{}') into v_ids from jsonb_array_elements(v_items) e;

  select coalesce(jsonb_agg(e || jsonb_build_object('usuario', v_usuario)), '[]'::jsonb) into v_nuevos
    from (select distinct on (e ->> 'id') e
            from jsonb_array_elements(p_items) e
           where jsonb_typeof(e) = 'object'
             and coalesce(e ->> 'id', '') ~ '^[A-Za-z0-9]{1,40}$'
             and left(coalesce(e ->> 't', ''), 7) = p_mes
             and length(e::text) < 20000
             and not ((e ->> 'id') = any (v_ids))) x;
  if jsonb_array_length(v_nuevos) = 0 then return 0; end if;

  select jsonb_agg(e order by e ->> 't') into v_items
    from jsonb_array_elements(v_items || v_nuevos) e;

  update public.archivos set contenido = jsonb_build_object('items', v_items)::text
   where ruta = v_ruta;
  if not found then
    insert into public.archivos (ruta, contenido)
    values (v_ruta, jsonb_build_object('items', v_items)::text);
  end if;
  return jsonb_array_length(v_nuevos);
end $$;

revoke all on function public.anotar_historial(text, jsonb) from public, anon;
grant execute on function public.anotar_historial(text, jsonb) to authenticated;

-- Comprobación: ¿hay ya alguna ruta peligrosa guardada? Lo normal es que
-- salga «No rows returned». Si sale alguna fila, avisa antes de borrar nada.
select 'archivos' as donde, ruta from public.archivos where not public.ruta_segura(ruta)
union all
select 'storage', name from storage.objects where not public.ruta_segura(name);
