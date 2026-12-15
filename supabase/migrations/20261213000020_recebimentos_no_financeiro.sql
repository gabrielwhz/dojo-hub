-- =============================================================================
-- 20 · Aba "Boleto e Pix" no Financeiro
-- Quem tem papel financeiro também passa a ver as transferências (repasses)
-- da academia, e a tabela entra no tempo real para a tela se atualizar sozinha.
-- =============================================================================
drop policy if exists repasses_select on public.repasses;
create policy repasses_select on public.repasses for select
  using (public.tem_papel(academy_id, public.papeis_financeiro()) or public.eh_admin_plataforma());

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'repasses') then
    alter publication supabase_realtime add table public.repasses;
  end if;
end $$;
