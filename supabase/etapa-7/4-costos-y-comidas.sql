-- Costos y comidas: solo los ven y los cambian las cuentas que tú elijas. Es opcional y se corre a mano en el editor SQL.
-- Antes: todas las computadoras en 1.8.0 o más nueva y sincronizadas. Una versión anterior seguiría enseñando lo que ya tenía y podría mandar un costo
-- viejo cuando entre alguien con permiso. No cambia ni borra ningún dato. Se puede correr más de una vez.
--
-- Correrlo no cierra nada todavía. Se cierra al dar el primer permiso, y el primero debe ser el tuyo. Uno por renglón:
--   select public.chiaplast_dar_permiso('tu correo de Statistics');
-- Para quitarlo:          select public.chiaplast_quitar_permiso('correo');
-- Para ver quién lo tiene: select correo, desde from public.chiaplast_permisos order by desde;
-- Para abrirlo a todos otra vez: 5-abrir-costos-y-comidas.sql.
--
-- Qué se cierra: Justificación de compras y el Rol de comidas: semana, historial y los datos de cada persona que solo sirven ahí. La lista de
-- personas con su puesto sigue compartida, porque también la usa Equipo de mantenimiento.
begin;

do $$
begin
  if to_regclass('public.chiaplast_reportes') is null then raise exception 'Este proyecto no tiene la tabla de Statistics. No se cambió nada.'; end if;
  -- Sin RLS las reglas de abajo no cuentan y cualquiera con cuenta seguiría leyendo todo.
  if exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname in ('chiaplast_reportes', 'chiaplast_registros') and not c.relrowsecurity) then
    raise exception 'La tabla de Statistics no tiene activado RLS, y sin eso no se puede cerrar nada. No se cambió nada. Corre etapa-6/3-revisar.sql: dice qué arreglar.';
  end if;
end $$;

-- Quién tiene permiso. Vacía = nadie ha cerrado nada y todo sigue como antes.
create table if not exists public.chiaplast_permisos (usuario uuid primary key, correo text not null default '', desde timestamptz not null default now());
alter table public.chiaplast_permisos enable row level security;
revoke all on public.chiaplast_permisos from public, anon, authenticated;

-- Qué tipos de registro se cierran. Statistics lo pregunta y esconde las pantallas que tocan.
create or replace function public.chiaplast_tipos_cerrados() returns text[] language sql immutable set search_path = '' as
$$ select array['config.finanzas', 'meal.historial', 'meal.semanaActual', 'meal.rol'] $$;

-- ¿Esta fila es de un tipo cerrado? Recibe datos como texto: la columna puede ser json con textos que no se pueden convertir, y una fila así
-- no debe tumbar la lectura de todas. Si nombra un tipo cerrado y no se puede leer, se cuenta como cerrada.
create or replace function public.chiaplast_cerrado(p_datos text) returns boolean language plpgsql immutable set search_path = '' as $$
begin
  -- \u0020 a \u007f son letras y signos normales escritos en clave: la app no los manda así; se leen para saber qué dicen.
  if p_datos is null or p_datos !~ ('\\u00[2-7]|' || '"(' || replace(array_to_string(public.chiaplast_tipos_cerrados(), '|'), '.', '\.') || ')"') then return false; end if;
  return coalesce(p_datos::jsonb ->> 'collection' = any (public.chiaplast_tipos_cerrados()), false);
exception when others then return true;
end $$;

create or replace function public.chiaplast_ve_todo() returns boolean language sql stable security definer set search_path = '' as
$$ select not exists (select 1 from public.chiaplast_permisos) or exists (select 1 from public.chiaplast_permisos p where p.usuario = (select auth.uid())) $$;

-- Lo que pregunta Statistics: qué está cerrado para esta cuenta. Vacío = nada.
create or replace function public.chiaplast_cerrado_para_mi() returns text[] language sql stable security definer set search_path = '' as
$$ select case when public.chiaplast_ve_todo() then '{}'::text[] else public.chiaplast_tipos_cerrados() end $$;

-- Lo que manda una cuenta sin permiso no entra, y no da error: una computadora con una versión anterior sigue enviando todo lo demás.
-- Desde el panel (sin cuenta) no se detiene nada.
create or replace function public.chiaplast_cuidar_cerrados() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if ((select auth.uid()) is not null or coalesce(current_setting('role', true), '') in ('anon', 'authenticated')) and not public.chiaplast_ve_todo()
    and (public.chiaplast_cerrado(new.datos::text) or (tg_op = 'UPDATE' and public.chiaplast_cerrado(old.datos::text))) then return null; end if;
  return new;
end $$;

-- Pone el candado en una tabla de Statistics. Lo usa también etapa-3/1-tabla-nueva.sql.
create or replace function public.chiaplast_poner_candado(p_tabla text) returns void language plpgsql set search_path = '' as $$
declare regla text := '(select public.chiaplast_ve_todo()) or not public.chiaplast_cerrado(datos::text)';
begin
  execute format('drop trigger if exists chiaplast_cuidar_cerrados on public.%I', p_tabla);
  execute format('create trigger chiaplast_cuidar_cerrados before insert or update on public.%I for each row execute function public.chiaplast_cuidar_cerrados()', p_tabla);
  execute format('drop policy if exists "costos y comidas: leer" on public.%I', p_tabla);
  execute format('create policy "costos y comidas: leer" on public.%I as restrictive for select to public using (%s)', p_tabla, regla);
  execute format('drop policy if exists "costos y comidas: cambiar" on public.%I', p_tabla);
  execute format('create policy "costos y comidas: cambiar" on public.%I as restrictive for update to public using (%s)', p_tabla, regla);
  execute format('drop policy if exists "costos y comidas: borrar" on public.%I', p_tabla);
  execute format('create policy "costos y comidas: borrar" on public.%I as restrictive for delete to public using (%s)', p_tabla, regla);
end $$;

select public.chiaplast_poner_candado(c.relname) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname in ('chiaplast_reportes', 'chiaplast_registros') and c.relkind in ('r', 'p');

-- Solo para el panel.
create or replace function public.chiaplast_dar_permiso(p_correo text) returns text language plpgsql security definer set search_path = '' as $$
declare u uuid;
begin
  select id into u from auth.users where lower(email) = lower(btrim(p_correo));
  if u is null then return 'No hay ninguna cuenta con ese correo. No se cambió nada.'; end if;
  if to_regclass('public.chiaplast_tablets') is not null and exists (select 1 from public.chiaplast_tablets t where t.usuario = u) then return 'Esa cuenta es de una tablet. No se cambió nada.'; end if;
  insert into public.chiaplast_permisos (usuario, correo) values (u, lower(btrim(p_correo))) on conflict (usuario) do update set correo = excluded.correo;
  return 'Listo: ' || lower(btrim(p_correo)) || ' ve costos y comidas. Con permiso: ' || (select count(*) from public.chiaplast_permisos) || '.';
end $$;
create or replace function public.chiaplast_quitar_permiso(p_correo text) returns text language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.chiaplast_permisos where correo = lower(btrim(p_correo))) then return 'Esa cuenta no tenía permiso. No se cambió nada.'; end if;
  -- Sin nadie en la lista se abriría para todos: eso se hace a propósito, con el otro archivo.
  if not exists (select 1 from public.chiaplast_permisos where correo <> lower(btrim(p_correo))) then return 'Es la única cuenta con permiso. Da permiso a otra antes, o corre 5-abrir-costos-y-comidas.sql para abrirlo a todos. No se cambió nada.'; end if;
  delete from public.chiaplast_permisos where correo = lower(btrim(p_correo));
  return 'Listo: ' || lower(btrim(p_correo)) || ' ya no ve costos ni comidas.';
end $$;

revoke all on function public.chiaplast_tipos_cerrados(), public.chiaplast_cerrado(text), public.chiaplast_ve_todo(), public.chiaplast_cerrado_para_mi(), public.chiaplast_cuidar_cerrados(),
  public.chiaplast_poner_candado(text), public.chiaplast_dar_permiso(text), public.chiaplast_quitar_permiso(text) from public, anon, authenticated;
-- Las reglas de la tabla las usan con la cuenta de quien pregunta; ninguna dice quién tiene permiso.
grant execute on function public.chiaplast_tipos_cerrados(), public.chiaplast_cerrado(text), public.chiaplast_ve_todo() to anon, authenticated;
grant execute on function public.chiaplast_cerrado_para_mi() to authenticated;
commit;
select 'Listo, todavía no se cierra nada. Ahora date permiso: select public.chiaplast_dar_permiso(''tu correo'');' as sigue;
