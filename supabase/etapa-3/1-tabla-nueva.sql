-- Etapa 3, paso 1 de 2: tabla nueva y limpia, y una copia de la de hoy.
-- Se corre a mano en el editor SQL del panel. No cambia ni borra nada de chiaplast_reportes.
-- Se puede correr más de una vez: lo que ya existe se queda como está.
begin;

-- Misma forma que la tabla de hoy (columnas, valores por omisión, reglas e índices), más «de cuáles registros viejos salió».
create table if not exists public.chiaplast_registros (
  like public.chiaplast_reportes including defaults including constraints including indexes including generated including identity
);
alter table public.chiaplast_registros add column if not exists de_antes uuid[] not null default '{}';

-- La app guarda por identificador: tiene que ser único aunque en la tabla de hoy no lo fuera.
do $$
begin
  if not exists (
    select 1 from pg_index i
    where i.indrelid = 'public.chiaplast_registros'::regclass and i.indisunique and i.indpred is null
      and (select array_agg(a.attname::text) from pg_attribute a where a.attrelid = i.indrelid and a.attnum = any(i.indkey)) = array['id']
  ) then
    alter table public.chiaplast_registros add primary key (id);
  end if;
end $$;

create index if not exists chiaplast_registros_actualizado_en_idx on public.chiaplast_registros (actualizado_en);

-- Permisos: solo con sesión iniciada. Nadie borra filas desde la app; un borrado es una marca.
alter table public.chiaplast_registros enable row level security;
revoke all on public.chiaplast_registros from public, anon, authenticated;
grant select, insert, update on public.chiaplast_registros to authenticated;
drop policy if exists "registros: leer con sesion" on public.chiaplast_registros;
create policy "registros: leer con sesion" on public.chiaplast_registros for select to authenticated using (true);
drop policy if exists "registros: agregar con sesion" on public.chiaplast_registros;
create policy "registros: agregar con sesion" on public.chiaplast_registros for insert to authenticated with check (true);
drop policy if exists "registros: cambiar con sesion" on public.chiaplast_registros;
create policy "registros: cambiar con sesion" on public.chiaplast_registros for update to authenticated using (true) with check (true);

-- Si ya se corrió etapa-6/1-tablets.sql, la cuenta de una tablet tampoco entra a esta tabla.
do $$
begin
  if to_regprocedure('public.chiaplast_es_tablet()') is not null then
    drop policy if exists "tablets: aqui no entran" on public.chiaplast_registros;
    create policy "tablets: aqui no entran" on public.chiaplast_registros as restrictive for all to authenticated using (not (select public.chiaplast_es_tablet())) with check (not (select public.chiaplast_es_tablet()));
  end if;
end $$;

-- Si ya se corrió etapa-7/4-costos-y-comidas.sql, esta tabla lleva el mismo candado.
do $$
begin
  if to_regprocedure('public.chiaplast_poner_candado(text)') is not null then perform public.chiaplast_poner_candado('chiaplast_registros'); end if;
end $$;

-- Tiempo real, si el proyecto lo usa.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime' and not puballtables)
    and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'chiaplast_registros') then
    alter publication supabase_realtime add table public.chiaplast_registros;
  end if;
end $$;

-- Copia de la tabla de hoy. Se llena una sola vez y solo se ve desde el panel.
create table if not exists public.chiaplast_reportes_copia (like public.chiaplast_reportes including defaults);
alter table public.chiaplast_reportes_copia enable row level security;
revoke all on public.chiaplast_reportes_copia from public, anon, authenticated;
insert into public.chiaplast_reportes_copia
  select * from public.chiaplast_reportes where not exists (select 1 from public.chiaplast_reportes_copia);

commit;

-- Para comprobar: hoy y copia deben decir lo mismo; nueva, 0.
select (select count(*) from public.chiaplast_reportes) as hoy,
       (select count(*) from public.chiaplast_reportes_copia) as copia,
       (select count(*) from public.chiaplast_registros) as nueva;
