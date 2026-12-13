-- =============================================================================
-- 04 · STORAGE: fotos dos alunos, contratos, documentos e logos
-- Convenção de caminho: <academy_id>/<qualquer coisa>
--   fotos-alunos/<academy_id>/<aluno_id>.jpg
--   contratos/<academy_id>/<matricula_id>/<contrato_id>.pdf
--   documentos/<academy_id>/<aluno_id>/<arquivo>
--   logos/<academy_id>/logo.png
-- Todos os buckets são PRIVADOS (exceto logos); o app usa URLs assinadas.
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('fotos-alunos', 'fotos-alunos', false, 5242880,  array['image/jpeg', 'image/png', 'image/webp']),
  ('contratos',    'contratos',    false, 15728640, array['application/pdf']),
  ('documentos',   'documentos',   false, 15728640, array['application/pdf', 'image/jpeg', 'image/png']),
  ('logos',        'logos',        true,  2097152,  array['image/jpeg', 'image/png', 'image/svg+xml', 'image/webp'])
on conflict (id) do nothing;

-- academy_id = primeira pasta do caminho
create or replace function public.storage_academy(p_name text)
returns uuid language plpgsql immutable as $$
begin
  return (string_to_array(p_name, '/'))[1]::uuid;
exception when others then
  return null;
end $$;

-- Fotos: equipe vê; gestão e professores enviam/trocam (foto é campo do ADM)
create policy fotos_select on storage.objects for select to authenticated
  using (bucket_id = 'fotos-alunos' and public.tem_papel(public.storage_academy(name)));
create policy fotos_write on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos-alunos' and public.tem_papel(public.storage_academy(name), public.papeis_ensino()));
create policy fotos_update on storage.objects for update to authenticated
  using (bucket_id = 'fotos-alunos' and public.tem_papel(public.storage_academy(name), public.papeis_ensino()));
create policy fotos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'fotos-alunos' and public.tem_papel(public.storage_academy(name), public.papeis_gestao()));

-- Contratos e documentos: gestão + financeiro
create policy contratos_select on storage.objects for select to authenticated
  using (bucket_id in ('contratos', 'documentos') and public.tem_papel(public.storage_academy(name), public.papeis_financeiro()));
create policy contratos_write on storage.objects for insert to authenticated
  with check (bucket_id in ('contratos', 'documentos') and public.tem_papel(public.storage_academy(name), public.papeis_financeiro()));
create policy contratos_delete on storage.objects for delete to authenticated
  using (bucket_id in ('contratos', 'documentos') and public.tem_papel(public.storage_academy(name), public.papeis_gestao()));

-- Logos: leitura pública (bucket público); escrita só gestão
create policy logos_write on storage.objects for insert to authenticated
  with check (bucket_id = 'logos' and public.tem_papel(public.storage_academy(name), public.papeis_gestao()));
create policy logos_update on storage.objects for update to authenticated
  using (bucket_id = 'logos' and public.tem_papel(public.storage_academy(name), public.papeis_gestao()));
