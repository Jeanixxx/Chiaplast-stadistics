-- Si una tablet se pierde o alguien más la usa. Cambia el nombre en la línea marcada y corre todo. No borra nada.
-- La tablet deja de mandar y de recibir, y los pendientes que puso en las últimas 24 horas se apartan en otra tabla: las demás tablets ya no los ven.
-- Lo que una computadora ya había recogido sigue en Statistics: eso se elimina ahí. Después cambia la contraseña de esa cuenta en Authentication > Users.
begin;
create table if not exists public.chiaplast_tablet_apartados (like public.chiaplast_tablet_envios, apartado_en timestamptz not null default now());
alter table public.chiaplast_tablet_apartados enable row level security;
revoke all on public.chiaplast_tablet_apartados from public, anon, authenticated;
with cual as (
  update public.chiaplast_tablets set activa = false
  where nombre = 'Tablet DIM'   -- <<< el nombre de la tablet perdida
  returning usuario
), quita as (
  delete from public.chiaplast_tablet_envios e using cual where e.usuario = cual.usuario and e.clase = 'pendiente' and e.recibido_en > now() - interval '24 hours' returning e.*
)
insert into public.chiaplast_tablet_apartados select q.*, now() from quita q;
commit;
select t.nombre, t.activa, (select count(*) from public.chiaplast_tablet_apartados a where a.usuario = t.usuario) as pendientes_apartados from public.chiaplast_tablets t order by t.nombre;
