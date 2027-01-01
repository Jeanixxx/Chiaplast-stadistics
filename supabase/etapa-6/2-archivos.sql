-- Etapa 6, paso 2: el almacén de archivos. Va después de 1-tablets.sql y antes de dar de alta la primera tablet. Se puede correr más de una vez.
-- En él están las versiones nuevas de las apps. Una tablet solo puede leer la suya (informes.json y el APK, que debe llamarse informes-…);
-- no ve otros archivos y no agrega, cambia ni borra ninguno. A las cuentas de persona no les quita nada: siguen leyendo las versiones.
begin;
drop policy if exists "versiones: leer con sesion" on storage.objects;
create policy "versiones: leer con sesion" on storage.objects for select to authenticated using (bucket_id = 'chiaplast-versiones');
drop policy if exists "tablets: solo leen su version" on storage.objects;
create policy "tablets: solo leen su version" on storage.objects as restrictive for select to authenticated using (not (select public.chiaplast_es_tablet()) or (bucket_id = 'chiaplast-versiones' and name like 'informes%'));
drop policy if exists "tablets: no agregan archivos" on storage.objects;
create policy "tablets: no agregan archivos" on storage.objects as restrictive for insert to authenticated with check (not (select public.chiaplast_es_tablet()));
drop policy if exists "tablets: no cambian archivos" on storage.objects;
create policy "tablets: no cambian archivos" on storage.objects as restrictive for update to authenticated using (not (select public.chiaplast_es_tablet()));
drop policy if exists "tablets: no borran archivos" on storage.objects;
create policy "tablets: no borran archivos" on storage.objects as restrictive for delete to authenticated using (not (select public.chiaplast_es_tablet()));
commit;
