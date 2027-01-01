-- Etapa 7, para regresar: las tablets dejan de recibir pendientes. No borra nada; los preventivos y los recorridos siguen llegando igual.
-- Lo que ya había llegado a una tablet se queda en ella. Para prenderlo otra vez, 1-pendientes.sql.
begin;
revoke execute on function public.chiaplast_tablet_pendientes(text[], boolean) from public, anon, authenticated;
commit;
