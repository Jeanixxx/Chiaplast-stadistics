-- Etapa 6, solo para un proyecto de prueba: crea vacía la tabla que usa Statistics. NO se corre en el proyecto de trabajo.
-- Si la tabla ya existe se detiene sin cambiar nada.
begin;
do $$
begin
  if to_regclass('public.chiaplast_reportes') is not null then
    raise exception 'Este proyecto ya tiene la tabla de Statistics. Este archivo es solo para un proyecto de prueba nuevo; no se cambió nada.';
  end if;
end $$;
create table public.chiaplast_reportes (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('falla', 'diario', 'mensual')),
  fecha_reporte date not null,
  area text,
  maquina text,
  datos jsonb not null default '{}',
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
alter table public.chiaplast_reportes enable row level security;
revoke all on public.chiaplast_reportes from public, anon, authenticated;
grant select, insert, update on public.chiaplast_reportes to authenticated;
create policy "prueba: con sesion" on public.chiaplast_reportes for all to authenticated using (true) with check (true);
commit;
select 'Listo. Sigue 1-tablets.sql' as sigue;
