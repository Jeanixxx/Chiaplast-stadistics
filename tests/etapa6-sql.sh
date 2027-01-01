#!/bin/bash
# Prueba supabase/etapa-6 en un PostgreSQL propio y desechable. No se conecta a ninguna nube. Uso: bash tests/etapa6-sql.sh
set -u
S="$(cd "$(dirname "$0")/../supabase" && pwd)"; B=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | tail -1)
[ -x "$B/initdb" ] || { echo "Sin PostgreSQL: no se probó el SQL"; exit "${SIN_PG:-0}"; }
W=$(mktemp -d /tmp/etapa6-pg.XXXXXX); mkdir "$W/sock" "$W/sql"; cp -R "$S"/etapa-3 "$S"/etapa-6 "$W/sql"; chmod -R a+rX "$W"
COMO=(); [ "$(id -u)" = 0 ] && { chown -R postgres "$W"; COMO=(runuser -u postgres --); }
"${COMO[@]}" "$B/initdb" -D "$W/data" -A trust -U postgres >/dev/null
"${COMO[@]}" "$B/pg_ctl" -D "$W/data" -o "-p 54396 -k $W/sock -c listen_addresses=" -l "$W/log" -w start >/dev/null
trap '"${COMO[@]}" "$B/pg_ctl" -D "$W/data" -m fast -w stop >/dev/null' EXIT
Q(){ "$B/psql" -h "$W/sock" -p 54396 -U postgres -d postgres -v ON_ERROR_STOP=1 -qAt "$@"; }
mal=0; ok(){ if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: «$2» en vez de «$3»"; mal=1; fi; }
T1=00000000-0000-4000-8000-0000000000a1; T2=00000000-0000-4000-8000-0000000000a2; P=00000000-0000-4000-8000-0000000000b1
# Como viene Supabase: todo lo nuevo en public nace con permiso para las cuentas.
Q -c "create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; create schema auth; grant usage on schema auth, public to anon, authenticated;
 create table auth.users(id uuid primary key, email text unique); insert into auth.users values ('$T1','dim@ejemplo'),('$T2','cam@ejemplo'),('$P','persona@ejemplo');
 create function auth.uid() returns uuid language sql stable as \$\$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid \$\$; grant execute on function auth.uid() to anon, authenticated;
 alter default privileges in schema public grant all on tables to anon, authenticated, service_role; alter default privileges in schema public grant execute on functions to anon, authenticated, service_role; alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
 create table public.chiaplast_reportes(id uuid primary key default gen_random_uuid(), tipo text not null, fecha_reporte date not null, area text, maquina text, datos jsonb not null default '{}', actualizado_en timestamptz not null default now());
 alter table public.chiaplast_reportes enable row level security; create policy t on public.chiaplast_reportes for all to authenticated using (true) with check (true);
 insert into public.chiaplast_reportes(tipo,fecha_reporte) values ('diario','2026-12-01'); create table public.otra(x int); create view public.una_vista as select * from public.otra; create publication supabase_realtime;"
R(){ Q -c "begin; set local role $1; set local request.jwt.claim.sub = '$2'; $3; commit" 2>&1 | head -1; }
quita='permission denied'; no(){ ok "$1" "$(echo "$2" | grep -c "$quita")" 1; }
Q -c "create schema storage; grant usage on schema storage to anon, authenticated; create table storage.objects(bucket_id text, name text); alter table storage.objects enable row level security; grant all on storage.objects to anon, authenticated;
 create policy amplia on storage.objects for all to authenticated using (true) with check (true); insert into storage.objects values ('chiaplast-versiones','informes.json'),('chiaplast-versiones','informes-1.6.0.apk'),('chiaplast-versiones','statistics.json'),('chiaplast-evidencias','x.jpg');
 create table public.abierta(x int); alter table public.abierta enable row level security; create policy a on public.abierta for select using (true);
 create table public.por_columna(a int, b int); revoke all on public.por_columna from anon, authenticated; grant select(a) on public.por_columna to authenticated;
 create function public.fuga() returns bigint language sql security definer as 'select count(*) from public.chiaplast_reportes';"
revisa(){ Q -f "$W/sql/etapa-6/3-revisar.sql"; }; malos(){ revisa | grep ARREGLAR | sed 's/ARREGLAR: //; s/^\([^|;]*\)[^|]*|/\1|/' | sort | tr '\n' ' '; }
for v in 1 2; do ok "1-tablets corre, vez $v" "$(Q -f "$W/sql/etapa-6/1-tablets.sql" 2>"$W/err")" "Listo. Ahora corre 2-archivos.sql"; grep -i error "$W/err"; done
ok "3-revisar dice todo lo que queda al alcance de una tablet" "$(malos)" "falta el candado de los archivos|storage.objects función que se salta los permisos|fuga se puede leer o cambiar sin cuenta|abierta se puede leer o cambiar sin cuenta|otra se puede leer o cambiar sin cuenta|una_vista tabla sin RLS|otra tabla sin RLS|por_columna vista que se lee con cualquier cuenta|una_vista "
for v in 1 2; do ok "2-archivos corre, vez $v" "$(Q -f "$W/sql/etapa-6/2-archivos.sql" 2>&1 | grep -ci error)" 0; done
Q -c "alter table public.otra enable row level security; alter table public.por_columna enable row level security; revoke all on public.una_vista from anon, authenticated; revoke all on public.abierta from anon; revoke execute on function public.fuga() from public, anon, authenticated"; Q -f "$W/sql/etapa-6/1-tablets.sql" >/dev/null 2>&1
ok "ya arreglado, no queda nada" "$(malos)" ""; Q -c "create table public.nueva(x int); alter table public.nueva enable row level security"; ok "una tabla que se crea después también se dice" "$(malos)" "tabla sin la regla de las tablets|nueva "; Q -c "drop table public.nueva"
ok "y enseña las cuentas que entran a Statistics" "$(revisa | tr '\n' ' ')" "Entra a Statistics|cam@ejemplo Entra a Statistics|dim@ejemplo Entra a Statistics|persona@ejemplo "
Q -f "$W/sql/etapa-3/1-tabla-nueva.sql" >/dev/null 2>&1; ok "la tabla nueva de la etapa 3, creada después, también lleva el candado" "$(Q -c "select count(*) from pg_policies where tablename='chiaplast_registros' and permissive='RESTRICTIVE'")" 1
ok "alta de una tablet" "$(Q -c "select chiaplast_alta_tablet(' DIM@ejemplo ','Tablet DIM')")" "Lista: Tablet DIM. Esa cuenta ya no puede entrar a Statistics."
ok "alta de un correo que no existe" "$(Q -c "select left(chiaplast_alta_tablet('nadie@ejemplo','X'),37)")" "No hay ninguna cuenta con ese correo."
Q -c "select chiaplast_alta_tablet('cam@ejemplo','Tablet CAM')" >/dev/null
E1='[{"llave":"preventivo|a|1|t","clase":"preventivo","fecha":"2027-01-02","registro":{"id":"a"}},{"llave":"preventivo|b|1|t","clase":"preventivo","fecha":"2027-01-02","registro":{"id":"b"}}]'
ok "dadas de alta, ya solo entra la persona" "$(revisa)" "Entra a Statistics|persona@ejemplo"
ok "la tablet solo lee su versión" "$(Q -c "begin; set local role authenticated; set local request.jwt.claim.sub='$T1'; select string_agg(name, ' ' order by name) from storage.objects; commit")" "informes-1.6.0.apk informes.json"
ok "no agrega archivos" "$(R authenticated $T1 "insert into storage.objects values ('chiaplast-versiones','informes-9.apk')" | grep -c 'row-level security')" 1
Q -c "begin; set local role authenticated; set local request.jwt.claim.sub='$T1'; update storage.objects set name='informes-x.apk'; delete from storage.objects; commit"; ok "ni cambia ni borra" "$(Q -c "select count(*) from storage.objects where name in ('informes.json','informes-1.6.0.apk','statistics.json','x.jpg')")" 4
ok "la persona sigue viendo sus archivos" "$(R authenticated $P "select count(*) from storage.objects")" 4; Q -c "drop policy amplia on storage.objects"; ok "y sin la regla amplia, las versiones" "$(R authenticated $P "select count(*) from storage.objects")" 3
env(){ R authenticated "$1" "select chiaplast_tablet_enviar('K7M','1.5.0','$2')"; }
ok "la tablet envía dos" "$(env $T1 "$E1")" '{"recibidas": ["preventivo|a|1|t", "preventivo|b|1|t"], "rechazadas": []}'
ok "repetir el envío contesta igual" "$(env $T1 "$E1")" '{"recibidas": ["preventivo|a|1|t", "preventivo|b|1|t"], "rechazadas": []}'
env $T2 "${E1//\"id\"/\"otro\"}" >/dev/null; ok "ni se duplica ni otra tablet cambia lo que ya estaba" "$(Q -c "select count(*), bool_and(registro ? 'id' and usuario='$T1') from chiaplast_tablet_envios")" "2|t"
MALO='[{"llave":"preventivo|c|1|t","clase":"preventivo","fecha":"2027-02-31","registro":{}},{"llave":"x|d","clase":"raro","fecha":"2027-01-02","registro":{}},{"llave":"preventivo|e|1|t","clase":"preventivo","fecha":"2027-01-02"},{"llave":"preventivo|i|1|t","clase":"preventivo","fecha":"infinity","registro":{}},{"llave":"preventivo|f|1|t","clase":"preventivo","fecha":"2027-01-02","registro":[]},"texto",{"llave":"recorrido|g","clase":"recorrido","fecha":"2027-01-02","registro":{"v":1}}]'
ok "uno malo no detiene a los demás y se dice cuál" "$(Q -c "begin; set local role authenticated; set local request.jwt.claim.sub='$T1'; select r->'recibidas', jsonb_array_length(r->'rechazadas') from chiaplast_tablet_enviar('K7M','1','$MALO') r; commit")" '["recorrido|g"]|6'
ok "uno enorme se rechaza" "$(Q -c "begin; set local role authenticated; set local request.jwt.claim.sub='$T1'; select jsonb_array_length(chiaplast_tablet_enviar('K7M','1',jsonb_build_array(jsonb_build_object('llave','preventivo|h','clase','preventivo','fecha','2027-01-02','registro',jsonb_build_object('x',repeat('a',60001)))))->'rechazadas'); commit")" 1
ok "más de 100 en un envío no entra" "$(R authenticated $T1 "select chiaplast_tablet_enviar('K','1',(select jsonb_agg(g) from generate_series(1,101) g))" | grep -c 'más de 100')" 1
ok "la señal contesta quién es" "$(Q -c "begin; set local role authenticated; set local request.jwt.claim.sub='$T1'; select s-'hora' from chiaplast_tablet_senal('K7M','1.5.0',3) s; commit")" '{"activa": true, "nombre": "Tablet DIM", "tablet": true}'
ok "y queda la hora de la nube y lo que falta" "$(Q -c "select visto_en is not null and ultimo_envio is not null, pendientes, equipo from chiaplast_tablets where usuario='$T1'")" "t|3|K7M"
ok "una cuenta de persona no es tablet" "$(R authenticated $P "select chiaplast_tablet_senal('x','1',0)")" '{"tablet": false}'; no "y no puede enviar" "$(env $P "$E1" | sed 's/Esta cuenta no es de una tablet activa/permission denied/')"
for t in chiaplast_tablets chiaplast_tablet_envios; do ok "la persona lee $t" "$(R authenticated $P "select count(*)>0 from $t")" t; ok "la tablet no lee $t" "$(R authenticated $T1 "select count(*) from $t")" 0; no "sin cuenta no se lee $t" "$(R anon '' "select count(*) from $t")"
 for q in "insert into $t default values" "update $t set version='x'" "delete from $t" "truncate $t"; do for u in $T1 $P; do no "nadie escribe directo en $t (${q%% *}, $([ $u = $P ] && echo persona || echo tablet))" "$(R authenticated $u "$q")"; done; done; done
ok "la tablet no lee los reportes" "$(R authenticated $T1 "select count(*) from chiaplast_reportes")" 0; ok "la persona sí, como antes" "$(R authenticated $P "select count(*) from chiaplast_reportes")" 1
for t in chiaplast_reportes chiaplast_registros; do ok "la tablet no agrega en $t" "$(R authenticated $T1 "insert into $t(id,tipo,fecha_reporte) values(gen_random_uuid(),'diario','2026-12-02')" | grep -c 'row-level security')" 1; Q -c "begin; set local role authenticated; set local request.jwt.claim.sub='$T1'; update $t set area='hackeado'; commit"; ok "ni cambia nada en $t" "$(Q -c "select count(*) from $t where area='hackeado'")" 0; ok "la persona sigue agregando en $t" "$(R authenticated $P "insert into $t(id,tipo,fecha_reporte) values(gen_random_uuid(),'diario','2026-12-02')")" ""; done
for f in "chiaplast_tablet_senal('x','1',0)" "chiaplast_tablet_enviar('x','1','[]')" "chiaplast_alta_tablet('persona@ejemplo','x')"; do no "sin cuenta no se usa ${f%%(*}" "$(R anon '' "select $f")"; done; for u in $T1 $P; do no "el alta es solo del panel" "$(R authenticated $u "select chiaplast_alta_tablet('persona@ejemplo','x')")"; done
Q -c "update chiaplast_tablets set activa=false where usuario='$T2'"; ok "desactivada no envía" "$(env $T2 "$E1" | grep -c 'no es de una tablet activa')" 1; ok "y se le dice" "$(Q -c "begin; set local role authenticated; set local request.jwt.claim.sub='$T2'; select chiaplast_tablet_senal('x','1',0)->>'activa'; commit")" false; ok "desactivada tampoco gana permisos" "$(R authenticated $T2 "select count(*) from chiaplast_reportes")" 0
Q -c "delete from auth.users where id='$T1'"; ok "con la cuenta borrada, su sesión abierta tampoco lee nada" "$(R authenticated $T1 "select count(*) from chiaplast_reportes")" 0
ok "en tiempo real una sola vez" "$(Q -c "select count(*) from pg_publication_tables where tablename='chiaplast_tablet_envios'")" 1
Q -f "$W/sql/etapa-6/4-regresar.sql"; no "4-regresar: el buzón deja de recibir" "$(env $T1 "$E1")"; ok "y lo que llegó sigue ahí" "$(R authenticated $P "select count(*) from chiaplast_tablet_envios")" 3
Q -f "$W/sql/etapa-6/1-tablets.sql" >/dev/null 2>&1; ok "volver a correr 1 lo prende otra vez, sin perder nada" "$(env $T1 "$E1" | grep -c recibidas)$(Q -c "select count(*) from chiaplast_tablet_envios")" 13
ok "0-proyecto-de-prueba no corre donde ya hay datos" "$(Q -f "$W/sql/etapa-6/0-proyecto-de-prueba.sql" 2>&1 | grep -c 'ya tiene la tabla')$(R authenticated $P "select count(*)>0 from chiaplast_reportes")" 1t
# Un proyecto nuevo, en el orden de los pasos.
Q -c "drop table chiaplast_reportes, chiaplast_registros, chiaplast_reportes_copia, chiaplast_tablets, chiaplast_tablet_envios cascade"
for f in 0-proyecto-de-prueba 1-tablets 2-archivos; do Q -f "$W/sql/etapa-6/$f.sql" >/dev/null 2>"$W/err"; grep -i error "$W/err"; done; Q -c "select chiaplast_alta_tablet('cam@ejemplo','Tablet CAM')" >/dev/null
ok "en un proyecto nuevo no queda nada por arreglar" "$(malos)" ""; ok "la tablet envía" "$(env $T2 "$E1" | grep -c '"rechazadas": \[\]')" 1
ok "y la persona guarda y lee" "$(R authenticated $P "insert into chiaplast_reportes(id,tipo,fecha_reporte) values(gen_random_uuid(),'diario','2026-12-02')")$(R authenticated $P "select (select count(*) from chiaplast_reportes) + (select count(*) from chiaplast_tablet_envios)")" 3
[ $mal = 0 ] && echo "SQL de la etapa 6: todo bien"; exit $mal
