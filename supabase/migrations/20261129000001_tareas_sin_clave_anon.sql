-- Tareas programadas sin la clave anon antigua (JWT «eyJ…»).
--
-- Supabase retira las claves anon y service_role a principios de 2027. Las
-- llamadas de cada hora a actualizar-calendarios y actualizar-drive llevaban la
-- anon key en «Authorization». Ahora esas dos funciones se despliegan con
-- verify_jwt = false (supabase/config.toml) y se protegen solo con la cabecera
-- x-clave-tarea, que ya comprobaban.
--
-- ORDEN: primero desplegar las dos funciones con el config.toml nuevo
-- (supabase functions deploy actualizar-calendarios / actualizar-drive);
-- después ejecutar este SQL. Se puede ejecutar varias veces.

select cron.unschedule(jobid) from cron.job where jobname = 'actualizar-calendarios';
select cron.schedule(
  'actualizar-calendarios',
  '0 * * * *',
  $$
  select net.http_post(
    url := 'https://avsovxrohruariydaned.supabase.co/functions/v1/actualizar-calendarios',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-clave-tarea', (select clave from public.tareas_clave where nombre = 'actualizar-calendarios')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000
  );
  $$
);

select cron.unschedule(jobid) from cron.job where jobname = 'actualizar-drive';
select cron.schedule(
  'actualizar-drive',
  '10 * * * *',
  $$
  select net.http_post(
    url := 'https://avsovxrohruariydaned.supabase.co/functions/v1/actualizar-drive',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-clave-tarea', (select clave from public.tareas_clave where nombre = 'actualizar-drive')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000
  );
  $$
);
