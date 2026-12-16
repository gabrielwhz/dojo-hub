-- =============================================================================
-- 23 · Exames de faixa: corrige o "sem permissão" ao criar um exame
-- Ao criar, o sistema lê o exame recém-criado de volta. A regra de leitura
-- consultava a própria tabela e ainda não "enxergava" a linha nova.
-- Agora a regra olha direto as colunas do exame (dono do exame, gestão da
-- academia ou professor chamado para o exame).
-- =============================================================================
drop policy if exists exames_sel on public.exames;
create policy exames_sel on public.exames for select using (
  owner_id = auth.uid()
  or public.tem_papel(academy_id, public.papeis_gestao())
  or (public.tem_papel(academy_id) and exists (
        select 1 from public.exame_membros m where m.exame_id = exames.id and m.user_id = auth.uid()))
);
drop policy if exists exames_upd on public.exames;
create policy exames_upd on public.exames for update
  using (owner_id = auth.uid() or public.tem_papel(academy_id, public.papeis_gestao()))
  with check (owner_id = auth.uid() or public.tem_papel(academy_id, public.papeis_gestao()));
drop policy if exists exames_del on public.exames;
create policy exames_del on public.exames for delete
  using (owner_id = auth.uid() or public.tem_papel(academy_id, public.papeis_gestao()));
