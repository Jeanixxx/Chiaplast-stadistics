-- Etapa 7: los pendientes (Kanban) y los recordatorios de Statistics llegan a las tablets, y lo que se hace en ellas regresa.
-- Va después de etapa-6/1-tablets.sql. Se corre a mano en el editor SQL. No cambia ni borra ningún dato. Se puede correr más de una vez.
--
-- La tablet sigue sin poder leer ninguna tabla. Esta función le contesta solo pendientes y recordatorios, y de ellos solo lo que se ve en
-- pantalla. Lo que la tablet hace con ellos (terminar uno, poner uno nuevo) entra al buzón de siempre, con la clase «pendiente».
begin;

do $$
begin
  if to_regclass('public.chiaplast_tablet_envios') is null then
    raise exception 'Falta correr primero supabase/etapa-6/1-tablets.sql. No se cambió nada.';
  end if;
end $$;

alter table public.chiaplast_tablet_envios drop constraint if exists chiaplast_tablet_envios_clase_check;
alter table public.chiaplast_tablet_envios add constraint chiaplast_tablet_envios_clase_check check (clase in ('preventivo', 'recorrido', 'pendiente'));
-- Cuándo pidió la lista por última vez y de qué áreas es: con eso Statistics sabe si un recordatorio ya llegó a una tablet que va a sonar.
alter table public.chiaplast_tablets add column if not exists pendientes_en timestamptz;
alter table public.chiaplast_tablets add column if not exists areas text[];

-- {"hora", "pendientes": [...], "borrados": [...], "envios": [...]}
--   pendientes: los abiertos y los terminados en los últimos 30 días. nube = identificador de la fila; envio = último renglón del buzón que ya trae.
--   borrados: filas que alguien eliminó en Statistics.
--   envios: lo que las tablets mandaron y ninguna computadora ha recogido todavía; así dos tablets se ven aunque no haya ninguna prendida.
create or replace function public.chiaplast_tablet_pendientes(p_areas text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  quien uuid := (select auth.uid());
  tabla text := 'chiaplast_reportes';
  lista boolean := false;
  vivos jsonb;
  quitados jsonb;
  sueltos jsonb;
begin
  update public.chiaplast_tablets set pendientes_en = now(), visto_en = now(), areas = (select array_agg(left(a, 10)) from unnest(p_areas[1:20]) a) where usuario = quien and activa;
  if quien is null or not found then raise exception 'Esta cuenta no es de una tablet activa.' using errcode = '42501'; end if;
  -- La misma tabla que usa Statistics: la nueva, en cuanto está marcada como lista.
  if to_regclass('public.chiaplast_registros') is not null then
    execute 'select exists (select 1 from public.chiaplast_registros where id = ''a3e28a1f-4800-5f6c-bfb7-7e9a5372f74a'' and datos::jsonb ->> ''lista'' = ''true'')' into lista;
    if lista then tabla := 'chiaplast_registros'; end if;
  end if;
  execute format($q$
    select coalesce(jsonb_agg(jsonb_build_object('nube', id, 'tipo', case d ->> 'collection' when 'kanban' then 'tarea' else 'recordatorio' end, 'actualizado', d ->> 'clientUpdatedAt', 'envio', d -> 'record' -> 'envio', 'registro',
        (select coalesce(jsonb_object_agg(k, v), '{}') from jsonb_each(d -> 'record') as r(k, v) where k in ('id', 'title', 'machine', 'machineLabel', 'due', 'owner', 'details', 'status', 'date', 'time', 'done', 'createdAt', 'tarea', 'estadoEn', 'editadoEn', 'updatedAt')))), '[]')
    from (select id, datos::jsonb as d from public.%I where datos::jsonb ->> 'collection' in ('kanban', 'reminders') and jsonb_typeof(datos::jsonb -> 'record') = 'object' and coalesce(datos::jsonb ->> 'deleted', 'false') <> 'true'
      and not ((coalesce(datos::jsonb -> 'record' ->> 'status', '') = 'done' or coalesce(datos::jsonb -> 'record' ->> 'done', '') = 'true') and actualizado_en < now() - interval '30 days')
      order by actualizado_en desc limit 1000) x $q$, tabla) into vivos;
  execute format($q$ select coalesce(jsonb_agg(id), '[]') from (select id from public.%I where datos::jsonb ->> 'collection' in ('kanban', 'reminders') and datos::jsonb ->> 'deleted' = 'true' and actualizado_en > now() - interval '90 days' order by actualizado_en desc limit 2000) x $q$, tabla) into quitados;
  select coalesce(jsonb_agg(jsonb_build_object('orden', e.orden, 'recibido_en', e.recibido_en, 'registro', e.registro) order by e.orden), '[]') into sueltos
    from (select * from public.chiaplast_tablet_envios where clase = 'pendiente' and recibido_en > now() - interval '30 days' order by orden desc limit 2000) e;
  return jsonb_build_object('hora', now(), 'pendientes', vivos, 'borrados', quitados, 'envios', sueltos);
end $$;

revoke all on function public.chiaplast_tablet_pendientes(text[]) from public, anon, authenticated;
grant execute on function public.chiaplast_tablet_pendientes(text[]) to authenticated;
commit;
select 'Listo. Corre otra vez etapa-6/3-revisar.sql' as sigue;
