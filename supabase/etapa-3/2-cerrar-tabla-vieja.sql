-- Etapa 3, paso 2 de 2: la tabla de hoy queda en solo lectura. Se corre después de 1-tabla-nueva.sql y antes de «Limpiar duplicados».
-- Los equipos con una versión anterior conservan lo suyo y enseñan error al sincronizar; no pierden nada.
-- No borra nada y se puede correr más de una vez. Para regresar: 3-regresar.sql.
begin;

-- Anota qué permisos había, para poder devolver exactamente esos. Solo la primera vez: después ya estarían quitados.
create table if not exists public.chiaplast_permisos_antes (rol text not null, permiso text not null, columna text not null default '', primary key (rol, permiso, columna));
alter table public.chiaplast_permisos_antes enable row level security;
revoke all on public.chiaplast_permisos_antes from public, anon, authenticated;
insert into public.chiaplast_permisos_antes (rol, permiso)
  select distinct grantee::text, privilege_type::text from information_schema.role_table_grants
  where table_schema = 'public' and table_name = 'chiaplast_reportes' and grantee in ('anon', 'authenticated', 'PUBLIC')
    and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE')
  on conflict do nothing;
insert into public.chiaplast_permisos_antes (rol, permiso, columna)
  select distinct g.grantee::text, g.privilege_type::text, g.column_name::text from information_schema.role_column_grants g
  where g.table_schema = 'public' and g.table_name = 'chiaplast_reportes' and g.grantee in ('anon', 'authenticated', 'PUBLIC')
    and g.privilege_type in ('INSERT', 'UPDATE')
    and not exists (select 1 from public.chiaplast_permisos_antes p where p.rol = g.grantee::text and p.permiso = g.privilege_type::text and p.columna = '')
  on conflict do nothing;

revoke insert, update, delete, truncate on public.chiaplast_reportes from public, anon, authenticated;

commit;

-- Para comprobar: no debe salir ningún renglón.
select grantee, privilege_type from information_schema.role_table_grants
where table_schema = 'public' and table_name = 'chiaplast_reportes' and grantee in ('anon', 'authenticated', 'PUBLIC') and privilege_type <> 'SELECT'
  and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE');
