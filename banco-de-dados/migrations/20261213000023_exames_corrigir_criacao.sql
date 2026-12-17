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
