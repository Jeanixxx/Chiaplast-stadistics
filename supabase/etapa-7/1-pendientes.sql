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

alter table public.chiaplast_tablets add column if not exists suena boolean;
-- Un pendiente es texto corto. Sin tope, una tablet perdida podría llenar a las demás.
alter table public.chiaplast_tablet_envios drop constraint if exists chiaplast_tablet_envios_pendiente_corto;
alter table public.chiaplast_tablet_envios add constraint chiaplast_tablet_envios_pendiente_corto check (clase <> 'pendiente' or octet_length(registro::text) <= 20000);

-- La columna datos puede ser json, que guarda textos que jsonb no acepta (un emoji cortado a la mitad). Una fila así no debe callar a todas las tablets.
create or replace function public.chiaplast_a_jsonb(p text) returns jsonb
language plpgsql immutable set search_path = '' as $$
begin return p::jsonb; exception when others then return null; end $$;

-- {"hora", "pendientes": [...], "borrados": [...], "envios": [...]}
--   pendientes: los abiertos y los terminados en los últimos 30 días. nube = identificador de la fila; envio = último renglón del buzón que ya trae.
--   borrados: filas que alguien eliminó en Statistics.
--   envios: lo que las tablets mandaron y ninguna computadora ha recogido todavía; así dos tablets se ven aunque no haya ninguna prendida.
--     No caducan: caducar sería perder un pendiente abierto. Hasta 400 por tablet, los más nuevos, y solo de las tablets activas.
-- p_suena: si en esa tablet un aviso puede sonar (permisos de Android). Statistics lo enseña.
create or replace function public.chiaplast_tablet_pendientes(p_areas text[], p_suena boolean default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  quien uuid := (select auth.uid());
  tabla text := 'chiaplast_reportes';
  lista boolean := false;
  sale jsonb;
begin
  update public.chiaplast_tablets set pendientes_en = now(), visto_en = now(), suena = p_suena, areas = (select array_agg(left(a, 10)) from unnest(p_areas[1:20]) a) where usuario = quien and activa;
  if quien is null or not found then raise exception 'Esta cuenta no es de una tablet activa.' using errcode = '42501'; end if;
  -- La misma tabla que usa Statistics: la nueva, en cuanto está marcada como lista.
  if to_regclass('public.chiaplast_registros') is not null then
    execute 'select exists (select 1 from public.chiaplast_registros where id = ''a3e28a1f-4800-5f6c-bfb7-7e9a5372f74a'' and public.chiaplast_a_jsonb(datos::text) ->> ''lista'' = ''true'')' into lista;
    if lista then tabla := 'chiaplast_registros'; end if;
  end if;
  execute format($q$
    with cruda as materialized (select id, actualizado_en, public.chiaplast_a_jsonb(datos::text) as d from public.%I where datos::text ~ '"(kanban|reminders)"'),
    filas as materialized (select id, actualizado_en, d, d -> 'record' as r, coalesce(d ->> 'deleted', 'false') = 'true' as quitada from cruda where d ->> 'collection' in ('kanban', 'reminders')),
    vivos as (select id, d, r, actualizado_en from filas where not quitada and jsonb_typeof(r) = 'object'
      and not ((coalesce(r ->> 'status', '') = 'done' or coalesce(r ->> 'done', '') = 'true') and actualizado_en < now() - interval '30 days') order by actualizado_en desc limit 1000),
    quitados as (select id from filas where quitada and actualizado_en > now() - interval '90 days' order by actualizado_en desc limit 2000),
    -- Ya recogido: la fila lo trae, o alguien la eliminó. Lo que nace en una tablet trae desde allá el identificador de su fila.
    sueltos as (select e.orden, e.recibido_en, e.registro, row_number() over (partition by e.usuario order by e.orden desc) as n
      from public.chiaplast_tablet_envios e join public.chiaplast_tablets t on t.usuario = e.usuario and t.activa
      left join filas f on f.id::text = e.registro ->> 'nube'
      where e.clase = 'pendiente' and not coalesce(f.quitada or (case when jsonb_typeof(f.r -> 'envio') = 'number' then (f.r ->> 'envio')::numeric end) >= e.orden, false))
    select jsonb_build_object('hora', now(),
      'pendientes', (select coalesce(jsonb_agg(jsonb_build_object('nube', id, 'tipo', case d ->> 'collection' when 'kanban' then 'tarea' else 'recordatorio' end, 'actualizado', d ->> 'clientUpdatedAt', 'envio', r -> 'envio', 'registro',
        (select coalesce(jsonb_object_agg(k, v), '{}') from jsonb_each(r) as c(k, v) where k in ('id', 'title', 'machine', 'machineLabel', 'due', 'owner', 'details', 'status', 'date', 'time', 'done', 'createdAt', 'tarea', 'estadoEn', 'editadoEn', 'updatedAt'))) order by actualizado_en desc), '[]') from vivos),
      'borrados', (select coalesce(jsonb_agg(id), '[]') from quitados),
      'envios', (select coalesce(jsonb_agg(jsonb_build_object('orden', orden, 'recibido_en', recibido_en, 'registro', registro) order by orden), '[]') from sueltos where n <= 400)) $q$, tabla) into sale;
  return sale;
end $$;

revoke all on function public.chiaplast_a_jsonb(text) from public, anon, authenticated;
revoke all on function public.chiaplast_tablet_pendientes(text[], boolean) from public, anon, authenticated;
grant execute on function public.chiaplast_tablet_pendientes(text[], boolean) to authenticated;
commit;
select 'Listo. Corre otra vez etapa-6/3-revisar.sql' as sigue;
