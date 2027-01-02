#!/bin/bash
# Prueba supabase/etapa-7/4 y 5 (costos y comidas) en un PostgreSQL propio y desechable. No se conecta a ninguna nube. Uso: bash tests/permisos-sql.sh
set -u
S="$(cd "$(dirname "$0")/../supabase" && pwd)"; B=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | tail -1)
[ -x "$B/initdb" ] || { echo "Sin PostgreSQL: no se probó el SQL"; exit "${SIN_PG:-0}"; }
W=$(mktemp -d /tmp/permisos-pg.XXXXXX); mkdir "$W/sock" "$W/sql"; cp -R "$S"/etapa-3 "$S"/etapa-6 "$S"/etapa-7 "$W/sql"; chmod -R a+rX "$W"
COMO=(); [ "$(id -u)" = 0 ] && { chown -R postgres "$W"; COMO=(runuser -u postgres --); }
"${COMO[@]}" "$B/initdb" -D "$W/data" -A trust -U postgres >/dev/null
"${COMO[@]}" "$B/pg_ctl" -D "$W/data" -o "-p 54396 -k $W/sock -c listen_addresses=" -l "$W/log" -w start >/dev/null
trap '"${COMO[@]}" "$B/pg_ctl" -D "$W/data" -m fast -w stop >/dev/null' EXIT
Q(){ "$B/psql" -h "$W/sock" -p 54396 -U postgres -d postgres -v ON_ERROR_STOP=1 -qAt "$@"; }
mal=0; ok(){ if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: «$2» en vez de «$3»"; mal=1; fi; }
T1=00000000-0000-4000-8000-0000000000a1; T2=00000000-0000-4000-8000-0000000000a2; P=00000000-0000-4000-8000-0000000000b1; O=00000000-0000-4000-8000-0000000000b2; MARCA=a3e28a1f-4800-5f6c-bfb7-7e9a5372f74a
Q -c "create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; create schema auth; grant usage on schema auth, public to anon, authenticated;
 create table auth.users(id uuid primary key, email text unique); insert into auth.users values ('$T1','dim@ejemplo'),('$T2','cam@ejemplo'),('$P','duenio@ejemplo'),('$O','otra@ejemplo');
 create function auth.uid() returns uuid language sql stable as \$\$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid \$\$; grant execute on function auth.uid() to anon, authenticated;
 alter default privileges in schema public grant all on tables to anon, authenticated, service_role; alter default privileges in schema public grant execute on functions to anon, authenticated, service_role; create publication supabase_realtime;
 create schema storage; grant usage on schema storage to anon, authenticated; create table storage.objects(bucket_id text, name text); alter table storage.objects enable row level security;"
for f in 6/0-proyecto-de-prueba 6/1-tablets 7/1-pendientes 7/4-costos-y-comidas 7/4-costos-y-comidas; do Q -f "$W/sql/etapa-$f.sql" >/dev/null 2>"$W/err" || cat "$W/err"; done
[ "${JSON:-}" ] && { Q -c "drop trigger chiaplast_cuidar_cerrados on chiaplast_reportes; drop policy \"costos y comidas: leer\" on chiaplast_reportes; drop policy \"costos y comidas: cambiar\" on chiaplast_reportes; drop policy \"costos y comidas: borrar\" on chiaplast_reportes; alter table chiaplast_reportes alter datos drop default, alter datos type json using datos::json"; Q -f "$W/sql/etapa-7/4-costos-y-comidas.sql" >/dev/null; }
R(){ Q -c "begin; set local role $1; set local request.jwt.claim.sub = '$2'; $3; commit" 2>&1 | head -1; }
id(){ echo "00000000-0000-4000-9000-0000000000$1"; }
pone(){ Q -c "insert into ${4:-chiaplast_reportes}(id,tipo,fecha_reporte,datos) values('$(id $1)','diario','2027-01-02','{\"_syncVersion\":1,\"collection\":\"$2\",\"record\":{\"dato\":\"$3\"}}')"; }
ve(){ R authenticated "$1" "select string_agg(datos->'record'->>'dato', ',' order by id) from ${2:-chiaplast_reportes}"; }
# La misma orden que manda la app: agrega o cambia por identificador
manda(){ R authenticated "$1" "insert into ${5:-chiaplast_reportes}(id,tipo,fecha_reporte,datos) values $(printf '%s' "$2" | sed "s/@\([0-9][0-9]\):\([^:]*\):\([^;]*\);/('00000000-0000-4000-9000-0000000000\1','diario','2027-01-02','{\"collection\":\"\2\",\"record\":{\"dato\":\"\3\"}}'),/g; s/,\$//") on conflict (id) do ${3:-update set datos = excluded.datos}"; }
pone 01 events paro; pone 02 config.finanzas costo; pone 03 meal.historial comida; pone 04 meal.semanaActual semana; pone 05 meal.employees persona
ok "recién corrido no cierra nada" "$(ve $O) $(R authenticated $O "select cardinality(chiaplast_cerrado_para_mi())")" "paro,costo,comida,semana,persona 0"
ok "un correo que no existe se dice" "$(Q -c "select chiaplast_dar_permiso('nadie@ejemplo')" | grep -c 'No hay ninguna cuenta')" 1
Q -c "select chiaplast_alta_tablet('dim@ejemplo','Tablet DIM')" >/dev/null; ok "a una tablet no se le da" "$(Q -c "select chiaplast_dar_permiso('dim@ejemplo')" | grep -c 'es de una tablet')" 1
ok "primer permiso" "$(Q -c "select chiaplast_dar_permiso(' Duenio@ejemplo ')")" "Listo: duenio@ejemplo ve costos y comidas. Con permiso: 1."
ok "con permiso se ve todo" "$(ve $P) $(R authenticated $P "select cardinality(chiaplast_cerrado_para_mi())")" "paro,costo,comida,semana,persona 0"
ok "sin permiso, ni costos ni comidas" "$(ve $O)" "paro,persona"; ok "ni contándolos" "$(R authenticated $O "select count(*) from chiaplast_reportes")" 2
ok "y la app sabe qué esconder" "$(R authenticated $O "select chiaplast_cerrado_para_mi()")" "{config.finanzas,meal.historial,meal.semanaActual,meal.rol}"
ok "lo que manda sin permiso no da error" "$(manda $O '@01:events:paro2;@02:config.finanzas:robado;@06:meal.historial:metido;@07:events:nuevo;')" ""
ok "entra lo suyo y lo cerrado no cambia" "$(ve $P)" "paro2,costo,comida,semana,persona,nuevo"
ok "tampoco agregando solo lo nuevo" "$(manda $O '@08:meal.historial:metido;@09:events:otro;' nothing)$(ve $P)" "paro2,costo,comida,semana,persona,nuevo,otro"
ok "no lo tapa poniendo otra cosa en su lugar" "$(manda $O '@02:events:encima;' | grep -c 'row-level security')" 1
R authenticated $O "update chiaplast_reportes set datos = '{\"collection\":\"events\",\"record\":{\"dato\":\"x\"}}' where id = '$(id 02)'" >/dev/null; R authenticated $O "update chiaplast_reportes set datos = '{\"collection\":\"meal.historial\",\"record\":{\"dato\":\"x\"}}' where id = '$(id 01)'" >/dev/null
ok "ni cambiándolo directo, ni volviendo cerrado algo abierto" "$(ve $P)" "paro2,costo,comida,semana,persona,nuevo,otro"
ok "con permiso sí se cambia" "$(manda $P '@02:config.finanzas:costo2;')$(ve $P)" "paro2,costo2,comida,semana,persona,nuevo,otro"
ok "desde el panel también" "$(Q -c "update chiaplast_reportes set datos = '{\"collection\":\"config.finanzas\",\"record\":{\"dato\":\"costo3\"}}' where id = '$(id 02)'"; ve $P)" "paro2,costo3,comida,semana,persona,nuevo,otro"
ok "nadie lee la lista desde la app" "$(R authenticated $P "select count(*) from chiaplast_permisos" | grep -c 'permission denied')" 1
for f in "dar_permiso('otra@ejemplo')" "quitar_permiso('duenio@ejemplo')" "poner_candado('chiaplast_reportes')"; do ok "ni se da permiso sola: ${f%%(*}" "$(R authenticated $O "select chiaplast_$f" | grep -c 'permission denied')" 1; done
ok "el último permiso no se quita por error" "$(Q -c "select chiaplast_quitar_permiso('duenio@ejemplo')" | grep -c 'única cuenta')" 1
Q -c "select chiaplast_dar_permiso('otra@ejemplo')" >/dev/null; ok "con permiso, la otra cuenta ya ve" "$(ve $O)" "paro2,costo3,comida,semana,persona,nuevo,otro"
Q -c "select chiaplast_quitar_permiso('otra@ejemplo')" >/dev/null; ok "y se le puede quitar" "$(ve $O)" "paro2,persona,nuevo,otro"
Q -f "$W/sql/etapa-3/1-tabla-nueva.sql" >/dev/null 2>"$W/err" || cat "$W/err"; pone 01 events paro chiaplast_registros; pone 02 config.finanzas costo chiaplast_registros
ok "la tabla nueva nace con el mismo candado" "$(ve $O chiaplast_registros) $(ve $P chiaplast_registros)" "paro paro,costo"
if [ "${JSON:-}" ]; then Q -c "insert into chiaplast_reportes(id,tipo,fecha_reporte,datos) values('$(id 20)','diario','2027-01-02',E'{\"collection\":\"events\",\"record\":{\"dato\":\"a\\\\ud83d\"}}'::json),('$(id 21)','diario','2027-01-02',E'{\"collection\":\"events\",\"record\":{\"dato\":\"a\\\\u0000\"}}'::json),('$(id 22)','diario','2027-01-02',E'{\"collection\":\"config.finanzas\",\"record\":{\"dato\":\"a\\\\ud83d\"}}'::json)"
ok "una fila con un emoji cortado no tumba la lectura de nadie" "$(R authenticated $O "select count(datos::text) from chiaplast_reportes")" 6; fi
Q -c "insert into chiaplast_reportes(id,tipo,fecha_reporte,datos) select gen_random_uuid(),'diario','2027-01-02',json_build_object('collection','events','record',json_build_object('desc',repeat('x',400))) from generate_series(1,20000)"
INI=$(date +%s%N); R authenticated $O "select count(*) from chiaplast_reportes" >/dev/null; MS=$((($(date +%s%N)-INI)/1000000)); echo "info 20,000 filas sin permiso: $MS ms"; ok "con 20,000 filas sigue rápido" "$([ $MS -lt 3000 ] && echo si)" si
for f in 6/2-archivos 6/1-tablets; do Q -f "$W/sql/etapa-$f.sql" >/dev/null 2>"$W/err" || cat "$W/err"; done; ok "3-revisar no encuentra nada por arreglar" "$(Q -f "$W/sql/etapa-6/3-revisar.sql" | grep ARREGLAR)" ""
ok "y avisa si falta el candado" "$(Q -c "begin; drop policy \"costos y comidas: leer\" on chiaplast_registros" -f "$W/sql/etapa-6/3-revisar.sql" -c rollback | grep -c 'falta el candado de costos')" 1
ok "escrito en clave tampoco entra" "$(R authenticated $O "insert into chiaplast_reportes(id,tipo,fecha_reporte,datos) values('$(id 30)','diario','2027-01-02','{\"collection\":\"config\\u002efinanzas\",\"record\":{\"dato\":\"x\"}}')")$(Q -c "select count(*) from chiaplast_reportes where id = '$(id 30)'")" 0
Q -c "grant insert on chiaplast_reportes to anon; create policy pa on chiaplast_reportes for insert to anon with check (true)"; R anon '' "insert into chiaplast_reportes(id,tipo,fecha_reporte,datos) values('$(id 31)','diario','2027-01-02','{\"collection\":\"meal.historial\"}')" >/dev/null; ok "ni sin cuenta" "$(Q -c "select count(*) from chiaplast_reportes where id = '$(id 31)'; drop policy pa on chiaplast_reportes; revoke insert on chiaplast_reportes from anon")" 0
Q -c "insert into chiaplast_permisos(usuario, correo) values (gen_random_uuid(), 'duenio@ejemplo')"; ok "la misma cuenta dos veces cuenta como una" "$(Q -c "select chiaplast_quitar_permiso('duenio@ejemplo')" | grep -c 'única cuenta')" 1
Q -c "alter table chiaplast_registros disable row level security"; ok "sin RLS se detiene y lo dice" "$(Q -f "$W/sql/etapa-7/4-costos-y-comidas.sql" 2>&1 | grep -c 'no tiene activado RLS')" 1; Q -c "alter table chiaplast_registros enable row level security"
Q -f "$W/sql/etapa-7/5-abrir-costos-y-comidas.sql" >/dev/null; ok "5-abrir: todos ven como antes" "$(ve $O chiaplast_registros) $(R authenticated $O "select cardinality(chiaplast_cerrado_para_mi())")" "paro,costo 0"
[ $mal = 0 ] && echo "SQL de costos y comidas${JSON:+, con la columna en json}: todo bien"; exit $mal
