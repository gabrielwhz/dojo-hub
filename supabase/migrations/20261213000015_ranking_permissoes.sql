-- =============================================================================
-- 15 · RANKING: PERMISSÃO PARA LANÇAR PONTOS + RANKING POR ACADEMIA OU DOJÔ
-- =============================================================================
-- • O dono/admin decide, para cada professor, se ele pode lançar pontos no
--   ranking (cadastrar competições e marcar inscrições/medalhas).
--     - Professor de um ou mais dojôs: lança pontos SÓ para atletas desses dojôs.
--     - Professor geral (todos os dojôs): lança para qualquer atleta.
--   Dono e admin sempre podem. Financeiro nunca.
-- • O "ranking de professores" sai do sistema. No lugar, o ranking pode ser
--   visto da academia inteira ou de um dojô (posições calculadas dentro dele).
-- Pode rodar de novo sem problema.
-- =============================================================================

alter table public.academy_members add column if not exists lanca_ranking boolean not null default true;
alter table public.academy_invites add column if not exists lanca_ranking boolean not null default true;

-- -----------------------------------------------------------------------------
-- Regra central: quem pode lançar pontos no ranking?
--   p_dojo preenchido → precisa ter acesso àquele dojô
--   p_dojo NULL       → basta ter a permissão em algum dojô
--   p_geral = true    → precisa ter a permissão em TODOS os dojôs
--                       (usado para editar/excluir competições, que valem para todos)
-- -----------------------------------------------------------------------------
create or replace function public.lanca_ranking(p_academy uuid, p_dojo uuid default null, p_geral boolean default false)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from academy_members m
    where m.academy_id = p_academy and m.user_id = auth.uid()
      and (m.papel in ('dono', 'admin') or (m.papel = 'professor' and m.lanca_ranking))
      and (m.dojo_id is null or (not p_geral and (p_dojo is null or m.dojo_id = p_dojo))))
$$;
revoke execute on function public.lanca_ranking(uuid, uuid, boolean) from public, anon;
grant  execute on function public.lanca_ranking(uuid, uuid, boolean) to authenticated;

-- Mesma regra, a partir do atleta (lê o dojô dele mesmo que a pessoa não enxergue o aluno)
create or replace function public.lanca_ranking_aluno(p_academy uuid, p_aluno uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from alunos a where a.id = p_aluno and a.academy_id = p_academy
                  and public.lanca_ranking(p_academy, a.dojo_id))
$$;
revoke execute on function public.lanca_ranking_aluno(uuid, uuid) from public, anon;
grant  execute on function public.lanca_ranking_aluno(uuid, uuid) to authenticated;

-- Competições: criar = quem lança pontos; editar/excluir = quem lança em todos os dojôs
drop policy if exists rk_comp_write  on public.ranking_competicoes;
drop policy if exists rk_comp_insert on public.ranking_competicoes;
drop policy if exists rk_comp_update on public.ranking_competicoes;
drop policy if exists rk_comp_delete on public.ranking_competicoes;
create policy rk_comp_insert on public.ranking_competicoes for insert
  with check (public.lanca_ranking(academy_id));
create policy rk_comp_update on public.ranking_competicoes for update
  using (public.lanca_ranking(academy_id, null, true))
  with check (public.lanca_ranking(academy_id, null, true));
create policy rk_comp_delete on public.ranking_competicoes for delete
  using (public.lanca_ranking(academy_id, null, true));

-- Resultados: só de atletas dos dojôs que a pessoa pode lançar
drop policy if exists rk_res_write on public.ranking_resultados;
create policy rk_res_write on public.ranking_resultados for all
  using (public.lanca_ranking_aluno(academy_id, aluno_id))
  with check (public.lanca_ranking_aluno(academy_id, aluno_id));

-- Salvar resultados de uma competição + modalidade (agora conferindo atleta por atleta)
create or replace function public.ranking_salvar_resultados(p_competicao uuid, p_modalidade text, p_linhas jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare c public.ranking_competicoes; l jsonb; v_qtd int := 0; v_aluno public.alunos;
begin
  select * into c from ranking_competicoes where id = p_competicao;
  if c.id is null or not lanca_ranking(c.academy_id) then
    raise exception 'Você não tem permissão para lançar pontos no ranking';
  end if;
  if not ranking_modalidade_valida(p_modalidade) then raise exception 'Modalidade inválida'; end if;

  for l in select * from jsonb_array_elements(p_linhas) loop
    select * into v_aluno from alunos where id = (l ->> 'aluno_id')::uuid and academy_id = c.academy_id;
    if v_aluno.id is null then raise exception 'Atleta não encontrado nesta academia'; end if;
    if not lanca_ranking(c.academy_id, v_aluno.dojo_id) then
      raise exception 'Você não pode lançar pontos para % (outro dojô)', v_aluno.nome;
    end if;

    if (p_modalidade = 'inscricao' and coalesce((l ->> 'inscrito')::boolean, false))
       or (p_modalidade <> 'inscricao' and nullif(l ->> 'colocacao', '') is not null) then
      insert into ranking_resultados (academy_id, competicao_id, aluno_id, modalidade, inscrito, colocacao)
      values (c.academy_id, c.id, v_aluno.id, p_modalidade,
              p_modalidade = 'inscricao', case when p_modalidade = 'inscricao' then null else l ->> 'colocacao' end)
      on conflict (competicao_id, aluno_id, modalidade) do update
        set inscrito = excluded.inscrito, colocacao = excluded.colocacao;
      v_qtd := v_qtd + 1;
    else
      delete from ranking_resultados
       where competicao_id = c.id and aluno_id = v_aluno.id and modalidade = p_modalidade;
    end if;
  end loop;
  return v_qtd;
end $$;
revoke execute on function public.ranking_salvar_resultados(uuid, text, jsonb) from public, anon;
grant  execute on function public.ranking_salvar_resultados(uuid, text, jsonb) to authenticated;

-- -----------------------------------------------------------------------------
-- Ranking da academia inteira ou de um dojô.
-- Qualquer pessoa da equipe vê o ranking completo (mesmo professor de um dojô só),
-- para que a posição de cada atleta seja a real. p_dojo preenchido = ranking do dojô.
-- -----------------------------------------------------------------------------
drop function if exists public.ranking_geral(uuid, char, text, text, uuid, uuid, int);
drop function if exists public.ranking_geral(uuid, char, text, text, uuid, int);
create function public.ranking_geral(
  p_academy uuid,
  p_sexo char(1) default null,
  p_categoria text default null,
  p_modalidade text default null,
  p_dojo uuid default null,
  p_ano int default null)
returns table (
  aluno_id uuid, nome text, sexo char(1), idade int, categoria text,
  graduacao_nome text, graduacao_cor text, graduacao_ordem int,
  dojo_id uuid, dojo_nome text, foto_path text,
  pontos bigint, competicoes bigint, ouros bigint, pratas bigint, bronzes bigint, posicao bigint)
language sql stable security definer set search_path = public as $$
  with pts as (
    select p.aluno_id,
           sum(p.pontos) as pontos,
           count(distinct p.competicao_id) as competicoes,
           count(*) filter (where p.colocacao = 'ouro')   as ouros,
           count(*) filter (where p.colocacao = 'prata')  as pratas,
           count(*) filter (where p.colocacao = 'bronze') as bronzes
    from ranking_v_pontos p
    where p.academy_id = p_academy
      and (p_modalidade is null or p.modalidade = p_modalidade)
      and (p_ano is null or extract(year from p.competicao_data) = p_ano)
    group by p.aluno_id
  )
  select a.aluno_id, a.nome, a.sexo, a.idade, a.categoria,
         a.graduacao_nome, a.graduacao_cor, a.graduacao_ordem,
         a.dojo_id, a.dojo_nome, a.foto_path,
         coalesce(pts.pontos, 0), coalesce(pts.competicoes, 0),
         coalesce(pts.ouros, 0), coalesce(pts.pratas, 0), coalesce(pts.bronzes, 0),
         rank() over (order by coalesce(pts.pontos, 0) desc)
  from ranking_v_atletas a
  left join pts on pts.aluno_id = a.aluno_id
  where a.academy_id = p_academy
    and tem_papel(p_academy)
    and (p_sexo is null or a.sexo = p_sexo)
    and (p_categoria is null or a.categoria = p_categoria)
    and (p_dojo is null or a.dojo_id = p_dojo)
  order by coalesce(pts.pontos, 0) desc, a.nome
$$;
revoke execute on function public.ranking_geral(uuid, char, text, text, uuid, int) from public, anon;
grant  execute on function public.ranking_geral(uuid, char, text, text, uuid, int) to authenticated;

-- Ranking de professores sai do sistema (as tabelas ficam, sem uso, para não perder dados)
drop function if exists public.ranking_professores(uuid, int);

-- -----------------------------------------------------------------------------
-- Equipe: a permissão do ranking entra nas funções de academia, equipe e convite
-- -----------------------------------------------------------------------------
drop function if exists public.minhas_academias();
create function public.minhas_academias()
returns table (academy_id uuid, nome text, slug text, papel public.papel_membro, dojo_id uuid,
               acesso_financeiro boolean, lanca_ranking boolean)
language sql stable security definer set search_path = public as $$
  select a.id, a.nome, a.slug, m.papel, m.dojo_id, m.acesso_financeiro,
         m.papel in ('dono', 'admin') or (m.papel = 'professor' and m.lanca_ranking)
  from public.academy_members m
  join public.academies a on a.id = m.academy_id
  where m.user_id = auth.uid()
  order by a.nome
$$;
revoke execute on function public.minhas_academias() from public, anon;
grant  execute on function public.minhas_academias() to authenticated;

drop function if exists public.equipe_academia(uuid);
create function public.equipe_academia(p_academy uuid)
returns table (user_id uuid, email text, papel public.papel_membro, dojos jsonb, todos_dojos boolean,
               acesso_financeiro boolean, lanca_ranking boolean, nome_exibicao text, desde timestamptz)
language sql stable security definer set search_path = public as $$
  select m.user_id, u.email::text, min(m.papel),
         coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'nome', d.nome) order by d.nome) filter (where d.id is not null), '[]'),
         bool_or(m.dojo_id is null),
         bool_or(m.acesso_financeiro),
         bool_or(m.lanca_ranking),
         max(m.nome_exibicao), min(m.created_at)
  from academy_members m
  join auth.users u on u.id = m.user_id
  left join dojos d on d.id = m.dojo_id
  where m.academy_id = p_academy and tem_papel(p_academy)
  group by m.user_id, u.email
  order by min(m.papel), u.email
$$;
revoke execute on function public.equipe_academia(uuid) from public, anon;
grant  execute on function public.equipe_academia(uuid) to authenticated;

-- Versão nova com o parâmetro p_ranking (a antiga, de 5 parâmetros, é removida)
drop function if exists public.atualizar_acesso_membro(uuid, uuid, public.papel_membro, uuid[], boolean);
create or replace function public.atualizar_acesso_membro(
  p_academy uuid, p_user uuid, p_papel public.papel_membro, p_dojos uuid[], p_financeiro boolean, p_ranking boolean default true)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not tem_papel(p_academy, papeis_gestao()) then raise exception 'Sem permissão'; end if;
  if p_papel = 'dono' then raise exception 'Para trocar o dono, use a transferência de academia'; end if;
  if exists (select 1 from academy_members where academy_id = p_academy and user_id = p_user and papel = 'dono') then
    raise exception 'O acesso do dono não pode ser alterado';
  end if;
  if not exists (select 1 from academy_members where academy_id = p_academy and user_id = p_user) then
    raise exception 'Esta pessoa não faz parte da equipe';
  end if;
  if p_dojos is not null and exists (select 1 from unnest(p_dojos) x where not exists (select 1 from dojos where id = x and academy_id = p_academy)) then
    raise exception 'Dojô inválido';
  end if;

  delete from academy_members where academy_id = p_academy and user_id = p_user;
  insert into academy_members (academy_id, user_id, papel, dojo_id, acesso_financeiro, lanca_ranking)
  select p_academy, p_user, p_papel, x,
         p_papel = 'professor' and coalesce(p_financeiro, false),
         p_papel <> 'professor' or coalesce(p_ranking, true)
  from (select distinct unnest(coalesce(nullif(p_dojos, '{}'), array[null::uuid])) as x) d;
end $$;
revoke execute on function public.atualizar_acesso_membro(uuid, uuid, public.papel_membro, uuid[], boolean, boolean) from public, anon;
grant  execute on function public.atualizar_acesso_membro(uuid, uuid, public.papel_membro, uuid[], boolean, boolean) to authenticated;

create or replace function public.aceitar_convite(p_token uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  c public.academy_invites;
  v_email text;
  v_dojos uuid[];
begin
  select email into v_email from auth.users where id = auth.uid();
  select * into c from public.academy_invites
   where token = p_token and aceito_em is null and expira_em > now();
  if c.id is null then raise exception 'Convite inválido ou expirado'; end if;
  if lower(c.email) <> lower(coalesce(v_email, '')) then
    raise exception 'Este convite foi enviado para outro e-mail';
  end if;

  v_dojos := coalesce(nullif(c.dojo_ids, '{}'), case when c.dojo_id is not null then array[c.dojo_id] end);
  insert into public.academy_members (academy_id, user_id, papel, dojo_id, acesso_financeiro, lanca_ranking)
  select c.academy_id, auth.uid(), c.papel, x,
         c.papel = 'professor' and c.acesso_financeiro,
         c.papel <> 'professor' or c.lanca_ranking
  from unnest(coalesce(v_dojos, array[null::uuid])) x
  where x is null or exists (select 1 from dojos where id = x and academy_id = c.academy_id)
  on conflict do nothing;

  update public.academy_invites set aceito_em = now() where id = c.id;
  return c.academy_id;
end $$;

select 'Migration 15 aplicada: permissão de ranking por professor e ranking por academia/dojô.' as resultado;
