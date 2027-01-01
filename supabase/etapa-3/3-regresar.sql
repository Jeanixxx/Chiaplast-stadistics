-- Etapa 3, para regresar: la tabla de hoy vuelve a aceptar cambios, con los mismos permisos que tenía antes de cerrarla.
-- En la tabla nueva solo quita la marca de «lista», para que ningún otro equipo se pase a ella; no toca sus registros ni la copia.
-- Los equipos que ya pasaron a la tabla nueva la siguen usando: para que regresen hay que
-- publicar la versión anterior de la app. Se puede correr más de una vez.
begin;

-- La marca primero: los equipos que siguen en la tabla de hoy se quedan en ella. La segunda vez ya no hay nada que cambiar.
do $$
begin
  if to_regclass('public.chiaplast_registros') is not null then
    update public.chiaplast_registros set datos = jsonb_set(datos::jsonb, '{lista}', 'false')
      where datos->>'collection' = 'marca' and datos->>'lista' = 'true';
  end if;
end $$;

do $$
declare p record;
begin
  if to_regclass('public.chiaplast_permisos_antes') is null then
    raise notice 'La tabla no estaba cerrada: no hay nada que regresar.';
    return;
  end if;
  for p in select rol, permiso, columna from public.chiaplast_permisos_antes loop
    execute format('grant %s%s on public.chiaplast_reportes to %s', p.permiso, case when p.columna = '' then '' else format(' (%I)', p.columna) end,
      case when p.rol = 'PUBLIC' then 'public' else quote_ident(p.rol) end);
  end loop;
end $$;

commit;

-- Para comprobar: deben salir los permisos de antes.
select grantee, privilege_type from information_schema.role_table_grants
where table_schema = 'public' and table_name = 'chiaplast_reportes' and grantee in ('anon', 'authenticated', 'PUBLIC') order by 1, 2;
