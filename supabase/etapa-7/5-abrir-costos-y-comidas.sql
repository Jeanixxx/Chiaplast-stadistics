-- Para regresar: costos y comidas los vuelve a ver cualquiera con cuenta de Statistics, como antes. No borra datos de las apps.
-- Se queda sin nadie en la lista de permisos; para cerrar otra vez se dan de nuevo.
begin;
delete from public.chiaplast_permisos;
commit;
select 'Listo. Abierto para todas las cuentas de Statistics.' as sigue;
