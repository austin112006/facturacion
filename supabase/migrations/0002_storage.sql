-- =====================================================================
--  Storage: bucket público "logos" para los logos de las empresas
--  Ejecutar DESPUÉS de 0001_esquema_pos.sql
--  Ruta de archivos: logos/<empresa_id>/logo-<timestamp>.<ext>
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('logos', 'logos', true, 2097152, array['image/png','image/jpeg','image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "logos_lectura_publica" on storage.objects;
drop policy if exists "logos_admin_insert" on storage.objects;
drop policy if exists "logos_admin_update" on storage.objects;
drop policy if exists "logos_admin_delete" on storage.objects;

-- Lectura pública (el bucket es público para que el logo salga en PDF/tickets)
create policy "logos_lectura_publica" on storage.objects
  for select to public
  using (bucket_id = 'logos');

-- Solo el admin de la empresa puede subir/cambiar/eliminar archivos en su carpeta
create policy "logos_admin_insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'logos'
    and (storage.foldername(name))[1] = (select public.mi_empresa_id())::text
    and (select public.mi_rol()) = 'admin'
  );

create policy "logos_admin_update" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'logos'
    and (storage.foldername(name))[1] = (select public.mi_empresa_id())::text
    and (select public.mi_rol()) = 'admin'
  )
  with check (
    bucket_id = 'logos'
    and (storage.foldername(name))[1] = (select public.mi_empresa_id())::text
    and (select public.mi_rol()) = 'admin'
  );

create policy "logos_admin_delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'logos'
    and (storage.foldername(name))[1] = (select public.mi_empresa_id())::text
    and (select public.mi_rol()) = 'admin'
  );
