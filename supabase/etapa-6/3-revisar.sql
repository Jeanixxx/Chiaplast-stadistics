-- Etapa 6, paso 3: revisa que la cuenta de una tablet no alcance nada más. Solo lee; no cambia nada.
-- Se corre antes de dar de alta la primera tablet, y otra vez cada que se agregue una tabla, una vista o una función al proyecto.
-- Los renglones que empiezan con «ARREGLAR» no deben salir. Los de «Entra a Statistics» son las cuentas de persona: ahí no debe haber ninguna
-- de tablet ni ninguna que no conozcas. Una cuenta que se borró y se creó otra vez es nueva: hay que darla de alta de nuevo.
with tablas as (
  select c.oid, c.relname as nombre, c.relkind in ('v', 'm') as vista, c.relrowsecurity as rls from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')
), reglas as (
  select schemaname, tablename, policyname, permissive, roles from pg_policies
)
select 'ARREGLAR: ' || case when vista then 'vista que se lee con cualquier cuenta; quítale el permiso a authenticated'
    when not rls then 'tabla sin RLS; actívalo y vuelve a correr 1-tablets.sql' else 'tabla sin la regla de las tablets; vuelve a correr 1-tablets.sql' end as que, nombre as donde
  from tablas t where nombre not in ('chiaplast_tablets', 'chiaplast_tablet_envios') and (has_table_privilege('authenticated', oid, 'select, insert, update, delete') or has_any_column_privilege('authenticated', oid, 'select, insert, update'))
  and (vista or not rls or not exists (select 1 from reglas r where r.schemaname = 'public' and r.tablename = t.nombre and r.policyname = 'tablets: aqui no entran'))
union all
select 'ARREGLAR: se puede leer o cambiar sin cuenta; quítale el permiso a anon', nombre from tablas t
  where (has_table_privilege('anon', oid, 'select, insert, update, delete') or has_any_column_privilege('anon', oid, 'select, insert, update'))
  and (vista or not rls or exists (select 1 from reglas r where r.schemaname = 'public' and r.tablename = t.nombre and r.permissive = 'PERMISSIVE' and r.roles && array['public', 'anon']::name[]))
union all
select 'ARREGLAR: función que se salta los permisos; quítale el permiso a authenticated si la app no la usa', p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef and p.prorettype <> 'trigger'::regtype and has_function_privilege('authenticated', p.oid, 'execute') and p.proname not in ('chiaplast_es_tablet', 'chiaplast_tablet_senal', 'chiaplast_tablet_enviar', 'chiaplast_tablet_pendientes', 'chiaplast_ve_todo', 'chiaplast_cerrado_para_mi')
union all
select 'ARREGLAR: falta el candado de los archivos; corre 2-archivos.sql', 'storage.objects'
  where (select count(*) from reglas where schemaname = 'storage' and tablename = 'objects' and permissive = 'RESTRICTIVE' and policyname like 'tablets: %') < 4
union all
select 'ARREGLAR: falta el candado de costos y comidas; vuelve a correr etapa-7/4-costos-y-comidas.sql', nombre from tablas t
  where nombre in ('chiaplast_reportes', 'chiaplast_registros') and to_regprocedure('public.chiaplast_poner_candado(text)') is not null
  and ((select count(*) from reglas r where r.schemaname = 'public' and r.tablename = t.nombre and r.permissive = 'RESTRICTIVE' and r.policyname like 'costos y comidas: %') < 3
    or not exists (select 1 from pg_trigger g where g.tgrelid = t.oid and g.tgname = 'chiaplast_cuidar_cerrados' and g.tgenabled <> 'D'))
union all
select 'Entra a Statistics', coalesce(u.email, u.id::text) from auth.users u where not exists (select 1 from public.chiaplast_tablets t where t.usuario = u.id)
order by 1, 2;
