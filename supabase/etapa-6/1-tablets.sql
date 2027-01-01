-- Etapa 6, paso 1: un buzón para que las tablets de Informes manden preventivos y recorridos.
-- Se corre a mano en el editor SQL del panel. No cambia ni borra ningún dato que ya exista. Se puede correr más de una vez.
--
-- Cómo queda: cada tablet tiene su cuenta. Una tablet solo puede dejar cosas en el buzón y decir que está viva; no lee, no cambia y
-- no borra nada, ni siquiera lo suyo. Statistics lee el buzón con las cuentas de siempre.
begin;

-- Qué cuentas son de una tablet. Sin esto, la cuenta de una tablet podría leer y cambiar todo lo de Statistics.
-- No depende de que la cuenta siga existiendo: borrada la cuenta, su sesión abierta vale hasta una hora y no debe ganar permisos.
create table if not exists public.chiaplast_tablets (
  usuario uuid primary key,
  nombre text not null check (char_length(btrim(nombre)) between 1 and 40),
  activa boolean not null default true,
  alta_en timestamptz not null default now(),
  equipo text not null default '',      -- clave de la tablet: la que sale en sus folios
  version text not null default '',
  pendientes integer not null default 0, -- cuántos dijo que le faltaban por enviar
  visto_en timestamptz,                  -- última señal, con la hora de la nube
  ultimo_envio timestamptz
);

-- El buzón: cada renglón es una revisión de un preventivo o una máquina de un recorrido. Solo crece.
create table if not exists public.chiaplast_tablet_envios (
  orden bigint generated always as identity primary key,
  llave text not null unique check (char_length(llave) between 3 and 300),
  clase text not null check (clase in ('preventivo', 'recorrido')),
  fecha date not null,
  registro jsonb not null check (jsonb_typeof(registro) = 'object'),
  equipo text not null default '',
  version text not null default '',
  usuario uuid not null,
  recibido_en timestamptz not null default now()
);
create index if not exists chiaplast_tablet_envios_clase_fecha_idx on public.chiaplast_tablet_envios (clase, fecha);

-- ¿La cuenta que pregunta es de una tablet? Cuenta aunque esté desactivada: desactivarla no le da permisos de persona.
create or replace function public.chiaplast_es_tablet() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.chiaplast_tablets t where t.usuario = (select auth.uid())) $$;

-- «Aquí estoy»: anota la hora y contesta quién es. Una cuenta que no es de tablet recibe {"tablet": false}.
create or replace function public.chiaplast_tablet_senal(p_equipo text, p_version text, p_pendientes integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.chiaplast_tablets;
begin
  update public.chiaplast_tablets set visto_en = now(), equipo = left(coalesce(p_equipo, ''), 8), version = left(coalesce(p_version, ''), 30), pendientes = least(greatest(coalesce(p_pendientes, 0), 0), 1000000)
    where usuario = (select auth.uid()) and activa returning * into t;
  if t.usuario is null then
    select * into t from public.chiaplast_tablets where usuario = (select auth.uid());
  end if;
  if t.usuario is null then return jsonb_build_object('tablet', false); end if;
  return jsonb_build_object('tablet', true, 'activa', t.activa, 'nombre', t.nombre, 'hora', now());
end $$;

-- Recibe hasta 100 renglones: [{llave, clase, fecha, registro}]. Repetir un envío no duplica: la llave es única y lo que ya está no se toca.
-- Contesta las llaves que ya están en la nube y las que no se aceptaron, con el motivo. Una mala no detiene a las demás.
create or replace function public.chiaplast_tablet_enviar(p_equipo text, p_version text, p_envios jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  quien uuid := (select auth.uid());
  e jsonb;
  k text;
  recibidas jsonb := '[]';
  rechazadas jsonb := '[]';
begin
  if quien is null or not exists (select 1 from public.chiaplast_tablets t where t.usuario = quien and t.activa) then
    raise exception 'Esta cuenta no es de una tablet activa.' using errcode = '42501';
  end if;
  if p_envios is null or jsonb_typeof(p_envios) <> 'array' then raise exception 'El envío no trae una lista.' using errcode = '22023'; end if;
  if jsonb_array_length(p_envios) > 100 then raise exception 'Son más de 100 renglones en un envío.' using errcode = '22023'; end if;
  for e in select x from jsonb_array_elements(p_envios) as l(x) loop
    k := case when jsonb_typeof(e) = 'object' then e ->> 'llave' end;
    begin
      if octet_length((e -> 'registro')::text) > 300000 then raise exception 'pesa más de lo permitido' using errcode = '22023'; end if;
      insert into public.chiaplast_tablet_envios (llave, clase, fecha, registro, equipo, version, usuario)
        values (k, e ->> 'clase', (e ->> 'fecha')::date, e -> 'registro', left(coalesce(p_equipo, ''), 8), left(coalesce(p_version, ''), 30), quien)
        on conflict (llave) do nothing;
      recibidas := recibidas || to_jsonb(k);
    exception when data_exception or integrity_constraint_violation then
      rechazadas := rechazadas || jsonb_build_object('llave', k, 'motivo', left(sqlerrm, 200));
    end;
  end loop;
  update public.chiaplast_tablets set visto_en = now(), ultimo_envio = case when jsonb_array_length(recibidas) > 0 then now() else ultimo_envio end, equipo = left(coalesce(p_equipo, ''), 8), version = left(coalesce(p_version, ''), 30) where usuario = quien;
  return jsonb_build_object('recibidas', recibidas, 'rechazadas', rechazadas);
end $$;

-- Solo para el panel: convierte en tablet una cuenta recién creada.   select chiaplast_alta_tablet('correo de la cuenta', 'Tablet DIM');
create or replace function public.chiaplast_alta_tablet(p_correo text, p_nombre text) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid;
begin
  select id into u from auth.users where lower(email) = lower(btrim(p_correo));
  if u is null then return 'No hay ninguna cuenta con ese correo. Créala primero en Authentication > Users.'; end if;
  insert into public.chiaplast_tablets (usuario, nombre) values (u, btrim(p_nombre))
    on conflict (usuario) do update set nombre = excluded.nombre, activa = true;
  return 'Lista: ' || btrim(p_nombre) || '. Esa cuenta ya no puede entrar a Statistics.';
end $$;

-- Permisos. Supabase se los da solos a todo lo nuevo: aquí se quitan y se dan solo los que hacen falta.
alter table public.chiaplast_tablets enable row level security;
alter table public.chiaplast_tablet_envios enable row level security;
revoke all on public.chiaplast_tablets, public.chiaplast_tablet_envios from public, anon, authenticated;
grant select on public.chiaplast_tablets, public.chiaplast_tablet_envios to authenticated;
drop policy if exists "tablets: las ve Statistics" on public.chiaplast_tablets;
create policy "tablets: las ve Statistics" on public.chiaplast_tablets for select to authenticated using (not (select public.chiaplast_es_tablet()));
drop policy if exists "envios: los lee Statistics" on public.chiaplast_tablet_envios;
create policy "envios: los lee Statistics" on public.chiaplast_tablet_envios for select to authenticated using (not (select public.chiaplast_es_tablet()));

revoke all on function public.chiaplast_es_tablet(), public.chiaplast_tablet_senal(text, text, integer), public.chiaplast_tablet_enviar(text, text, jsonb), public.chiaplast_alta_tablet(text, text) from public, anon, authenticated;
grant execute on function public.chiaplast_es_tablet(), public.chiaplast_tablet_senal(text, text, integer), public.chiaplast_tablet_enviar(text, text, jsonb) to authenticated;

-- Candado: la cuenta de una tablet no entra a ninguna otra tabla del proyecto. Se suma a los permisos que ya había y no les cambia nada a las personas.
do $$
declare t record;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relrowsecurity and c.relname not in ('chiaplast_tablets', 'chiaplast_tablet_envios')
  loop
    execute format('drop policy if exists "tablets: aqui no entran" on public.%I', t.relname);
    execute format('create policy "tablets: aqui no entran" on public.%I as restrictive for all to authenticated using (not (select public.chiaplast_es_tablet())) with check (not (select public.chiaplast_es_tablet()))', t.relname);
  end loop;
end $$;

-- Tiempo real, si el proyecto lo usa: lo que manda una tablet se ve en Statistics sin esperar.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime' and not puballtables)
    and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'chiaplast_tablet_envios') then
    alter publication supabase_realtime add table public.chiaplast_tablet_envios;
  end if;
end $$;

commit;

-- Para comprobar: no debe salir ningún renglón. Lo que salga aquí lo puede leer o cambiar también la cuenta de una tablet: antes de dar
-- de alta la primera, hay que activarle RLS a esa tabla y volver a correr este archivo. De una vista, hay que quitarle el permiso a authenticated.
select c.relname as sin_candado, case when c.relkind in ('v', 'm') then 'vista' when not c.relrowsecurity then 'tabla sin RLS' else 'tabla sin la regla' end as por_que
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm') and c.relname not in ('chiaplast_tablets', 'chiaplast_tablet_envios')
  and has_table_privilege('authenticated', c.oid, 'select, insert, update, delete')
  and not (c.relrowsecurity and exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname and p.policyname = 'tablets: aqui no entran'));
