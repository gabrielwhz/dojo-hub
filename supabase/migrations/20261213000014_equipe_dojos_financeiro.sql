-- =============================================================================
-- 14 · EQUIPE: ACESSO A VÁRIOS DOJÔS + FINANCEIRO OPCIONAL PARA PROFESSORES
-- =============================================================================
-- • Um convite (e um membro) pode ter acesso a UM, VÁRIOS ou TODOS os dojôs.
--   No banco: uma linha em academy_members por dojô (dojo_id NULL = todos).
-- • Professor pode receber "acesso ao financeiro". Ele vê e mexe no
--   financeiro (cobranças, receber em espécie, caixa) SÓ dos dojôs dele.
--   Professor com todos os dojôs vê o financeiro da academia inteira.
-- =============================================================================

alter table public.academy_members add column if not exists acesso_financeiro boolean not null default false;
alter table public.academy_invites add column if not exists dojo_ids uuid[];               -- NULL ou vazio = todos os dojôs
alter table public.academy_invites add column if not exists acesso_financeiro boolean not null default false;

-- Convites antigos (um dojô só) passam para a lista
update public.academy_invites set dojo_ids = array[dojo_id] where dojo_id is not null and dojo_ids is null;

-- -----------------------------------------------------------------------------
-- Regra central: quem pode ver/mexer no financeiro de um dojô?
--   • dono, admin e financeiro: como antes (todos os dojôs ou os dojôs deles)
--   • professor COM acesso_financeiro: só os dojôs dele (ou todos, se não tiver restrição)
-- p_dojo NULL = registro da academia inteira (ex.: despesa geral no caixa):
--   professor restrito a dojô NÃO vê.
-- -----------------------------------------------------------------------------
create or replace function public.acessa_financeiro(p_academy uuid, p_dojo uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from academy_members m
    where m.academy_id = p_academy and m.user_id = auth.uid()
      and (
        (m.papel in ('dono', 'admin', 'financeiro') and (m.dojo_id is null or p_dojo is null or m.dojo_id = p_dojo))
        or (m.papel = 'professor' and m.acesso_financeiro and (m.dojo_id is null or m.dojo_id = p_dojo))
      ))
$$;
revoke execute on function public.acessa_financeiro(uuid, uuid) from public, anon;
grant  execute on function public.acessa_financeiro(uuid, uuid) to authenticated;

-- Políticas do financeiro passam a usar a regra acima
drop policy if exists cob_select on public.cobrancas;
drop policy if exists cob_insert on public.cobrancas;
drop policy if exists cob_update on public.cobrancas;
create policy cob_select on public.cobrancas for select using (public.acessa_financeiro(academy_id, dojo_id));
create policy cob_insert on public.cobrancas for insert
  with check (public.acessa_financeiro(academy_id, dojo_id) and status = 'aberta');
create policy cob_update on public.cobrancas for update
  using (public.acessa_financeiro(academy_id, dojo_id) and status = 'aberta')
  with check (public.acessa_financeiro(academy_id, dojo_id) and status = 'aberta');

drop policy if exists lanc_all on public.lancamentos;
create policy lanc_all on public.lancamentos for all
  using (public.acessa_financeiro(academy_id, dojo_id))
  with check (public.acessa_financeiro(academy_id, dojo_id) and cobranca_id is null);

-- Funções do financeiro com a mesma regra
create or replace function public.gerar_mensalidades(p_academy uuid default null, p_competencia date default null)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_comp date := date_trunc('month', coalesce(p_competencia, current_date))::date;
  v_qtd int;
begin
  if auth.uid() is not null then
    if p_academy is null or not acessa_financeiro(p_academy, null) then
      raise exception 'Sem permissão para gerar cobranças';
    end if;
  end if;

  insert into cobrancas (academy_id, dojo_id, matricula_id, aluno_id, responsavel_id, tipo,
                         descricao, competencia, vencimento, valor, forma_cobranca)
  select m.academy_id, m.dojo_id, m.id, m.aluno_id, m.responsavel_financeiro_id, 'mensalidade',
         'Mensalidade ' || to_char(v_comp, 'MM/YYYY') || ' — ' || a.nome,
         v_comp,
         make_date(extract(year from v_comp)::int, extract(month from v_comp)::int, m.dia_vencimento),
         m.valor_mensal, m.forma_cobranca
  from matriculas m
  join alunos a on a.id = m.aluno_id
  where m.status = 'ativa'
    and m.valor_mensal > 0
    and (p_academy is null or m.academy_id = p_academy)
    and coalesce(m.data_inicio, current_date) < (v_comp + interval '1 month')
  on conflict do nothing;

  get diagnostics v_qtd = row_count;
  return v_qtd;
end $$;

create or replace function public.registrar_pagamento(
  p_cobranca uuid,
  p_forma public.forma_pagamento default 'dinheiro',
  p_valor numeric default null,
  p_data date default null,
  p_observacao text default null)
returns void language plpgsql security definer set search_path = public as $$
declare c public.cobrancas;
begin
  select * into c from cobrancas where id = p_cobranca for update;
  if c.id is null or not acessa_financeiro(c.academy_id, c.dojo_id) then
    raise exception 'Cobrança não encontrada ou sem permissão';
  end if;
  if c.status <> 'aberta' then raise exception 'Cobrança já está %', c.status; end if;

  update cobrancas set
    status = 'paga',
    pago_em = coalesce(p_data, hoje_academia(c.academy_id)),
    valor_pago = coalesce(p_valor, valor_atualizado(c, coalesce(p_data, hoje_academia(c.academy_id)))),
    forma_pagamento = p_forma,
    baixa_por = auth.uid(),
    baixa_origem = 'manual',
    observacao = coalesce(p_observacao, observacao)
  where id = c.id;
  -- Se havia boleto emitido, a edge function "gerar-cobrancas" cancela no gateway.
end $$;

create or replace function public.cancelar_cobranca(p_cobranca uuid, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
declare c public.cobrancas;
begin
  select * into c from cobrancas where id = p_cobranca for update;
  if c.id is null or not acessa_financeiro(c.academy_id, c.dojo_id) then
    raise exception 'Cobrança não encontrada ou sem permissão';
  end if;
  if c.status <> 'aberta' then raise exception 'Só cobranças em aberto podem ser canceladas'; end if;
  update cobrancas set status = 'cancelada', observacao = concat_ws(' | ', observacao, 'Cancelada: ' || p_motivo)
   where id = c.id;
  update mensagens_whatsapp set status = 'cancelada' where cobranca_id = c.id and status = 'pendente';
end $$;

-- Painel inicial: números financeiros só dos dojôs que a pessoa pode ver
create or replace function public.painel_resumo(p_academy uuid, p_dojo uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_hoje date := hoje_academia(p_academy);
  v_ini date := date_trunc('month', v_hoje)::date;
  v_fin boolean := acessa_financeiro(p_academy, p_dojo);
  r jsonb;
begin
  if not acessa_dojo(p_academy, p_dojo) then raise exception 'Sem permissão'; end if;
  select jsonb_build_object(
    'alunos_ativos', (select count(*) from alunos where academy_id = p_academy and status = 'ativo'
                        and (p_dojo is null or dojo_id = p_dojo) and acessa_dojo(academy_id, dojo_id)),
    'aguardando_aprovacao', (select count(*) from matriculas where academy_id = p_academy and status = 'aguardando_aprovacao'
                        and (p_dojo is null or dojo_id = p_dojo) and acessa_dojo(academy_id, dojo_id)),
    'aguardando_assinatura', (select count(*) from matriculas where academy_id = p_academy and status = 'aguardando_assinatura'
                        and (p_dojo is null or dojo_id = p_dojo) and acessa_dojo(academy_id, dojo_id)),
    'aniversariantes', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nome', nome, 'dia', extract(day from data_nascimento))
                              order by extract(day from data_nascimento)), '[]')
                        from alunos where academy_id = p_academy and status = 'ativo'
                          and extract(month from data_nascimento) = extract(month from v_hoje)
                          and (p_dojo is null or dojo_id = p_dojo) and acessa_dojo(academy_id, dojo_id)),
    'financeiro', case when not v_fin then null else (
      select jsonb_build_object(
        'previsto_mes',  coalesce(sum(valor - desconto) filter (where status <> 'cancelada' and vencimento >= v_ini and vencimento < v_ini + interval '1 month'), 0),
        'recebido_mes',  coalesce(sum(valor_pago) filter (where status = 'paga' and pago_em >= v_ini and pago_em < v_ini + interval '1 month'), 0),
        'no_prazo',      coalesce(sum(valor - desconto) filter (where status = 'aberta' and vencimento >= v_hoje), 0),
        'pendente',      coalesce(sum(valor - desconto) filter (where status = 'aberta' and vencimento <  v_hoje), 0),
        'qtd_pendentes', count(*) filter (where status = 'aberta' and vencimento < v_hoje))
      from cobrancas where academy_id = p_academy and (p_dojo is null or dojo_id = p_dojo) and acessa_financeiro(academy_id, dojo_id)
    ) end
  ) into r;
  return r;
end $$;

-- -----------------------------------------------------------------------------
-- Academias do usuário logado (agora informando o acesso ao financeiro)
-- -----------------------------------------------------------------------------
drop function if exists public.minhas_academias();
create function public.minhas_academias()
returns table (academy_id uuid, nome text, slug text, papel public.papel_membro, dojo_id uuid, acesso_financeiro boolean)
language sql stable security definer set search_path = public as $$
  select a.id, a.nome, a.slug, m.papel, m.dojo_id, m.acesso_financeiro
  from public.academy_members m
  join public.academies a on a.id = m.academy_id
  where m.user_id = auth.uid()
  order by a.nome
$$;
revoke execute on function public.minhas_academias() from public, anon;
grant  execute on function public.minhas_academias() to authenticated;

-- Equipe agrupada por pessoa: papel, lista de dojôs e acesso ao financeiro
drop function if exists public.equipe_academia(uuid);
create function public.equipe_academia(p_academy uuid)
returns table (user_id uuid, email text, papel public.papel_membro, dojos jsonb, todos_dojos boolean,
               acesso_financeiro boolean, nome_exibicao text, desde timestamptz)
language sql stable security definer set search_path = public as $$
  select m.user_id, u.email::text, min(m.papel),
         coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'nome', d.nome) order by d.nome) filter (where d.id is not null), '[]'),
         bool_or(m.dojo_id is null),
         bool_or(m.acesso_financeiro),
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

-- Dono/admin muda o acesso de alguém da equipe (papel, dojôs e financeiro)
-- p_dojos NULL ou vazio = todos os dojôs
create or replace function public.atualizar_acesso_membro(
  p_academy uuid, p_user uuid, p_papel public.papel_membro, p_dojos uuid[], p_financeiro boolean)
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
  if p_dojos is null or cardinality(p_dojos) = 0 then
    insert into academy_members (academy_id, user_id, papel, dojo_id, acesso_financeiro)
    values (p_academy, p_user, p_papel, null, p_papel = 'professor' and coalesce(p_financeiro, false));
  else
    insert into academy_members (academy_id, user_id, papel, dojo_id, acesso_financeiro)
    select p_academy, p_user, p_papel, x, p_papel = 'professor' and coalesce(p_financeiro, false)
    from (select distinct unnest(p_dojos) as x) d;
  end if;
end $$;

create or replace function public.remover_membro(p_academy uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not tem_papel(p_academy, papeis_gestao()) then raise exception 'Sem permissão'; end if;
  if exists (select 1 from academy_members where academy_id = p_academy and user_id = p_user and papel = 'dono') then
    raise exception 'O dono não pode ser removido';
  end if;
  delete from academy_members where academy_id = p_academy and user_id = p_user;
end $$;

revoke execute on function public.atualizar_acesso_membro(uuid, uuid, public.papel_membro, uuid[], boolean) from public, anon;
revoke execute on function public.remover_membro(uuid, uuid) from public, anon;
grant  execute on function public.atualizar_acesso_membro(uuid, uuid, public.papel_membro, uuid[], boolean) to authenticated;
grant  execute on function public.remover_membro(uuid, uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Convites: vários dojôs + financeiro
-- -----------------------------------------------------------------------------
-- Aceitar: cria uma linha de acesso por dojô convidado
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
  if v_dojos is null then
    insert into public.academy_members (academy_id, user_id, papel, dojo_id, acesso_financeiro)
    values (c.academy_id, auth.uid(), c.papel, null, c.papel = 'professor' and c.acesso_financeiro)
    on conflict do nothing;
  else
    insert into public.academy_members (academy_id, user_id, papel, dojo_id, acesso_financeiro)
    select c.academy_id, auth.uid(), c.papel, x, c.papel = 'professor' and c.acesso_financeiro
    from unnest(v_dojos) x
    where exists (select 1 from dojos where id = x and academy_id = c.academy_id)
    on conflict do nothing;
  end if;

  update public.academy_invites set aceito_em = now() where id = c.id;
  return c.academy_id;
end $$;

-- Convites recebidos: nomes de todos os dojôs do convite
create or replace function public.meus_convites()
returns table (token uuid, academia_nome text, papel public.papel_membro, dojo_nome text, convidado_em timestamptz, expira_em timestamptz)
language sql stable security definer set search_path = public as $$
  select i.token, a.nome, i.papel,
         (select string_agg(d.nome, ', ' order by d.nome) from dojos d
           where d.id = any(coalesce(nullif(i.dojo_ids, '{}'), case when i.dojo_id is not null then array[i.dojo_id] end))),
         i.created_at, i.expira_em
  from academy_invites i
  join academies a on a.id = i.academy_id
  where lower(i.email) = lower((select email from auth.users where id = auth.uid()))
    and i.aceito_em is null and i.expira_em > now()
    and not exists (select 1 from academy_members m where m.academy_id = i.academy_id and m.user_id = auth.uid())
  order by i.created_at desc
$$;
