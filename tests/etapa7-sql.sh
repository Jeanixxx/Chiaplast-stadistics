#!/bin/bash
# Prueba supabase/etapa-7 en un PostgreSQL propio y desechable. No se conecta a ninguna nube. Uso: bash tests/etapa7-sql.sh
set -u
S="$(cd "$(dirname "$0")/../supabase" && pwd)"; B=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | tail -1)
[ -x "$B/initdb" ] || { echo "Sin PostgreSQL: no se probó el SQL"; exit "${SIN_PG:-0}"; }
W=$(mktemp -d /tmp/etapa7-pg.XXXXXX); mkdir "$W/sock" "$W/sql"; cp -R "$S"/etapa-3 "$S"/etapa-6 "$S"/etapa-7 "$W/sql"; chmod -R a+rX "$W"
COMO=(); [ "$(id -u)" = 0 ] && { chown -R postgres "$W"; COMO=(runuser -u postgres --); }
"${COMO[@]}" "$B/initdb" -D "$W/data" -A trust -U postgres >/dev/null
"${COMO[@]}" "$B/pg_ctl" -D "$W/data" -o "-p 54398 -k $W/sock -c listen_addresses=" -l "$W/log" -w start >/dev/null
trap '"${COMO[@]}" "$B/pg_ctl" -D "$W/data" -m fast -w stop >/dev/null' EXIT
Q(){ "$B/psql" -h "$W/sock" -p 54398 -U postgres -d postgres -v ON_ERROR_STOP=1 -qAt "$@"; }
mal=0; ok(){ if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: «$2» en vez de «$3»"; mal=1; fi; }
T1=00000000-0000-4000-8000-0000000000a1; T2=00000000-0000-4000-8000-0000000000a2; P=00000000-0000-4000-8000-0000000000b1; MARCA=a3e28a1f-4800-5f6c-bfb7-7e9a5372f74a
Q -c "create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; create schema auth; grant usage on schema auth, public to anon, authenticated;
 create table auth.users(id uuid primary key, email text unique); insert into auth.users values ('$T1','dim@ejemplo'),('$T2','cam@ejemplo'),('$P','persona@ejemplo');
 create function auth.uid() returns uuid language sql stable as \$\$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid \$\$; grant execute on function auth.uid() to anon, authenticated;
 alter default privileges in schema public grant all on tables to anon, authenticated, service_role; alter default privileges in schema public grant execute on functions to anon, authenticated, service_role; create publication supabase_realtime;
 create schema storage; grant usage on schema storage to anon, authenticated; create table storage.objects(bucket_id text, name text); alter table storage.objects enable row level security;"
ok "sin la etapa 6 se detiene y lo dice" "$(Q -f "$W/sql/etapa-7/1-pendientes.sql" 2>&1 | grep -c 'Falta correr primero')" 1
for f in 6/0-proyecto-de-prueba 6/1-tablets 6/2-archivos 7/1-pendientes 7/1-pendientes 6/1-tablets; do Q -f "$W/sql/etapa-$f.sql" >/dev/null 2>"$W/err"; grep -i error "$W/err"; done
[ "${JSON:-}" ] && Q -c "alter table chiaplast_reportes alter datos drop default, alter datos type json using datos::json"
Q -c "select chiaplast_alta_tablet('dim@ejemplo','Tablet DIM'), chiaplast_alta_tablet('cam@ejemplo','Tablet CAM')" >/dev/null
ok "3-revisar no encuentra nada por arreglar" "$(Q -f "$W/sql/etapa-6/3-revisar.sql" | grep -c ARREGLAR)" 0
R(){ Q -c "begin; set local role $1; set local request.jwt.claim.sub = '$2'; $3; commit" 2>&1 | head -1; }
pide(){ R authenticated "$1" "select $2 from chiaplast_tablet_pendientes('{DIM,BSL}') r"; }
pone(){ Q -c "insert into ${5:-chiaplast_reportes}(id,tipo,fecha_reporte,datos,actualizado_en) values('00000000-0000-4000-9000-0000000000$1','diario','2027-01-02',jsonb_build_object('_syncVersion',1,'collection','$2','record','$3'::jsonb,'deleted',${6:-false},'clientUpdatedAt','2027-01-02T10:00:00.000Z')::text::${JSON:-jsonb}, now() - interval '$4')"; }
pone 01 kanban '{"id":"a","title":"Revisar chumacera","status":"todo","envio":7,"costo":99}' '1 day'; pone 02 kanban '{"id":"b","title":"Vieja","status":"done"}' '40 days'; pone 03 kanban '{"id":"c","title":"Recién hecha","status":"done"}' '3 days'; pone 04 kanban '{"id":"d","title":"Abierta de hace un año","status":"todo"}' '400 days'
pone 05 reminders '{"id":"r","title":"Engrasar","date":"2027-01-09","time":"09:30","done":false}' '1 day'; pone 06 kanban 'null' '2 days' chiaplast_reportes true; pone 07 events '{"id":"e","title":"Un paro","costo":5}' '1 day'; pone 08 reminders 'null' '200 days' chiaplast_reportes true
ok "llegan los pendientes y los recordatorios, y nada más" "$(pide $T1 "(select string_agg(p -> 'registro' ->> 'id', ',' order by p -> 'registro' ->> 'id') from jsonb_array_elements(r -> 'pendientes') p)")" "a,c,d,r"
ok "sin los campos que no se ven en la tablet, y con su último envío" "$(pide $T1 "(select p - 'actualizado' from jsonb_array_elements(r -> 'pendientes') p where p -> 'registro' ->> 'id' = 'a')")" '{"nube": "00000000-0000-4000-9000-000000000001", "tipo": "tarea", "envio": 7, "registro": {"id": "a", "title": "Revisar chumacera", "status": "todo"}}'
ok "y los eliminados hace poco" "$(pide $T1 "r -> 'borrados'")" '["00000000-0000-4000-9000-000000000006"]'
ok "queda cuándo los pidió y de qué áreas es" "$(Q -c "select pendientes_en is not null, areas from chiaplast_tablets where usuario='$T1'")" "t|{DIM,BSL}"
R authenticated $T2 "select chiaplast_tablet_enviar('K7M','1.6.0','[{\"llave\":\"pendiente|tarea|z|1\",\"clase\":\"pendiente\",\"fecha\":\"2027-01-02\",\"registro\":{\"v\":1,\"id\":\"z\"}},{\"llave\":\"preventivo|q|1|t\",\"clase\":\"preventivo\",\"fecha\":\"2027-01-02\",\"registro\":{}}]')" >/dev/null
ok "lo que puso otra tablet se ve aunque ninguna computadora lo haya recogido; los preventivos no salen" "$(pide $T1 "(select jsonb_agg(e -> 'registro') from jsonb_array_elements(r -> 'envios') e)")" '[{"v": 1, "id": "z"}]'
ok "la clase rara se sigue rechazando" "$(R authenticated $T1 "select jsonb_array_length(chiaplast_tablet_enviar('K','1','[{\"llave\":\"xxx\",\"clase\":\"otra\",\"fecha\":\"2027-01-02\",\"registro\":{}}]') -> 'rechazadas')")" 1
ok "una persona no la usa" "$(pide $P "r" | grep -c 'no es de una tablet activa')" 1; ok "sin cuenta tampoco" "$(R anon '' "select chiaplast_tablet_pendientes('{}')" | grep -c 'permission denied')" 1
Q -c "update chiaplast_tablets set activa=false where usuario='$T2'"; ok "ni una tablet desactivada" "$(pide $T2 "r" | grep -c 'no es de una tablet activa')" 1
for t in chiaplast_reportes chiaplast_tablets chiaplast_tablet_envios; do ok "la tablet sigue sin leer $t" "$(R authenticated $T1 "select count(*) from $t")" 0; done
ok "sin áreas también contesta" "$(R authenticated $T1 "select jsonb_array_length(chiaplast_tablet_pendientes(null) -> 'pendientes')")" 4
Q -f "$W/sql/etapa-3/1-tabla-nueva.sql" >/dev/null 2>&1; pone 09 kanban '{"id":"n","title":"En la nueva","status":"todo"}' '1 day' chiaplast_registros
ok "con la tabla nueva a medias sigue leyendo la de siempre" "$(pide $T1 "jsonb_array_length(r -> 'pendientes')")" 4
Q -c "insert into chiaplast_registros(id,tipo,fecha_reporte,datos) values('$MARCA','diario','2027-01-02','{\"collection\":\"marca\",\"lista\":true}')"; ok "y cuando está lista, la nueva" "$(pide $T1 "(select string_agg(p -> 'registro' ->> 'id', ',') from jsonb_array_elements(r -> 'pendientes') p)")" n
ok "con la tabla nueva tampoco queda nada por arreglar" "$(Q -f "$W/sql/etapa-6/3-revisar.sql" | grep -c ARREGLAR)" 0
Q -f "$W/sql/etapa-7/2-regresar.sql"; ok "2-regresar: deja de contestar" "$(pide $T1 "r" | grep -c 'permission denied')" 1; ok "y los preventivos siguen entrando" "$(R authenticated $T1 "select jsonb_array_length(chiaplast_tablet_enviar('K','1','[{\"llave\":\"preventivo|w|1|t\",\"clase\":\"preventivo\",\"fecha\":\"2027-01-02\",\"registro\":{}}]') -> 'recibidas')")" 1
Q -f "$W/sql/etapa-7/1-pendientes.sql" >/dev/null; ok "y se vuelve a prender" "$(pide $T1 "jsonb_array_length(r -> 'pendientes')")" 1
[ $mal = 0 ] && echo "SQL de la etapa 7${JSON:+, con la columna en json}: todo bien"; exit $mal
