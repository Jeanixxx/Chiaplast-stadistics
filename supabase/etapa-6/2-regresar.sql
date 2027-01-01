-- Etapa 6, para regresar: el buzón deja de recibir. No borra nada: lo que ya llegó se queda y Statistics lo sigue leyendo.
-- Las tablets siguen trabajando y guardan lo suyo; dicen que la nube no recibe y lo mandan cuando se vuelva a correr 1-tablets.sql.
begin;
revoke execute on function public.chiaplast_tablet_enviar(text, text, jsonb) from public, anon, authenticated;
commit;

-- Para parar una sola tablet (por ejemplo, si se pierde), en lugar de todo lo anterior:
--   update public.chiaplast_tablets set activa = false where nombre = 'Tablet DIM';
-- y cambia la contraseña de su cuenta en Authentication > Users.
