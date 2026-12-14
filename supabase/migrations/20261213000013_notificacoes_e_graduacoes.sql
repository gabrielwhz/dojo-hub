-- =============================================================================
-- 13 · CENTRAL DE NOTIFICAÇÕES + GRADUAÇÕES EDITÁVEIS
-- =============================================================================

-- #############################################################################
-- PARTE A — NOTIFICAÇÕES DO SISTEMA
-- #############################################################################
-- • Avisos da plataforma: novidades, manutenções, dicas. Publicados pelos
--   administradores da plataforma (você) e vistos por todos os usuários logados.
-- • Convites: se alguém convidou o seu e-mail para uma academia, aparece na
--   tela inicial com o botão Aceitar/Recusar.
--
-- Para virar administrador da plataforma (poder publicar avisos), rode UMA vez:
--   insert into public.admins_plataforma (user_id)
--   select id from auth.users where email = 'SEU_EMAIL@exemplo.com';
-- #############################################################################

create table if not exists public.admins_plataforma (
  user_id uuid primary key references auth.users(id) on delete cascade,
  criado_em timestamptz not null default now()
);
alter table public.admins_plataforma enable row level security;
revoke all on public.admins_plataforma from anon, authenticated;

create or replace function public.eh_admin_plataforma()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins_plataforma where user_id = auth.uid())
$$;
revoke execute on function public.eh_admin_plataforma() from public, anon;
grant  execute on function public.eh_admin_plataforma() to authenticated;

create table if not exists public.avisos_sistema (
  id           uuid primary key default gen_random_uuid(),
  titulo       text not null check (length(trim(titulo)) between 3 and 120),
  mensagem     text not null,
  tipo         text not null default 'info' check (tipo in ('info', 'novidade', 'importante', 'manutencao')),
  link         text,                                 -- opcional: "Saiba mais"
  publicado_em timestamptz not null default now(),
  expira_em    timestamptz,                          -- opcional: some sozinho depois desta data
  ativo        boolean not null default true,
  criado_por   uuid references auth.users(id) on delete set null
);
create index if not exists avisos_sistema_pub on public.avisos_sistema (publicado_em desc);

create table if not exists public.avisos_lidos (
  aviso_id uuid not null references public.avisos_sistema(id) on delete cascade,
  user_id  uuid not null references auth.users(id) on delete cascade,
  lido_em  timestamptz not null default now(),
  primary key (aviso_id, user_id)
);

alter table public.avisos_sistema enable row level security;
alter table public.avisos_lidos   enable row level security;
revoke all on public.avisos_sistema, public.avisos_lidos from anon;
grant select, insert, update, delete on public.avisos_sistema, public.avisos_lidos to authenticated;

drop policy if exists avisos_ler on public.avisos_sistema;
create policy avisos_ler on public.avisos_sistema for select to authenticated
  using ((ativo and publicado_em <= now() and (expira_em is null or expira_em > now())) or public.eh_admin_plataforma());
drop policy if exists avisos_admin on public.avisos_sistema;
create policy avisos_admin on public.avisos_sistema for all to authenticated
  using (public.eh_admin_plataforma()) with check (public.eh_admin_plataforma());

drop policy if exists lidos_meus on public.avisos_lidos;
create policy lidos_meus on public.avisos_lidos for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Convites pendentes para o e-mail de quem está logado
create or replace function public.meus_convites()
returns table (token uuid, academia_nome text, papel public.papel_membro, dojo_nome text, convidado_em timestamptz, expira_em timestamptz)
language sql stable security definer set search_path = public as $$
  select i.token, a.nome, i.papel, d.nome, i.created_at, i.expira_em
  from academy_invites i
  join academies a on a.id = i.academy_id
  left join dojos d on d.id = i.dojo_id
  where lower(i.email) = lower((select email from auth.users where id = auth.uid()))
    and i.aceito_em is null and i.expira_em > now()
    and not exists (select 1 from academy_members m where m.academy_id = i.academy_id and m.user_id = auth.uid())
  order by i.created_at desc
$$;

create or replace function public.recusar_convite(p_token uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from academy_invites
   where token = p_token and aceito_em is null
     and lower(email) = lower((select email from auth.users where id = auth.uid()));
end $$;

revoke execute on function public.meus_convites()       from public, anon;
revoke execute on function public.recusar_convite(uuid) from public, anon;
grant  execute on function public.meus_convites()       to authenticated;
grant  execute on function public.recusar_convite(uuid) to authenticated;

-- Aviso de boas-vindas (só se ainda não existir nenhum)
insert into public.avisos_sistema (titulo, mensagem, tipo)
select 'Bem-vindo ao Dojô! 🥋',
       'Crie a sua academia, cadastre os dojôs e os planos e envie o link de matrícula para os pais. Eles preenchem a ficha, assinam o contrato e tiram a selfie pelo celular. Você só aceita ou recusa.',
       'novidade'
where not exists (select 1 from public.avisos_sistema);

-- #############################################################################
-- PARTE B — GRADUAÇÕES (faixas) COM HISTÓRICO EDITÁVEL
-- #############################################################################
-- O HISTÓRICO passa a mandar: a faixa atual do aluno é sempre a da graduação
-- mais recente (pela data). Assim dá para registrar, editar a data ou a faixa
-- e remover uma graduação, e a faixa atual se ajusta sozinha.
-- #############################################################################

alter table public.historico_graduacoes add column if not exists examinador text;
alter table public.historico_graduacoes add column if not exists updated_at timestamptz not null default now();

-- O gatilho antigo (mudar a faixa do aluno criava histórico) sai de cena:
-- agora o caminho é o inverso (histórico → faixa atual)
drop trigger if exists trg_alunos_graduacao on public.alunos;

-- Recalcula a faixa atual de um aluno a partir do histórico
create or replace function public.recalcular_faixa(p_aluno uuid)
returns void language sql security definer set search_path = public as $$
  update alunos a set graduacao_id = (
    select h.graduacao_id from historico_graduacoes h
    where h.aluno_id = a.id
    order by h.data_exame desc, h.created_at desc
    limit 1)
  where a.id = p_aluno
$$;
revoke execute on function public.recalcular_faixa(uuid) from public, anon, authenticated;

create or replace function public.trg_historico_recalcula()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then perform recalcular_faixa(old.aluno_id); end if;
  if tg_op in ('INSERT', 'UPDATE') then
    perform recalcular_faixa(new.aluno_id);
    if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  end if;
  return null;
end $$;
drop trigger if exists trg_historico_graduacoes_faixa on public.historico_graduacoes;
create trigger trg_historico_graduacoes_faixa after insert or update or delete on public.historico_graduacoes
  for each row execute function public.trg_historico_recalcula();

-- Alunos que já têm faixa mas nenhum histórico: cria o registro inicial
insert into public.historico_graduacoes (academy_id, aluno_id, graduacao_id, data_exame, observacao)
select a.academy_id, a.id, a.graduacao_id, a.created_at::date, 'Faixa registrada antes do histórico'
from public.alunos a
where a.graduacao_id is not null
  and not exists (select 1 from public.historico_graduacoes h where h.aluno_id = a.id);

-- Registrar a mesma faixa para vários alunos de uma vez (dia de exame)
-- p_itens: [{ "aluno_id": "...", "graduacao_id": "..." }, ...]
create or replace function public.registrar_exame_faixa(p_academy uuid, p_data date, p_examinador text, p_observacao text, p_itens jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare it jsonb; v_qtd int := 0; v_aluno public.alunos;
begin
  if not tem_papel(p_academy, papeis_ensino()) then raise exception 'Sem permissão'; end if;
  if p_data is null or p_data > hoje_academia(p_academy) then raise exception 'Informe uma data de exame que não seja no futuro'; end if;
  for it in select * from jsonb_array_elements(p_itens) loop
    select * into v_aluno from alunos where id = (it ->> 'aluno_id')::uuid and academy_id = p_academy;
    if v_aluno.id is null or not acessa_dojo(p_academy, v_aluno.dojo_id, papeis_ensino()) then continue; end if;
    insert into historico_graduacoes (academy_id, aluno_id, graduacao_id, data_exame, examinador, observacao, registrado_por)
    values (p_academy, v_aluno.id, (it ->> 'graduacao_id')::uuid, p_data, nullif(trim(p_examinador), ''), nullif(trim(p_observacao), ''), auth.uid());
    v_qtd := v_qtd + 1;
  end loop;
  return v_qtd;
end $$;
revoke execute on function public.registrar_exame_faixa(uuid, date, text, text, jsonb) from public, anon;
grant  execute on function public.registrar_exame_faixa(uuid, date, text, text, jsonb) to authenticated;

-- Aceitar matrícula: a faixa inicial agora entra pelo histórico
create or replace function public.aprovar_matricula(
  p_matricula uuid,
  p_plano uuid default null,
  p_valor_mensal numeric default null,
  p_dia_vencimento int default null,
  p_forma_cobranca public.forma_pagamento default 'boleto',
  p_graduacao uuid default null,
  p_provedor_assinatura public.assinatura_provedor default null,
  p_modelo_contrato uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  m public.matriculas; ac public.academies; v_contrato uuid; v_grad uuid;
begin
  select * into m from matriculas where id = p_matricula for update;
  if m.id is null or not acessa_dojo(m.academy_id, m.dojo_id, papeis_ensino()) then
    raise exception 'Matrícula não encontrada ou sem permissão';
  end if;
  if m.status <> 'aguardando_aprovacao' then raise exception 'Esta matrícula já está %', m.status; end if;

  select id into v_contrato from contratos where matricula_id = m.id and status = 'assinado' order by created_at desc limit 1;
  if v_contrato is null then
    raise exception 'Esta ficha não tem contrato assinado. Recuse e peça para preencher de novo pelo link de matrícula.';
  end if;
  select * into ac from academies where id = m.academy_id;

  -- Faixa inicial: se o aluno ainda não tem nenhuma graduação registrada, registra a escolhida
  -- ou a primeira da academia (ex.: Faixa Branca) com a data de hoje
  if not exists (select 1 from historico_graduacoes where aluno_id = m.aluno_id) then
    v_grad := coalesce(p_graduacao,
      (select graduacao_id from alunos where id = m.aluno_id),
      (select id from graduacoes where academy_id = m.academy_id and ativo order by ordem limit 1));
    if v_grad is not null then
      insert into historico_graduacoes (academy_id, aluno_id, graduacao_id, data_exame, observacao, registrado_por)
      values (m.academy_id, m.aluno_id, v_grad, hoje_academia(m.academy_id), 'Faixa inicial (matrícula)', auth.uid());
    end if;
  end if;

  update matriculas set
    plano_id       = coalesce(p_plano, plano_id),
    valor_mensal   = coalesce(p_valor_mensal, valor_mensal, (select valor_mensal from planos where id = coalesce(p_plano, m.plano_id))),
    dia_vencimento = coalesce(p_dia_vencimento, dia_vencimento, ac.dia_vencimento_padrao),
    forma_cobranca = coalesce(p_forma_cobranca, forma_cobranca),
    aprovado_por = auth.uid(), aprovado_em = now(),
    status = 'ativa'
  where id = m.id;
  return v_contrato;
end $$;

