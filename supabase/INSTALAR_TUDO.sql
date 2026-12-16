-- #############################################################################
--  DOJÔ · SISTEMA PARA ACADEMIAS DE KARATÊ — INSTALAÇÃO COMPLETA DO BANCO
-- #############################################################################
--  Como usar: Supabase → SQL Editor → New query → cole TODO este arquivo → Run.
--  Rode UMA vez, num projeto novo. Cria: academias e dojôs, equipe e permissões
--  (RLS), matrículas e ficha online, contratos, financeiro, fila de WhatsApp,
--  storage (fotos/contratos/documentos), ranking e as rotinas automáticas.
--
--  Conteúdo = supabase/migrations/01…24, na ordem.
-- #############################################################################


-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- 20261213000001_nucleo.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- =============================================================================
-- 01 · NÚCLEO: ACADEMIAS, DOJÔS, MEMBROS DA EQUIPE E PERMISSÕES
-- =============================================================================
-- Modelo multi-academia (multi-tenant):
--   academia (conta criada pelo dono)
--     └── dojôs (locais de treino) — cada um com sua própria base de alunos
--     └── membros da equipe (dono, admin, professor, financeiro)
-- Todo dado de negócio carrega academy_id e é isolado por RLS.
-- =============================================================================

-- gen_random_uuid() é nativo do Postgres 13+. unaccent fica no schema
-- "extensions", como é padrão no Supabase.
create schema if not exists extensions;
create extension if not exists unaccent with schema extensions;

-- -----------------------------------------------------------------------------
-- Tipos
-- -----------------------------------------------------------------------------
create type public.papel_membro as enum ('dono', 'admin', 'professor', 'financeiro');

-- -----------------------------------------------------------------------------
-- Utilitários
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Mantém só dígitos (CPF, CNPJ, telefone, CEP)
create or replace function public.so_digitos(t text)
returns text language sql immutable as $$
  select nullif(regexp_replace(coalesce(t, ''), '\D', '', 'g'), '')
$$;

-- Validação de CPF (dígitos verificadores)
create or replace function public.cpf_valido(p_cpf text)
returns boolean language plpgsql immutable as $$
declare
  c text := public.so_digitos(p_cpf);
  soma int; resto int; d1 int; d2 int; i int;
begin
  if c is null or length(c) <> 11 or c ~ '^(\d)\1{10}$' then
    return false;
  end if;
  soma := 0;
  for i in 1..9 loop soma := soma + substr(c, i, 1)::int * (11 - i); end loop;
  resto := (soma * 10) % 11; d1 := case when resto = 10 then 0 else resto end;
  soma := 0;
  for i in 1..10 loop soma := soma + substr(c, i, 1)::int * (12 - i); end loop;
  resto := (soma * 10) % 11; d2 := case when resto = 10 then 0 else resto end;
  return d1 = substr(c, 10, 1)::int and d2 = substr(c, 11, 1)::int;
end $$;

-- Idade em anos completos numa data de referência (padrão: hoje)
create or replace function public.idade(p_nascimento date, p_ref date default current_date)
returns int language sql immutable as $$
  select extract(year from age(p_ref, p_nascimento))::int
$$;

create or replace function public.slugify(t text)
returns text language sql immutable as $$
  select trim(both '-' from regexp_replace(lower(extensions.unaccent(coalesce(t, ''))), '[^a-z0-9]+', '-', 'g'))
$$;

-- -----------------------------------------------------------------------------
-- ACADEMIAS
-- -----------------------------------------------------------------------------
create table public.academies (
  id            uuid primary key default gen_random_uuid(),
  nome          text not null,
  slug          text not null unique check (slug ~ '^[a-z0-9-]{3,60}$'),
  cnpj          text,
  email         text,
  telefone      text,
  logo_path     text,                          -- storage: bucket "logos"
  fuso_horario  text not null default 'America/Sao_Paulo',
  -- Regras financeiras padrão (podem ser sobrescritas no plano/matrícula)
  multa_percentual   numeric(5,2) not null default 2.00,
  juros_mes_percentual numeric(5,2) not null default 1.00,
  dia_vencimento_padrao int not null default 10 check (dia_vencimento_padrao between 1 and 28),
  created_by    uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create trigger trg_academies_updated before update on public.academies
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- DOJÔS (locais de treino de uma academia)
-- -----------------------------------------------------------------------------
create table public.dojos (
  id            uuid primary key default gen_random_uuid(),
  academy_id    uuid not null references public.academies(id) on delete cascade,
  nome          text not null,
  slug          text not null,
  telefone      text,
  email         text,
  cep           text,
  logradouro    text,
  numero        text,
  complemento   text,
  bairro        text,
  cidade        text,
  uf            char(2),
  ativo         boolean not null default true,
  -- Token do link público da ficha de matrícula online deste dojô.
  -- Para invalidar um link vazado: update dojos set token_matricula = gen_random_uuid()
  token_matricula uuid not null default gen_random_uuid() unique,
  matricula_online_ativa boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (academy_id, slug),
  unique (id, academy_id)           -- permite FKs compostas (garante mesmo tenant)
);
create index on public.dojos (academy_id);
create trigger trg_dojos_updated before update on public.dojos
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- MEMBROS DA EQUIPE
-- dojo_id NULL  => acesso a todos os dojôs da academia
-- dojo_id = X   => acesso apenas ao dojô X (pode haver várias linhas por usuário)
-- -----------------------------------------------------------------------------
create table public.academy_members (
  id          uuid primary key default gen_random_uuid(),
  academy_id  uuid not null references public.academies(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  papel       public.papel_membro not null,
  dojo_id     uuid,
  nome_exibicao text,
  created_at  timestamptz not null default now(),
  foreign key (dojo_id, academy_id) references public.dojos(id, academy_id) on delete cascade,
  unique nulls not distinct (academy_id, user_id, dojo_id)
);
create index on public.academy_members (user_id);
create index on public.academy_members (academy_id);

-- Convites para a equipe (o convidado aceita depois de criar a conta)
create table public.academy_invites (
  id          uuid primary key default gen_random_uuid(),
  academy_id  uuid not null references public.academies(id) on delete cascade,
  email       text not null,
  papel       public.papel_membro not null check (papel <> 'dono'),
  dojo_id     uuid,
  token       uuid not null default gen_random_uuid() unique,
  convidado_por uuid references auth.users(id) on delete set null,
  aceito_em   timestamptz,
  expira_em   timestamptz not null default now() + interval '7 days',
  created_at  timestamptz not null default now(),
  foreign key (dojo_id, academy_id) references public.dojos(id, academy_id) on delete cascade
);

-- -----------------------------------------------------------------------------
-- FUNÇÕES DE PERMISSÃO (usadas pelas políticas RLS)
-- security definer + search_path fixo: leem academy_members sem recursão de RLS
-- -----------------------------------------------------------------------------

-- Usuário é membro da academia (opcionalmente com um dos papéis informados)?
create or replace function public.tem_papel(p_academy uuid, p_papeis public.papel_membro[] default null)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.academy_members m
    where m.academy_id = p_academy
      and m.user_id = auth.uid()
      and (p_papeis is null or m.papel = any (p_papeis))
  )
$$;

-- Usuário enxerga dados do dojô? (membro de academia inteira OU daquele dojô)
-- p_dojo NULL = registro "da academia" (ex.: plano global) → qualquer membro vê.
create or replace function public.acessa_dojo(p_academy uuid, p_dojo uuid, p_papeis public.papel_membro[] default null)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.academy_members m
    where m.academy_id = p_academy
      and m.user_id = auth.uid()
      and (m.dojo_id is null or p_dojo is null or m.dojo_id = p_dojo)
      and (p_papeis is null or m.papel = any (p_papeis))
  )
$$;

-- Atalhos de papéis
create or replace function public.papeis_gestao() returns public.papel_membro[]
language sql immutable as $$ select array['dono','admin']::public.papel_membro[] $$;
create or replace function public.papeis_financeiro() returns public.papel_membro[]
language sql immutable as $$ select array['dono','admin','financeiro']::public.papel_membro[] $$;
create or replace function public.papeis_ensino() returns public.papel_membro[]
language sql immutable as $$ select array['dono','admin','professor']::public.papel_membro[] $$;

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.academies        enable row level security;
alter table public.dojos            enable row level security;
alter table public.academy_members  enable row level security;
alter table public.academy_invites  enable row level security;

-- Academias: membros leem; dono/admin editam. Criação só via RPC criar_academia().
create policy academies_select on public.academies for select
  using (public.tem_papel(id));
create policy academies_update on public.academies for update
  using (public.tem_papel(id, public.papeis_gestao()))
  with check (public.tem_papel(id, public.papeis_gestao()));
create policy academies_delete on public.academies for delete
  using (public.tem_papel(id, array['dono']::public.papel_membro[]));

-- Dojôs
create policy dojos_select on public.dojos for select
  using (public.acessa_dojo(academy_id, id));
create policy dojos_insert on public.dojos for insert
  with check (public.tem_papel(academy_id, public.papeis_gestao()));
create policy dojos_update on public.dojos for update
  using (public.tem_papel(academy_id, public.papeis_gestao()))
  with check (public.tem_papel(academy_id, public.papeis_gestao()));
create policy dojos_delete on public.dojos for delete
  using (public.tem_papel(academy_id, public.papeis_gestao()));

-- Membros: todos da academia veem a equipe; dono/admin gerenciam.
-- (ninguém se autopromove: o dono só nasce via criar_academia())
create policy members_select on public.academy_members for select
  using (public.tem_papel(academy_id));
create policy members_insert on public.academy_members for insert
  with check (public.tem_papel(academy_id, public.papeis_gestao()) and papel <> 'dono');
create policy members_update on public.academy_members for update
  using (public.tem_papel(academy_id, public.papeis_gestao()) and papel <> 'dono')
  with check (public.tem_papel(academy_id, public.papeis_gestao()) and papel <> 'dono');
create policy members_delete on public.academy_members for delete
  using (public.tem_papel(academy_id, public.papeis_gestao()) and papel <> 'dono');

create policy invites_all on public.academy_invites for all
  using (public.tem_papel(academy_id, public.papeis_gestao()))
  with check (public.tem_papel(academy_id, public.papeis_gestao()));

-- -----------------------------------------------------------------------------
-- RPCs DE ONBOARDING
-- -----------------------------------------------------------------------------

-- "Criar a própria academia": qualquer usuário logado cria a sua e vira dono.
-- Os dados padrão (graduações, modelos de mensagem) são criados por
-- triggers nas migrations seguintes.
create or replace function public.criar_academia(p_nome text, p_slug text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_slug text := coalesce(nullif(public.slugify(p_slug), ''), public.slugify(p_nome));
begin
  if auth.uid() is null then
    raise exception 'É preciso estar logado para criar uma academia';
  end if;
  if exists (select 1 from public.academies where slug = v_slug) then
    v_slug := v_slug || '-' || substr(gen_random_uuid()::text, 1, 4);
  end if;

  insert into public.academies (nome, slug, created_by)
  values (p_nome, v_slug, auth.uid())
  returning id into v_id;

  insert into public.academy_members (academy_id, user_id, papel)
  values (v_id, auth.uid(), 'dono');

  return v_id;
end $$;

-- Aceitar convite de equipe (o e-mail do usuário logado precisa bater)
create or replace function public.aceitar_convite(p_token uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  c public.academy_invites;
  v_email text;
begin
  select email into v_email from auth.users where id = auth.uid();
  select * into c from public.academy_invites
   where token = p_token and aceito_em is null and expira_em > now();
  if c.id is null then raise exception 'Convite inválido ou expirado'; end if;
  if lower(c.email) <> lower(coalesce(v_email, '')) then
    raise exception 'Este convite foi enviado para outro e-mail';
  end if;

  insert into public.academy_members (academy_id, user_id, papel, dojo_id)
  values (c.academy_id, auth.uid(), c.papel, c.dojo_id)
  on conflict do nothing;

  update public.academy_invites set aceito_em = now() where id = c.id;
  return c.academy_id;
end $$;

-- Transferir a posse da academia (só o dono atual)
create or replace function public.transferir_dono(p_academy uuid, p_novo_dono uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.tem_papel(p_academy, array['dono']::public.papel_membro[]) then
    raise exception 'Somente o dono pode transferir a academia';
  end if;
  if not exists (select 1 from public.academy_members where academy_id = p_academy and user_id = p_novo_dono) then
    raise exception 'O novo dono precisa já fazer parte da equipe';
  end if;
  delete from public.academy_members where academy_id = p_academy and user_id = p_novo_dono;
  insert into public.academy_members (academy_id, user_id, papel) values (p_academy, p_novo_dono, 'dono');
  update public.academy_members set papel = 'admin'
   where academy_id = p_academy and user_id = auth.uid() and papel = 'dono';
end $$;

-- Lista as academias do usuário logado (para o seletor do dashboard)
create or replace function public.minhas_academias()
returns table (academy_id uuid, nome text, slug text, papel public.papel_membro, dojo_id uuid)
language sql stable security definer set search_path = public as $$
  select a.id, a.nome, a.slug, m.papel, m.dojo_id
  from public.academy_members m
  join public.academies a on a.id = m.academy_id
  where m.user_id = auth.uid()
  order by a.nome
$$;

-- Visitantes anônimos não executam RPCs de gestão
revoke execute on function public.criar_academia(text, text)  from public, anon;
revoke execute on function public.aceitar_convite(uuid)       from public, anon;
revoke execute on function public.transferir_dono(uuid, uuid) from public, anon;
revoke execute on function public.minhas_academias()          from public, anon;
grant  execute on function public.criar_academia(text, text)  to authenticated;
grant  execute on function public.aceitar_convite(uuid)       to authenticated;
grant  execute on function public.transferir_dono(uuid, uuid) to authenticated;
grant  execute on function public.minhas_academias()          to authenticated;

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- 20261213000002_matriculas.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- =============================================================================
-- 02 · MATRÍCULA: ALUNOS, RESPONSÁVEIS, PLANOS, CONTRATOS E FICHA ONLINE
-- =============================================================================

create type public.aluno_status      as enum ('pendente', 'ativo', 'inativo');
create type public.matricula_status  as enum ('aguardando_aprovacao', 'aguardando_assinatura', 'ativa', 'trancada', 'cancelada');
create type public.matricula_origem  as enum ('online', 'manual');
create type public.forma_pagamento   as enum ('boleto', 'pix', 'dinheiro', 'cartao', 'transferencia');
create type public.contrato_status   as enum ('rascunho', 'enviado', 'assinado', 'recusado', 'cancelado');
-- zapsign: assinatura eletrônica com selfie + foto do documento (via API)
-- govbr_manual: responsável baixa o PDF, assina no assinador.iti.br e devolve o arquivo
-- presencial: assinado em papel e digitalizado
create type public.assinatura_provedor as enum ('zapsign', 'govbr_manual', 'presencial', 'na_ficha');

-- -----------------------------------------------------------------------------
-- GRADUAÇÕES (faixas) — configuráveis por academia
-- -----------------------------------------------------------------------------
create table public.graduacoes (
  id          uuid primary key default gen_random_uuid(),
  academy_id  uuid not null references public.academies(id) on delete cascade,
  nome        text not null,               -- ex.: "Faixa Amarela"
  kyu_dan     text,                        -- ex.: "7º kyu", "1º dan"
  cor_hex     text check (cor_hex ~ '^#[0-9A-Fa-f]{6}$'),
  ordem       int not null,
  ativo       boolean not null default true,
  unique (academy_id, ordem),
  unique (id, academy_id)
);

-- -----------------------------------------------------------------------------
-- ALUNOS
-- Campos preenchidos pela ficha: nome, nascimento, CPF, endereço.
-- Campos SÓ do administrador: graduacao_id e foto_path (a ficha pública não os aceita).
-- A idade NÃO é armazenada: é calculada (função idade() e view v_alunos).
-- -----------------------------------------------------------------------------
create table public.alunos (
  id              uuid primary key default gen_random_uuid(),
  academy_id      uuid not null references public.academies(id) on delete cascade,
  dojo_id         uuid not null,
  nome            text not null check (length(trim(nome)) >= 3),
  data_nascimento date not null check (data_nascimento between '1900-01-01' and current_date),
  cpf             text check (cpf is null or public.cpf_valido(cpf)),
  sexo            char(1) check (sexo in ('M', 'F')),
  telefone        text,
  email           text,
  cep             text,
  logradouro      text,
  numero          text,
  complemento     text,
  bairro          text,
  cidade          text,
  uf              char(2),
  observacoes_saude text,                     -- alergias, restrições, medicamentos
  -- >>> exclusivos do ADM <<<
  graduacao_id    uuid,
  foto_path       text,                       -- storage: bucket "fotos-alunos"
  -- ---------------------------
  status          public.aluno_status not null default 'pendente',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (dojo_id, academy_id)      references public.dojos(id, academy_id),
  foreign key (graduacao_id, academy_id) references public.graduacoes(id, academy_id),
  unique (academy_id, cpf),
  unique (id, academy_id)
);
create index on public.alunos (academy_id, dojo_id, status);
create index on public.alunos (academy_id, lower(nome));
create trigger trg_alunos_updated before update on public.alunos
  for each row execute function public.set_updated_at();

create table public.historico_graduacoes (
  id            uuid primary key default gen_random_uuid(),
  academy_id    uuid not null references public.academies(id) on delete cascade,
  aluno_id      uuid not null,
  graduacao_id  uuid not null,
  data_exame    date not null default current_date,
  observacao    text,
  registrado_por uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  foreign key (aluno_id, academy_id)     references public.alunos(id, academy_id) on delete cascade,
  foreign key (graduacao_id, academy_id) references public.graduacoes(id, academy_id)
);
create index on public.historico_graduacoes (aluno_id, data_exame desc);

-- Ao mudar a graduação do aluno, registra automaticamente no histórico
create or replace function public.trg_registra_graduacao()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.graduacao_id is not null and new.graduacao_id is distinct from old.graduacao_id then
    insert into public.historico_graduacoes (academy_id, aluno_id, graduacao_id, registrado_por)
    values (new.academy_id, new.id, new.graduacao_id, auth.uid());
  end if;
  return new;
end $$;
create trigger trg_alunos_graduacao after update of graduacao_id on public.alunos
  for each row execute function public.trg_registra_graduacao();

-- -----------------------------------------------------------------------------
-- RESPONSÁVEIS
-- Um responsável pode ter vários alunos (irmãos) e recebe a cobrança.
-- Aluno maior de idade pode ser responsável por si mesmo.
-- -----------------------------------------------------------------------------
create table public.responsaveis (
  id          uuid primary key default gen_random_uuid(),
  academy_id  uuid not null references public.academies(id) on delete cascade,
  nome        text not null check (length(trim(nome)) >= 3),
  cpf         text not null check (public.cpf_valido(cpf)),
  telefone    text not null,                 -- WhatsApp, só dígitos com DDD
  email       text,
  whatsapp_autorizado boolean not null default true,  -- consentimento LGPD
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (academy_id, cpf),
  unique (id, academy_id)
);
create trigger trg_responsaveis_updated before update on public.responsaveis
  for each row execute function public.set_updated_at();

create table public.aluno_responsaveis (
  aluno_id        uuid not null,
  responsavel_id  uuid not null,
  academy_id      uuid not null references public.academies(id) on delete cascade,
  parentesco      text,                       -- mãe, pai, avó, próprio aluno...
  responsavel_financeiro boolean not null default true,
  primary key (aluno_id, responsavel_id),
  foreign key (aluno_id, academy_id)       references public.alunos(id, academy_id) on delete cascade,
  foreign key (responsavel_id, academy_id) references public.responsaveis(id, academy_id) on delete cascade
);
create unique index aluno_um_resp_financeiro on public.aluno_responsaveis (aluno_id) where responsavel_financeiro;

-- Normaliza CPF/telefone/CEP para só dígitos antes de gravar
create or replace function public.trg_normaliza_docs()
returns trigger language plpgsql as $$
begin
  if tg_table_name = 'alunos' then
    new.cpf := public.so_digitos(new.cpf);
    new.telefone := public.so_digitos(new.telefone);
    new.cep := public.so_digitos(new.cep);
    new.uf := upper(new.uf);
  elsif tg_table_name = 'responsaveis' then
    new.cpf := public.so_digitos(new.cpf);
    new.telefone := public.so_digitos(new.telefone);
  end if;
  new.email := lower(nullif(trim(new.email), ''));
  return new;
end $$;
create trigger trg_alunos_norm before insert or update on public.alunos
  for each row execute function public.trg_normaliza_docs();
create trigger trg_responsaveis_norm before insert or update on public.responsaveis
  for each row execute function public.trg_normaliza_docs();

-- -----------------------------------------------------------------------------
-- PLANOS (dojo_id NULL = vale para todos os dojôs da academia)
-- -----------------------------------------------------------------------------
create table public.planos (
  id          uuid primary key default gen_random_uuid(),
  academy_id  uuid not null references public.academies(id) on delete cascade,
  dojo_id     uuid,
  nome        text not null,                 -- ex.: "Infantil 2x/semana"
  valor_mensal numeric(10,2) not null check (valor_mensal >= 0),
  taxa_matricula numeric(10,2) not null default 0,
  ativo       boolean not null default true,
  created_at  timestamptz not null default now(),
  foreign key (dojo_id, academy_id) references public.dojos(id, academy_id) on delete cascade,
  unique (id, academy_id)
);

-- -----------------------------------------------------------------------------
-- MATRÍCULAS
-- Fluxo: aguardando_aprovacao (ficha online) → aguardando_assinatura (ADM aprovou
-- e gerou contrato) → ativa (contrato assinado) → trancada / cancelada
-- -----------------------------------------------------------------------------
create table public.matriculas (
  id              uuid primary key default gen_random_uuid(),
  academy_id      uuid not null references public.academies(id) on delete cascade,
  dojo_id         uuid not null,
  aluno_id        uuid not null,
  responsavel_financeiro_id uuid,
  plano_id        uuid,
  status          public.matricula_status not null default 'aguardando_aprovacao',
  origem          public.matricula_origem not null default 'manual',
  valor_mensal    numeric(10,2) check (valor_mensal >= 0),
  dia_vencimento  int check (dia_vencimento between 1 and 28),
  forma_cobranca  public.forma_pagamento not null default 'boleto',
  data_inicio     date,
  data_fim        date,
  -- Ficha online: cópia fiel do que foi enviado + evidências do aceite
  ficha_original  jsonb,
  aceite_termos_em timestamptz,
  aceite_ip       text,
  aceite_user_agent text,
  aprovado_por    uuid references auth.users(id) on delete set null,
  aprovado_em     timestamptz,
  observacoes     text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (dojo_id, academy_id)  references public.dojos(id, academy_id),
  foreign key (aluno_id, academy_id) references public.alunos(id, academy_id) on delete cascade,
  foreign key (responsavel_financeiro_id, academy_id) references public.responsaveis(id, academy_id),
  foreign key (plano_id, academy_id) references public.planos(id, academy_id),
  unique (id, academy_id),
  check (status in ('aguardando_aprovacao', 'cancelada') or
         (valor_mensal is not null and dia_vencimento is not null and responsavel_financeiro_id is not null))
);
-- No máximo uma matrícula "viva" por aluno
create unique index matricula_viva_por_aluno on public.matriculas (aluno_id)
  where status in ('aguardando_aprovacao', 'aguardando_assinatura', 'ativa', 'trancada');
create index on public.matriculas (academy_id, dojo_id, status);
create trigger trg_matriculas_updated before update on public.matriculas
  for each row execute function public.set_updated_at();

-- Matrícula ativa => aluno ativo; cancelada => aluno inativo
create or replace function public.trg_sincroniza_status_aluno()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'ativa' and old.status is distinct from 'ativa' then
    update public.alunos set status = 'ativo' where id = new.aluno_id;
    new.data_inicio := coalesce(new.data_inicio, current_date);
  elsif new.status = 'cancelada' and old.status is distinct from 'cancelada' then
    update public.alunos set status = 'inativo' where id = new.aluno_id;
    new.data_fim := coalesce(new.data_fim, current_date);
  end if;
  return new;
end $$;
create trigger trg_matriculas_status before update of status on public.matriculas
  for each row execute function public.trg_sincroniza_status_aluno();

-- -----------------------------------------------------------------------------
-- CONTRATOS
-- -----------------------------------------------------------------------------
create table public.modelos_contrato (
  id          uuid primary key default gen_random_uuid(),
  academy_id  uuid not null references public.academies(id) on delete cascade,
  nome        text not null,
  conteudo_markdown text not null,           -- aceita {{variaveis}}, ver render_contrato()
  padrao      boolean not null default false,
  ativo       boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (id, academy_id)
);
create unique index modelo_contrato_padrao on public.modelos_contrato (academy_id) where padrao;

create table public.contratos (
  id              uuid primary key default gen_random_uuid(),
  academy_id      uuid not null references public.academies(id) on delete cascade,
  matricula_id    uuid not null,
  modelo_id       uuid,
  conteudo_renderizado text not null,        -- texto final enviado para assinatura
  status          public.contrato_status not null default 'rascunho',
  provedor        public.assinatura_provedor not null default 'zapsign',
  signatario_nome text,
  signatario_cpf  text,
  signatario_email text,
  signatario_telefone text,
  external_token  text unique,               -- token do documento no ZapSign
  sign_url        text,                      -- link de assinatura do responsável
  enviado_em      timestamptz,
  assinado_em     timestamptz,
  arquivo_assinado_path text,                -- storage: bucket "contratos"
  evidencias      jsonb,                     -- payload do webhook (IP, selfie, geolocalização...)
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (matricula_id, academy_id) references public.matriculas(id, academy_id) on delete cascade,
  foreign key (modelo_id, academy_id)    references public.modelos_contrato(id, academy_id)
);
create index on public.contratos (matricula_id);
create trigger trg_contratos_updated before update on public.contratos
  for each row execute function public.set_updated_at();

-- Contrato assinado => matrícula ativa
create or replace function public.trg_contrato_assinado()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'assinado' and old.status is distinct from 'assinado' then
    new.assinado_em := coalesce(new.assinado_em, now());
    update public.matriculas set status = 'ativa'
     where id = new.matricula_id and status = 'aguardando_assinatura';
  end if;
  return new;
end $$;
create trigger trg_contratos_assinado before update of status on public.contratos
  for each row execute function public.trg_contrato_assinado();

-- Anexos (contrato de pagamento anexado manualmente, atestado médico, RG etc.)
create table public.documentos (
  id            uuid primary key default gen_random_uuid(),
  academy_id    uuid not null references public.academies(id) on delete cascade,
  aluno_id      uuid,
  matricula_id  uuid,
  tipo          text not null default 'outro'
                check (tipo in ('contrato_pagamento', 'ficha_assinada', 'atestado', 'documento_identidade', 'outro')),
  nome_arquivo  text not null,
  storage_path  text not null,               -- storage: bucket "documentos"
  enviado_por   uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  foreign key (aluno_id, academy_id)     references public.alunos(id, academy_id) on delete cascade,
  foreign key (matricula_id, academy_id) references public.matriculas(id, academy_id) on delete cascade,
  check (aluno_id is not null or matricula_id is not null)
);

-- -----------------------------------------------------------------------------
-- VIEW: alunos com idade calculada, dojô, graduação e responsável financeiro
-- security_invoker => respeita o RLS de quem consulta
-- -----------------------------------------------------------------------------
create view public.v_alunos with (security_invoker = true) as
select
  a.id, a.academy_id, a.dojo_id, d.nome as dojo_nome,
  a.nome, a.data_nascimento, public.idade(a.data_nascimento) as idade,
  a.cpf, a.sexo, a.telefone, a.email, a.cidade, a.uf,
  a.graduacao_id, g.nome as graduacao_nome, g.cor_hex as graduacao_cor, g.ordem as graduacao_ordem,
  a.foto_path, a.status,
  m.id as matricula_id, m.status as matricula_status, m.valor_mensal, m.dia_vencimento,
  r.id as responsavel_id, r.nome as responsavel_nome, r.telefone as responsavel_telefone,
  a.created_at
from public.alunos a
join public.dojos d on d.id = a.dojo_id
left join public.graduacoes g on g.id = a.graduacao_id
left join lateral (
  select * from public.matriculas mm
  where mm.aluno_id = a.id and mm.status <> 'cancelada'
  order by mm.created_at desc limit 1
) m on true
left join public.responsaveis r on r.id = m.responsavel_financeiro_id;

-- -----------------------------------------------------------------------------
-- CONTRATO: renderiza o modelo com os dados da matrícula
-- Variáveis: {{academia_nome}} {{academia_cnpj}} {{dojo_nome}} {{dojo_endereco}}
--   {{aluno_nome}} {{aluno_cpf}} {{aluno_nascimento}} {{aluno_idade}} {{aluno_endereco}}
--   {{responsavel_nome}} {{responsavel_cpf}} {{responsavel_telefone}} {{responsavel_email}}
--   {{plano_nome}} {{valor_mensal}} {{dia_vencimento}} {{multa_percentual}}
--   {{juros_mes_percentual}} {{data_hoje}}
-- -----------------------------------------------------------------------------
create or replace function public.formata_cpf(c text)
returns text language sql immutable as $$
  select case when length(c) = 11
    then substr(c,1,3)||'.'||substr(c,4,3)||'.'||substr(c,7,3)||'-'||substr(c,10,2) else c end
$$;

create or replace function public.formata_reais(v numeric)
returns text language sql immutable as $$
  select 'R$ ' || replace(replace(replace(to_char(coalesce(v,0), 'FM999G999G990D00'), ',', '#'), '.', ','), '#', '.')
$$;

create or replace function public.render_contrato(p_matricula uuid, p_modelo uuid default null)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  t text; v jsonb; k text;
begin
  select coalesce(
           (select conteudo_markdown from modelos_contrato where id = p_modelo and academy_id = m.academy_id),
           (select conteudo_markdown from modelos_contrato where academy_id = m.academy_id and padrao and ativo)),
         jsonb_build_object(
           'academia_nome', ac.nome, 'academia_cnpj', coalesce(ac.cnpj, ''),
           'dojo_nome', d.nome,
           'dojo_endereco', concat_ws(', ', d.logradouro, d.numero, d.bairro, d.cidade || '/' || d.uf),
           'aluno_nome', a.nome, 'aluno_cpf', coalesce(formata_cpf(a.cpf), 'não informado'),
           'aluno_nascimento', to_char(a.data_nascimento, 'DD/MM/YYYY'),
           'aluno_idade', idade(a.data_nascimento)::text,
           'aluno_endereco', concat_ws(', ', a.logradouro, a.numero, a.complemento, a.bairro, a.cidade || '/' || a.uf, 'CEP ' || a.cep),
           'responsavel_nome', r.nome, 'responsavel_cpf', formata_cpf(r.cpf),
           'responsavel_telefone', r.telefone, 'responsavel_email', coalesce(r.email, ''),
           'plano_nome', coalesce(p.nome, 'Personalizado'),
           'valor_mensal', formata_reais(m.valor_mensal),
           'dia_vencimento', m.dia_vencimento::text,
           'multa_percentual', ac.multa_percentual::text,
           'juros_mes_percentual', ac.juros_mes_percentual::text,
           'data_hoje', to_char(current_date, 'DD/MM/YYYY'))
    into t, v
  from matriculas m
  join academies ac on ac.id = m.academy_id
  join dojos d on d.id = m.dojo_id
  join alunos a on a.id = m.aluno_id
  left join responsaveis r on r.id = m.responsavel_financeiro_id
  left join planos p on p.id = m.plano_id
  where m.id = p_matricula
    and tem_papel(m.academy_id, papeis_gestao());

  if t is null then raise exception 'Matrícula não encontrada, sem permissão ou sem modelo de contrato padrão'; end if;
  for k in select jsonb_object_keys(v) loop
    t := replace(t, '{{' || k || '}}', coalesce(v ->> k, ''));
  end loop;
  return t;
end $$;

-- -----------------------------------------------------------------------------
-- FICHA DE MATRÍCULA ONLINE (pública, via link do dojô — sem login)
-- O anônimo NÃO acessa tabelas: só estas duas funções.
-- -----------------------------------------------------------------------------

-- Dados exibidos no topo do formulário público
create or replace function public.dojo_publico(p_token uuid)
returns table (academia_nome text, academia_logo text, dojo_nome text, cidade text, uf text)
language sql stable security definer set search_path = public as $$
  select a.nome, a.logo_path, d.nome, d.cidade, d.uf
  from dojos d join academies a on a.id = d.academy_id
  where d.token_matricula = p_token and d.ativo and d.matricula_online_ativa
$$;

-- Recebe a ficha. Exemplo de chamada (supabase-js):
--   supabase.rpc('enviar_ficha_matricula', {
--     p_token: '<token do dojô>',
--     p_aluno: { nome, data_nascimento:'2015-03-20', cpf, sexo, telefone, email,
--                cep, logradouro, numero, complemento, bairro, cidade, uf, observacoes_saude },
--     p_responsavel: { nome, cpf, telefone, email, parentesco },   -- opcional se aluno ≥ 18
--     p_aceite_termos: true })
-- Retorna o protocolo (id da matrícula).
create or replace function public.enviar_ficha_matricula(
  p_token uuid, p_aluno jsonb, p_responsavel jsonb default null, p_aceite_termos boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  d public.dojos;
  v_aluno_id uuid; v_resp_id uuid; v_mat_id uuid;
  v_nasc date; v_cpf_aluno text; v_cpf_resp text;
  v_headers json := nullif(current_setting('request.headers', true), '')::json;
  v_parentesco text;
begin
  select * into d from dojos where token_matricula = p_token and ativo and matricula_online_ativa;
  if d.id is null then raise exception 'Link de matrícula inválido ou desativado'; end if;
  if not coalesce(p_aceite_termos, false) then raise exception 'É necessário aceitar os termos'; end if;

  -- Proteção simples contra abuso: máx. 30 fichas por dojô a cada 10 minutos
  if (select count(*) from matriculas
       where dojo_id = d.id and origem = 'online' and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'Muitas fichas enviadas em pouco tempo. Tente novamente mais tarde.';
  end if;

  v_nasc := (p_aluno ->> 'data_nascimento')::date;
  v_cpf_aluno := so_digitos(p_aluno ->> 'cpf');
  if coalesce(trim(p_aluno ->> 'nome'), '') = '' or v_nasc is null then
    raise exception 'Nome e data de nascimento do aluno são obrigatórios';
  end if;
  if v_cpf_aluno is not null and not cpf_valido(v_cpf_aluno) then
    raise exception 'CPF do aluno inválido';
  end if;
  if v_cpf_aluno is not null and exists (select 1 from alunos where academy_id = d.academy_id and cpf = v_cpf_aluno) then
    raise exception 'Já existe um cadastro com este CPF. Procure a secretaria da academia.';
  end if;

  -- Sem responsável informado: só para aluno maior de idade (ele é o próprio responsável)
  if p_responsavel is null or p_responsavel = '{}'::jsonb then
    if idade(v_nasc) < 18 then raise exception 'Aluno menor de idade: dados do responsável são obrigatórios'; end if;
    p_responsavel := jsonb_build_object('nome', p_aluno ->> 'nome', 'cpf', v_cpf_aluno,
                       'telefone', p_aluno ->> 'telefone', 'email', p_aluno ->> 'email');
    v_parentesco := 'próprio aluno';
  else
    v_parentesco := p_responsavel ->> 'parentesco';
  end if;

  v_cpf_resp := so_digitos(p_responsavel ->> 'cpf');
  if v_cpf_resp is null or not cpf_valido(v_cpf_resp) then raise exception 'CPF do responsável inválido'; end if;
  if so_digitos(p_responsavel ->> 'telefone') is null or length(so_digitos(p_responsavel ->> 'telefone')) < 10 then
    raise exception 'Telefone (WhatsApp) do responsável com DDD é obrigatório';
  end if;

  insert into alunos (academy_id, dojo_id, nome, data_nascimento, cpf, sexo, telefone, email,
                      cep, logradouro, numero, complemento, bairro, cidade, uf, observacoes_saude, status)
  values (d.academy_id, d.id, trim(p_aluno ->> 'nome'), v_nasc, v_cpf_aluno, nullif(p_aluno ->> 'sexo', ''),
          p_aluno ->> 'telefone', p_aluno ->> 'email', p_aluno ->> 'cep', p_aluno ->> 'logradouro',
          p_aluno ->> 'numero', p_aluno ->> 'complemento', p_aluno ->> 'bairro', p_aluno ->> 'cidade',
          nullif(p_aluno ->> 'uf', ''), p_aluno ->> 'observacoes_saude', 'pendente')
  returning id into v_aluno_id;

  -- Responsável já cadastrado (ex.: irmão já matriculado)? Reaproveita SEM alterar
  -- os dados existentes — o que veio na ficha fica em ficha_original para o ADM revisar.
  select id into v_resp_id from responsaveis where academy_id = d.academy_id and cpf = v_cpf_resp;
  if v_resp_id is null then
    insert into responsaveis (academy_id, nome, cpf, telefone, email)
    values (d.academy_id, trim(p_responsavel ->> 'nome'), v_cpf_resp, p_responsavel ->> 'telefone', p_responsavel ->> 'email')
    returning id into v_resp_id;
  end if;

  insert into aluno_responsaveis (aluno_id, responsavel_id, academy_id, parentesco, responsavel_financeiro)
  values (v_aluno_id, v_resp_id, d.academy_id, v_parentesco, true);

  insert into matriculas (academy_id, dojo_id, aluno_id, responsavel_financeiro_id, status, origem,
                          ficha_original, aceite_termos_em, aceite_ip, aceite_user_agent)
  values (d.academy_id, d.id, v_aluno_id, v_resp_id, 'aguardando_aprovacao', 'online',
          jsonb_build_object('aluno', p_aluno, 'responsavel', p_responsavel), now(),
          coalesce(v_headers ->> 'x-forwarded-for', v_headers ->> 'x-real-ip'),
          v_headers ->> 'user-agent')
  returning id into v_mat_id;

  return v_mat_id;
end $$;

grant execute on function public.dojo_publico(uuid) to anon, authenticated;
grant execute on function public.enviar_ficha_matricula(uuid, jsonb, jsonb, boolean) to anon, authenticated;

-- -----------------------------------------------------------------------------
-- ADM: aprovar matrícula (define plano/valor/vencimento, graduação) e gerar contrato
-- -----------------------------------------------------------------------------
create or replace function public.aprovar_matricula(
  p_matricula uuid,
  p_plano uuid default null,
  p_valor_mensal numeric default null,
  p_dia_vencimento int default null,
  p_forma_cobranca public.forma_pagamento default 'boleto',
  p_graduacao uuid default null,
  p_provedor_assinatura public.assinatura_provedor default 'zapsign',
  p_modelo_contrato uuid default null)
returns uuid  -- id do contrato gerado
language plpgsql security definer set search_path = public as $$
declare
  m public.matriculas; ac public.academies; r public.responsaveis;
  v_valor numeric; v_contrato uuid;
begin
  select * into m from matriculas where id = p_matricula;
  if m.id is null or not tem_papel(m.academy_id, papeis_gestao()) then
    raise exception 'Matrícula não encontrada ou sem permissão';
  end if;
  if m.status not in ('aguardando_aprovacao', 'aguardando_assinatura') then
    raise exception 'Matrícula já está %', m.status;
  end if;
  select * into ac from academies where id = m.academy_id;

  v_valor := coalesce(p_valor_mensal, (select valor_mensal from planos where id = p_plano and academy_id = m.academy_id));
  if v_valor is null then raise exception 'Informe o plano ou o valor da mensalidade'; end if;

  update matriculas set
    plano_id = p_plano, valor_mensal = v_valor,
    dia_vencimento = coalesce(p_dia_vencimento, ac.dia_vencimento_padrao),
    forma_cobranca = p_forma_cobranca,
    status = 'aguardando_assinatura', aprovado_por = auth.uid(), aprovado_em = now()
  where id = m.id;

  if p_graduacao is not null then
    update alunos set graduacao_id = p_graduacao where id = m.aluno_id;
  end if;

  -- cancela rascunhos/envios anteriores e gera um novo contrato
  update contratos set status = 'cancelado' where matricula_id = m.id and status in ('rascunho', 'enviado');

  select * into r from responsaveis where id = m.responsavel_financeiro_id;
  insert into contratos (academy_id, matricula_id, modelo_id, conteudo_renderizado, provedor,
                         signatario_nome, signatario_cpf, signatario_email, signatario_telefone)
  values (m.academy_id, m.id, p_modelo_contrato, render_contrato(m.id, p_modelo_contrato), p_provedor_assinatura,
          r.nome, r.cpf, r.email, r.telefone)
  returning id into v_contrato;

  return v_contrato;
end $$;

-- ADM: marcar contrato como assinado manualmente (gov.br manual / presencial),
-- depois de subir o PDF assinado no bucket "contratos".
create or replace function public.confirmar_assinatura_manual(p_contrato uuid, p_arquivo_path text)
returns void language plpgsql security definer set search_path = public as $$
declare c public.contratos;
begin
  select * into c from contratos where id = p_contrato;
  if c.id is null or not tem_papel(c.academy_id, papeis_gestao()) then
    raise exception 'Contrato não encontrado ou sem permissão';
  end if;
  if c.provedor = 'zapsign' then
    raise exception 'Contratos ZapSign são confirmados automaticamente pelo webhook';
  end if;
  update contratos set status = 'assinado', arquivo_assinado_path = p_arquivo_path,
         evidencias = jsonb_build_object('confirmado_por', auth.uid(), 'confirmado_em', now())
   where id = c.id;
end $$;

revoke execute on function public.aprovar_matricula(uuid, uuid, numeric, int, public.forma_pagamento, uuid, public.assinatura_provedor, uuid) from public, anon;
revoke execute on function public.confirmar_assinatura_manual(uuid, text) from public, anon;
revoke execute on function public.render_contrato(uuid, uuid) from public, anon;
grant execute on function public.aprovar_matricula(uuid, uuid, numeric, int, public.forma_pagamento, uuid, public.assinatura_provedor, uuid) to authenticated;
grant execute on function public.confirmar_assinatura_manual(uuid, text) to authenticated;
grant execute on function public.render_contrato(uuid, uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- DADOS PADRÃO de cada academia nova (graduações e modelo de contrato)
-- -----------------------------------------------------------------------------
create or replace function public.trg_seed_academia_matriculas()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into graduacoes (academy_id, nome, kyu_dan, cor_hex, ordem) values
    (new.id, 'Faixa Branca',   '7º kyu', '#F5F5F5', 1),
    (new.id, 'Faixa Amarela',  '6º kyu', '#F2C94C', 2),
    (new.id, 'Faixa Vermelha', '5º kyu', '#D64545', 3),
    (new.id, 'Faixa Laranja',  '4º kyu', '#F2994A', 4),
    (new.id, 'Faixa Verde',    '3º kyu', '#3FA34D', 5),
    (new.id, 'Faixa Roxa',     '2º kyu', '#7B4BB7', 6),
    (new.id, 'Faixa Marrom',   '1º kyu', '#7A4A2A', 7),
    (new.id, 'Faixa Preta',    '1º dan', '#111111', 8);

  insert into modelos_contrato (academy_id, nome, padrao, conteudo_markdown) values (new.id,
  'Contrato padrão de prestação de serviços', true,
$md$# CONTRATO DE PRESTAÇÃO DE SERVIÇOS — AULAS DE KARATÊ

**CONTRATADA:** {{academia_nome}}, CNPJ {{academia_cnpj}}, local de treino **{{dojo_nome}}** ({{dojo_endereco}}).

**CONTRATANTE (responsável financeiro):** {{responsavel_nome}}, CPF {{responsavel_cpf}}, telefone {{responsavel_telefone}}, e-mail {{responsavel_email}}.

**ALUNO(A):** {{aluno_nome}}, nascido(a) em {{aluno_nascimento}} ({{aluno_idade}} anos), CPF {{aluno_cpf}}, residente em {{aluno_endereco}}.

## 1. Objeto
Aulas de karatê no plano **{{plano_nome}}**, conforme horários divulgados pelo dojô.

## 2. Valor e pagamento
Mensalidade de **{{valor_mensal}}**, com vencimento todo dia **{{dia_vencimento}}**, paga por boleto, PIX ou em espécie na secretaria. Atrasos sofrem multa de {{multa_percentual}}% e juros de {{juros_mes_percentual}}% ao mês.

## 3. Saúde e responsabilidade
O CONTRATANTE declara que o aluno está apto à prática de atividade física e informará à academia qualquer condição de saúde relevante.

## 4. Uso de imagem e comunicação
O CONTRATANTE autoriza o envio de avisos e cobranças por WhatsApp e e-mail.

## 5. Cancelamento
Pode ser solicitado a qualquer tempo, com aviso prévio de 30 dias, sem prejuízo das mensalidades vencidas.

*Modelo inicial gerado pelo sistema — revise com seu advogado antes de usar.*

{{data_hoje}}
$md$);
  return new;
end $$;
create trigger trg_academies_seed_matriculas after insert on public.academies
  for each row execute function public.trg_seed_academia_matriculas();

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.graduacoes            enable row level security;
alter table public.alunos                enable row level security;
alter table public.historico_graduacoes  enable row level security;
alter table public.responsaveis          enable row level security;
alter table public.aluno_responsaveis    enable row level security;
alter table public.planos                enable row level security;
alter table public.matriculas            enable row level security;
alter table public.modelos_contrato      enable row level security;
alter table public.contratos             enable row level security;
alter table public.documentos            enable row level security;

-- Graduações: todos da academia leem; gestão edita
create policy grad_select on public.graduacoes for select using (public.tem_papel(academy_id));
create policy grad_write  on public.graduacoes for all
  using (public.tem_papel(academy_id, public.papeis_gestao()))
  with check (public.tem_papel(academy_id, public.papeis_gestao()));

-- Alunos: equipe do dojô lê; gestão cria/apaga; professor pode atualizar (graduação, foto)
create policy alunos_select on public.alunos for select using (public.acessa_dojo(academy_id, dojo_id));
create policy alunos_insert on public.alunos for insert
  with check (public.acessa_dojo(academy_id, dojo_id, public.papeis_gestao()));
create policy alunos_update on public.alunos for update
  using (public.acessa_dojo(academy_id, dojo_id, public.papeis_ensino()))
  with check (public.acessa_dojo(academy_id, dojo_id, public.papeis_ensino()));
create policy alunos_delete on public.alunos for delete
  using (public.acessa_dojo(academy_id, dojo_id, public.papeis_gestao()));

create policy histgrad_select on public.historico_graduacoes for select using (public.tem_papel(academy_id));
create policy histgrad_write  on public.historico_graduacoes for all
  using (public.tem_papel(academy_id, public.papeis_ensino()))
  with check (public.tem_papel(academy_id, public.papeis_ensino()));

-- Responsáveis: equipe lê (professor precisa do telefone); gestão/financeiro editam
create policy resp_select on public.responsaveis for select using (public.tem_papel(academy_id));
create policy resp_write  on public.responsaveis for all
  using (public.tem_papel(academy_id, public.papeis_financeiro()))
  with check (public.tem_papel(academy_id, public.papeis_financeiro()));

create policy alresp_select on public.aluno_responsaveis for select using (public.tem_papel(academy_id));
create policy alresp_write  on public.aluno_responsaveis for all
  using (public.tem_papel(academy_id, public.papeis_financeiro()))
  with check (public.tem_papel(academy_id, public.papeis_financeiro()));

create policy planos_select on public.planos for select using (public.acessa_dojo(academy_id, dojo_id));
create policy planos_write  on public.planos for all
  using (public.tem_papel(academy_id, public.papeis_gestao()))
  with check (public.tem_papel(academy_id, public.papeis_gestao()));

create policy mat_select on public.matriculas for select using (public.acessa_dojo(academy_id, dojo_id));
create policy mat_write  on public.matriculas for all
  using (public.acessa_dojo(academy_id, dojo_id, public.papeis_gestao()))
  with check (public.acessa_dojo(academy_id, dojo_id, public.papeis_gestao()));

create policy modcontr_select on public.modelos_contrato for select using (public.tem_papel(academy_id));
create policy modcontr_write  on public.modelos_contrato for all
  using (public.tem_papel(academy_id, public.papeis_gestao()))
  with check (public.tem_papel(academy_id, public.papeis_gestao()));

create policy contr_select on public.contratos for select using (public.tem_papel(academy_id, public.papeis_financeiro()));
create policy contr_write  on public.contratos for all
  using (public.tem_papel(academy_id, public.papeis_gestao()))
  with check (public.tem_papel(academy_id, public.papeis_gestao()));

create policy docs_select on public.documentos for select using (public.tem_papel(academy_id, public.papeis_financeiro()));
create policy docs_write  on public.documentos for all
  using (public.tem_papel(academy_id, public.papeis_financeiro()))
  with check (public.tem_papel(academy_id, public.papeis_financeiro()));

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- 20261213000003_financeiro.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- =============================================================================
-- 03 · FINANCEIRO: COBRANÇAS, BOLETOS, PAGAMENTO EM ESPÉCIE, CAIXA E WHATSAPP
-- =============================================================================
-- Situação exibida (calculada automaticamente, sem precisar de rotina):
--   pago      → cobrança quitada (boleto/PIX via webhook, ou baixa manual em espécie)
--   no_prazo  → em aberto e ainda não venceu
--   pendente  → em aberto e vencida (inadimplente)
--   cancelado → cancelada pelo ADM
-- =============================================================================

create type public.cobranca_status   as enum ('aberta', 'paga', 'cancelada');
create type public.cobranca_tipo     as enum ('mensalidade', 'matricula', 'exame_faixa', 'evento', 'outro');
create type public.gatilho_mensagem  as enum (
  'cobranca_gerada',        -- boleto/PIX do mês disponível
  'lembrete_antes',         -- X dias antes do vencimento
  'vence_hoje',
  'atraso',                 -- X dias depois do vencimento
  'pagamento_confirmado',
  'contrato_para_assinar',
  'matricula_recebida');
create type public.mensagem_status   as enum ('pendente', 'enviando', 'enviada', 'erro', 'cancelada');

-- Data de "hoje" no fuso da academia
create or replace function public.hoje_academia(p_academy uuid)
returns date language sql stable security definer set search_path = public as $$
  select (now() at time zone coalesce((select fuso_horario from academies where id = p_academy), 'America/Sao_Paulo'))::date
$$;

-- Substitui {{variaveis}} de um texto a partir de um jsonb
create or replace function public.preenche_variaveis(p_texto text, p_vars jsonb)
returns text language plpgsql immutable as $$
declare k text; t text := p_texto;
begin
  for k in select jsonb_object_keys(p_vars) loop
    t := replace(t, '{{' || k || '}}', coalesce(p_vars ->> k, ''));
  end loop;
  return t;
end $$;

-- Id do cliente (responsável) no gateway de pagamento, para não recriar a cada boleto
alter table public.responsaveis add column gateway_cliente_id text;

-- -----------------------------------------------------------------------------
-- COBRANÇAS (mensalidades e avulsas)
-- -----------------------------------------------------------------------------
create table public.cobrancas (
  id              uuid primary key default gen_random_uuid(),
  academy_id      uuid not null references public.academies(id) on delete cascade,
  dojo_id         uuid not null,
  matricula_id    uuid,
  aluno_id        uuid not null,
  responsavel_id  uuid not null,
  tipo            public.cobranca_tipo not null default 'mensalidade',
  descricao       text,
  competencia     date check (competencia = date_trunc('month', competencia)::date), -- 1º dia do mês
  vencimento      date not null,
  valor           numeric(10,2) not null check (valor > 0),
  desconto        numeric(10,2) not null default 0 check (desconto >= 0),
  forma_cobranca  public.forma_pagamento not null default 'boleto',  -- como será cobrada
  status          public.cobranca_status not null default 'aberta',
  -- Baixa
  pago_em         date,
  valor_pago      numeric(10,2),
  forma_pagamento public.forma_pagamento,                             -- como foi paga de fato
  baixa_por       uuid references auth.users(id) on delete set null,  -- quem recebeu em espécie
  baixa_origem    text check (baixa_origem in ('manual', 'gateway')),
  observacao      text,
  -- Gateway (Asaas por padrão — ver edge functions)
  gateway         text,
  gateway_id      text unique,
  gateway_status  text,
  boleto_url      text,
  linha_digitavel text,
  pix_copia_cola  text,
  fatura_url      text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (dojo_id, academy_id)        references public.dojos(id, academy_id),
  foreign key (matricula_id, academy_id)   references public.matriculas(id, academy_id) on delete set null (matricula_id),
  foreign key (aluno_id, academy_id)       references public.alunos(id, academy_id) on delete cascade,
  foreign key (responsavel_id, academy_id) references public.responsaveis(id, academy_id),
  unique (id, academy_id),
  check (tipo <> 'mensalidade' or (competencia is not null and matricula_id is not null)),
  check (status <> 'paga' or (pago_em is not null and valor_pago is not null and forma_pagamento is not null))
);
-- Uma mensalidade por matrícula por mês (impede cobrança em dobro)
create unique index cobranca_mensal_unica on public.cobrancas (matricula_id, competencia)
  where tipo = 'mensalidade' and status <> 'cancelada';
create index on public.cobrancas (academy_id, status, vencimento);
create index on public.cobrancas (responsavel_id, status);
create index on public.cobrancas (aluno_id);
create trigger trg_cobrancas_updated before update on public.cobrancas
  for each row execute function public.set_updated_at();

-- Situação automática
create or replace function public.situacao_cobranca(p_status public.cobranca_status, p_vencimento date, p_hoje date)
returns text language sql immutable as $$
  select case
    when p_status = 'paga'      then 'pago'
    when p_status = 'cancelada' then 'cancelado'
    when p_vencimento >= p_hoje then 'no_prazo'
    else 'pendente' end
$$;

-- Valor atualizado com multa + juros pro rata (para exibir/cobrar em espécie)
create or replace function public.valor_atualizado(p_cobranca public.cobrancas, p_data date default null)
returns numeric language sql stable security definer set search_path = public as $$
  select round(
    (p_cobranca.valor - p_cobranca.desconto) *
    case when coalesce(p_data, hoje_academia(p_cobranca.academy_id)) <= p_cobranca.vencimento then 1
         else 1 + a.multa_percentual / 100
                + a.juros_mes_percentual / 100 / 30 * (coalesce(p_data, hoje_academia(p_cobranca.academy_id)) - p_cobranca.vencimento)
    end, 2)
  from academies a where a.id = p_cobranca.academy_id
$$;

create view public.v_cobrancas with (security_invoker = true) as
select
  c.*,
  public.situacao_cobranca(c.status, c.vencimento, public.hoje_academia(c.academy_id)) as situacao,
  greatest(public.hoje_academia(c.academy_id) - c.vencimento, 0) * (c.status = 'aberta')::int as dias_atraso,
  case when c.status = 'aberta' then public.valor_atualizado(c) end as valor_atualizado_hoje,
  a.nome  as aluno_nome,
  r.nome  as responsavel_nome,
  r.telefone as responsavel_telefone,
  d.nome  as dojo_nome
from public.cobrancas c
join public.alunos a       on a.id = c.aluno_id
join public.responsaveis r on r.id = c.responsavel_id
join public.dojos d        on d.id = c.dojo_id;

-- Situação financeira de cada aluno (badge no dashboard)
create view public.v_alunos_financeiro with (security_invoker = true) as
select
  a.id as aluno_id, a.academy_id, a.dojo_id, a.nome,
  count(*) filter (where vc.situacao = 'pendente')                    as cobrancas_pendentes,
  coalesce(sum(vc.valor - vc.desconto) filter (where vc.situacao = 'pendente'), 0) as total_pendente,
  count(*) filter (where vc.situacao = 'no_prazo')                    as cobrancas_no_prazo,
  case
    when count(*) filter (where vc.situacao = 'pendente') > 0 then 'pendente'
    when count(*) filter (where vc.situacao = 'no_prazo') > 0 then 'no_prazo'
    else 'em_dia' end as situacao_geral
from public.alunos a
left join public.v_cobrancas vc on vc.aluno_id = a.id
group by a.id;

-- -----------------------------------------------------------------------------
-- CAIXA / LANÇAMENTOS (controle financeiro do ADM: entradas e saídas)
-- Pagamentos de cobranças geram entrada automaticamente.
-- -----------------------------------------------------------------------------
create table public.lancamentos (
  id            uuid primary key default gen_random_uuid(),
  academy_id    uuid not null references public.academies(id) on delete cascade,
  dojo_id       uuid,
  tipo          text not null check (tipo in ('entrada', 'saida')),
  categoria     text not null default 'mensalidade', -- mensalidade, aluguel, material, evento, salário...
  descricao     text,
  valor         numeric(10,2) not null check (valor > 0),
  data          date not null default current_date,
  forma         public.forma_pagamento,
  cobranca_id   uuid unique references public.cobrancas(id) on delete cascade,
  registrado_por uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  foreign key (dojo_id, academy_id) references public.dojos(id, academy_id)
);
create index on public.lancamentos (academy_id, data);

create or replace function public.trg_cobranca_caixa()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'paga' and old.status is distinct from 'paga' then
    insert into lancamentos (academy_id, dojo_id, tipo, categoria, descricao, valor, data, forma, cobranca_id, registrado_por)
    values (new.academy_id, new.dojo_id, 'entrada', new.tipo::text,
            coalesce(new.descricao, 'Cobrança ' || to_char(coalesce(new.competencia, new.vencimento), 'MM/YYYY')),
            new.valor_pago, new.pago_em, new.forma_pagamento, new.id, new.baixa_por)
    on conflict (cobranca_id) do update
      set valor = excluded.valor, data = excluded.data, forma = excluded.forma;
  elsif old.status = 'paga' and new.status <> 'paga' then
    delete from lancamentos where cobranca_id = new.id;   -- estorno
  end if;
  return new;
end $$;
create trigger trg_cobrancas_caixa after update of status on public.cobrancas
  for each row execute function public.trg_cobranca_caixa();

-- Resumo mensal por dojô (dashboard do ADM)
create view public.v_resumo_financeiro with (security_invoker = true) as
select
  c.academy_id, c.dojo_id, d.nome as dojo_nome,
  date_trunc('month', c.vencimento)::date                                         as mes,
  count(*) filter (where c.status <> 'cancelada')                                 as qtd_cobrancas,
  coalesce(sum(c.valor - c.desconto) filter (where c.status <> 'cancelada'), 0)    as previsto,
  coalesce(sum(c.valor_pago) filter (where c.status = 'paga'), 0)                 as recebido,
  coalesce(sum(c.valor_pago) filter (where c.status = 'paga' and c.forma_pagamento = 'dinheiro'), 0) as recebido_especie,
  coalesce(sum(c.valor - c.desconto) filter (where c.status = 'aberta' and c.vencimento >= public.hoje_academia(c.academy_id)), 0) as a_receber_no_prazo,
  coalesce(sum(c.valor - c.desconto) filter (where c.status = 'aberta' and c.vencimento <  public.hoje_academia(c.academy_id)), 0) as inadimplente
from public.cobrancas c
join public.dojos d on d.id = c.dojo_id
group by c.academy_id, c.dojo_id, d.nome, date_trunc('month', c.vencimento);

create view public.v_fluxo_caixa with (security_invoker = true) as
select academy_id, dojo_id, date_trunc('month', data)::date as mes,
       coalesce(sum(valor) filter (where tipo = 'entrada'), 0) as entradas,
       coalesce(sum(valor) filter (where tipo = 'saida'), 0)   as saidas,
       coalesce(sum(case when tipo = 'entrada' then valor else -valor end), 0) as saldo
from public.lancamentos
group by academy_id, dojo_id, date_trunc('month', data);

-- -----------------------------------------------------------------------------
-- GERAÇÃO DAS MENSALIDADES
-- Chamada pelo agendamento (pg_cron, migration 07) ou manualmente pelo ADM.
-- Idempotente: rodar duas vezes não duplica.
-- -----------------------------------------------------------------------------
create or replace function public.gerar_mensalidades(p_academy uuid default null, p_competencia date default null)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_comp date := date_trunc('month', coalesce(p_competencia, current_date))::date;
  v_qtd int;
begin
  if auth.uid() is not null then
    if p_academy is null or not tem_papel(p_academy, papeis_financeiro()) then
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

-- Baixa manual (pagamento em espécie, PIX direto na conta, cartão na maquininha...)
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
  if c.id is null or not tem_papel(c.academy_id, papeis_financeiro()) then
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

create or replace function public.estornar_pagamento(p_cobranca uuid, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
declare c public.cobrancas;
begin
  select * into c from cobrancas where id = p_cobranca for update;
  if c.id is null or not tem_papel(c.academy_id, papeis_gestao()) then
    raise exception 'Cobrança não encontrada ou sem permissão';
  end if;
  if c.status <> 'paga' or c.baixa_origem <> 'manual' then
    raise exception 'Só é possível estornar baixas manuais';
  end if;
  update cobrancas set status = 'aberta', pago_em = null, valor_pago = null, forma_pagamento = null,
         baixa_por = null, baixa_origem = null,
         observacao = concat_ws(' | ', observacao, 'Estorno: ' || p_motivo)
   where id = c.id;
end $$;

create or replace function public.cancelar_cobranca(p_cobranca uuid, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
declare c public.cobrancas;
begin
  select * into c from cobrancas where id = p_cobranca for update;
  if c.id is null or not tem_papel(c.academy_id, papeis_financeiro()) then
    raise exception 'Cobrança não encontrada ou sem permissão';
  end if;
  if c.status <> 'aberta' then raise exception 'Só cobranças em aberto podem ser canceladas'; end if;
  update cobrancas set status = 'cancelada', observacao = concat_ws(' | ', observacao, 'Cancelada: ' || p_motivo)
   where id = c.id;
  update mensagens_whatsapp set status = 'cancelada' where cobranca_id = c.id and status = 'pendente';
end $$;

-- Baixa automática vinda do webhook do gateway (somente service_role)
create or replace function public.baixar_cobranca_gateway(
  p_gateway_id text, p_valor numeric, p_data date, p_forma public.forma_pagamento, p_gateway_status text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  update cobrancas set
    status = 'paga', pago_em = p_data, valor_pago = p_valor, forma_pagamento = p_forma,
    baixa_origem = 'gateway', gateway_status = p_gateway_status
  where gateway_id = p_gateway_id and status = 'aberta'
  returning id into v_id;
  return v_id;
end $$;

-- -----------------------------------------------------------------------------
-- INTEGRAÇÕES (credenciais por academia ficam no Supabase Vault, nunca na tabela)
-- -----------------------------------------------------------------------------
create table public.integracoes (
  id          uuid primary key default gen_random_uuid(),
  academy_id  uuid not null references public.academies(id) on delete cascade,
  tipo        text not null check (tipo in ('pagamento', 'whatsapp', 'assinatura')),
  provedor    text not null,          -- pagamento: asaas | whatsapp: zapi, evolution | assinatura: zapsign
  config      jsonb not null default '{}'::jsonb,  -- dados NÃO secretos (instance_id, url base, sandbox...)
  segredo_id  uuid,                   -- id em vault.secrets
  ativo       boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (academy_id, tipo)
);

-- ADM salva/atualiza a integração e o segredo (token/API key) de forma criptografada
create or replace function public.salvar_integracao(
  p_academy uuid, p_tipo text, p_provedor text, p_config jsonb, p_segredo text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare i public.integracoes; v_secret uuid;
begin
  if not tem_papel(p_academy, papeis_gestao()) then raise exception 'Sem permissão'; end if;
  select * into i from integracoes where academy_id = p_academy and tipo = p_tipo;
  v_secret := i.segredo_id;
  if p_segredo is not null then
    if v_secret is null then
      v_secret := vault.create_secret(p_segredo, 'integ_' || p_academy || '_' || p_tipo);
    else
      perform vault.update_secret(v_secret, p_segredo);
    end if;
  end if;
  insert into integracoes (academy_id, tipo, provedor, config, segredo_id)
  values (p_academy, p_tipo, p_provedor, coalesce(p_config, '{}'), v_secret)
  on conflict (academy_id, tipo) do update
    set provedor = excluded.provedor, config = excluded.config, segredo_id = excluded.segredo_id, ativo = true
  returning id into v_secret;
  return v_secret;
end $$;

-- Lido apenas pelas edge functions (service_role)
create or replace function public.obter_integracao(p_academy uuid, p_tipo text)
returns table (provedor text, config jsonb, segredo text)
language sql stable security definer set search_path = public as $$
  select i.provedor, i.config, s.decrypted_secret
  from integracoes i
  left join vault.decrypted_secrets s on s.id = i.segredo_id
  where i.academy_id = p_academy and i.tipo = p_tipo and i.ativo
$$;

-- -----------------------------------------------------------------------------
-- WHATSAPP: modelos de mensagem (régua de cobrança) e fila de envio
-- -----------------------------------------------------------------------------
create table public.modelos_mensagem (
  id          uuid primary key default gen_random_uuid(),
  academy_id  uuid not null references public.academies(id) on delete cascade,
  gatilho     public.gatilho_mensagem not null,
  dias        int not null default 0 check (dias >= 0),  -- p/ lembrete_antes e atraso
  texto       text not null,
  ativo       boolean not null default true,
  unique (academy_id, gatilho, dias)
);

create table public.mensagens_whatsapp (
  id            uuid primary key default gen_random_uuid(),
  academy_id    uuid not null references public.academies(id) on delete cascade,
  responsavel_id uuid references public.responsaveis(id) on delete cascade,
  cobranca_id   uuid references public.cobrancas(id) on delete cascade,
  contrato_id   uuid references public.contratos(id) on delete cascade,
  gatilho       public.gatilho_mensagem not null,
  telefone      text not null,
  texto         text not null,
  status        public.mensagem_status not null default 'pendente',
  tentativas    int not null default 0,
  ultimo_erro   text,
  agendada_para timestamptz not null default now(),
  enviada_em    timestamptz,
  provider_message_id text,
  chave_dedup   text unique,            -- impede mandar o mesmo aviso duas vezes
  created_at    timestamptz not null default now()
);
create index on public.mensagens_whatsapp (status, agendada_para) where status = 'pendente';
create index on public.mensagens_whatsapp (academy_id, created_at desc);

-- Variáveis disponíveis nos modelos:
--   {{responsavel_nome}} {{aluno_nome}} {{academia_nome}} {{dojo_nome}} {{valor}}
--   {{vencimento}} {{competencia}} {{link_boleto}} {{linha_digitavel}} {{pix}}
--   {{dias_atraso}} {{link_assinatura}}
create or replace function public.vars_cobranca(p_cobranca uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'responsavel_nome', split_part(r.nome, ' ', 1),
    'aluno_nome', split_part(a.nome, ' ', 1),
    'academia_nome', ac.nome, 'dojo_nome', d.nome,
    'valor', formata_reais(c.valor - c.desconto),
    'vencimento', to_char(c.vencimento, 'DD/MM/YYYY'),
    'competencia', to_char(coalesce(c.competencia, c.vencimento), 'MM/YYYY'),
    'link_boleto', coalesce(c.fatura_url, c.boleto_url, ''),
    'linha_digitavel', coalesce(c.linha_digitavel, ''),
    'pix', coalesce(c.pix_copia_cola, ''),
    'dias_atraso', greatest(hoje_academia(c.academy_id) - c.vencimento, 0)::text)
  from cobrancas c
  join alunos a on a.id = c.aluno_id
  join responsaveis r on r.id = c.responsavel_id
  join academies ac on ac.id = c.academy_id
  join dojos d on d.id = c.dojo_id
  where c.id = p_cobranca
$$;

create or replace function public.enfileirar_mensagem(
  p_academy uuid, p_gatilho public.gatilho_mensagem, p_dias int,
  p_responsavel uuid, p_vars jsonb, p_chave text,
  p_cobranca uuid default null, p_contrato uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_modelo text; r public.responsaveis; v_id uuid;
begin
  select texto into v_modelo from modelos_mensagem
   where academy_id = p_academy and gatilho = p_gatilho and dias = p_dias and ativo;
  if v_modelo is null then return null; end if;                    -- gatilho desligado
  select * into r from responsaveis where id = p_responsavel;
  if r.id is null or not r.whatsapp_autorizado or r.telefone is null then return null; end if;

  insert into mensagens_whatsapp (academy_id, responsavel_id, cobranca_id, contrato_id, gatilho,
                                  telefone, texto, chave_dedup)
  values (p_academy, r.id, p_cobranca, p_contrato, p_gatilho,
          case when length(r.telefone) <= 11 then '55' || r.telefone else r.telefone end,
          preenche_variaveis(v_modelo, p_vars), p_chave)
  on conflict (chave_dedup) do nothing
  returning id into v_id;
  return v_id;
end $$;

-- Gatilhos automáticos a partir das cobranças
create or replace function public.trg_cobranca_mensagens()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Boleto/PIX ficou disponível → envia a cobrança do mês
  if new.status = 'aberta' and (
       (tg_op = 'INSERT' and new.forma_cobranca = 'dinheiro') or
       (tg_op = 'UPDATE' and old.boleto_url is null and old.pix_copia_cola is null
                         and (new.boleto_url is not null or new.pix_copia_cola is not null))) then
    perform enfileirar_mensagem(new.academy_id, 'cobranca_gerada', 0, new.responsavel_id,
              vars_cobranca(new.id), 'cobranca_gerada:' || new.id, new.id);
  end if;
  -- Pagamento confirmado
  if tg_op = 'UPDATE' and new.status = 'paga' and old.status <> 'paga' then
    perform enfileirar_mensagem(new.academy_id, 'pagamento_confirmado', 0, new.responsavel_id,
              vars_cobranca(new.id), 'pago:' || new.id, new.id);
    update mensagens_whatsapp set status = 'cancelada'
     where cobranca_id = new.id and status = 'pendente' and gatilho in ('lembrete_antes', 'vence_hoje', 'atraso');
  end if;
  return new;
end $$;
create trigger trg_cobrancas_msg after insert or update on public.cobrancas
  for each row execute function public.trg_cobranca_mensagens();

-- Link de assinatura disponível → envia para o responsável
create or replace function public.trg_contrato_mensagem()
returns trigger language plpgsql security definer set search_path = public as $$
declare m public.matriculas; a public.alunos; ac public.academies;
begin
  if new.sign_url is not null and old.sign_url is distinct from new.sign_url then
    select * into m from matriculas where id = new.matricula_id;
    select * into a from alunos where id = m.aluno_id;
    select * into ac from academies where id = new.academy_id;
    perform enfileirar_mensagem(new.academy_id, 'contrato_para_assinar', 0, m.responsavel_financeiro_id,
      jsonb_build_object('responsavel_nome', split_part(new.signatario_nome, ' ', 1),
                         'aluno_nome', split_part(a.nome, ' ', 1),
                         'academia_nome', ac.nome, 'link_assinatura', new.sign_url),
      'contrato:' || new.id || ':' || md5(new.sign_url), null, new.id);
  end if;
  return new;
end $$;
create trigger trg_contratos_msg after update of sign_url on public.contratos
  for each row execute function public.trg_contrato_mensagem();

-- Ficha online recebida → confirma para o responsável
create or replace function public.trg_matricula_recebida()
returns trigger language plpgsql security definer set search_path = public as $$
declare a public.alunos; ac public.academies;
begin
  if new.origem = 'online' then
    select * into a from alunos where id = new.aluno_id;
    select * into ac from academies where id = new.academy_id;
    perform enfileirar_mensagem(new.academy_id, 'matricula_recebida', 0, new.responsavel_financeiro_id,
      jsonb_build_object('aluno_nome', split_part(a.nome, ' ', 1), 'academia_nome', ac.nome,
                         'responsavel_nome', (select split_part(nome, ' ', 1) from responsaveis where id = new.responsavel_financeiro_id)),
      'matricula:' || new.id);
  end if;
  return new;
end $$;
create trigger trg_matriculas_msg after insert on public.matriculas
  for each row execute function public.trg_matricula_recebida();

-- Régua de cobrança diária (lembretes antes, no dia e depois do vencimento)
create or replace function public.agendar_lembretes_cobranca()
returns int language plpgsql security definer set search_path = public as $$
declare mm record; c record; v_total int := 0;
begin
  for mm in select * from modelos_mensagem where ativo and gatilho in ('lembrete_antes', 'vence_hoje', 'atraso') loop
    for c in
      select cb.* from cobrancas cb
      where cb.academy_id = mm.academy_id and cb.status = 'aberta'
        and case mm.gatilho
              when 'lembrete_antes' then cb.vencimento - hoje_academia(cb.academy_id) = mm.dias
              when 'vence_hoje'     then cb.vencimento = hoje_academia(cb.academy_id)
              when 'atraso'         then hoje_academia(cb.academy_id) - cb.vencimento = mm.dias
            end
    loop
      if enfileirar_mensagem(c.academy_id, mm.gatilho, mm.dias, c.responsavel_id, vars_cobranca(c.id),
                             mm.gatilho || ':' || mm.dias || ':' || c.id, c.id) is not null then
        v_total := v_total + 1;
      end if;
    end loop;
  end loop;
  return v_total;
end $$;

-- Worker (edge function) pega um lote de mensagens com trava, sem duplicar envio
create or replace function public.pegar_mensagens_pendentes(p_limite int default 50)
returns setof public.mensagens_whatsapp language sql security definer set search_path = public as $$
  update mensagens_whatsapp m set status = 'enviando', tentativas = tentativas + 1
  where m.id in (
    select id from mensagens_whatsapp
    where status = 'pendente' and agendada_para <= now()
    order by agendada_para
    limit p_limite
    for update skip locked)
  returning m.*
$$;

create or replace function public.marcar_mensagem(p_id uuid, p_ok boolean, p_provider_id text default null, p_erro text default null)
returns void language sql security definer set search_path = public as $$
  update mensagens_whatsapp set
    status = case when p_ok then 'enviada'::mensagem_status
                  when tentativas >= 3 then 'erro'::mensagem_status
                  else 'pendente'::mensagem_status end,
    enviada_em = case when p_ok then now() end,
    provider_message_id = coalesce(p_provider_id, provider_message_id),
    ultimo_erro = p_erro,
    agendada_para = case when p_ok then agendada_para else now() + interval '15 minutes' end
  where id = p_id
$$;

-- Mensagens padrão de cada academia nova (editáveis no painel)
create or replace function public.trg_seed_academia_financeiro()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into modelos_mensagem (academy_id, gatilho, dias, texto) values
  (new.id, 'matricula_recebida', 0,
   'Olá, {{responsavel_nome}}! 🥋 Recebemos a ficha de matrícula de {{aluno_nome}} na {{academia_nome}}. Em breve enviaremos o contrato para assinatura.'),
  (new.id, 'contrato_para_assinar', 0,
   'Olá, {{responsavel_nome}}! O contrato de matrícula de {{aluno_nome}} na {{academia_nome}} está pronto. Assine pelo link (será pedida uma selfie e foto do documento): {{link_assinatura}}'),
  (new.id, 'cobranca_gerada', 0,
   'Olá, {{responsavel_nome}}! A mensalidade de {{competencia}} de {{aluno_nome}} ({{valor}}) vence em {{vencimento}}. Boleto/PIX: {{link_boleto}}'),
  (new.id, 'lembrete_antes', 3,
   'Oi, {{responsavel_nome}}! Lembrete: a mensalidade de {{aluno_nome}} ({{valor}}) vence em {{vencimento}}. {{link_boleto}}'),
  (new.id, 'vence_hoje', 0,
   'Oi, {{responsavel_nome}}! A mensalidade de {{aluno_nome}} ({{valor}}) vence hoje. {{link_boleto}} Se já pagou, desconsidere. 🙏'),
  (new.id, 'atraso', 3,
   'Olá, {{responsavel_nome}}. Não identificamos o pagamento da mensalidade de {{competencia}} de {{aluno_nome}} (venceu em {{vencimento}}). Segunda via: {{link_boleto}}. Qualquer dúvida, fale com a gente!'),
  (new.id, 'pagamento_confirmado', 0,
   'Pagamento recebido! ✅ Obrigado, {{responsavel_nome}}. Mensalidade de {{competencia}} de {{aluno_nome}} quitada. Oss! 🥋');
  return new;
end $$;
create trigger trg_academies_seed_financeiro after insert on public.academies
  for each row execute function public.trg_seed_academia_financeiro();

-- -----------------------------------------------------------------------------
-- PERMISSÕES DAS FUNÇÕES
-- -----------------------------------------------------------------------------
revoke execute on function public.gerar_mensalidades(uuid, date)                          from public, anon;
revoke execute on function public.registrar_pagamento(uuid, public.forma_pagamento, numeric, date, text) from public, anon;
revoke execute on function public.estornar_pagamento(uuid, text)                          from public, anon;
revoke execute on function public.cancelar_cobranca(uuid, text)                           from public, anon;
revoke execute on function public.salvar_integracao(uuid, text, text, jsonb, text)        from public, anon;
grant  execute on function public.gerar_mensalidades(uuid, date)                          to authenticated;
grant  execute on function public.registrar_pagamento(uuid, public.forma_pagamento, numeric, date, text) to authenticated;
grant  execute on function public.estornar_pagamento(uuid, text)                          to authenticated;
grant  execute on function public.cancelar_cobranca(uuid, text)                           to authenticated;
grant  execute on function public.salvar_integracao(uuid, text, text, jsonb, text)        to authenticated;

-- Somente backend (service_role / cron)
revoke execute on function public.baixar_cobranca_gateway(text, numeric, date, public.forma_pagamento, text) from public, anon, authenticated;
revoke execute on function public.obter_integracao(uuid, text)                            from public, anon, authenticated;
revoke execute on function public.pegar_mensagens_pendentes(int)                          from public, anon, authenticated;
revoke execute on function public.marcar_mensagem(uuid, boolean, text, text)              from public, anon, authenticated;
revoke execute on function public.agendar_lembretes_cobranca()                            from public, anon, authenticated;
revoke execute on function public.enfileirar_mensagem(uuid, public.gatilho_mensagem, int, uuid, jsonb, text, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.vars_cobranca(uuid)                                     from public, anon, authenticated;
grant  execute on function public.baixar_cobranca_gateway(text, numeric, date, public.forma_pagamento, text) to service_role;
grant  execute on function public.obter_integracao(uuid, text)                            to service_role;
grant  execute on function public.pegar_mensagens_pendentes(int)                          to service_role;
grant  execute on function public.marcar_mensagem(uuid, boolean, text, text)              to service_role;
grant  execute on function public.agendar_lembretes_cobranca()                            to service_role;
grant  execute on function public.gerar_mensalidades(uuid, date)                          to service_role;

-- -----------------------------------------------------------------------------
-- RLS — professor NÃO vê financeiro
-- -----------------------------------------------------------------------------
alter table public.cobrancas          enable row level security;
alter table public.lancamentos        enable row level security;
alter table public.integracoes        enable row level security;
alter table public.modelos_mensagem   enable row level security;
alter table public.mensagens_whatsapp enable row level security;

create policy cob_select on public.cobrancas for select
  using (public.acessa_dojo(academy_id, dojo_id, public.papeis_financeiro()));
-- Criar cobranças avulsas e editar desconto/vencimento; baixas passam pelas RPCs
create policy cob_insert on public.cobrancas for insert
  with check (public.acessa_dojo(academy_id, dojo_id, public.papeis_financeiro()) and status = 'aberta');
create policy cob_update on public.cobrancas for update
  using (public.acessa_dojo(academy_id, dojo_id, public.papeis_financeiro()) and status = 'aberta')
  with check (public.acessa_dojo(academy_id, dojo_id, public.papeis_financeiro()) and status = 'aberta');

create policy lanc_all on public.lancamentos for all
  using (public.acessa_dojo(academy_id, dojo_id, public.papeis_financeiro()))
  with check (public.acessa_dojo(academy_id, dojo_id, public.papeis_financeiro()) and cobranca_id is null);

create policy integ_select on public.integracoes for select
  using (public.tem_papel(academy_id, public.papeis_gestao()));

create policy modmsg_select on public.modelos_mensagem for select
  using (public.tem_papel(academy_id, public.papeis_financeiro()));
create policy modmsg_write on public.modelos_mensagem for all
  using (public.tem_papel(academy_id, public.papeis_gestao()))
  with check (public.tem_papel(academy_id, public.papeis_gestao()));

create policy msg_select on public.mensagens_whatsapp for select
  using (public.tem_papel(academy_id, public.papeis_financeiro()));

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- 20261213000004_storage.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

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

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- 20261213000005_ranking.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- =============================================================================
-- 05 · RANKING DE ATLETAS E PROFESSORES
-- =============================================================================
-- Mesma lógica do sistema de ranking original:
--   • Tipos de competição definem os pontos de INSCRIÇÃO, OURO, PRATA e BRONZE
--     (padrão: Copas/Municipais, Estaduais, Nacionais, Mundiais — editáveis).
--   • Cada competição tem um tipo. Os resultados são lançados por MODALIDADE:
--       - "inscricao": marca quem se inscreveu (soma os pontos de inscrição)
--       - kata/kumitê (individual, equipe, revezamento): colocação ouro/prata/bronze
--   • Ranking = soma dos pontos; filtros por gênero, categoria de idade,
--     modalidade, dojô (unidade) e professor.
--   • Categorias de idade: Mirim A (até 5) … Sênior C (45+), pela idade atual.
--   • Ranking de professores = soma dos pontos dos alunos vinculados a cada um.
--   • Ranking público opcional (nomes abreviados, sem foto e sem documentos).
-- Os atletas são os ALUNOS da ficha de matrícula (idade calculada pela data
-- de nascimento, sexo e faixa vêm do cadastro).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Categorias de idade e modalidades
-- -----------------------------------------------------------------------------
create or replace function public.ranking_categoria(p_idade int)
returns text language sql immutable as $$
  select case
    when p_idade <= 5  then 'mirim_a'
    when p_idade <= 7  then 'mirim_b'
    when p_idade <= 9  then 'mirim_c'
    when p_idade <= 11 then 'infantil_a'
    when p_idade <= 13 then 'infantil_b'
    when p_idade <= 15 then 'infanto'
    when p_idade <= 17 then 'juvenil'
    when p_idade <= 34 then 'senior_a'
    when p_idade <= 44 then 'senior_b'
    else 'senior_c' end
$$;

create or replace function public.ranking_modalidade_valida(m text)
returns boolean language sql immutable as $$
  select m in ('inscricao', 'kata_individual', 'kata_equipe', 'kumite_individual', 'kumite_equipe', 'kumite_equipe_revezamento')
$$;

-- -----------------------------------------------------------------------------
-- PROFESSORES (podem ou não ter login no sistema)
-- -----------------------------------------------------------------------------
create table public.professores (
  id          uuid primary key default gen_random_uuid(),
  academy_id  uuid not null references public.academies(id) on delete cascade,
  dojo_id     uuid,
  nome        text not null,
  email       text,
  telefone    text,
  user_id     uuid references auth.users(id) on delete set null,
  ativo       boolean not null default true,
  created_at  timestamptz not null default now(),
  foreign key (dojo_id, academy_id) references public.dojos(id, academy_id) on delete set null (dojo_id),
  unique (id, academy_id)
);

create table public.aluno_professores (
  aluno_id     uuid not null,
  professor_id uuid not null,
  academy_id   uuid not null references public.academies(id) on delete cascade,
  primary key (aluno_id, professor_id),
  foreign key (aluno_id, academy_id)     references public.alunos(id, academy_id) on delete cascade,
  foreign key (professor_id, academy_id) references public.professores(id, academy_id) on delete cascade
);

-- -----------------------------------------------------------------------------
-- TIPOS DE COMPETIÇÃO (tabela de pontos)
-- -----------------------------------------------------------------------------
create table public.ranking_tipos_competicao (
  id                uuid primary key default gen_random_uuid(),
  academy_id        uuid not null references public.academies(id) on delete cascade,
  nome              text not null,
  pontos_inscricao  int not null default 0 check (pontos_inscricao >= 0),
  pontos_ouro       int not null default 0 check (pontos_ouro >= 0),
  pontos_prata      int not null default 0 check (pontos_prata >= 0),
  pontos_bronze     int not null default 0 check (pontos_bronze >= 0),
  ordem             int not null default 0,
  created_at        timestamptz not null default now(),
  unique (id, academy_id)
);

-- -----------------------------------------------------------------------------
-- COMPETIÇÕES
-- -----------------------------------------------------------------------------
create table public.ranking_competicoes (
  id          uuid primary key default gen_random_uuid(),
  academy_id  uuid not null references public.academies(id) on delete cascade,
  nome        text not null,
  data        date not null,
  local       text,
  tipo_id     uuid not null,
  criado_por  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  foreign key (tipo_id, academy_id) references public.ranking_tipos_competicao(id, academy_id) on delete restrict,
  unique (id, academy_id)
);
create index on public.ranking_competicoes (academy_id, data desc);

-- -----------------------------------------------------------------------------
-- RESULTADOS (um por atleta + competição + modalidade)
-- -----------------------------------------------------------------------------
create table public.ranking_resultados (
  id            uuid primary key default gen_random_uuid(),
  academy_id    uuid not null references public.academies(id) on delete cascade,
  competicao_id uuid not null,
  aluno_id      uuid not null,
  modalidade    text not null check (public.ranking_modalidade_valida(modalidade)),
  inscrito      boolean not null default false,
  colocacao     text check (colocacao in ('ouro', 'prata', 'bronze')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (competicao_id, academy_id) references public.ranking_competicoes(id, academy_id) on delete cascade,
  foreign key (aluno_id, academy_id)      references public.alunos(id, academy_id) on delete cascade,
  unique (competicao_id, aluno_id, modalidade),
  -- inscrição só marca "inscrito"; modalidades só têm colocação
  check ((modalidade = 'inscricao' and colocacao is null) or (modalidade <> 'inscricao' and not inscrito))
);
create index on public.ranking_resultados (aluno_id);
create trigger trg_ranking_resultados_updated before update on public.ranking_resultados
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- VIEWS
-- -----------------------------------------------------------------------------
-- Atletas = alunos ativos, com idade e categoria (contrato de integração)
create view public.ranking_v_atletas with (security_invoker = true) as
select
  a.id as aluno_id, a.academy_id, a.dojo_id, d.nome as dojo_nome, a.nome, a.data_nascimento,
  public.idade(a.data_nascimento) as idade,
  public.ranking_categoria(public.idade(a.data_nascimento)) as categoria,
  a.sexo, a.graduacao_id, g.nome as graduacao_nome, g.cor_hex as graduacao_cor, g.ordem as graduacao_ordem,
  a.foto_path, a.status
from public.alunos a
join public.dojos d on d.id = a.dojo_id
left join public.graduacoes g on g.id = a.graduacao_id
where a.status = 'ativo';

-- Cada resultado com os pontos calculados pela tabela do tipo de competição
create view public.ranking_v_pontos with (security_invoker = true) as
select
  r.id, r.academy_id, r.competicao_id, r.aluno_id, r.modalidade, r.inscrito, r.colocacao,
  c.nome as competicao_nome, c.data as competicao_data, c.local as competicao_local,
  t.id as tipo_id, t.nome as tipo_nome,
  (case when r.inscrito then t.pontos_inscricao else 0 end)
  + case r.colocacao when 'ouro' then t.pontos_ouro when 'prata' then t.pontos_prata
                     when 'bronze' then t.pontos_bronze else 0 end as pontos
from public.ranking_resultados r
join public.ranking_competicoes c on c.id = r.competicao_id
join public.ranking_tipos_competicao t on t.id = c.tipo_id;

-- -----------------------------------------------------------------------------
-- RANKING GERAL (respeita as permissões de quem consulta)
-- -----------------------------------------------------------------------------
create or replace function public.ranking_geral(
  p_academy uuid,
  p_sexo char(1) default null,
  p_categoria text default null,
  p_modalidade text default null,
  p_dojo uuid default null,
  p_professor uuid default null,
  p_ano int default null)
returns table (
  aluno_id uuid, nome text, sexo char(1), idade int, categoria text,
  graduacao_nome text, graduacao_cor text, graduacao_ordem int,
  dojo_id uuid, dojo_nome text, foto_path text,
  pontos bigint, competicoes bigint, ouros bigint, pratas bigint, bronzes bigint, posicao bigint)
language sql stable security invoker set search_path = public as $$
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
    and (p_sexo is null or a.sexo = p_sexo)
    and (p_categoria is null or a.categoria = p_categoria)
    and (p_dojo is null or a.dojo_id = p_dojo)
    and (p_professor is null or exists (
          select 1 from aluno_professores ap where ap.aluno_id = a.aluno_id and ap.professor_id = p_professor))
  order by coalesce(pts.pontos, 0) desc, a.nome
$$;

-- Ranking de professores: soma dos pontos dos alunos vinculados
create or replace function public.ranking_professores(p_academy uuid, p_ano int default null)
returns table (professor_id uuid, nome text, dojo_nome text, alunos bigint, pontos bigint, posicao bigint)
language sql stable security invoker set search_path = public as $$
  select pr.id, pr.nome, d.nome,
         count(distinct ap.aluno_id),
         coalesce(sum(p.pontos), 0),
         rank() over (order by coalesce(sum(p.pontos), 0) desc)
  from professores pr
  left join dojos d on d.id = pr.dojo_id
  left join aluno_professores ap on ap.professor_id = pr.id
  left join ranking_v_pontos p on p.aluno_id = ap.aluno_id
        and (p_ano is null or extract(year from p.competicao_data) = p_ano)
  where pr.academy_id = p_academy and pr.ativo
  group by pr.id, pr.nome, d.nome
  order by coalesce(sum(p.pontos), 0) desc, pr.nome
$$;

-- Salva os resultados de uma competição + modalidade de uma vez
-- p_linhas: [{ "aluno_id": "...", "inscrito": true, "colocacao": null }, ...]
create or replace function public.ranking_salvar_resultados(p_competicao uuid, p_modalidade text, p_linhas jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare c public.ranking_competicoes; l jsonb; v_qtd int := 0;
begin
  select * into c from ranking_competicoes where id = p_competicao;
  if c.id is null or not tem_papel(c.academy_id, papeis_ensino()) then
    raise exception 'Competição não encontrada ou sem permissão';
  end if;
  if not ranking_modalidade_valida(p_modalidade) then raise exception 'Modalidade inválida'; end if;

  for l in select * from jsonb_array_elements(p_linhas) loop
    if (p_modalidade = 'inscricao' and coalesce((l ->> 'inscrito')::boolean, false))
       or (p_modalidade <> 'inscricao' and nullif(l ->> 'colocacao', '') is not null) then
      insert into ranking_resultados (academy_id, competicao_id, aluno_id, modalidade, inscrito, colocacao)
      values (c.academy_id, c.id, (l ->> 'aluno_id')::uuid, p_modalidade,
              p_modalidade = 'inscricao', case when p_modalidade = 'inscricao' then null else l ->> 'colocacao' end)
      on conflict (competicao_id, aluno_id, modalidade) do update
        set inscrito = excluded.inscrito, colocacao = excluded.colocacao;
      v_qtd := v_qtd + 1;
    else
      delete from ranking_resultados
       where competicao_id = c.id and aluno_id = (l ->> 'aluno_id')::uuid and modalidade = p_modalidade;
    end if;
  end loop;
  return v_qtd;
end $$;
revoke execute on function public.ranking_salvar_resultados(uuid, text, jsonb) from public, anon;
grant  execute on function public.ranking_salvar_resultados(uuid, text, jsonb) to authenticated;

-- -----------------------------------------------------------------------------
-- RANKING PÚBLICO (link aberto, opcional por academia)
-- Mostra só primeiro + segundo nome, categoria, faixa, dojô e pontos.
-- -----------------------------------------------------------------------------
alter table public.academies add column if not exists ranking_publico boolean not null default false;

create or replace function public.ranking_publico_academia(p_slug text)
returns table (academia_nome text, academia_logo text, dojos jsonb)
language sql stable security definer set search_path = public as $$
  select a.nome, a.logo_path,
         (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'nome', d.nome) order by d.nome), '[]')
            from dojos d where d.academy_id = a.id and d.ativo)
  from academies a where a.slug = p_slug and a.ranking_publico
$$;

create or replace function public.ranking_publico(
  p_slug text, p_sexo char(1) default null, p_categoria text default null,
  p_modalidade text default null, p_dojo uuid default null, p_ano int default null)
returns table (nome text, sexo char(1), categoria text, graduacao_nome text, graduacao_cor text,
               dojo_nome text, pontos bigint, competicoes bigint, ouros bigint, pratas bigint, bronzes bigint, posicao bigint)
language sql stable security definer set search_path = public as $$
  with ac as (select id from academies where slug = p_slug and ranking_publico),
  pts as (
    select p.aluno_id, sum(p.pontos) as pontos, count(distinct p.competicao_id) as competicoes,
           count(*) filter (where p.colocacao = 'ouro') as ouros,
           count(*) filter (where p.colocacao = 'prata') as pratas,
           count(*) filter (where p.colocacao = 'bronze') as bronzes
    from ranking_v_pontos p
    where p.academy_id = (select id from ac)
      and (p_modalidade is null or p.modalidade = p_modalidade)
      and (p_ano is null or extract(year from p.competicao_data) = p_ano)
    group by p.aluno_id
  )
  select array_to_string((regexp_split_to_array(trim(a.nome), '\s+'))[1:2], ' '),
         a.sexo, a.categoria, a.graduacao_nome, a.graduacao_cor, a.dojo_nome,
         pts.pontos, pts.competicoes, pts.ouros, pts.pratas, pts.bronzes,
         rank() over (order by pts.pontos desc)
  from ranking_v_atletas a
  join pts on pts.aluno_id = a.aluno_id            -- só quem já pontuou aparece no público
  where a.academy_id = (select id from ac)
    and (p_sexo is null or a.sexo = p_sexo)
    and (p_categoria is null or a.categoria = p_categoria)
    and (p_dojo is null or a.dojo_id = p_dojo)
  order by pts.pontos desc, a.nome
$$;
grant execute on function public.ranking_publico_academia(text) to anon, authenticated;
grant execute on function public.ranking_publico(text, char, text, text, uuid, int) to anon, authenticated;

-- -----------------------------------------------------------------------------
-- Tipos de competição padrão (academias novas e existentes)
-- -----------------------------------------------------------------------------
create or replace function public.ranking_seed_tipos(p_academy uuid)
returns void language sql security definer set search_path = public as $$
  insert into ranking_tipos_competicao (academy_id, nome, pontos_inscricao, pontos_ouro, pontos_prata, pontos_bronze, ordem)
  select p_academy, t.nome, t.pi, t.po, t.pp, t.pb, t.ordem
  from (values ('Copas e Municipais',    25,  50, 25, 15, 1),
               ('Campeonatos Estaduais', 45,  90, 45, 25, 2),
               ('Campeonatos Nacionais', 50, 120, 60, 30, 3),
               ('Campeonatos Mundiais',  75, 150, 75, 35, 4)) as t(nome, pi, po, pp, pb, ordem)
  where not exists (select 1 from ranking_tipos_competicao where academy_id = p_academy)
$$;
revoke execute on function public.ranking_seed_tipos(uuid) from public, anon, authenticated;

create or replace function public.trg_seed_academia_ranking()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform ranking_seed_tipos(new.id);
  return new;
end $$;
create trigger trg_academies_seed_ranking after insert on public.academies
  for each row execute function public.trg_seed_academia_ranking();

select public.ranking_seed_tipos(id) from public.academies;

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.professores               enable row level security;
alter table public.aluno_professores         enable row level security;
alter table public.ranking_tipos_competicao  enable row level security;
alter table public.ranking_competicoes       enable row level security;
alter table public.ranking_resultados        enable row level security;

create policy prof_select on public.professores for select using (public.tem_papel(academy_id));
create policy prof_write  on public.professores for all
  using (public.tem_papel(academy_id, public.papeis_gestao()))
  with check (public.tem_papel(academy_id, public.papeis_gestao()));

create policy alprof_select on public.aluno_professores for select using (public.tem_papel(academy_id));
create policy alprof_write  on public.aluno_professores for all
  using (public.tem_papel(academy_id, public.papeis_ensino()))
  with check (public.tem_papel(academy_id, public.papeis_ensino()));

create policy rk_tipos_select on public.ranking_tipos_competicao for select using (public.tem_papel(academy_id));
create policy rk_tipos_write  on public.ranking_tipos_competicao for all
  using (public.tem_papel(academy_id, public.papeis_gestao()))
  with check (public.tem_papel(academy_id, public.papeis_gestao()));

create policy rk_comp_select on public.ranking_competicoes for select using (public.tem_papel(academy_id));
create policy rk_comp_write  on public.ranking_competicoes for all
  using (public.tem_papel(academy_id, public.papeis_ensino()))
  with check (public.tem_papel(academy_id, public.papeis_ensino()));

create policy rk_res_select on public.ranking_resultados for select using (public.tem_papel(academy_id));
create policy rk_res_write  on public.ranking_resultados for all
  using (public.tem_papel(academy_id, public.papeis_ensino()))
  with check (public.tem_papel(academy_id, public.papeis_ensino()));

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- 20261213000006_apoio_frontend.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- =============================================================================
-- 06 · FUNÇÕES DE APOIO ÀS TELAS
-- =============================================================================

-- Equipe da academia com e-mail (auth.users não é acessível pelo app)
create or replace function public.equipe_academia(p_academy uuid)
returns table (id uuid, user_id uuid, email text, papel public.papel_membro, dojo_id uuid,
               dojo_nome text, nome_exibicao text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select m.id, m.user_id, u.email::text, m.papel, m.dojo_id, d.nome, m.nome_exibicao, m.created_at
  from academy_members m
  join auth.users u on u.id = m.user_id
  left join dojos d on d.id = m.dojo_id
  where m.academy_id = p_academy and tem_papel(p_academy)
  order by m.papel, u.email
$$;
revoke execute on function public.equipe_academia(uuid) from public, anon;
grant  execute on function public.equipe_academia(uuid) to authenticated;

-- Números do painel inicial (respeita o dojô selecionado e o papel do usuário)
create or replace function public.painel_resumo(p_academy uuid, p_dojo uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_hoje date := hoje_academia(p_academy);
  v_ini date := date_trunc('month', v_hoje)::date;
  v_fin boolean := tem_papel(p_academy, papeis_financeiro());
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
      from cobrancas where academy_id = p_academy and (p_dojo is null or dojo_id = p_dojo) and acessa_dojo(academy_id, dojo_id)
    ) end
  ) into r;
  return r;
end $$;
revoke execute on function public.painel_resumo(uuid, uuid) from public, anon;
grant  execute on function public.painel_resumo(uuid, uuid) to authenticated;

-- Cadastro manual pelo ADM (sem passar pelo link público): reaproveita a ficha
create or replace function public.matricula_manual(p_dojo uuid, p_aluno jsonb, p_responsavel jsonb default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare d public.dojos; v_id uuid;
begin
  select * into d from dojos where id = p_dojo;
  if d.id is null or not acessa_dojo(d.academy_id, d.id, papeis_gestao()) then
    raise exception 'Sem permissão neste dojô';
  end if;
  -- usa a mesma validação da ficha online, mesmo com o link público desligado
  update dojos set matricula_online_ativa = true where id = d.id and not d.matricula_online_ativa;
  v_id := enviar_ficha_matricula(d.token_matricula, p_aluno, p_responsavel, true);
  update dojos set matricula_online_ativa = d.matricula_online_ativa where id = d.id;
  update matriculas set origem = 'manual', aceite_ip = null, aceite_user_agent = null where id = v_id;
  return v_id;
end $$;
revoke execute on function public.matricula_manual(uuid, jsonb, jsonb) from public, anon;
grant  execute on function public.matricula_manual(uuid, jsonb, jsonb) to authenticated;

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- 20261213000007_agendamentos.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- =============================================================================
-- 07 · AGENDAMENTOS AUTOMÁTICOS (pg_cron + pg_net)
-- =============================================================================
-- Ativa as extensões e agenda as rotinas. Se algo não puder ser ativado, o
-- script só avisa (NOTICE) e segue: o resto do sistema funciona normalmente.
-- Para as rotinas que chamam edge functions, guarde a service role key no Vault
-- (uma vez, depois de publicar as edge functions):
--   select vault.create_secret('SUA_SERVICE_ROLE_KEY', 'service_role_key');
-- Horários em UTC (São Paulo = UTC-3).
-- =============================================================================

do $$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then raise notice 'pg_cron não ativado: %', sqlerrm;
  end;
  begin
    create extension if not exists pg_net;
  exception when others then raise notice 'pg_net não ativado: %', sqlerrm;
  end;
  begin
    if not exists (select 1 from vault.secrets where name = 'project_url') then
      perform vault.create_secret('https://tjitjmimepbveuypklxi.supabase.co', 'project_url');
    end if;
  exception when others then raise notice 'Vault indisponível: %', sqlerrm;
  end;
end $$;

-- Chama uma edge function com a service role key guardada no Vault
create or replace function public.chamar_edge_function(p_nome text, p_body jsonb default '{}'::jsonb)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_url text; v_key text; v_req bigint;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'service_role_key';
  if v_url is null or v_key is null then
    raise notice 'Edge function "%" não chamada: falta project_url/service_role_key no Vault', p_nome;
    return null;
  end if;
  execute 'select net.http_post(url := $1, headers := $2, body := $3)'
    into v_req
    using v_url || '/functions/v1/' || p_nome,
          jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
          p_body;
  return v_req;
end $$;
revoke execute on function public.chamar_edge_function(text, jsonb) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    -- Dia 1º de cada mês, 06:00 (BRT): gera as mensalidades do mês
    perform cron.schedule('gerar-mensalidades', '0 9 1 * *', 'select public.gerar_mensalidades(null, current_date)');
    -- Todo dia 06:15 (BRT): emite boletos no gateway e cancela os pagos em espécie
    perform cron.schedule('emitir-boletos', '15 9 * * *', 'select public.chamar_edge_function(''gerar-cobrancas'')');
    -- Todo dia 09:00 (BRT): régua de cobrança (lembrete, vence hoje, atraso)
    perform cron.schedule('lembretes-cobranca', '0 12 * * *', 'select public.agendar_lembretes_cobranca()');
    -- A cada 5 min, das 08h às 20h (BRT): envia a fila de WhatsApp
    perform cron.schedule('enviar-whatsapp', '*/5 11-23 * * *', 'select public.chamar_edge_function(''processar-whatsapp'')');
  else
    raise notice 'Rotinas automáticas não agendadas (pg_cron ausente). Ative pg_cron e rode este bloco de novo.';
  end if;
end $$;

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- 20261213000008_permissoes_api.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- =============================================================================
-- 08 · PERMISSÕES DA API (GRANTS)
-- =============================================================================
-- Projetos novos do Supabase não liberam automaticamente as tabelas criadas
-- pelo SQL Editor para a API. Aqui liberamos o acesso básico; QUEM vê O QUÊ
-- continua sendo decidido pelas regras RLS de cada tabela.
--   • authenticated (usuários logados): tabelas e views do sistema
--   • anon (visitantes): nenhuma tabela, só as funções públicas
--     (ficha de matrícula e ranking público)
--   • service_role (edge functions): tudo
-- =============================================================================

grant usage on schema public to anon, authenticated, service_role;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to authenticated, service_role;

-- Visitantes não acessam tabelas diretamente
revoke all on all tables in schema public from anon;

-- Funções: logados e backend executam; anônimos só as públicas
grant execute on all functions in schema public to authenticated, service_role;
grant execute on function public.dojo_publico(uuid)                                   to anon;
grant execute on function public.enviar_ficha_matricula(uuid, jsonb, jsonb, boolean)  to anon;
grant execute on function public.ranking_publico_academia(text)                       to anon;
grant execute on function public.ranking_publico(text, char, text, text, uuid, int)   to anon;

-- Funções que são só do backend continuam fechadas para usuários logados
revoke execute on function public.baixar_cobranca_gateway(text, numeric, date, public.forma_pagamento, text) from authenticated;
revoke execute on function public.obter_integracao(uuid, text)                       from authenticated;
revoke execute on function public.pegar_mensagens_pendentes(int)                     from authenticated;
revoke execute on function public.marcar_mensagem(uuid, boolean, text, text)         from authenticated;
revoke execute on function public.agendar_lembretes_cobranca()                       from authenticated;
revoke execute on function public.enfileirar_mensagem(uuid, public.gatilho_mensagem, int, uuid, jsonb, text, uuid, uuid) from authenticated;
revoke execute on function public.vars_cobranca(uuid)                                from authenticated;
revoke execute on function public.ranking_seed_tipos(uuid)                           from authenticated;
do $$ begin
  revoke execute on function public.chamar_edge_function(text, jsonb) from authenticated;
exception when undefined_function then null; end $$;

-- Tabelas e funções criadas no futuro já nascem com as mesmas permissões
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant execute on functions to authenticated, service_role;

select 'Permissões aplicadas ✅' as resultado;

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- 20261213000009_whatsapp_meta.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- =============================================================================
-- 09 · WHATSAPP PELA API OFICIAL DA META (templates)
-- =============================================================================
-- A Meta só permite iniciar conversas com TEMPLATES aprovados. Cada modelo de
-- mensagem passa a ter:
--   meta_template  → nome do template aprovado na Meta
--   meta_idioma    → idioma do template (pt_BR)
--   meta_variaveis → quais dados vão em {{1}}, {{2}}, ... (em ordem)
-- Para Z-API/Evolution continua valendo o texto livre (coluna "texto").
-- =============================================================================

alter table public.modelos_mensagem
  add column if not exists meta_template  text,
  add column if not exists meta_idioma    text not null default 'pt_BR',
  add column if not exists meta_variaveis text[] not null default '{}';

alter table public.mensagens_whatsapp
  add column if not exists variaveis       jsonb,
  add column if not exists meta_template   text,
  add column if not exists meta_idioma     text,
  add column if not exists meta_parametros text[];

-- Template padrão de cada gatilho (os textos estão em supabase/functions/_shared/metaTemplates.ts)
create or replace function public.meta_template_padrao(p_gatilho public.gatilho_mensagem, out nome text, out variaveis text[])
language sql immutable as $$
  select t.nome, t.vars from (values
    ('matricula_recebida'::public.gatilho_mensagem,    'dojo_matricula_recebida',     array['responsavel_nome','aluno_nome','academia_nome']),
    ('contrato_para_assinar'::public.gatilho_mensagem, 'dojo_contrato_assinatura',    array['responsavel_nome','aluno_nome','academia_nome','link_assinatura']),
    ('cobranca_gerada'::public.gatilho_mensagem,       'dojo_mensalidade_disponivel', array['responsavel_nome','aluno_nome','competencia','valor','vencimento','link_boleto']),
    ('lembrete_antes'::public.gatilho_mensagem,        'dojo_lembrete_vencimento',    array['responsavel_nome','aluno_nome','valor','vencimento','link_boleto']),
    ('vence_hoje'::public.gatilho_mensagem,            'dojo_vence_hoje',             array['responsavel_nome','aluno_nome','valor','link_boleto']),
    ('atraso'::public.gatilho_mensagem,                'dojo_mensalidade_atraso',     array['responsavel_nome','aluno_nome','competencia','vencimento','link_boleto']),
    ('pagamento_confirmado'::public.gatilho_mensagem,  'dojo_pagamento_confirmado',   array['responsavel_nome','aluno_nome','competencia'])
  ) as t(g, nome, vars) where t.g = p_gatilho
$$;

-- Preenche o template padrão em modelos novos (inclusive os de academias novas)
create or replace function public.trg_modelo_meta_padrao()
returns trigger language plpgsql as $$
declare p record;
begin
  if new.meta_template is null then
    select * into p from public.meta_template_padrao(new.gatilho);
    new.meta_template := p.nome;
    if coalesce(array_length(new.meta_variaveis, 1), 0) = 0 then new.meta_variaveis := p.variaveis; end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_modelos_mensagem_meta on public.modelos_mensagem;
create trigger trg_modelos_mensagem_meta before insert on public.modelos_mensagem
  for each row execute function public.trg_modelo_meta_padrao();

-- Modelos que já existem
update public.modelos_mensagem m set
  meta_template  = (public.meta_template_padrao(m.gatilho)).nome,
  meta_variaveis = (public.meta_template_padrao(m.gatilho)).variaveis
where m.meta_template is null;

-- Enfileirar: guarda também os parâmetros do template
create or replace function public.enfileirar_mensagem(
  p_academy uuid, p_gatilho public.gatilho_mensagem, p_dias int,
  p_responsavel uuid, p_vars jsonb, p_chave text,
  p_cobranca uuid default null, p_contrato uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  mo public.modelos_mensagem; r public.responsaveis; v_id uuid; v_params text[];
begin
  select * into mo from modelos_mensagem
   where academy_id = p_academy and gatilho = p_gatilho and dias = p_dias and ativo;
  if mo.id is null then return null; end if;                      -- gatilho desligado
  select * into r from responsaveis where id = p_responsavel;
  if r.id is null or not r.whatsapp_autorizado or r.telefone is null then return null; end if;

  -- A Meta não aceita parâmetro vazio, quebra de linha nem espaços em sequência
  select array_agg(coalesce(nullif(regexp_replace(trim(coalesce(p_vars ->> v, '')), '\s+', ' ', 'g'), ''), '-') order by ord)
    into v_params
  from unnest(mo.meta_variaveis) with ordinality as x(v, ord);

  insert into mensagens_whatsapp (academy_id, responsavel_id, cobranca_id, contrato_id, gatilho,
                                  telefone, texto, chave_dedup, variaveis, meta_template, meta_idioma, meta_parametros)
  values (p_academy, r.id, p_cobranca, p_contrato, p_gatilho,
          case when length(r.telefone) <= 11 then '55' || r.telefone else r.telefone end,
          preenche_variaveis(mo.texto, p_vars), p_chave,
          p_vars, mo.meta_template, mo.meta_idioma, coalesce(v_params, '{}'))
  on conflict (chave_dedup) do nothing
  returning id into v_id;
  return v_id;
end $$;

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- 20261213000010_assinatura_na_ficha.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- =============================================================================
-- 10 · ASSINATURA DO CONTRATO NO ATO DA MATRÍCULA + ATUALIZAÇÃO EM TEMPO REAL
-- =============================================================================
-- Como fica a ficha online (quando a academia deixa ligado):
--   1. Os pais preenchem os dados do aluno e do responsável
--   2. Escolhem o plano e LEEM o contrato já preenchido com esses dados
--   3. Assinam com o dedo/mouse na tela (+ selfie, se a academia exigir)
-- O banco guarda, como prova: o texto exato do contrato e o "hash" dele
-- (impressão digital que muda se uma vírgula mudar), a imagem da assinatura,
-- a selfie, data/hora, IP e navegador. O ADM só confere e aprova: a matrícula
-- já vira ATIVA, sem etapa de assinatura depois.
-- =============================================================================

-- Novo tipo de assinatura (para quem instalou antes desta versão)
alter type public.assinatura_provedor add value if not exists 'na_ficha';

-- Configuração por academia
alter table public.academies
  add column if not exists assinatura_na_ficha boolean not null default true,
  add column if not exists exigir_selfie       boolean not null default true;

-- Evidências da assinatura feita na ficha
alter table public.contratos
  add column if not exists assinatura_imagem text,     -- PNG em base64 (data URL)
  add column if not exists selfie_imagem     text,     -- JPEG em base64 (data URL)
  add column if not exists hash_conteudo     text;     -- SHA-256 do texto assinado

-- -----------------------------------------------------------------------------
-- Dados do contrato montados a partir da ficha (antes de existir matrícula)
-- -----------------------------------------------------------------------------
create or replace function public.contrato_vars_ficha(p_dojo uuid, p_aluno jsonb, p_resp jsonb, p_plano uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'academia_nome', ac.nome, 'academia_cnpj', coalesce(ac.cnpj, ''),
    'dojo_nome', d.nome,
    'dojo_endereco', concat_ws(', ', d.logradouro, d.numero, d.bairro, d.cidade || '/' || d.uf),
    'aluno_nome', trim(p_aluno ->> 'nome'),
    'aluno_cpf', coalesce(formata_cpf(so_digitos(p_aluno ->> 'cpf')), 'não informado'),
    'aluno_nascimento', to_char((p_aluno ->> 'data_nascimento')::date, 'DD/MM/YYYY'),
    'aluno_idade', idade((p_aluno ->> 'data_nascimento')::date)::text,
    'aluno_endereco', concat_ws(', ', p_aluno ->> 'logradouro', p_aluno ->> 'numero', nullif(p_aluno ->> 'complemento', ''),
                                p_aluno ->> 'bairro', (p_aluno ->> 'cidade') || '/' || upper(coalesce(p_aluno ->> 'uf', '')),
                                'CEP ' || so_digitos(p_aluno ->> 'cep')),
    'responsavel_nome', trim(p_resp ->> 'nome'),
    'responsavel_cpf', formata_cpf(so_digitos(p_resp ->> 'cpf')),
    'responsavel_telefone', so_digitos(p_resp ->> 'telefone'),
    'responsavel_email', coalesce(p_resp ->> 'email', ''),
    'plano_nome', coalesce(p.nome, 'Personalizado'),
    'valor_mensal', formata_reais(p.valor_mensal),
    'dia_vencimento', ac.dia_vencimento_padrao::text,
    'multa_percentual', ac.multa_percentual::text,
    'juros_mes_percentual', ac.juros_mes_percentual::text,
    'data_hoje', to_char(hoje_academia(ac.id), 'DD/MM/YYYY'))
  from dojos d
  join academies ac on ac.id = d.academy_id
  left join planos p on p.id = p_plano and p.academy_id = d.academy_id
  where d.id = p_dojo
$$;
revoke execute on function public.contrato_vars_ficha(uuid, jsonb, jsonb, uuid) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Dados públicos do dojô: agora inclui planos e a configuração de assinatura
-- -----------------------------------------------------------------------------
drop function if exists public.dojo_publico(uuid);
create function public.dojo_publico(p_token uuid)
returns table (academia_nome text, academia_logo text, dojo_nome text, cidade text, uf text,
               assinatura_na_ficha boolean, exigir_selfie boolean, dia_vencimento int, planos jsonb)
language sql stable security definer set search_path = public as $$
  select a.nome, a.logo_path, d.nome, d.cidade, d.uf, a.assinatura_na_ficha, a.exigir_selfie, a.dia_vencimento_padrao,
         (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome, 'valor_mensal', p.valor_mensal,
                                                       'taxa_matricula', p.taxa_matricula) order by p.valor_mensal), '[]')
            from planos p where p.academy_id = a.id and p.ativo and (p.dojo_id is null or p.dojo_id = d.id))
  from dojos d join academies a on a.id = d.academy_id
  where d.token_matricula = p_token and d.ativo and d.matricula_online_ativa
$$;
grant execute on function public.dojo_publico(uuid) to anon, authenticated;

-- Prévia do contrato que os pais leem antes de assinar (mesmo texto que será gravado)
create or replace function public.previa_contrato_ficha(p_token uuid, p_aluno jsonb, p_responsavel jsonb, p_plano uuid)
returns text language plpgsql stable security definer set search_path = public as $$
declare d public.dojos; v_modelo text; v_resp jsonb := p_responsavel;
begin
  select * into d from dojos where token_matricula = p_token and ativo and matricula_online_ativa;
  if d.id is null then raise exception 'Link de matrícula inválido ou desativado'; end if;
  select conteudo_markdown into v_modelo from modelos_contrato where academy_id = d.academy_id and padrao and ativo;
  if v_modelo is null then raise exception 'A academia ainda não cadastrou o modelo de contrato'; end if;
  if v_resp is null or v_resp = '{}'::jsonb then           -- aluno maior de idade é o próprio responsável
    v_resp := jsonb_build_object('nome', p_aluno ->> 'nome', 'cpf', p_aluno ->> 'cpf',
                                 'telefone', p_aluno ->> 'telefone', 'email', p_aluno ->> 'email');
  end if;
  return preenche_variaveis(v_modelo, contrato_vars_ficha(d.id, p_aluno, v_resp, p_plano));
end $$;
grant execute on function public.previa_contrato_ficha(uuid, jsonb, jsonb, uuid) to anon, authenticated;

-- -----------------------------------------------------------------------------
-- Envio da ficha (substitui a versão anterior): plano + assinatura + selfie
-- -----------------------------------------------------------------------------
drop function if exists public.enviar_ficha_matricula(uuid, jsonb, jsonb, boolean);
drop function if exists public.enviar_ficha_matricula(uuid, jsonb, jsonb, boolean, uuid, text, text);
create function public.enviar_ficha_matricula(
  p_token uuid, p_aluno jsonb, p_responsavel jsonb default null, p_aceite_termos boolean default false,
  p_plano uuid default null, p_assinatura text default null, p_selfie text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  d public.dojos; ac public.academies; pl public.planos;
  v_aluno_id uuid; v_resp_id uuid; v_mat_id uuid;
  v_nasc date; v_cpf_aluno text; v_cpf_resp text; v_parentesco text;
  v_headers json := nullif(current_setting('request.headers', true), '')::json;
  v_ip text; v_ua text; v_texto text;
  v_assinar boolean;
begin
  select * into d from dojos where token_matricula = p_token and ativo and matricula_online_ativa;
  if d.id is null then raise exception 'Link de matrícula inválido ou desativado'; end if;
  select * into ac from academies where id = d.academy_id;
  if not coalesce(p_aceite_termos, false) then raise exception 'É necessário aceitar os termos'; end if;

  -- Assinatura na ficha: obrigatória para os pais (link público). A secretaria
  -- (usuário logado, via matricula_manual) segue o fluxo antigo, sem assinatura aqui.
  v_assinar := ac.assinatura_na_ficha and auth.uid() is null;

  if (select count(*) from matriculas
       where dojo_id = d.id and origem = 'online' and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'Muitas fichas enviadas em pouco tempo. Tente novamente mais tarde.';
  end if;

  v_nasc := (p_aluno ->> 'data_nascimento')::date;
  v_cpf_aluno := so_digitos(p_aluno ->> 'cpf');
  if coalesce(trim(p_aluno ->> 'nome'), '') = '' or v_nasc is null then
    raise exception 'Nome e data de nascimento do aluno são obrigatórios';
  end if;
  if v_cpf_aluno is not null and not cpf_valido(v_cpf_aluno) then raise exception 'CPF do aluno inválido'; end if;
  if v_cpf_aluno is not null and exists (select 1 from alunos where academy_id = d.academy_id and cpf = v_cpf_aluno) then
    raise exception 'Já existe um cadastro com este CPF. Procure a secretaria da academia.';
  end if;

  if p_responsavel is null or p_responsavel = '{}'::jsonb then
    if idade(v_nasc) < 18 then raise exception 'Aluno menor de idade: dados do responsável são obrigatórios'; end if;
    p_responsavel := jsonb_build_object('nome', p_aluno ->> 'nome', 'cpf', v_cpf_aluno,
                       'telefone', p_aluno ->> 'telefone', 'email', p_aluno ->> 'email');
    v_parentesco := 'próprio aluno';
  else
    v_parentesco := p_responsavel ->> 'parentesco';
  end if;
  v_cpf_resp := so_digitos(p_responsavel ->> 'cpf');
  if v_cpf_resp is null or not cpf_valido(v_cpf_resp) then raise exception 'CPF do responsável inválido'; end if;
  if coalesce(length(so_digitos(p_responsavel ->> 'telefone')), 0) < 10 then
    raise exception 'Telefone (WhatsApp) do responsável com DDD é obrigatório';
  end if;

  if v_assinar then
    select * into pl from planos where id = p_plano and academy_id = d.academy_id and ativo;
    if pl.id is null then raise exception 'Escolha um plano'; end if;
    if p_assinatura is null or p_assinatura not like 'data:image/%' or length(p_assinatura) > 400000 then
      raise exception 'Assinatura inválida. Assine no quadro antes de enviar.';
    end if;
    if ac.exigir_selfie and (p_selfie is null or p_selfie not like 'data:image/%') then
      raise exception 'Tire a selfie do responsável para concluir a assinatura';
    end if;
    if p_selfie is not null and length(p_selfie) > 1200000 then raise exception 'Selfie muito grande'; end if;
  end if;

  v_ip := coalesce(split_part(v_headers ->> 'x-forwarded-for', ',', 1), v_headers ->> 'x-real-ip');
  v_ua := v_headers ->> 'user-agent';

  insert into alunos (academy_id, dojo_id, nome, data_nascimento, cpf, sexo, telefone, email,
                      cep, logradouro, numero, complemento, bairro, cidade, uf, observacoes_saude, status)
  values (d.academy_id, d.id, trim(p_aluno ->> 'nome'), v_nasc, v_cpf_aluno, nullif(p_aluno ->> 'sexo', ''),
          p_aluno ->> 'telefone', p_aluno ->> 'email', p_aluno ->> 'cep', p_aluno ->> 'logradouro',
          p_aluno ->> 'numero', p_aluno ->> 'complemento', p_aluno ->> 'bairro', p_aluno ->> 'cidade',
          nullif(p_aluno ->> 'uf', ''), p_aluno ->> 'observacoes_saude', 'pendente')
  returning id into v_aluno_id;

  select id into v_resp_id from responsaveis where academy_id = d.academy_id and cpf = v_cpf_resp;
  if v_resp_id is null then
    insert into responsaveis (academy_id, nome, cpf, telefone, email)
    values (d.academy_id, trim(p_responsavel ->> 'nome'), v_cpf_resp, p_responsavel ->> 'telefone', p_responsavel ->> 'email')
    returning id into v_resp_id;
  end if;

  insert into aluno_responsaveis (aluno_id, responsavel_id, academy_id, parentesco, responsavel_financeiro)
  values (v_aluno_id, v_resp_id, d.academy_id, v_parentesco, true);

  insert into matriculas (academy_id, dojo_id, aluno_id, responsavel_financeiro_id, status, origem,
                          plano_id, valor_mensal, dia_vencimento,
                          ficha_original, aceite_termos_em, aceite_ip, aceite_user_agent)
  values (d.academy_id, d.id, v_aluno_id, v_resp_id, 'aguardando_aprovacao', 'online',
          pl.id, pl.valor_mensal, case when pl.id is not null then ac.dia_vencimento_padrao end,
          jsonb_build_object('aluno', p_aluno, 'responsavel', p_responsavel, 'plano_id', p_plano), now(), v_ip, v_ua)
  returning id into v_mat_id;

  if v_assinar then
    -- O texto é montado AQUI no servidor (igual à prévia), nunca vem do navegador
    v_texto := preenche_variaveis(
      (select conteudo_markdown from modelos_contrato where academy_id = d.academy_id and padrao and ativo),
      contrato_vars_ficha(d.id, p_aluno, p_responsavel, pl.id));
    insert into contratos (academy_id, matricula_id, conteudo_renderizado, status, provedor,
                           signatario_nome, signatario_cpf, signatario_email, signatario_telefone,
                           assinado_em, assinatura_imagem, selfie_imagem, hash_conteudo, evidencias)
    values (d.academy_id, v_mat_id, v_texto, 'rascunho', 'na_ficha',
            trim(p_responsavel ->> 'nome'), v_cpf_resp, p_responsavel ->> 'email', so_digitos(p_responsavel ->> 'telefone'),
            now(), p_assinatura, p_selfie, encode(sha256(convert_to(v_texto, 'UTF8')), 'hex'),
            jsonb_build_object('metodo', 'assinatura desenhada na ficha online', 'ip', v_ip, 'navegador', v_ua,
                               'assinado_em', now(), 'selfie', p_selfie is not null));
    -- marca como assinado (o trigger só ativa a matrícula se ela já estiver aprovada)
    update contratos set status = 'assinado' where matricula_id = v_mat_id and provedor = 'na_ficha';
  end if;

  return v_mat_id;
end $$;
grant execute on function public.enviar_ficha_matricula(uuid, jsonb, jsonb, boolean, uuid, text, text) to anon, authenticated;

-- -----------------------------------------------------------------------------
-- Aprovação: se o contrato já foi assinado na ficha, a matrícula vira ATIVA na hora
-- -----------------------------------------------------------------------------
create or replace function public.aprovar_matricula(
  p_matricula uuid,
  p_plano uuid default null,
  p_valor_mensal numeric default null,
  p_dia_vencimento int default null,
  p_forma_cobranca public.forma_pagamento default 'boleto',
  p_graduacao uuid default null,
  p_provedor_assinatura public.assinatura_provedor default 'zapsign',
  p_modelo_contrato uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  m public.matriculas; ac public.academies; r public.responsaveis;
  v_valor numeric; v_contrato uuid; v_assinado uuid;
begin
  select * into m from matriculas where id = p_matricula;
  if m.id is null or not tem_papel(m.academy_id, papeis_gestao()) then
    raise exception 'Matrícula não encontrada ou sem permissão';
  end if;
  if m.status not in ('aguardando_aprovacao', 'aguardando_assinatura') then
    raise exception 'Matrícula já está %', m.status;
  end if;
  select * into ac from academies where id = m.academy_id;
  v_valor := coalesce(p_valor_mensal, (select valor_mensal from planos where id = p_plano and academy_id = m.academy_id), m.valor_mensal);
  if v_valor is null then raise exception 'Informe o plano ou o valor da mensalidade'; end if;

  if p_graduacao is not null then
    update alunos set graduacao_id = p_graduacao where id = m.aluno_id;
  end if;

  select id into v_assinado from contratos where matricula_id = m.id and status = 'assinado' order by created_at desc limit 1;

  if v_assinado is not null then
    -- Contrato já assinado (na ficha): aprova e ativa direto
    update matriculas set
      plano_id = coalesce(p_plano, plano_id), valor_mensal = v_valor,
      dia_vencimento = coalesce(p_dia_vencimento, dia_vencimento, ac.dia_vencimento_padrao),
      forma_cobranca = p_forma_cobranca, aprovado_por = auth.uid(), aprovado_em = now(),
      status = 'ativa'
    where id = m.id;
    return v_assinado;
  end if;

  update matriculas set
    plano_id = p_plano, valor_mensal = v_valor,
    dia_vencimento = coalesce(p_dia_vencimento, ac.dia_vencimento_padrao),
    forma_cobranca = p_forma_cobranca,
    status = 'aguardando_assinatura', aprovado_por = auth.uid(), aprovado_em = now()
  where id = m.id;

  update contratos set status = 'cancelado' where matricula_id = m.id and status in ('rascunho', 'enviado');

  select * into r from responsaveis where id = m.responsavel_financeiro_id;
  insert into contratos (academy_id, matricula_id, modelo_id, conteudo_renderizado, provedor,
                         signatario_nome, signatario_cpf, signatario_email, signatario_telefone)
  values (m.academy_id, m.id, p_modelo_contrato, render_contrato(m.id, p_modelo_contrato), p_provedor_assinatura,
          r.nome, r.cpf, r.email, r.telefone)
  returning id into v_contrato;
  return v_contrato;
end $$;

-- A mensagem de "ficha recebida" agora menciona o contrato assinado, quando for o caso
update public.modelos_mensagem set texto =
  'Olá, {{responsavel_nome}}! 🥋 Recebemos a ficha de matrícula de {{aluno_nome}} na {{academia_nome}}. Assim que a academia conferir os dados, a matrícula será ativada.'
where gatilho = 'matricula_recebida'
  and texto like '%Em breve enviaremos o contrato para assinatura.%';

-- -----------------------------------------------------------------------------
-- Tempo real: as telas recebem aviso quando estas tabelas mudam
-- (ficha nova chegando, pagamento confirmado, mensagem enviada...)
-- -----------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['matriculas', 'cobrancas', 'mensagens_whatsapp', 'alunos', 'contratos', 'ranking_resultados'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception
      when duplicate_object then null;                                    -- já estava
      when undefined_object then raise notice 'Realtime indisponível neste banco (ok em testes locais)'; exit;
    end;
  end loop;
end $$;

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- 20261213000011_selfie_pelo_celular.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- =============================================================================
-- 11 · SELFIE PELO CELULAR (QR Code)
-- =============================================================================
-- Quando os pais preenchem a ficha no COMPUTADOR, a selfie é tirada pelo
-- CELULAR: o computador mostra um QR Code, o celular abre uma página só com a
-- câmera, tira a foto e envia. O computador fica perguntando ao banco
-- ("já chegou?") a cada 2 segundos e, quando chega, usa a foto na assinatura.
--
-- Cada "sessão de selfie" tem um código aleatório (UUID) impossível de adivinhar
-- e vale por 15 minutos. Visitantes não acessam a tabela: só as funções abaixo.
-- =============================================================================

create table if not exists public.selfie_sessoes (
  id          uuid primary key default gen_random_uuid(),
  dojo_id     uuid not null references public.dojos(id) on delete cascade,
  nome        text,                          -- quem vai tirar a selfie (mostrado no celular)
  selfie      text,                          -- JPEG em base64, preenchido pelo celular
  navegador_celular text,                    -- prova: aparelho que tirou a foto
  ip_celular  text,
  criada_em   timestamptz not null default now(),
  enviada_em  timestamptz,
  expira_em   timestamptz not null default now() + interval '15 minutes'
);
create index if not exists selfie_sessoes_dojo on public.selfie_sessoes (dojo_id, criada_em);
alter table public.selfie_sessoes enable row level security;   -- sem políticas: ninguém lê direto
revoke all on public.selfie_sessoes from anon, authenticated;

-- Computador: cria a sessão e recebe o código que vai no QR Code
create or replace function public.criar_sessao_selfie(p_token_dojo uuid, p_nome text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare d public.dojos; v_id uuid;
begin
  select * into d from dojos where token_matricula = p_token_dojo and ativo and matricula_online_ativa;
  if d.id is null then raise exception 'Link de matrícula inválido ou desativado'; end if;
  -- limpeza de sessões antigas e proteção contra abuso
  delete from selfie_sessoes where criada_em < now() - interval '1 day';
  if (select count(*) from selfie_sessoes where dojo_id = d.id and criada_em > now() - interval '10 minutes') >= 60 then
    raise exception 'Muitas tentativas. Aguarde alguns minutos.';
  end if;
  insert into selfie_sessoes (dojo_id, nome) values (d.id, left(p_nome, 120)) returning id into v_id;
  return v_id;
end $$;

-- Celular: dados para mostrar na tela ("Selfie de Fulana — Academia X")
create or replace function public.info_sessao_selfie(p_sessao uuid)
returns table (academia_nome text, nome text, situacao text)
language sql stable security definer set search_path = public as $$
  select a.nome, s.nome,
         case when s.selfie is not null then 'enviada'
              when s.expira_em < now() then 'expirada'
              else 'aguardando' end
  from selfie_sessoes s
  join dojos d on d.id = s.dojo_id
  join academies a on a.id = d.academy_id
  where s.id = p_sessao
$$;

-- Celular: envia a foto
create or replace function public.enviar_selfie_sessao(p_sessao uuid, p_selfie text)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  s public.selfie_sessoes;
  v_headers json := nullif(current_setting('request.headers', true), '')::json;
begin
  select * into s from selfie_sessoes where id = p_sessao for update;
  if s.id is null then raise exception 'Código inválido. Gere um novo QR Code no computador.'; end if;
  if s.expira_em < now() then raise exception 'Este QR Code expirou. Gere um novo no computador.'; end if;
  if p_selfie is null or p_selfie not like 'data:image/jpeg;base64,%' or length(p_selfie) > 1200000 then
    raise exception 'Foto inválida';
  end if;
  update selfie_sessoes set
    selfie = p_selfie, enviada_em = now(),
    navegador_celular = v_headers ->> 'user-agent',
    ip_celular = split_part(coalesce(v_headers ->> 'x-forwarded-for', ''), ',', 1)
  where id = s.id;
  return true;
end $$;

-- Computador: pergunta se a foto já chegou (devolve null enquanto não chegou)
create or replace function public.buscar_selfie_sessao(p_sessao uuid)
returns text language sql stable security definer set search_path = public as $$
  select selfie from selfie_sessoes where id = p_sessao and criada_em > now() - interval '1 hour'
$$;

revoke execute on function public.criar_sessao_selfie(uuid, text)    from public;
revoke execute on function public.info_sessao_selfie(uuid)          from public;
revoke execute on function public.enviar_selfie_sessao(uuid, text)  from public;
revoke execute on function public.buscar_selfie_sessao(uuid)        from public;
grant  execute on function public.criar_sessao_selfie(uuid, text)    to anon, authenticated;
grant  execute on function public.info_sessao_selfie(uuid)          to anon, authenticated;
grant  execute on function public.enviar_selfie_sessao(uuid, text)  to anon, authenticated;
grant  execute on function public.buscar_selfie_sessao(uuid)        to anon, authenticated;

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- 20261213000012_aceitar_ou_recusar.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- =============================================================================
-- 12 · MATRÍCULA SÓ COM ACEITAR OU RECUSAR
-- =============================================================================
-- A partir daqui existe UM caminho só:
--   1. Os pais preenchem a ficha, escolhem o plano, assinam e tiram a selfie.
--   2. A academia (dono, admin ou professor do dojô) vê a assinatura e a
--      selfie prontas e clica em ACEITAR (matrícula ativa) ou RECUSAR.
-- Não existe mais "enviar o contrato depois" (ZapSign / gov.br / papel).
-- =============================================================================

-- Assinatura e selfie sempre obrigatórias
update public.academies set assinatura_na_ficha = true, exigir_selfie = true;

-- Ficha: a assinatura passa a ser obrigatória SEMPRE
create or replace function public.enviar_ficha_matricula(
  p_token uuid, p_aluno jsonb, p_responsavel jsonb default null, p_aceite_termos boolean default false,
  p_plano uuid default null, p_assinatura text default null, p_selfie text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  d public.dojos; ac public.academies; pl public.planos;
  v_aluno_id uuid; v_resp_id uuid; v_mat_id uuid;
  v_nasc date; v_cpf_aluno text; v_cpf_resp text; v_parentesco text;
  v_headers json := nullif(current_setting('request.headers', true), '')::json;
  v_ip text; v_ua text; v_texto text;
  v_assinar boolean;
begin
  select * into d from dojos where token_matricula = p_token and ativo and matricula_online_ativa;
  if d.id is null then raise exception 'Link de matrícula inválido ou desativado'; end if;
  select * into ac from academies where id = d.academy_id;
  if not coalesce(p_aceite_termos, false) then raise exception 'É necessário aceitar os termos'; end if;

  -- Toda matrícula é assinada na ficha (mesmo se aberta na secretaria por alguém logado)
  v_assinar := true;

  if (select count(*) from matriculas
       where dojo_id = d.id and origem = 'online' and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'Muitas fichas enviadas em pouco tempo. Tente novamente mais tarde.';
  end if;

  v_nasc := (p_aluno ->> 'data_nascimento')::date;
  v_cpf_aluno := so_digitos(p_aluno ->> 'cpf');
  if coalesce(trim(p_aluno ->> 'nome'), '') = '' or v_nasc is null then
    raise exception 'Nome e data de nascimento do aluno são obrigatórios';
  end if;
  if v_cpf_aluno is not null and not cpf_valido(v_cpf_aluno) then raise exception 'CPF do aluno inválido'; end if;
  if v_cpf_aluno is not null and exists (select 1 from alunos where academy_id = d.academy_id and cpf = v_cpf_aluno) then
    raise exception 'Já existe um cadastro com este CPF. Procure a secretaria da academia.';
  end if;

  if p_responsavel is null or p_responsavel = '{}'::jsonb then
    if idade(v_nasc) < 18 then raise exception 'Aluno menor de idade: dados do responsável são obrigatórios'; end if;
    p_responsavel := jsonb_build_object('nome', p_aluno ->> 'nome', 'cpf', v_cpf_aluno,
                       'telefone', p_aluno ->> 'telefone', 'email', p_aluno ->> 'email');
    v_parentesco := 'próprio aluno';
  else
    v_parentesco := p_responsavel ->> 'parentesco';
  end if;
  v_cpf_resp := so_digitos(p_responsavel ->> 'cpf');
  if v_cpf_resp is null or not cpf_valido(v_cpf_resp) then raise exception 'CPF do responsável inválido'; end if;
  if coalesce(length(so_digitos(p_responsavel ->> 'telefone')), 0) < 10 then
    raise exception 'Telefone (WhatsApp) do responsável com DDD é obrigatório';
  end if;

  if v_assinar then
    select * into pl from planos where id = p_plano and academy_id = d.academy_id and ativo;
    if pl.id is null then raise exception 'Escolha um plano'; end if;
    if p_assinatura is null or p_assinatura not like 'data:image/%' or length(p_assinatura) > 400000 then
      raise exception 'Assinatura inválida. Assine no quadro antes de enviar.';
    end if;
    if ac.exigir_selfie and (p_selfie is null or p_selfie not like 'data:image/%') then
      raise exception 'Tire a selfie do responsável para concluir a assinatura';
    end if;
    if p_selfie is not null and length(p_selfie) > 1200000 then raise exception 'Selfie muito grande'; end if;
  end if;

  v_ip := coalesce(split_part(v_headers ->> 'x-forwarded-for', ',', 1), v_headers ->> 'x-real-ip');
  v_ua := v_headers ->> 'user-agent';

  insert into alunos (academy_id, dojo_id, nome, data_nascimento, cpf, sexo, telefone, email,
                      cep, logradouro, numero, complemento, bairro, cidade, uf, observacoes_saude, status)
  values (d.academy_id, d.id, trim(p_aluno ->> 'nome'), v_nasc, v_cpf_aluno, nullif(p_aluno ->> 'sexo', ''),
          p_aluno ->> 'telefone', p_aluno ->> 'email', p_aluno ->> 'cep', p_aluno ->> 'logradouro',
          p_aluno ->> 'numero', p_aluno ->> 'complemento', p_aluno ->> 'bairro', p_aluno ->> 'cidade',
          nullif(p_aluno ->> 'uf', ''), p_aluno ->> 'observacoes_saude', 'pendente')
  returning id into v_aluno_id;

  select id into v_resp_id from responsaveis where academy_id = d.academy_id and cpf = v_cpf_resp;
  if v_resp_id is null then
    insert into responsaveis (academy_id, nome, cpf, telefone, email)
    values (d.academy_id, trim(p_responsavel ->> 'nome'), v_cpf_resp, p_responsavel ->> 'telefone', p_responsavel ->> 'email')
    returning id into v_resp_id;
  end if;

  insert into aluno_responsaveis (aluno_id, responsavel_id, academy_id, parentesco, responsavel_financeiro)
  values (v_aluno_id, v_resp_id, d.academy_id, v_parentesco, true);

  insert into matriculas (academy_id, dojo_id, aluno_id, responsavel_financeiro_id, status, origem,
                          plano_id, valor_mensal, dia_vencimento,
                          ficha_original, aceite_termos_em, aceite_ip, aceite_user_agent)
  values (d.academy_id, d.id, v_aluno_id, v_resp_id, 'aguardando_aprovacao', 'online',
          pl.id, pl.valor_mensal, case when pl.id is not null then ac.dia_vencimento_padrao end,
          jsonb_build_object('aluno', p_aluno, 'responsavel', p_responsavel, 'plano_id', p_plano), now(), v_ip, v_ua)
  returning id into v_mat_id;

  if v_assinar then
    -- O texto é montado AQUI no servidor (igual à prévia), nunca vem do navegador
    v_texto := preenche_variaveis(
      (select conteudo_markdown from modelos_contrato where academy_id = d.academy_id and padrao and ativo),
      contrato_vars_ficha(d.id, p_aluno, p_responsavel, pl.id));
    insert into contratos (academy_id, matricula_id, conteudo_renderizado, status, provedor,
                           signatario_nome, signatario_cpf, signatario_email, signatario_telefone,
                           assinado_em, assinatura_imagem, selfie_imagem, hash_conteudo, evidencias)
    values (d.academy_id, v_mat_id, v_texto, 'rascunho', 'na_ficha',
            trim(p_responsavel ->> 'nome'), v_cpf_resp, p_responsavel ->> 'email', so_digitos(p_responsavel ->> 'telefone'),
            now(), p_assinatura, p_selfie, encode(sha256(convert_to(v_texto, 'UTF8')), 'hex'),
            jsonb_build_object('metodo', 'assinatura desenhada na ficha online', 'ip', v_ip, 'navegador', v_ua,
                               'assinado_em', now(), 'selfie', p_selfie is not null));
    -- marca como assinado (o trigger só ativa a matrícula se ela já estiver aprovada)
    update contratos set status = 'assinado' where matricula_id = v_mat_id and provedor = 'na_ficha';
  end if;

  return v_mat_id;
end $$;

-- Cadastro pela secretaria sem assinatura deixa de existir (agora a secretaria
-- abre a própria ficha online no balcão e o responsável assina ali)
drop function if exists public.matricula_manual(uuid, jsonb, jsonb);

-- -----------------------------------------------------------------------------
-- ACEITAR: exige contrato assinado; dono, admin ou professor do dojô
-- (mantém o mesmo nome/parâmetros de antes para não quebrar nada)
-- -----------------------------------------------------------------------------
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

  -- Faixa inicial: a escolhida, ou a primeira da academia (ex.: Faixa Branca) se o aluno ainda não tiver
  v_grad := coalesce(p_graduacao,
    (select graduacao_id from alunos where id = m.aluno_id),
    (select id from graduacoes where academy_id = m.academy_id and ativo order by ordem limit 1));
  update alunos set graduacao_id = v_grad where id = m.aluno_id and graduacao_id is distinct from v_grad;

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

-- -----------------------------------------------------------------------------
-- RECUSAR: cancela a matrícula e deixa o aluno inativo (fica registrado o motivo)
-- -----------------------------------------------------------------------------
create or replace function public.recusar_matricula(p_matricula uuid, p_motivo text default null)
returns void language plpgsql security definer set search_path = public as $$
declare m public.matriculas;
begin
  select * into m from matriculas where id = p_matricula for update;
  if m.id is null or not acessa_dojo(m.academy_id, m.dojo_id, papeis_ensino()) then
    raise exception 'Matrícula não encontrada ou sem permissão';
  end if;
  if m.status <> 'aguardando_aprovacao' then raise exception 'Esta matrícula já está %', m.status; end if;
  update matriculas set status = 'cancelada', aprovado_por = auth.uid(), aprovado_em = now(),
         observacoes = concat_ws(' | ', observacoes, 'Recusada' || coalesce(': ' || nullif(trim(p_motivo), ''), ''))
   where id = m.id;
end $$;
revoke execute on function public.recusar_matricula(uuid, text) from public, anon;
grant  execute on function public.recusar_matricula(uuid, text) to authenticated;

-- Professor vê o contrato (assinatura e selfie) das matrículas do dojô dele
drop policy if exists contr_select_ensino on public.contratos;
create policy contr_select_ensino on public.contratos for select using (
  exists (select 1 from public.matriculas m
          where m.id = contratos.matricula_id
            and public.acessa_dojo(m.academy_id, m.dojo_id, public.papeis_ensino())));

-- A mensagem "contrato para assinar" não é mais usada
update public.modelos_mensagem set ativo = false where gatilho = 'contrato_para_assinar';

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- 20261213000013_notificacoes_e_graduacoes.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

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


-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- 20261213000014_equipe_dojos_financeiro.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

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

-- Fim da instalação ✅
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

-- =============================================================================
-- 16 · INTEGRAÇÕES GERENCIADAS PELA PLATAFORMA
-- =============================================================================
-- O dono do sistema (você) configura UMA vez as contas "mãe":
--   • WhatsApp: um servidor Evolution API. Cada academia lê um QR code e pronto.
--   • Boleto/Pix: uma conta Asaas com subcontas. Cada academia preenche os dados,
--     envia os documentos pelo link do Asaas e o sistema faz o resto, inclusive
--     repassar o dinheiro para a conta bancária / chave Pix da academia.
-- As chaves da plataforma ficam nos "Secrets" das Edge Functions (nunca no banco
-- nem no GitHub). A chave de cada subconta fica criptografada no Vault.
-- Pode rodar de novo sem problema.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Configuração da plataforma (uma linha só) — editada só pelos admins
-- -----------------------------------------------------------------------------
create table if not exists public.plataforma_config (
  id                  boolean primary key default true check (id),
  split_valor         numeric(10,2) not null default 0 check (split_valor >= 0),  -- R$ que você ganha por cobrança paga
  split_wallet_id     text,                                  -- walletId da SUA conta Asaas (conta-pai)
  repasse_automatico  boolean not null default true,         -- transfere o saldo das academias todo dia
  repasse_minimo      numeric(10,2) not null default 10 check (repasse_minimo >= 0),
  updated_at          timestamptz not null default now()
);
insert into public.plataforma_config (id) values (true) on conflict do nothing;
alter table public.plataforma_config enable row level security;
revoke all on public.plataforma_config from anon, authenticated;
grant select, update on public.plataforma_config to authenticated;
drop policy if exists plat_cfg_select on public.plataforma_config;
drop policy if exists plat_cfg_update on public.plataforma_config;
create policy plat_cfg_select on public.plataforma_config for select using (public.eh_admin_plataforma());
create policy plat_cfg_update on public.plataforma_config for update
  using (public.eh_admin_plataforma()) with check (public.eh_admin_plataforma());

-- -----------------------------------------------------------------------------
-- Repasses: transferências do saldo da subconta para a conta da academia
-- -----------------------------------------------------------------------------
create table if not exists public.repasses (
  id                 uuid primary key default gen_random_uuid(),
  academy_id         uuid not null references public.academies(id) on delete cascade,
  valor              numeric(12,2) not null check (valor > 0),
  destino            jsonb not null,           -- cópia do destino no momento do repasse (chave Pix ou banco)
  origem             text not null default 'automatico' check (origem in ('automatico', 'manual')),
  status             text not null default 'solicitado'
                     check (status in ('solicitado', 'aprovado', 'concluido', 'falhou', 'cancelado')),
  asaas_transfer_id  text unique,
  erro               text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists repasses_academia_idx on public.repasses (academy_id, created_at desc);
alter table public.repasses enable row level security;
revoke all on public.repasses from anon;
grant select on public.repasses to authenticated;
drop policy if exists repasses_select on public.repasses;
create policy repasses_select on public.repasses for select
  using (public.tem_papel(academy_id, public.papeis_gestao()) or public.eh_admin_plataforma());

-- -----------------------------------------------------------------------------
-- Status das integrações de uma academia, sem nada secreto (para as telas)
-- -----------------------------------------------------------------------------
create or replace function public.status_integracoes(p_academy uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when not tem_papel(p_academy) then null else jsonb_build_object(
    'whatsapp', (select jsonb_build_object(
        'provedor', i.provedor,
        'gerenciado', coalesce((i.config ->> 'gerenciado')::boolean, false),
        'status', coalesce(i.config ->> 'status', case when i.segredo_id is not null then 'conectado' else 'desconectado' end),
        'numero', i.config ->> 'numero',
        'atualizado_em', i.config ->> 'atualizado_em')
      from integracoes i where i.academy_id = p_academy and i.tipo = 'whatsapp'),
    'pagamento', (select jsonb_build_object(
        'provedor', i.provedor,
        'gerenciado', coalesce((i.config ->> 'gerenciado')::boolean, false),
        'status', coalesce(i.config ->> 'status', case when i.segredo_id is not null then 'aprovada' else 'nao_iniciado' end),
        'sandbox', coalesce((i.config ->> 'sandbox')::boolean, false),
        'titular', i.config ->> 'titular',
        'cpf_cnpj', i.config ->> 'cpf_cnpj_mascarado',
        'destino', i.config -> 'destino',
        'documentos', i.config -> 'documentos',
        'atualizado_em', i.config ->> 'atualizado_em')
      from integracoes i where i.academy_id = p_academy and i.tipo = 'pagamento')
  ) end
$$;
revoke execute on function public.status_integracoes(uuid) from public, anon;
grant  execute on function public.status_integracoes(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Visão geral da plataforma (só admins): todas as academias e suas integrações
-- -----------------------------------------------------------------------------
create or replace function public.plataforma_visao_geral()
returns table (academy_id uuid, nome text, dono_email text, criada_em timestamptz, alunos bigint,
               whatsapp_status text, whatsapp_numero text, pagamento_status text, pagamento_gerenciado boolean,
               recebido_mes numeric, repassado_mes numeric, ultimo_repasse_status text)
language sql stable security definer set search_path = public as $$
  select a.id, a.nome,
         (select u.email::text from academy_members m join auth.users u on u.id = m.user_id
           where m.academy_id = a.id and m.papel = 'dono' limit 1),
         a.created_at,
         (select count(*) from alunos al where al.academy_id = a.id and al.status = 'ativo'),
         coalesce(w.config ->> 'status', case when w.id is null then 'desconectado' else 'conectado' end),
         w.config ->> 'numero',
         coalesce(p.config ->> 'status', case when p.id is null then 'nao_iniciado' else 'aprovada' end),
         coalesce((p.config ->> 'gerenciado')::boolean, false),
         (select coalesce(sum(c.valor_pago), 0) from cobrancas c
           where c.academy_id = a.id and c.status = 'paga' and c.baixa_origem = 'gateway'
             and c.pago_em >= date_trunc('month', current_date)),
         (select coalesce(sum(r.valor), 0) from repasses r
           where r.academy_id = a.id and r.status = 'concluido' and r.created_at >= date_trunc('month', now())),
         (select r.status from repasses r where r.academy_id = a.id order by r.created_at desc limit 1)
  from academies a
  left join integracoes w on w.academy_id = a.id and w.tipo = 'whatsapp'
  left join integracoes p on p.academy_id = a.id and p.tipo = 'pagamento'
  where eh_admin_plataforma()
  order by a.created_at desc
$$;
revoke execute on function public.plataforma_visao_geral() from public, anon;
grant  execute on function public.plataforma_visao_geral() to authenticated;

-- -----------------------------------------------------------------------------
-- Usado só pelas Edge Functions (service_role): grava a integração gerenciada
-- sem exigir login de um gestor (ex.: webhook avisando que o WhatsApp caiu).
-- -----------------------------------------------------------------------------
create or replace function public.gravar_integracao_sistema(
  p_academy uuid, p_tipo text, p_provedor text, p_config jsonb, p_segredo text default null)
returns void language plpgsql security definer set search_path = public as $$
declare i public.integracoes; v_secret uuid;
begin
  select * into i from integracoes where academy_id = p_academy and tipo = p_tipo;
  v_secret := i.segredo_id;
  if p_segredo is not null then
    if v_secret is null then
      v_secret := vault.create_secret(p_segredo, 'integ_' || p_academy || '_' || p_tipo || '_' || extract(epoch from now())::bigint);
    else
      perform vault.update_secret(v_secret, p_segredo);
    end if;
  end if;
  insert into integracoes (academy_id, tipo, provedor, config, segredo_id)
  values (p_academy, p_tipo, p_provedor, coalesce(p_config, '{}') || jsonb_build_object('atualizado_em', now()), v_secret)
  on conflict (academy_id, tipo) do update
    set provedor = excluded.provedor,
        config = integracoes.config || excluded.config,   -- mescla: só troca as chaves enviadas
        segredo_id = excluded.segredo_id, ativo = true;
end $$;
revoke execute on function public.gravar_integracao_sistema(uuid, text, text, jsonb, text) from public, anon, authenticated;

-- Repasse: o saldo de academias com subconta aprovada é transferido todo dia, 10:00 (BRT)
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('repassar-saldos', '0 13 * * *', 'select public.chamar_edge_function(''repassar-saldos'')');
  end if;
exception when others then raise notice 'Agendamento do repasse não criado: %', sqlerrm;
end $$;

-- =============================================================================
-- 17 · REPASSE NA HORA
-- =============================================================================
-- Agora o dinheiro pode ir para a conta da academia assim que o pagamento cai
-- (modo "a_cada_pagamento", o padrão), em vez de só uma vez por dia.
-- A rotina diária das 10h continua rodando como rede de segurança: ela pega
-- qualquer saldo que tenha ficado para trás (ex.: uma transferência que falhou).
-- Pode rodar de novo sem problema.
-- =============================================================================

alter table public.plataforma_config
  add column if not exists repasse_modo text not null default 'a_cada_pagamento';

do $$
begin
  alter table public.plataforma_config
    add constraint plataforma_config_repasse_modo_check check (repasse_modo in ('a_cada_pagamento', 'diario'));
exception when duplicate_object then null;
end $$;

-- Quem já estava usando passa a receber na hora
update public.plataforma_config set repasse_modo = 'a_cada_pagamento' where repasse_modo is null;

-- =============================================================================
-- 18 · EXCLUIR ALUNO E EXCLUIR ACADEMIA (de vez)
-- =============================================================================
-- • Excluir aluno: dono ou administrador. Pede o NOME do aluno + a SENHA da conta.
--   Apaga matrícula, contrato, cobranças, graduações, ranking, fotos e documentos.
--   As entradas de caixa já recebidas FICAM (com a observação "aluno excluído"),
--   para o financeiro do mês não mudar. Boletos/Pix em aberto são cancelados no banco.
-- • Excluir academia: só o dono. Pede o NOME da academia + a SENHA da conta.
--   Apaga tudo da academia, desconecta o WhatsApp e cancela os boletos em aberto.
-- • 5 senhas erradas em 15 minutos bloqueiam novas tentativas por 15 minutos.
-- • O que depende de serviços de fora (arquivos, Asaas, WhatsApp) vai para uma
--   fila (limpezas_pendentes), que a edge function "processar-limpezas" executa.
-- Pode rodar de novo sem problema.
-- =============================================================================

create table if not exists public.limpezas_pendentes (
  id          uuid primary key default gen_random_uuid(),
  tipo        text not null check (tipo in ('arquivos', 'cancelar_gateway', 'whatsapp_logout')),
  academy_id  uuid,                  -- sem FK de propósito: a academia pode já ter sido apagada
  dados       jsonb not null default '{}',
  segredo_id  uuid,                  -- chave do Asaas (cofre) usada para cancelar os boletos
  tentativas  int not null default 0,
  erro        text,
  created_at  timestamptz not null default now()
);
alter table public.limpezas_pendentes enable row level security;   -- sem políticas: só o servidor
revoke all on public.limpezas_pendentes from anon, authenticated;

create table if not exists public.exclusoes_log (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid,
  tipo        text not null,          -- 'aluno' | 'academia'
  academy_id  uuid,
  nome        text,
  detalhes    jsonb,
  created_at  timestamptz not null default now()
);
alter table public.exclusoes_log enable row level security;
revoke all on public.exclusoes_log from anon, authenticated;

create table if not exists public.tentativas_senha (
  user_id     uuid not null,
  em          timestamptz not null default now()
);
create index if not exists tentativas_senha_idx on public.tentativas_senha (user_id, em);
alter table public.tentativas_senha enable row level security;
revoke all on public.tentativas_senha from anon, authenticated;

-- -----------------------------------------------------------------------------
-- Confere a senha de quem está logado. Devolve null se ok, ou a mensagem de erro.
-- (Não usa "raise" para a tentativa errada ficar registrada.)
-- -----------------------------------------------------------------------------
create or replace function public.conferir_senha(p_senha text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare v_hash text;
begin
  if auth.uid() is null then return 'Faça login novamente.'; end if;
  if (select count(*) from tentativas_senha where user_id = auth.uid() and em > now() - interval '15 minutes') >= 5 then
    return 'Muitas tentativas com senha errada. Espere 15 minutos e tente de novo.';
  end if;
  select encrypted_password into v_hash from auth.users where id = auth.uid();
  if v_hash is null or v_hash = '' then
    return 'Sua conta ainda não tem senha. Saia, use "Esqueci minha senha" para criar uma e tente de novo.';
  end if;
  if coalesce(p_senha, '') = '' or extensions.crypt(p_senha, v_hash) <> v_hash then
    insert into tentativas_senha (user_id) values (auth.uid());
    return 'Senha incorreta.';
  end if;
  delete from tentativas_senha where user_id = auth.uid();
  return null;
end $$;
revoke execute on function public.conferir_senha(text) from public, anon, authenticated;

create or replace function public.mesmo_nome(a text, b text)
returns boolean language sql immutable as $$
  select lower(regexp_replace(trim(coalesce(a, '')), '\s+', ' ', 'g')) = lower(regexp_replace(trim(coalesce(b, '')), '\s+', ' ', 'g'))
$$;

-- Chama a edge function que executa a fila (assíncrono: roda depois do commit)
create or replace function public.disparar_limpezas()
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.chamar_edge_function('processar-limpezas');
exception when others then null;   -- sem pg_net/vault: a rotina diária pega depois
end $$;
revoke execute on function public.disparar_limpezas() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- EXCLUIR ALUNO
-- -----------------------------------------------------------------------------
create or replace function public.excluir_aluno(p_aluno uuid, p_nome text, p_senha text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.alunos;
  v_erro text;
  v_gateway text[];
  v_segredo uuid;
  v_arquivos jsonb;
  v_resps uuid[];
  v_caixa int;
begin
  select * into a from alunos where id = p_aluno;
  if a.id is null then return jsonb_build_object('ok', false, 'erro', 'Aluno não encontrado.'); end if;
  if not acessa_dojo(a.academy_id, a.dojo_id, papeis_gestao()) then
    return jsonb_build_object('ok', false, 'erro', 'Só o dono ou um administrador pode excluir alunos.');
  end if;

  v_erro := conferir_senha(p_senha);
  if v_erro is not null then return jsonb_build_object('ok', false, 'erro', v_erro); end if;
  if not mesmo_nome(p_nome, a.nome) then
    return jsonb_build_object('ok', false, 'erro', 'O nome digitado não é igual ao nome do aluno.');
  end if;

  -- Boletos/Pix ainda em aberto no Asaas: cancela lá também (senão o aluno ainda poderia pagar)
  select array_agg(gateway_id) into v_gateway from cobrancas
   where aluno_id = a.id and status = 'aberta' and gateway_id is not null;
  if v_gateway is not null then
    select segredo_id into v_segredo from integracoes where academy_id = a.academy_id and tipo = 'pagamento';
    if v_segredo is not null then
      insert into limpezas_pendentes (tipo, academy_id, dados, segredo_id)
      values ('cancelar_gateway', a.academy_id,
              jsonb_build_object('gateway_ids', to_jsonb(v_gateway),
                                 'sandbox', coalesce((select (config ->> 'sandbox')::boolean from integracoes where academy_id = a.academy_id and tipo = 'pagamento'), false)),
              v_segredo);
    end if;
  end if;

  -- Arquivos do aluno (foto, documentos, contratos assinados)
  v_arquivos := jsonb_build_array(
    jsonb_build_object('bucket', 'fotos-alunos', 'caminhos', coalesce((select jsonb_agg(foto_path) from alunos where id = a.id and foto_path is not null), '[]')),
    jsonb_build_object('bucket', 'documentos', 'prefixo', a.academy_id || '/' || a.id || '/',
                       'caminhos', coalesce((select jsonb_agg(d.storage_path) from documentos d left join matriculas m on m.id = d.matricula_id where (d.aluno_id = a.id or m.aluno_id = a.id) and d.storage_path is not null), '[]')),
    jsonb_build_object('bucket', 'contratos', 'caminhos', coalesce((select jsonb_agg(ct.arquivo_assinado_path) from contratos ct join matriculas m on m.id = ct.matricula_id where m.aluno_id = a.id and ct.arquivo_assinado_path is not null), '[]'))
  );
  insert into limpezas_pendentes (tipo, academy_id, dados) values ('arquivos', a.academy_id, jsonb_build_object('itens', v_arquivos));

  -- Caixa: o dinheiro que já entrou continua registrado
  update lancamentos l set cobranca_id = null,
         descricao = coalesce(nullif(l.descricao, ''), 'Mensalidade') || ' · aluno excluído: ' || a.nome
   where l.cobranca_id in (select id from cobrancas where aluno_id = a.id);
  get diagnostics v_caixa = row_count;

  select array_agg(responsavel_id) into v_resps from aluno_responsaveis where aluno_id = a.id;

  delete from alunos where id = a.id;   -- apaga em cascata: matrícula, contrato, cobranças, graduações, ranking…

  -- Responsáveis que não cuidam de mais nenhum aluno
  delete from responsaveis r
   where r.id = any(coalesce(v_resps, '{}'))
     and not exists (select 1 from aluno_responsaveis ar where ar.responsavel_id = r.id)
     and not exists (select 1 from cobrancas c where c.responsavel_id = r.id)
     and not exists (select 1 from matriculas m where m.responsavel_financeiro_id = r.id);

  insert into exclusoes_log (user_id, tipo, academy_id, nome, detalhes)
  values (auth.uid(), 'aluno', a.academy_id, a.nome,
          jsonb_build_object('aluno_id', a.id, 'boletos_cancelados', coalesce(array_length(v_gateway, 1), 0), 'lancamentos_mantidos', v_caixa));

  perform disparar_limpezas();
  return jsonb_build_object('ok', true, 'boletos_cancelados', coalesce(array_length(v_gateway, 1), 0), 'lancamentos_mantidos', v_caixa);
end $$;
revoke execute on function public.excluir_aluno(uuid, text, text) from public, anon;
grant  execute on function public.excluir_aluno(uuid, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- EXCLUIR ACADEMIA (só o dono)
-- -----------------------------------------------------------------------------
create or replace function public.excluir_academia(p_academy uuid, p_nome text, p_senha text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  ac public.academies;
  v_erro text;
  v_gateway text[];
  v_pg public.integracoes;
  v_wa public.integracoes;
  v_alunos int;
begin
  select * into ac from academies where id = p_academy;
  if ac.id is null then return jsonb_build_object('ok', false, 'erro', 'Academia não encontrada.'); end if;
  if not tem_papel(ac.id, array['dono']::papel_membro[]) then
    return jsonb_build_object('ok', false, 'erro', 'Só o dono pode excluir a academia.');
  end if;

  v_erro := conferir_senha(p_senha);
  if v_erro is not null then return jsonb_build_object('ok', false, 'erro', v_erro); end if;
  if not mesmo_nome(p_nome, ac.nome) then
    return jsonb_build_object('ok', false, 'erro', 'O nome digitado não é igual ao nome da academia.');
  end if;

  select * into v_pg from integracoes where academy_id = ac.id and tipo = 'pagamento';
  select * into v_wa from integracoes where academy_id = ac.id and tipo = 'whatsapp';

  -- Boletos/Pix em aberto: cancela no Asaas (a chave fica no cofre até a fila terminar)
  select array_agg(gateway_id) into v_gateway from cobrancas
   where academy_id = ac.id and status = 'aberta' and gateway_id is not null;
  if v_pg.segredo_id is not null then
    insert into limpezas_pendentes (tipo, academy_id, dados, segredo_id)
    values ('cancelar_gateway', ac.id,
            jsonb_build_object('gateway_ids', to_jsonb(coalesce(v_gateway, '{}')),
                               'sandbox', coalesce((v_pg.config ->> 'sandbox')::boolean, false),
                               'apagar_segredo', true),
            v_pg.segredo_id);
  end if;

  -- WhatsApp conectado pelo QR code: desconecta o número do servidor
  if coalesce((v_wa.config ->> 'gerenciado')::boolean, false) then
    insert into limpezas_pendentes (tipo, academy_id, dados)
    values ('whatsapp_logout', ac.id, jsonb_build_object('instance', v_wa.config ->> 'instance'));
  end if;

  -- Outros segredos guardados no cofre (contas próprias) não servem mais
  delete from vault.secrets where id in (
    select segredo_id from integracoes where academy_id = ac.id and segredo_id is not null
      and segredo_id is distinct from v_pg.segredo_id);

  -- Todos os arquivos da academia
  insert into limpezas_pendentes (tipo, academy_id, dados)
  values ('arquivos', ac.id, jsonb_build_object('itens', jsonb_build_array(
    jsonb_build_object('bucket', 'fotos-alunos', 'prefixo', ac.id || '/'),
    jsonb_build_object('bucket', 'documentos',   'prefixo', ac.id || '/'),
    jsonb_build_object('bucket', 'contratos',    'prefixo', ac.id || '/'),
    jsonb_build_object('bucket', 'logos',        'prefixo', ac.id || '/'))));

  select count(*) into v_alunos from alunos where academy_id = ac.id;
  delete from academies where id = ac.id;   -- apaga em cascata: dojôs, equipe, alunos, financeiro, ranking…

  insert into exclusoes_log (user_id, tipo, academy_id, nome, detalhes)
  values (auth.uid(), 'academia', ac.id, ac.nome,
          jsonb_build_object('alunos', v_alunos, 'boletos_cancelados', coalesce(array_length(v_gateway, 1), 0)));

  perform disparar_limpezas();
  return jsonb_build_object('ok', true, 'alunos', v_alunos);
end $$;
revoke execute on function public.excluir_academia(uuid, text, text) from public, anon;
grant  execute on function public.excluir_academia(uuid, text, text) to authenticated;

-- Usado só pela edge function processar-limpezas (service_role)
create or replace function public.ler_segredo(p_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select decrypted_secret from vault.decrypted_secrets where id = p_id
$$;
revoke execute on function public.ler_segredo(uuid) from public, anon, authenticated;

create or replace function public.apagar_segredo(p_id uuid)
returns void language sql security definer set search_path = public as $$
  delete from vault.secrets where id = p_id
    and not exists (select 1 from integracoes where segredo_id = p_id)
$$;
revoke execute on function public.apagar_segredo(uuid) from public, anon, authenticated;

-- Rede de segurança: tenta de novo o que ficou na fila, todo dia às 03:30 (BRT)
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('processar-limpezas', '30 6 * * *', 'select public.chamar_edge_function(''processar-limpezas'')');
  end if;
exception when others then raise notice 'Agendamento da limpeza não criado: %', sqlerrm;
end $$;

-- =============================================================================
-- 19 · BOLETOS E PIX GERADOS SOZINHOS + REENVIAR PELO WHATSAPP
-- =============================================================================
-- • Criou uma cobrança com forma "boleto" ou "pix" (avulsa ou mensalidade) numa
--   academia que recebe pelo Asaas? O boleto/Pix é gerado na hora, sem botão.
--   A rotina das 06:15 continua como rede de segurança.
-- • Se o banco recusar, o motivo fica gravado na própria cobrança (gateway_erro)
--   e aparece no Financeiro, com o botão "Tentar de novo".
-- • "Reenviar pelo WhatsApp": manda de novo o link do boleto/Pix ao responsável.
-- Pode rodar de novo sem problema.
-- =============================================================================

alter table public.cobrancas add column if not exists gateway_erro text;

-- A academia tem por onde gerar boleto/Pix?
create or replace function public.academia_tem_gateway(p_academy uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from integracoes i
    where i.academy_id = p_academy and i.tipo = 'pagamento' and i.provedor = 'asaas' and i.ativo
      and i.segredo_id is not null
      and (not coalesce((i.config ->> 'gerenciado')::boolean, false) or i.config ->> 'status' = 'aprovada'))
$$;
grant execute on function public.academia_tem_gateway(uuid) to authenticated;

-- Depois de inserir cobranças (uma ou muitas de uma vez), chama a emissão UMA vez
create or replace function public.trg_cobrancas_emitir()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from novas n
              where n.status = 'aberta' and n.forma_cobranca in ('boleto', 'pix') and n.gateway_id is null
                and academia_tem_gateway(n.academy_id)) then
    perform chamar_edge_function('gerar-cobrancas');
  end if;
  return null;
exception when others then return null;   -- nunca impede a criação da cobrança
end $$;
drop trigger if exists trg_cobrancas_emitir on public.cobrancas;
create trigger trg_cobrancas_emitir after insert on public.cobrancas
  referencing new table as novas for each statement execute function public.trg_cobrancas_emitir();

-- Botão "Gerar agora / Tentar de novo" do Financeiro
create or replace function public.emitir_cobrancas_agora(p_academy uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v int;
begin
  if not exists (
       select 1 from academy_members m where m.academy_id = p_academy and m.user_id = auth.uid()
         and (m.papel in ('dono', 'admin', 'financeiro') or (m.papel = 'professor' and m.acesso_financeiro))) then
    raise exception 'Sem permissão';
  end if;
  if not academia_tem_gateway(p_academy) then
    raise exception 'A academia ainda não está recebendo por boleto/Pix. Ative em Configurações → Integrações.';
  end if;
  update cobrancas set gateway_erro = null
   where academy_id = p_academy and status = 'aberta' and gateway_id is null and forma_cobranca in ('boleto', 'pix');
  get diagnostics v = row_count;
  perform chamar_edge_function('gerar-cobrancas', jsonb_build_object('academia', p_academy));
  return v;
end $$;
revoke execute on function public.emitir_cobrancas_agora(uuid) from public, anon;
grant  execute on function public.emitir_cobrancas_agora(uuid) to authenticated;

-- Reenviar o boleto/Pix pelo WhatsApp
create or replace function public.reenviar_cobranca_whatsapp(p_cobranca uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.cobrancas; v_id uuid; v_wa boolean;
begin
  select * into c from cobrancas where id = p_cobranca;
  if c.id is null then raise exception 'Cobrança não encontrada'; end if;
  if not acessa_financeiro(c.academy_id, c.dojo_id) then raise exception 'Sem permissão'; end if;
  if c.status <> 'aberta' then raise exception 'Esta cobrança não está em aberto'; end if;
  if c.boleto_url is null and c.pix_copia_cola is null and c.fatura_url is null and c.forma_cobranca <> 'dinheiro' then
    raise exception 'O boleto/Pix desta cobrança ainda não foi gerado';
  end if;
  v_id := enfileirar_mensagem(c.academy_id, 'cobranca_gerada', 0, c.responsavel_id, vars_cobranca(c.id),
                              'reenvio:' || c.id || ':' || extract(epoch from now())::bigint, c.id);
  if v_id is null then
    raise exception 'O responsável não tem celular cadastrado ou não autorizou receber mensagens no WhatsApp';
  end if;
  select exists (select 1 from integracoes where academy_id = c.academy_id and tipo = 'whatsapp' and ativo
                   and (segredo_id is not null or config ->> 'status' = 'conectado')) into v_wa;
  return jsonb_build_object('ok', true, 'whatsapp_conectado', v_wa);
end $$;
revoke execute on function public.reenviar_cobranca_whatsapp(uuid) from public, anon;
grant  execute on function public.reenviar_cobranca_whatsapp(uuid) to authenticated;

-- A view do Financeiro passa a trazer o erro (recriada para incluir a coluna nova)
drop view if exists public.v_alunos_financeiro;
drop view if exists public.v_cobrancas;
create view public.v_cobrancas with (security_invoker = true) as
select
  c.*,
  public.situacao_cobranca(c.status, c.vencimento, public.hoje_academia(c.academy_id)) as situacao,
  greatest(public.hoje_academia(c.academy_id) - c.vencimento, 0) * (c.status = 'aberta')::int as dias_atraso,
  case when c.status = 'aberta' then public.valor_atualizado(c) end as valor_atualizado_hoje,
  a.nome  as aluno_nome,
  r.nome  as responsavel_nome,
  r.telefone as responsavel_telefone,
  d.nome  as dojo_nome
from public.cobrancas c
join public.alunos a       on a.id = c.aluno_id
join public.responsaveis r on r.id = c.responsavel_id
join public.dojos d        on d.id = c.dojo_id;
grant select on public.v_cobrancas to authenticated;

create view public.v_alunos_financeiro with (security_invoker = true) as
select
  a.id as aluno_id, a.academy_id, a.dojo_id, a.nome,
  count(*) filter (where vc.situacao = 'pendente')                    as cobrancas_pendentes,
  coalesce(sum(vc.valor - vc.desconto) filter (where vc.situacao = 'pendente'), 0) as total_pendente,
  count(*) filter (where vc.situacao = 'no_prazo')                    as cobrancas_no_prazo,
  case
    when count(*) filter (where vc.situacao = 'pendente') > 0 then 'pendente'
    when count(*) filter (where vc.situacao = 'no_prazo') > 0 then 'no_prazo'
    else 'em_dia' end as situacao_geral
from public.alunos a
left join public.v_cobrancas vc on vc.aluno_id = a.id
group by a.id;
grant select on public.v_alunos_financeiro to authenticated;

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

-- =============================================================================
-- 21 · Remover a integração de boleto/Pix (para criar de novo)
-- Pede o nome da academia + a senha da conta (só o dono).
--  • cancela no Asaas os boletos/Pix em aberto (pela fila de limpezas)
--  • as cobranças em aberto voltam a "aguardando boleto/Pix", para serem
--    geradas de novo na conta nova (o histórico de pagos é mantido)
--  • esquece os clientes cadastrados no Asaas (a conta nova não os conhece)
--  • apaga a integração e, depois da fila, a chave guardada no cofre
-- O saldo que estiver na conta antiga NÃO é perdido: continua no Asaas,
-- mas o sistema deixa de enxergá-lo. Por isso a tela bloqueia a remoção
-- com saldo em conta real (fora do ambiente de testes).
-- =============================================================================
create or replace function public.remover_integracao_pagamento(p_academy uuid, p_nome text, p_senha text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  ac public.academies;
  v_erro text;
  v_pg public.integracoes;
  v_gateway text[];
  v_cobrancas int;
begin
  select * into ac from academies where id = p_academy;
  if ac.id is null then return jsonb_build_object('ok', false, 'erro', 'Academia não encontrada.'); end if;
  if not tem_papel(ac.id, array['dono']::papel_membro[]) then
    return jsonb_build_object('ok', false, 'erro', 'Só o dono pode remover a integração de pagamentos.');
  end if;

  v_erro := conferir_senha(p_senha);
  if v_erro is not null then return jsonb_build_object('ok', false, 'erro', v_erro); end if;
  if not mesmo_nome(p_nome, ac.nome) then
    return jsonb_build_object('ok', false, 'erro', 'O nome digitado não é igual ao nome da academia.');
  end if;

  select * into v_pg from integracoes where academy_id = ac.id and tipo = 'pagamento';
  if v_pg.id is null then
    return jsonb_build_object('ok', false, 'erro', 'Esta academia não tem integração de pagamentos.');
  end if;

  -- Boletos/Pix em aberto na conta antiga: cancela no Asaas e apaga a chave depois
  select array_agg(gateway_id) into v_gateway from cobrancas
   where academy_id = ac.id and status = 'aberta' and gateway_id is not null;
  if v_pg.segredo_id is not null then
    insert into limpezas_pendentes (tipo, academy_id, dados, segredo_id)
    values ('cancelar_gateway', ac.id,
            jsonb_build_object('gateway_ids', to_jsonb(coalesce(v_gateway, '{}')),
                               'sandbox', coalesce((v_pg.config ->> 'sandbox')::boolean, false),
                               'apagar_segredo', true),
            v_pg.segredo_id);
  end if;

  -- Cobranças em aberto ficam prontas para gerar de novo na conta nova
  update cobrancas
     set gateway_id = null, gateway_status = null, boleto_url = null, linha_digitavel = null,
         pix_copia_cola = null, fatura_url = null, gateway_erro = null
   where academy_id = ac.id and status = 'aberta' and gateway_id is not null;
  get diagnostics v_cobrancas = row_count;

  -- Os clientes (responsáveis) cadastrados no Asaas eram da conta antiga
  update responsaveis set gateway_cliente_id = null
   where academy_id = ac.id and gateway_cliente_id is not null;

  -- Transferências que ficaram pendentes ou com erro na conta antiga
  update repasses set status = 'cancelado',
         erro = coalesce(erro || ' · ', '') || 'integração removida'
   where academy_id = ac.id and status in ('solicitado', 'aprovado', 'falhou');

  delete from integracoes where id = v_pg.id;

  insert into exclusoes_log (user_id, tipo, academy_id, nome, detalhes)
  values (auth.uid(), 'integracao_pagamento', ac.id, ac.nome,
          jsonb_build_object('provedor', v_pg.provedor, 'config', v_pg.config - 'api_key',
                             'boletos_cancelados', coalesce(array_length(v_gateway, 1), 0)));

  perform disparar_limpezas();
  return jsonb_build_object('ok', true, 'cobrancas_para_gerar', v_cobrancas);
end $$;
revoke execute on function public.remover_integracao_pagamento(uuid, text, text) from public, anon;
grant  execute on function public.remover_integracao_pagamento(uuid, text, text) to authenticated;

-- =============================================================================
-- 22 · Exames de faixa (o antigo sistema "Exame de Faixa", agora dentro da academia)
--
-- Mesmas regras do sistema original:
--  • o professor que cria o exame é o "professor mestre" (dono e admin da
--    academia também podem tudo, como mestre)
--  • os professores do exame vêm da EQUIPE da academia (sem convite por e-mail)
--  • baterias → grupos (mesas) → rodízio Kihon → Katá → Kumitê entre avaliadores
--  • cada avaliador lança a nota do grupo que está com ele e confirma
--  • o mestre só gira os grupos quando todos confirmam
--  • ao finalizar a bateria, as médias são calculadas (regra do exame)
--  • faixa branca não faz Kumitê
-- Novo: o atleta pode vir dos alunos da academia e, se aprovado, a faixa nova
-- vai para a ficha do aluno (histórico de graduações).
-- =============================================================================

-- ---------------------------------------------------------------- tabelas
create table if not exists public.exames (
  id             uuid primary key default gen_random_uuid(),
  academy_id     uuid not null references public.academies(id) on delete cascade,
  owner_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nome           text not null check (length(trim(nome)) > 0),
  data           date,
  local          text,
  componentes    text[] not null default array['kihon','kata','kumite','teorica'],
  media_minima   numeric(4,2) not null default 7 check (media_minima between 0 and 10),
  casas_decimais int not null default 1 check (casas_decimais in (1, 2)),
  arredondamento text not null default 'cima' check (arredondamento in ('cima', 'normal')),
  avaliadores    uuid[] not null default '{}',
  created_at     timestamptz not null default now(),
  check (componentes <@ array['kihon','kata','kumite','teorica'] and cardinality(componentes) > 0)
);
create index if not exists exames_academia_idx on public.exames (academy_id, data desc);

create table if not exists public.exame_membros (
  exame_id   uuid not null references public.exames(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  nome       text,
  email      text,
  papel      text not null default 'professor' check (papel in ('mestre', 'professor')),
  created_at timestamptz not null default now(),
  primary key (exame_id, user_id)
);

create table if not exists public.exame_baterias (
  id            uuid primary key default gen_random_uuid(),
  exame_id      uuid not null references public.exames(id) on delete cascade,
  nome          text not null,
  ordem         int not null default 1,
  status        text not null default 'preparando' check (status in ('preparando','em_andamento','pausada','finalizada')),
  fase          text not null default 'kihon' check (fase in ('kihon','kata','kumite')),
  notas         text[] not null default array['kihon','kata','kumite'],
  iniciada_em   timestamptz,
  finalizada_em timestamptz,
  tempos        jsonb not null default '{}',
  fase_desde    timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists exame_baterias_exame_idx on public.exame_baterias (exame_id, ordem);

create table if not exists public.exame_mesas (
  id            uuid primary key default gen_random_uuid(),
  bateria_id    uuid not null references public.exame_baterias(id) on delete cascade,
  exame_id      uuid not null references public.exames(id) on delete cascade,
  numero        int not null default 1,
  examinador_id uuid references auth.users(id) on delete set null,
  ativa         boolean not null default true,
  created_at    timestamptz not null default now()
);
create index if not exists exame_mesas_bateria_idx on public.exame_mesas (bateria_id, numero);
create index if not exists exame_mesas_exame_idx on public.exame_mesas (exame_id);

create table if not exists public.exame_atletas (
  id             uuid primary key default gen_random_uuid(),
  exame_id       uuid not null references public.exames(id) on delete cascade,
  aluno_id       uuid references public.alunos(id) on delete set null,
  nome           text not null check (length(trim(nome)) > 0),
  idade          int check (idade between 0 and 120),
  graduacao      text,
  nota_teorica   numeric(4,2) check (nota_teorica between 0 and 10),
  professor_nome text,
  created_by     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  bateria_id     uuid references public.exame_baterias(id) on delete set null,
  mesa_id        uuid references public.exame_mesas(id) on delete set null,
  ordem          int not null default 0,
  faltou         boolean not null default false,
  presenca       text not null default 'pendente' check (presenca in ('pendente','presente','ausente')),
  pcd            boolean not null default false,
  pcd_obs        text,
  graduacao_aplicada_em timestamptz,
  created_at     timestamptz not null default now()
);
create index if not exists exame_atletas_exame_idx on public.exame_atletas (exame_id);
create index if not exists exame_atletas_bateria_idx on public.exame_atletas (bateria_id);
create unique index if not exists exame_atletas_aluno_idx on public.exame_atletas (exame_id, aluno_id) where aluno_id is not null;

create table if not exists public.exame_notas (
  atleta_id  uuid primary key references public.exame_atletas(id) on delete cascade,
  exame_id   uuid not null references public.exames(id) on delete cascade,
  kihon      numeric(4,2) check (kihon between 0 and 10),
  kata       numeric(4,2) check (kata between 0 and 10),
  kumite     numeric(4,2) check (kumite between 0 and 10),
  kihon_por  uuid references auth.users(id) on delete set null,
  kata_por   uuid references auth.users(id) on delete set null,
  kumite_por uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index if not exists exame_notas_exame_idx on public.exame_notas (exame_id);

create table if not exists public.exame_confirmacoes (
  mesa_id        uuid not null references public.exame_mesas(id) on delete cascade,
  fase           text not null check (fase in ('kihon','kata','kumite')),
  bateria_id     uuid not null references public.exame_baterias(id) on delete cascade,
  exame_id       uuid not null references public.exames(id) on delete cascade,
  confirmado_por uuid references auth.users(id) on delete set null,
  confirmado_em  timestamptz not null default now(),
  primary key (mesa_id, fase)
);
create index if not exists exame_confirmacoes_exame_idx on public.exame_confirmacoes (exame_id);

create table if not exists public.exame_resultados (
  atleta_id    uuid primary key references public.exame_atletas(id) on delete cascade,
  exame_id     uuid not null references public.exames(id) on delete cascade,
  bateria_id   uuid references public.exame_baterias(id) on delete cascade,
  kihon        numeric(4,2),
  kata         numeric(4,2),
  kumite       numeric(4,2),
  teorica      numeric(4,2),
  componentes  text[] not null,
  media_minima numeric(4,2) not null,
  media        numeric(4,2),
  situacao     text not null check (situacao in ('aprovado','reprovado','faltou','incompleto')),
  calculado_em timestamptz not null default now()
);
create index if not exists exame_resultados_exame_idx on public.exame_resultados (exame_id);

-- ---------------------------------------------------------------- quem pode
-- Nome de uma pessoa da equipe (cadastro de professor > nome da conta > e-mail)
create or replace function public.nome_da_pessoa(p_academy uuid, p_user uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(
    (select nullif(trim(nome), '') from professores where academy_id = p_academy and user_id = p_user and ativo order by created_at limit 1),
    (select nullif(trim(coalesce(raw_user_meta_data ->> 'nome', raw_user_meta_data ->> 'full_name', raw_user_meta_data ->> 'name')), '') from auth.users where id = p_user),
    (select split_part(email, '@', 1) from auth.users where id = p_user));
$$;

create or replace function public.exame_e_mestre(p_exame uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from exames e where e.id = p_exame
                 and (e.owner_id = auth.uid() or tem_papel(e.academy_id, papeis_gestao())));
$$;

create or replace function public.exame_e_membro(p_exame uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.exame_e_mestre(p_exame)
      or exists (select 1 from exame_membros m join exames e on e.id = m.exame_id
                 where m.exame_id = p_exame and m.user_id = auth.uid() and tem_papel(e.academy_id));
$$;

create or replace function public.exame_sem_kumite(p_graduacao text)
returns boolean language sql immutable as $$
  select regexp_replace(lower(trim(coalesce(p_graduacao, ''))), '^faixa\s+', '') like 'branca%';
$$;

-- ---------------------------------------------------------------- rodízio
create or replace function public.exame_mesa_atual(p_atleta uuid)
returns uuid language plpgsql stable security definer set search_path = public as $$
declare a exame_atletas; b exame_baterias; v_mesas uuid[]; v_pos int; v_rot int; v_n int;
begin
  select * into a from exame_atletas where id = p_atleta;
  if not found or a.mesa_id is null then return null; end if;
  select * into b from exame_baterias where id = a.bateria_id;
  select array_agg(id order by numero, created_at) into v_mesas from exame_mesas where bateria_id = a.bateria_id and ativa;
  v_n := coalesce(array_length(v_mesas, 1), 0);
  v_pos := array_position(v_mesas, a.mesa_id);
  if v_n = 0 or v_pos is null then return null; end if;
  v_rot := coalesce(array_position(b.notas, b.fase), 1) - 1;
  return v_mesas[((v_pos - 1 + v_rot) % v_n) + 1];
end $$;

create or replace function public.exame_pendencias_fase(p_bateria uuid, p_fase text)
returns text language plpgsql stable security definer set search_path = public as $$
declare r record; v text := '';
begin
  for r in select m.id, m.numero, coalesce(nullif(mb.nome, ''), 'sem avaliador') as quem
           from exame_mesas m
           left join exame_membros mb on mb.exame_id = m.exame_id and mb.user_id = m.examinador_id
           where m.bateria_id = p_bateria and m.ativa order by m.numero, m.created_at loop
    if exists (select 1 from exame_atletas a
               where a.bateria_id = p_bateria and not a.faltou and exame_mesa_atual(a.id) = r.id
                 and not (p_fase = 'kumite' and exame_sem_kumite(a.graduacao)))
       and not exists (select 1 from exame_confirmacoes c where c.mesa_id = r.id and c.fase = p_fase) then
      v := v || case when v = '' then '' else ', ' end || 'Avaliador ' || r.numero || ' (' || r.quem || ')';
    end if;
  end loop;
  return v;
end $$;

-- ---------------------------------------------------------------- resultado
create or replace function public.exame_recalcular_resultado(p_atleta uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  a exame_atletas; b exame_baterias; e exames; n exame_notas;
  v_soma numeric := 0; v_qtd int := 0; v_falta boolean := false;
  v_val numeric; v_comp text; v_media numeric; v_sit text; v_usadas text[] := '{}'; v_fator numeric;
begin
  select * into a from exame_atletas where id = p_atleta;
  if not found then return; end if;
  if a.bateria_id is not null then select * into b from exame_baterias where id = a.bateria_id; end if;
  if a.bateria_id is null or b.status is distinct from 'finalizada' then
    delete from exame_resultados where atleta_id = p_atleta;
    return;
  end if;
  select * into e from exames where id = a.exame_id;
  select * into n from exame_notas where atleta_id = p_atleta;

  foreach v_comp in array e.componentes loop
    if v_comp <> 'teorica' and not (v_comp = any (b.notas)) then continue; end if;
    if v_comp = 'kumite' and exame_sem_kumite(a.graduacao) then continue; end if;
    v_usadas := v_usadas || v_comp;
    v_val := case v_comp when 'kihon' then n.kihon when 'kata' then n.kata when 'kumite' then n.kumite when 'teorica' then a.nota_teorica end;
    if v_val is null then v_falta := true; else v_soma := v_soma + v_val; v_qtd := v_qtd + 1; end if;
  end loop;

  if a.faltou then
    v_sit := 'faltou'; v_media := null;
  elsif v_falta or v_qtd = 0 then
    v_sit := 'incompleto'; v_media := null;
  else
    v_fator := power(10, e.casas_decimais);
    if e.arredondamento = 'cima' then v_media := ceil(v_soma * v_fator / v_qtd) / v_fator;
    else v_media := round(v_soma / v_qtd, e.casas_decimais); end if;
    v_sit := case when v_media >= e.media_minima then 'aprovado' else 'reprovado' end;
  end if;

  insert into exame_resultados (atleta_id, exame_id, bateria_id, kihon, kata, kumite, teorica,
                                componentes, media_minima, media, situacao, calculado_em)
  values (a.id, a.exame_id, a.bateria_id, n.kihon, n.kata, n.kumite, a.nota_teorica,
          v_usadas, e.media_minima, v_media, v_sit, now())
  on conflict (atleta_id) do update set
    exame_id = excluded.exame_id, bateria_id = excluded.bateria_id,
    kihon = excluded.kihon, kata = excluded.kata, kumite = excluded.kumite, teorica = excluded.teorica,
    componentes = excluded.componentes, media_minima = excluded.media_minima,
    media = excluded.media, situacao = excluded.situacao, calculado_em = now();
end $$;

-- ---------------------------------------------------------------- ações (RPC)
create or replace function public.exame_criar_baterias(p_exame uuid, p_plano jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_ordem int; v_bat jsonb; v_mesa jsonb; v_bid uuid; v_mid uuid; v_num int; v_pos int;
  v_atl text; v_qtd int := 0; v_notas text[];
begin
  if not exame_e_mestre(p_exame) then raise exception 'Só o professor mestre pode criar baterias.'; end if;
  select coalesce(max(ordem), 0) into v_ordem from exame_baterias where exame_id = p_exame;
  for v_bat in select * from jsonb_array_elements(p_plano) loop
    v_ordem := v_ordem + 1;
    v_notas := array(select f from unnest(array['kihon','kata','kumite']) f where v_bat -> 'notas' is null or (v_bat -> 'notas') ? f);
    if cardinality(v_notas) = 0 then raise exception 'Escolha pelo menos uma nota para a bateria.'; end if;
    insert into exame_baterias (exame_id, nome, ordem, notas, fase)
    values (p_exame, coalesce(nullif(trim(v_bat ->> 'nome'), ''), 'Bateria ' || v_ordem), v_ordem, v_notas, v_notas[1])
    returning id into v_bid;
    v_qtd := v_qtd + 1; v_num := 0;
    for v_mesa in select * from jsonb_array_elements(coalesce(v_bat -> 'mesas', '[]'::jsonb)) loop
      v_num := v_num + 1;
      insert into exame_mesas (bateria_id, exame_id, numero, examinador_id)
      values (v_bid, p_exame, v_num, nullif(v_mesa ->> 'examinador_id', '')::uuid) returning id into v_mid;
      v_pos := 0;
      for v_atl in select * from jsonb_array_elements_text(coalesce(v_mesa -> 'atletas', '[]'::jsonb)) loop
        v_pos := v_pos + 1;
        update exame_atletas set mesa_id = v_mid, bateria_id = v_bid, ordem = v_pos where id = v_atl::uuid and exame_id = p_exame;
      end loop;
    end loop;
  end loop;
  return v_qtd;
end $$;

create or replace function public.exame_lancar_nota(p_atleta uuid, p_campo text, p_valor numeric)
returns void language plpgsql security definer set search_path = public as $$
declare
  a exame_atletas; b exame_baterias; m exame_mesas; v_mestre boolean;
  v_nome text := case p_campo when 'kihon' then 'Kihon' when 'kata' then 'Katá' else 'Kumitê' end;
begin
  if p_campo not in ('kihon','kata','kumite') then raise exception 'Nota inválida.'; end if;
  if p_valor is not null and (p_valor < 0 or p_valor > 10) then raise exception 'A nota precisa ser de 0 a 10.'; end if;
  select * into a from exame_atletas where id = p_atleta;
  if not found or not exame_e_membro(a.exame_id) then raise exception 'Atleta não encontrado.'; end if;
  v_mestre := exame_e_mestre(a.exame_id);
  if a.bateria_id is not null then
    select * into b from exame_baterias where id = a.bateria_id;
    if not (p_campo = any (b.notas)) then raise exception 'Esta bateria não tem nota de %.', v_nome; end if;
  end if;
  if p_campo = 'kumite' and exame_sem_kumite(a.graduacao) and p_valor is not null then raise exception 'Faixa branca não faz Kumitê.'; end if;
  if not v_mestre then
    if a.mesa_id is null or a.bateria_id is null then raise exception 'Este atleta não está com nenhum avaliador.'; end if;
    if b.status = 'pausada' then raise exception 'A bateria está pausada.'; end if;
    if b.status <> 'em_andamento' then raise exception 'A bateria não está em andamento.'; end if;
    if b.fase <> p_campo then
      raise exception 'Agora a bateria está na fase de %. A nota de % não pode ser lançada.',
        case b.fase when 'kihon' then 'Kihon' when 'kata' then 'Katá' else 'Kumitê' end, v_nome;
    end if;
    select * into m from exame_mesas where id = exame_mesa_atual(a.id);
    if m.examinador_id is distinct from auth.uid() then raise exception 'Este atleta não está com você nesta fase.'; end if;
    if exists (select 1 from exame_confirmacoes c where c.mesa_id = m.id and c.fase = p_campo) then
      raise exception 'Você já confirmou as notas desta fase. Toque em “Corrigir” para alterar.';
    end if;
    if a.faltou then raise exception 'O atleta está marcado como falta.'; end if;
  end if;
  insert into exame_notas (atleta_id, exame_id, updated_by) values (a.id, a.exame_id, auth.uid()) on conflict (atleta_id) do nothing;
  update exame_notas set
    kihon  = case when p_campo = 'kihon'  then p_valor else kihon end,
    kata   = case when p_campo = 'kata'   then p_valor else kata end,
    kumite = case when p_campo = 'kumite' then p_valor else kumite end,
    kihon_por  = case when p_campo = 'kihon'  then auth.uid() else kihon_por end,
    kata_por   = case when p_campo = 'kata'   then auth.uid() else kata_por end,
    kumite_por = case when p_campo = 'kumite' then auth.uid() else kumite_por end,
    updated_by = auth.uid(), updated_at = now()
  where atleta_id = a.id;
end $$;

create or replace function public.exame_confirmar_mesa(p_mesa uuid, p_fase text)
returns void language plpgsql security definer set search_path = public as $$
declare m exame_mesas; b exame_baterias; v_falta text; v_mestre boolean;
begin
  select * into m from exame_mesas where id = p_mesa;
  if not found or not exame_e_membro(m.exame_id) then raise exception 'Avaliador não encontrado.'; end if;
  v_mestre := exame_e_mestre(m.exame_id);
  if not v_mestre and m.examinador_id is distinct from auth.uid() then raise exception 'Este grupo não está com você.'; end if;
  if not m.ativa then raise exception 'Este avaliador está desativado.'; end if;
  select * into b from exame_baterias where id = m.bateria_id;
  if b.status not in ('em_andamento','pausada') or (b.status = 'pausada' and not v_mestre) then raise exception 'A bateria não está em andamento.'; end if;
  if b.fase <> p_fase then raise exception 'A bateria já está em outra fase.'; end if;
  select string_agg(a.nome, ', ' order by a.nome) into v_falta
  from exame_atletas a left join exame_notas n on n.atleta_id = a.id
  where a.bateria_id = b.id and not a.faltou and exame_mesa_atual(a.id) = m.id
    and not (p_fase = 'kumite' and exame_sem_kumite(a.graduacao))
    and (case p_fase when 'kihon' then n.kihon when 'kata' then n.kata else n.kumite end) is null;
  if v_falta is not null then raise exception 'Faltam notas de: %.', v_falta; end if;
  insert into exame_confirmacoes (mesa_id, fase, bateria_id, exame_id, confirmado_por)
  values (m.id, p_fase, b.id, m.exame_id, auth.uid()) on conflict (mesa_id, fase) do nothing;
end $$;

create or replace function public.exame_desfazer_confirmacao(p_mesa uuid, p_fase text)
returns void language plpgsql security definer set search_path = public as $$
declare m exame_mesas; b exame_baterias;
begin
  select * into m from exame_mesas where id = p_mesa;
  if not found or not exame_e_membro(m.exame_id) then raise exception 'Avaliador não encontrado.'; end if;
  if not exame_e_mestre(m.exame_id) and m.examinador_id is distinct from auth.uid() then raise exception 'Este grupo não está com você.'; end if;
  select * into b from exame_baterias where id = m.bateria_id;
  if b.status = 'finalizada' or b.fase <> p_fase then
    raise exception 'Esta fase já foi encerrada pelo professor mestre. Peça a ele para corrigir a nota.';
  end if;
  delete from exame_confirmacoes where mesa_id = m.id and fase = p_fase;
end $$;

create or replace function public.exame_desativar_mesa(p_mesa uuid)
returns int language plpgsql security definer set search_path = public as $$
declare m exame_mesas; b exame_baterias; r record; v_dest uuid; v_qtd int := 0;
begin
  select * into m from exame_mesas where id = p_mesa;
  if not found or not exame_e_mestre(m.exame_id) then raise exception 'Só o professor mestre pode desativar avaliadores.'; end if;
  select * into b from exame_baterias where id = m.bateria_id;
  if b.status = 'finalizada' then raise exception 'A bateria já foi finalizada.'; end if;
  if not m.ativa then return 0; end if;
  if (select count(*) from exame_mesas where bateria_id = m.bateria_id and ativa and id <> m.id) = 0 then
    raise exception 'A bateria precisa de pelo menos um avaliador ativo.';
  end if;
  update exame_mesas set ativa = false where id = m.id;
  for r in select id from exame_atletas where mesa_id = m.id order by graduacao, idade, nome loop
    select x.id into v_dest from exame_mesas x where x.bateria_id = m.bateria_id and x.ativa
    order by (select count(*) from exame_atletas a where a.mesa_id = x.id), x.numero limit 1;
    update exame_atletas set mesa_id = v_dest,
      ordem = coalesce((select max(ordem) from exame_atletas where mesa_id = v_dest), 0) + 1
    where id = r.id;
    v_qtd := v_qtd + 1;
  end loop;
  delete from exame_confirmacoes where mesa_id = m.id;
  return v_qtd;
end $$;

create or replace function public.exame_reativar_mesa(p_mesa uuid)
returns void language plpgsql security definer set search_path = public as $$
declare m exame_mesas;
begin
  select * into m from exame_mesas where id = p_mesa;
  if not found or not exame_e_mestre(m.exame_id) then raise exception 'Só o professor mestre pode reativar avaliadores.'; end if;
  update exame_mesas set ativa = true where id = m.id;
end $$;

create or replace function public.exame_marcar_presenca(p_atleta uuid, p_presenca text)
returns void language plpgsql security definer set search_path = public as $$
declare a exame_atletas; b exame_baterias;
begin
  if p_presenca not in ('pendente','presente','ausente') then raise exception 'Opção inválida.'; end if;
  select * into a from exame_atletas where id = p_atleta;
  if not found or not exame_e_membro(a.exame_id) then raise exception 'Atleta não encontrado.'; end if;
  if a.bateria_id is not null then
    select * into b from exame_baterias where id = a.bateria_id;
    if b.status = 'finalizada' then raise exception 'A bateria já foi finalizada. Peça ao professor mestre para reabrir.'; end if;
  end if;
  perform set_config('app.presenca', '1', true);
  update exame_atletas set presenca = p_presenca where id = a.id;
  perform set_config('app.presenca', '', true);
end $$;

create or replace function public.exame_reiniciar_bateria(p_bateria uuid)
returns void language plpgsql security definer set search_path = public as $$
declare b exame_baterias;
begin
  select * into b from exame_baterias where id = p_bateria;
  if not found or not exame_e_mestre(b.exame_id) then raise exception 'Só o professor mestre pode reiniciar a bateria.'; end if;
  delete from exame_confirmacoes where bateria_id = b.id;
  delete from exame_notas where atleta_id in (select id from exame_atletas where bateria_id = b.id);
  delete from exame_resultados where bateria_id = b.id;
  update exame_atletas set faltou = false, presenca = 'pendente' where bateria_id = b.id;
  update exame_baterias set status = 'preparando', fase = notas[1], iniciada_em = null, finalizada_em = null where id = b.id;
  update exame_baterias set tempos = '{}'::jsonb, fase_desde = null where id = b.id;
end $$;

-- Professores da academia que podem entrar no exame (e quem já está nele)
create or replace function public.exame_equipe_disponivel(p_exame uuid)
returns table (user_id uuid, nome text, email text, papel_academia text, no_exame boolean)
language sql stable security definer set search_path = public as $$
  select distinct on (m.user_id) m.user_id, nome_da_pessoa(e.academy_id, m.user_id), u.email::text, m.papel::text,
         exists (select 1 from exame_membros x where x.exame_id = e.id and x.user_id = m.user_id)
  from exames e
  join academy_members m on m.academy_id = e.academy_id and m.papel in ('dono','admin','professor')
  join auth.users u on u.id = m.user_id
  where e.id = p_exame and exame_e_membro(p_exame)
  order by m.user_id;
$$;

create or replace function public.exame_adicionar_membro(p_exame uuid, p_user uuid)
returns text language plpgsql security definer set search_path = public as $$
declare e exames; v_nome text; v_email text;
begin
  select * into e from exames where id = p_exame;
  if e.id is null or not exame_e_mestre(p_exame) then raise exception 'Só o professor mestre pode chamar professores.'; end if;
  if not exists (select 1 from academy_members where academy_id = e.academy_id and user_id = p_user and papel in ('dono','admin','professor')) then
    raise exception 'Essa pessoa não é professora desta academia.';
  end if;
  v_nome := nome_da_pessoa(e.academy_id, p_user);
  select email into v_email from auth.users where id = p_user;
  insert into exame_membros (exame_id, user_id, nome, email, papel)
  values (p_exame, p_user, v_nome, v_email, case when p_user = e.owner_id then 'mestre' else 'professor' end)
  on conflict (exame_id, user_id) do update set nome = excluded.nome, email = excluded.email;
  return v_nome;
end $$;

-- Aprovados que são alunos da academia: a faixa nova vai para a ficha (histórico)
create or replace function public.exame_aplicar_graduacoes(p_exame uuid, p_data date, p_itens jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare e exames; it jsonb; a exame_atletas; v_al alunos; v_qtd int := 0; v_examinador text;
begin
  select * into e from exames where id = p_exame;
  if e.id is null or not exame_e_mestre(p_exame) then raise exception 'Só o professor mestre pode aplicar as graduações.'; end if;
  if p_data is null or p_data > hoje_academia(e.academy_id) then raise exception 'Informe uma data de exame que não seja no futuro.'; end if;
  v_examinador := nome_da_pessoa(e.academy_id, e.owner_id);
  for it in select * from jsonb_array_elements(p_itens) loop
    select * into a from exame_atletas where id = (it ->> 'atleta_id')::uuid and exame_id = p_exame;
    if a.id is null or a.aluno_id is null or a.graduacao_aplicada_em is not null then continue; end if;
    if not exists (select 1 from exame_resultados where atleta_id = a.id and situacao = 'aprovado') then continue; end if;
    select * into v_al from alunos where id = a.aluno_id and academy_id = e.academy_id;
    if v_al.id is null then continue; end if;
    if not exists (select 1 from graduacoes where id = (it ->> 'graduacao_id')::uuid and academy_id = e.academy_id) then continue; end if;
    insert into historico_graduacoes (academy_id, aluno_id, graduacao_id, data_exame, examinador, observacao, registrado_por)
    values (e.academy_id, v_al.id, (it ->> 'graduacao_id')::uuid, p_data, v_examinador, 'Exame de faixa: ' || e.nome, auth.uid());
    perform set_config('app.aplicar_grad', '1', true);
    update exame_atletas set graduacao_aplicada_em = now() where id = a.id;
    perform set_config('app.aplicar_grad', '', true);
    v_qtd := v_qtd + 1;
  end loop;
  return v_qtd;
end $$;

-- ---------------------------------------------------------------- gatilhos
create or replace function public.exame_trg_criado()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not tem_papel(new.academy_id, papeis_ensino()) then raise exception 'Sem permissão para criar exames nesta academia.'; end if;
  insert into exame_membros (exame_id, user_id, nome, email, papel)
  select new.id, new.owner_id, nome_da_pessoa(new.academy_id, new.owner_id), u.email, 'mestre' from auth.users u where u.id = new.owner_id
  on conflict (exame_id, user_id) do update set papel = 'mestre';
  return new;
end $$;
drop trigger if exists exame_criado on public.exames;
create trigger exame_criado after insert on public.exames for each row execute function public.exame_trg_criado();

create or replace function public.exame_trg_regras()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if new.academy_id is distinct from old.academy_id or new.owner_id is distinct from old.owner_id then
    raise exception 'Não é permitido mudar a academia ou o professor mestre do exame.';
  end if;
  if new.componentes is distinct from old.componentes or new.media_minima is distinct from old.media_minima
     or new.casas_decimais is distinct from old.casas_decimais or new.arredondamento is distinct from old.arredondamento then
    for r in select a.id from exame_atletas a join exame_baterias b on b.id = a.bateria_id
             where a.exame_id = new.id and b.status = 'finalizada' loop
      perform exame_recalcular_resultado(r.id);
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists exame_regras on public.exames;
create trigger exame_regras after update on public.exames for each row execute function public.exame_trg_regras();

create or replace function public.exame_trg_atleta_antes()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not exame_e_mestre(new.exame_id) then
      new.bateria_id := null; new.mesa_id := null; new.ordem := 0; new.faltou := false; new.presenca := 'pendente';
    end if;
    new.graduacao_aplicada_em := null;
    if new.aluno_id is not null and not exists (
      select 1 from alunos al join exames e on e.academy_id = al.academy_id where al.id = new.aluno_id and e.id = new.exame_id) then
      raise exception 'Este aluno não é desta academia.';
    end if;
  else
    if new.exame_id is distinct from old.exame_id or new.created_by is distinct from old.created_by then
      raise exception 'Não é permitido mudar o exame ou o autor do atleta.';
    end if;
    if new.graduacao_aplicada_em is distinct from old.graduacao_aplicada_em
       and coalesce(current_setting('app.aplicar_grad', true), '') <> '1' then
      new.graduacao_aplicada_em := old.graduacao_aplicada_em;
    end if;
    if not exame_e_mestre(new.exame_id) and coalesce(current_setting('app.presenca', true), '') <> '1' and (
         new.bateria_id is distinct from old.bateria_id or new.mesa_id is distinct from old.mesa_id
      or new.ordem is distinct from old.ordem or new.faltou is distinct from old.faltou
      or new.presenca is distinct from old.presenca) then
      raise exception 'Só o professor mestre pode mudar avaliador, bateria ou falta.';
    end if;
    if new.presenca is distinct from old.presenca then
      new.faltou := new.presenca = 'ausente';
    elsif new.faltou is distinct from old.faltou then
      new.presenca := case when new.faltou then 'ausente' when old.presenca = 'ausente' then 'presente' else old.presenca end;
    end if;
  end if;
  if new.mesa_id is not null then select bateria_id into new.bateria_id from exame_mesas where id = new.mesa_id; end if;
  return new;
end $$;
drop trigger if exists exame_atleta_antes on public.exame_atletas;
create trigger exame_atleta_antes before insert or update on public.exame_atletas for each row execute function public.exame_trg_atleta_antes();

create or replace function public.exame_trg_atleta_depois()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.nota_teorica is distinct from old.nota_teorica or new.faltou is distinct from old.faltou
     or new.bateria_id is distinct from old.bateria_id or new.graduacao is distinct from old.graduacao then
    perform exame_recalcular_resultado(new.id);
  end if;
  return new;
end $$;
drop trigger if exists exame_atleta_depois on public.exame_atletas;
create trigger exame_atleta_depois after update on public.exame_atletas for each row execute function public.exame_trg_atleta_depois();

create or replace function public.exame_trg_bateria_antes()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_pend text; v_ini int; v_fim int;
begin
  if new.notas is distinct from old.notas then
    new.notas := array(select f from unnest(array['kihon','kata','kumite']) f where f = any (new.notas));
  end if;
  if not (new.fase = any (new.notas)) then new.fase := new.notas[1]; end if;
  if old.status in ('em_andamento','pausada') then
    v_ini := array_position(old.notas, old.fase);
    v_fim := array_position(new.notas, new.fase);
    if new.fase is distinct from old.fase and v_fim > v_ini and new.status <> 'finalizada' then
      v_pend := exame_pendencias_fase(old.id, old.fase);
      if v_pend <> '' then
        raise exception 'Ainda faltam confirmações de %: %.', case old.fase when 'kihon' then 'Kihon' when 'kata' then 'Katá' else 'Kumitê' end, v_pend;
      end if;
    end if;
    if new.status = 'finalizada' then
      if old.fase is distinct from old.notas[array_length(old.notas, 1)] then raise exception 'Só dá para finalizar na última fase da bateria.'; end if;
      v_pend := exame_pendencias_fase(old.id, old.fase);
      if v_pend <> '' then
        raise exception 'Ainda faltam confirmações de %: %.', case old.fase when 'kihon' then 'Kihon' when 'kata' then 'Katá' else 'Kumitê' end, v_pend;
      end if;
    end if;
  end if;
  if new.status is distinct from old.status then
    if new.status = 'em_andamento' and old.status = 'preparando' then
      new.iniciada_em := now(); new.tempos := '{}'::jsonb; new.fase_desde := now();
    end if;
    if new.status = 'finalizada' then new.finalizada_em := now(); end if;
    if old.status = 'finalizada' then new.finalizada_em := null; end if;
  end if;
  if old.status in ('em_andamento','pausada') and old.fase_desde is not null
     and (new.fase is distinct from old.fase or new.status in ('finalizada','preparando')) then
    new.tempos := coalesce(new.tempos, '{}'::jsonb) || jsonb_build_object(old.fase,
      coalesce((new.tempos ->> old.fase)::numeric, 0) + extract(epoch from now() - old.fase_desde));
    new.fase_desde := case when new.status in ('em_andamento','pausada') then now() else null end;
  end if;
  if old.status = 'finalizada' and new.status in ('em_andamento','pausada') then new.fase_desde := now(); end if;
  if new.status = 'preparando' then new.fase_desde := null; end if;
  return new;
end $$;
drop trigger if exists exame_bateria_antes on public.exame_baterias;
create trigger exame_bateria_antes before update on public.exame_baterias for each row execute function public.exame_trg_bateria_antes();

create or replace function public.exame_trg_bateria_depois()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if (new.status is distinct from old.status and (new.status = 'finalizada' or old.status = 'finalizada'))
     or (new.status = 'finalizada' and new.notas is distinct from old.notas) then
    for r in select id from exame_atletas where bateria_id = new.id loop perform exame_recalcular_resultado(r.id); end loop;
  end if;
  return new;
end $$;
drop trigger if exists exame_bateria_depois on public.exame_baterias;
create trigger exame_bateria_depois after update on public.exame_baterias for each row execute function public.exame_trg_bateria_depois();

create or replace function public.exame_trg_nota_depois()
returns trigger language plpgsql security definer set search_path = public as $$
begin perform exame_recalcular_resultado(new.atleta_id); return new; end $$;
drop trigger if exists exame_nota_depois on public.exame_notas;
create trigger exame_nota_depois after insert or update on public.exame_notas for each row execute function public.exame_trg_nota_depois();

-- ---------------------------------------------------------------- RLS
alter table public.exames enable row level security;
alter table public.exame_membros enable row level security;
alter table public.exame_baterias enable row level security;
alter table public.exame_mesas enable row level security;
alter table public.exame_atletas enable row level security;
alter table public.exame_notas enable row level security;
alter table public.exame_confirmacoes enable row level security;
alter table public.exame_resultados enable row level security;

drop policy if exists exames_sel on public.exames;
create policy exames_sel on public.exames for select using (exame_e_membro(id));
drop policy if exists exames_ins on public.exames;
create policy exames_ins on public.exames for insert with check (owner_id = auth.uid() and tem_papel(academy_id, papeis_ensino()));
drop policy if exists exames_upd on public.exames;
create policy exames_upd on public.exames for update using (exame_e_mestre(id)) with check (exame_e_mestre(id));
drop policy if exists exames_del on public.exames;
create policy exames_del on public.exames for delete using (exame_e_mestre(id));

drop policy if exists exame_membros_sel on public.exame_membros;
create policy exame_membros_sel on public.exame_membros for select using (exame_e_membro(exame_id));
drop policy if exists exame_membros_del on public.exame_membros;
create policy exame_membros_del on public.exame_membros for delete
  using (papel <> 'mestre' and (exame_e_mestre(exame_id) or user_id = auth.uid()));

drop policy if exists exame_baterias_sel on public.exame_baterias;
create policy exame_baterias_sel on public.exame_baterias for select using (exame_e_membro(exame_id));
drop policy if exists exame_baterias_all on public.exame_baterias;
create policy exame_baterias_all on public.exame_baterias for all using (exame_e_mestre(exame_id)) with check (exame_e_mestre(exame_id));

drop policy if exists exame_mesas_sel on public.exame_mesas;
create policy exame_mesas_sel on public.exame_mesas for select using (exame_e_membro(exame_id));
drop policy if exists exame_mesas_all on public.exame_mesas;
create policy exame_mesas_all on public.exame_mesas for all using (exame_e_mestre(exame_id)) with check (exame_e_mestre(exame_id));

drop policy if exists exame_atletas_sel on public.exame_atletas;
create policy exame_atletas_sel on public.exame_atletas for select using (exame_e_membro(exame_id));
drop policy if exists exame_atletas_ins on public.exame_atletas;
create policy exame_atletas_ins on public.exame_atletas for insert with check (created_by = auth.uid() and exame_e_membro(exame_id));
drop policy if exists exame_atletas_upd on public.exame_atletas;
create policy exame_atletas_upd on public.exame_atletas for update
  using (exame_e_mestre(exame_id) or created_by = auth.uid()) with check (exame_e_membro(exame_id));
drop policy if exists exame_atletas_del on public.exame_atletas;
create policy exame_atletas_del on public.exame_atletas for delete using (exame_e_mestre(exame_id) or created_by = auth.uid());

drop policy if exists exame_notas_sel on public.exame_notas;
create policy exame_notas_sel on public.exame_notas for select using (exame_e_membro(exame_id));
drop policy if exists exame_confirmacoes_sel on public.exame_confirmacoes;
create policy exame_confirmacoes_sel on public.exame_confirmacoes for select using (exame_e_membro(exame_id));
drop policy if exists exame_resultados_sel on public.exame_resultados;
create policy exame_resultados_sel on public.exame_resultados for select using (exame_e_membro(exame_id));

grant select, insert, update, delete on public.exames, public.exame_membros, public.exame_baterias, public.exame_mesas,
  public.exame_atletas, public.exame_notas, public.exame_confirmacoes, public.exame_resultados to authenticated;
revoke all on public.exames, public.exame_membros, public.exame_baterias, public.exame_mesas,
  public.exame_atletas, public.exame_notas, public.exame_confirmacoes, public.exame_resultados from anon;

do $$
declare f text;
begin
  foreach f in array array[
    'exame_criar_baterias(uuid, jsonb)', 'exame_lancar_nota(uuid, text, numeric)', 'exame_confirmar_mesa(uuid, text)',
    'exame_desfazer_confirmacao(uuid, text)', 'exame_desativar_mesa(uuid)', 'exame_reativar_mesa(uuid)',
    'exame_marcar_presenca(uuid, text)', 'exame_reiniciar_bateria(uuid)', 'exame_equipe_disponivel(uuid)',
    'exame_adicionar_membro(uuid, uuid)', 'exame_aplicar_graduacoes(uuid, date, jsonb)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------- tempo real
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['exames','exame_membros','exame_baterias','exame_mesas','exame_atletas','exame_notas','exame_confirmacoes','exame_resultados'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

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


-- ============ 24 campeonatos (Shiai Manager) ============
-- =============================================================================
-- 24 · Campeonatos (o antigo "Shiai Manager", agora dentro da academia)
--
-- Mesmas regras do sistema original:
--  • quem cria a competição é o organizador (dono e admin da academia também)
--  • fases: inscrições → em andamento → finalizada (com volta, se não houver lutas)
--  • com a competição iniciada, inscrições, categorias e súmulas ficam trancadas
--  • professor cadastra e vê só os próprios atletas; mesário só abre a mesa
--  • a mesa reserva a categoria no koto, registra as lutas e conclui
-- Novo: professores e mesários vêm da EQUIPE da academia (sem convite por
-- e-mail) e o atleta pode vir dos alunos da academia.
-- =============================================================================

create table if not exists public.camp_competicoes (
  id            uuid primary key default gen_random_uuid(),
  academy_id    uuid not null references public.academies(id) on delete cascade,
  owner_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nome          text not null check (length(trim(nome)) > 0),
  local         text,
  datas         date[] not null default '{}',
  federacao     text,
  logo          text,
  status        text not null default 'inscricoes' check (status in ('inscricoes','andamento','finalizada')),
  iniciada_em   timestamptz,
  finalizada_em timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists camp_competicoes_academia_idx on public.camp_competicoes (academy_id, created_at desc);

create table if not exists public.camp_membros (
  competicao_id uuid not null references public.camp_competicoes(id) on delete cascade,
  user_id       uuid not null references auth.users(id) on delete cascade,
  nome          text,
  email         text,
  papel         text not null default 'professor' check (papel in ('professor','mesario')),
  created_at    timestamptz not null default now(),
  primary key (competicao_id, user_id)
);

create table if not exists public.camp_categorias (
  id            uuid primary key default gen_random_uuid(),
  competicao_id uuid not null references public.camp_competicoes(id) on delete cascade,
  codigo        int,
  nome          text not null,
  modalidade    text not null check (modalidade in ('kata','kumite')),
  sexo          text not null default 'X' check (sexo in ('M','F','X')),
  idade_min     int,
  idade_max     int,
  faixas        text,
  pcd           boolean not null default false,
  created_at    timestamptz not null default now()
);
create index if not exists camp_categorias_comp_idx on public.camp_categorias (competicao_id);
create unique index if not exists camp_categorias_codigo_idx on public.camp_categorias (competicao_id, codigo) where codigo is not null;

create table if not exists public.camp_atletas (
  id                  uuid primary key default gen_random_uuid(),
  competicao_id       uuid not null references public.camp_competicoes(id) on delete cascade,
  aluno_id            uuid references public.alunos(id) on delete set null,
  created_by          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  cadastrado_por_nome text,
  nome                text not null,
  idade               int,
  sexo                text check (sexo in ('M','F')),
  graduacao           text,
  equipe              text,
  categorias          uuid[] not null default '{}',
  pcd                 boolean not null default false,
  pcd_descricao       text,
  created_at          timestamptz not null default now()
);
create index if not exists camp_atletas_comp_idx on public.camp_atletas (competicao_id);

create table if not exists public.camp_chaves (
  categoria_id  uuid primary key references public.camp_categorias(id) on delete cascade,
  competicao_id uuid not null references public.camp_competicoes(id) on delete cascade,
  dados         jsonb not null,
  updated_at    timestamptz not null default now()
);

create table if not exists public.camp_mesas (
  categoria_id   uuid primary key references public.camp_categorias(id) on delete cascade,
  competicao_id  uuid not null references public.camp_competicoes(id) on delete cascade,
  status         text not null default 'livre' check (status in ('livre','andamento','concluida')),
  koto           text,
  reservado_por  uuid references auth.users(id) on delete set null,
  reservado_nome text,
  reservado_em   timestamptz,
  classificacao  jsonb,
  concluida_em   timestamptz,
  atualizado_em  timestamptz not null default now()
);
create index if not exists camp_mesas_comp_idx on public.camp_mesas (competicao_id);

create table if not exists public.camp_lutas (
  id              uuid primary key default gen_random_uuid(),
  competicao_id   uuid not null references public.camp_competicoes(id) on delete cascade,
  categoria_id    uuid not null references public.camp_categorias(id) on delete cascade,
  chave           text not null,
  numero          int,
  fase            text,
  modalidade      text,
  aka             jsonb,
  ao              jsonb,
  vencedor        text not null check (vencedor in ('aka','ao')),
  vencedor_id     text,
  detalhes        jsonb not null default '{}',
  koto            text,
  registrado_por  uuid references auth.users(id) on delete set null,
  registrado_nome text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (categoria_id, chave)
);
create index if not exists camp_lutas_comp_idx on public.camp_lutas (competicao_id);

-- ---------------------------------------------------------------- quem pode
create or replace function public.camp_e_dono(c uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from camp_competicoes x where x.id = c
                 and (x.owner_id = auth.uid() or tem_papel(x.academy_id, papeis_gestao())));
$$;

create or replace function public.camp_papel_na(c uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when camp_e_dono(c) then 'dono'
    else (select m.papel from camp_membros m join camp_competicoes x on x.id = m.competicao_id
          where m.competicao_id = c and m.user_id = auth.uid() and tem_papel(x.academy_id))
  end;
$$;

create or replace function public.camp_e_membro(c uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select camp_papel_na(c) is not null;
$$;

create or replace function public.camp_e_professor(c uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(camp_papel_na(c) in ('dono', 'professor'), false);
$$;

create or replace function public.camp_status_da(c uuid)
returns text language sql stable security definer set search_path = public as $$
  select status from camp_competicoes where id = c;
$$;

-- ---------------------------------------------------------------- mesa
create or replace function public.camp_pode_registrar(p_categoria uuid)
returns uuid language plpgsql stable security definer set search_path = public as $$
declare v_comp uuid; v_mesa camp_mesas;
begin
  select competicao_id into v_comp from camp_categorias where id = p_categoria;
  if v_comp is null or not camp_e_membro(v_comp) then raise exception 'Você não faz parte desta competição.'; end if;
  if camp_status_da(v_comp) <> 'andamento' then raise exception 'A competição não está em andamento.'; end if;
  select * into v_mesa from camp_mesas where categoria_id = p_categoria;
  if v_mesa.status = 'concluida' then raise exception 'Esta categoria já foi concluída. Para corrigir, reabra a categoria.'; end if;
  if not camp_e_dono(v_comp) and coalesce(v_mesa.reservado_por, '00000000-0000-0000-0000-000000000000'::uuid) <> auth.uid() then
    raise exception 'Abra a categoria na mesa antes de registrar resultados.';
  end if;
  return v_comp;
end $$;

create or replace function public.camp_reservar_categoria(p_categoria uuid, p_koto text, p_forcar boolean default false)
returns public.camp_mesas language plpgsql security definer set search_path = public as $$
declare v_comp uuid; v_mesa camp_mesas; v_nome text; v_acad uuid;
begin
  select c.competicao_id, x.academy_id into v_comp, v_acad from camp_categorias c join camp_competicoes x on x.id = c.competicao_id where c.id = p_categoria;
  if v_comp is null or not camp_e_membro(v_comp) then raise exception 'Você não faz parte desta competição.'; end if;
  if camp_status_da(v_comp) <> 'andamento' then raise exception 'A competição não está em andamento.'; end if;
  if not exists (select 1 from camp_chaves where categoria_id = p_categoria) then raise exception 'Esta categoria ainda não tem súmula sorteada.'; end if;
  insert into camp_mesas (categoria_id, competicao_id) values (p_categoria, v_comp) on conflict (categoria_id) do nothing;
  select * into v_mesa from camp_mesas where categoria_id = p_categoria for update;
  if v_mesa.status = 'concluida' then raise exception 'Esta categoria já foi concluída. Para corrigir, reabra a categoria.'; end if;
  if v_mesa.reservado_por is not null and v_mesa.reservado_por <> auth.uid() and not p_forcar then
    raise exception 'Esta categoria está aberta no % por %.', coalesce(nullif(v_mesa.koto, ''), 'outro koto'), coalesce(v_mesa.reservado_nome, 'outro mesário');
  end if;
  if v_mesa.reservado_por is not null and v_mesa.reservado_por <> auth.uid() and p_forcar
     and not camp_e_dono(v_comp) and v_mesa.atualizado_em > now() - interval '10 minutes' then
    raise exception 'Só o organizador pode assumir uma categoria em uso. Se o outro koto parou, espere 10 minutos sem atividade.';
  end if;
  v_nome := nome_da_pessoa(v_acad, auth.uid());
  update camp_mesas set status = 'andamento', koto = nullif(trim(p_koto), ''), reservado_por = auth.uid(),
         reservado_nome = v_nome, reservado_em = now(), atualizado_em = now()
   where categoria_id = p_categoria returning * into v_mesa;
  return v_mesa;
end $$;

create or replace function public.camp_registrar_luta(p_categoria uuid, p_chave text, p_numero integer, p_fase text, p_modalidade text,
  p_aka jsonb, p_ao jsonb, p_vencedor text, p_vencedor_id text, p_detalhes jsonb, p_koto text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_comp uuid; v_nome text; v_id uuid;
begin
  v_comp := camp_pode_registrar(p_categoria);
  if p_vencedor not in ('aka', 'ao') then raise exception 'Escolha o vencedor da luta.'; end if;
  v_nome := nome_da_pessoa((select academy_id from camp_competicoes where id = v_comp), auth.uid());
  insert into camp_lutas (competicao_id, categoria_id, chave, numero, fase, modalidade, aka, ao,
                          vencedor, vencedor_id, detalhes, koto, registrado_por, registrado_nome)
  values (v_comp, p_categoria, p_chave, p_numero, p_fase, p_modalidade, p_aka, p_ao,
          p_vencedor, p_vencedor_id, coalesce(p_detalhes, '{}'::jsonb), nullif(trim(p_koto), ''), auth.uid(), v_nome)
  on conflict (categoria_id, chave) do update
     set numero = excluded.numero, fase = excluded.fase, modalidade = excluded.modalidade,
         aka = excluded.aka, ao = excluded.ao, vencedor = excluded.vencedor, vencedor_id = excluded.vencedor_id,
         detalhes = excluded.detalhes, koto = excluded.koto, registrado_por = excluded.registrado_por,
         registrado_nome = excluded.registrado_nome, updated_at = now()
  returning id into v_id;
  update camp_mesas set atualizado_em = now() where categoria_id = p_categoria;
  return v_id;
end $$;

create or replace function public.camp_apagar_lutas(p_categoria uuid, p_chaves text[])
returns int language plpgsql security definer set search_path = public as $$
declare v_qtd int;
begin
  perform camp_pode_registrar(p_categoria);
  delete from camp_lutas where categoria_id = p_categoria and chave = any(p_chaves);
  get diagnostics v_qtd = row_count;
  update camp_mesas set atualizado_em = now() where categoria_id = p_categoria;
  return v_qtd;
end $$;

create or replace function public.camp_concluir_categoria(p_categoria uuid, p_classificacao jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform camp_pode_registrar(p_categoria);
  update camp_mesas set status = 'concluida', classificacao = p_classificacao, concluida_em = now(),
         reservado_por = null, atualizado_em = now()
   where categoria_id = p_categoria;
end $$;

create or replace function public.camp_liberar_categoria(p_categoria uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_comp uuid;
begin
  select competicao_id into v_comp from camp_categorias where id = p_categoria;
  update camp_mesas
     set reservado_por = null, atualizado_em = now(),
         status = case when exists (select 1 from camp_lutas where categoria_id = p_categoria) then 'andamento' else 'livre' end
   where categoria_id = p_categoria and status <> 'concluida'
     and (reservado_por = auth.uid() or camp_e_dono(v_comp));
end $$;

create or replace function public.camp_reabrir_categoria(p_categoria uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_comp uuid;
begin
  select competicao_id into v_comp from camp_categorias where id = p_categoria;
  if v_comp is null or not camp_e_membro(v_comp) or camp_papel_na(v_comp) = 'professor' then
    raise exception 'Apenas o organizador ou um mesário pode reabrir a categoria.';
  end if;
  if camp_status_da(v_comp) <> 'andamento' then raise exception 'A competição não está em andamento.'; end if;
  update camp_mesas set status = 'andamento', classificacao = null, concluida_em = null, atualizado_em = now()
   where categoria_id = p_categoria;
end $$;

create or replace function public.camp_mudar_fase(p_competicao uuid, p_status text)
returns text language plpgsql security definer set search_path = public as $$
declare v_atual text;
begin
  if not camp_e_dono(p_competicao) then raise exception 'Apenas o organizador pode mudar a fase da competição.'; end if;
  select status into v_atual from camp_competicoes where id = p_competicao;
  if not ((v_atual = 'inscricoes' and p_status = 'andamento')
       or (v_atual = 'andamento'  and p_status in ('finalizada', 'inscricoes'))
       or (v_atual = 'finalizada' and p_status = 'andamento')) then
    raise exception 'Não é possível passar de % para %.', v_atual, p_status;
  end if;
  if v_atual = 'andamento' and p_status = 'inscricoes' and exists (select 1 from camp_lutas where competicao_id = p_competicao) then
    raise exception 'Já existem lutas registradas. Para voltar às inscrições, apague os resultados das categorias primeiro.';
  end if;
  perform set_config('shiai.mudar_fase', 'sim', true);
  update camp_competicoes
     set status = p_status,
         iniciada_em = case when p_status = 'andamento' and v_atual = 'inscricoes' then now() else iniciada_em end,
         finalizada_em = case when p_status = 'finalizada' then now() else null end
   where id = p_competicao;
  if p_status = 'inscricoes' then delete from camp_mesas where competicao_id = p_competicao; end if;
  perform set_config('shiai.mudar_fase', '', true);
  return p_status;
end $$;

-- ---------------------------------------------------------------- equipe (da academia)
create or replace function public.camp_equipe_disponivel(p_competicao uuid)
returns table (user_id uuid, nome text, email text, papel_academia text)
language sql stable security definer set search_path = public as $$
  select distinct on (m.user_id) m.user_id, nome_da_pessoa(x.academy_id, m.user_id), u.email::text, m.papel::text
  from camp_competicoes x
  join academy_members m on m.academy_id = x.academy_id
  join auth.users u on u.id = m.user_id
  where x.id = p_competicao and camp_e_dono(p_competicao)
  order by m.user_id;
$$;

create or replace function public.camp_adicionar_membro(p_competicao uuid, p_user uuid, p_papel text)
returns text language plpgsql security definer set search_path = public as $$
declare x camp_competicoes; v_nome text; v_email text;
begin
  if p_papel not in ('professor', 'mesario') then raise exception 'Cargo inválido.'; end if;
  select * into x from camp_competicoes where id = p_competicao;
  if x.id is null or not camp_e_dono(p_competicao) then raise exception 'Apenas o organizador da competição pode chamar a equipe.'; end if;
  if p_user = x.owner_id then raise exception 'Essa pessoa já é a organizadora desta competição.'; end if;
  if not exists (select 1 from academy_members where academy_id = x.academy_id and user_id = p_user) then
    raise exception 'Essa pessoa não faz parte da equipe da academia.';
  end if;
  v_nome := nome_da_pessoa(x.academy_id, p_user);
  select email into v_email from auth.users where id = p_user;
  insert into camp_membros (competicao_id, user_id, nome, email, papel)
  values (p_competicao, p_user, v_nome, v_email, p_papel)
  on conflict (competicao_id, user_id) do update set papel = excluded.papel, nome = excluded.nome, email = excluded.email;
  return v_nome;
end $$;

-- ---------------------------------------------------------------- gatilhos
create or replace function public.camp_trg_competicao()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not tem_papel(new.academy_id, papeis_ensino()) then raise exception 'Sem permissão para criar competições nesta academia.'; end if;
    new.status := 'inscricoes'; new.iniciada_em := null; new.finalizada_em := null;
    return new;
  end if;
  if new.academy_id is distinct from old.academy_id or new.owner_id is distinct from old.owner_id then
    raise exception 'Não é permitido mudar a academia ou o organizador da competição.';
  end if;
  if new.status is distinct from old.status and coalesce(current_setting('shiai.mudar_fase', true), '') <> 'sim' then
    raise exception 'Use os botões de iniciar, finalizar ou reabrir a competição.';
  end if;
  return new;
end $$;
drop trigger if exists camp_competicao on public.camp_competicoes;
create trigger camp_competicao before insert or update on public.camp_competicoes for each row execute function public.camp_trg_competicao();

create or replace function public.camp_travar_inscricoes()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_comp uuid; v_status text;
begin
  v_comp := case when tg_op = 'DELETE' then old.competicao_id else new.competicao_id end;
  select status into v_status from camp_competicoes where id = v_comp;
  if v_status is null or v_status = 'inscricoes' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_table_name = 'camp_atletas' and tg_op = 'UPDATE' then
    -- troca de nome do professor ou exclusão de conta mexem só em outros campos
    if to_jsonb(new) - array['cadastrado_por_nome','created_by','aluno_id'] = to_jsonb(old) - array['cadastrado_por_nome','created_by','aluno_id'] then
      return new;
    end if;
  end if;
  raise exception 'A competição já foi iniciada: inscrições, categorias e súmulas ficam trancadas até ela voltar para a fase de inscrições.';
end $$;
drop trigger if exists camp_atletas_trava on public.camp_atletas;
create trigger camp_atletas_trava before insert or update or delete on public.camp_atletas for each row execute function public.camp_travar_inscricoes();
drop trigger if exists camp_categorias_trava on public.camp_categorias;
create trigger camp_categorias_trava before insert or update or delete on public.camp_categorias for each row execute function public.camp_travar_inscricoes();
drop trigger if exists camp_chaves_trava on public.camp_chaves;
create trigger camp_chaves_trava before insert or update or delete on public.camp_chaves for each row execute function public.camp_travar_inscricoes();

create or replace function public.camp_limpar_categoria_atletas()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update camp_atletas set categorias = array_remove(categorias, old.id)
   where competicao_id = old.competicao_id and old.id = any(categorias);
  return old;
end $$;
drop trigger if exists camp_categorias_limpar on public.camp_categorias;
create trigger camp_categorias_limpar after delete on public.camp_categorias for each row execute function public.camp_limpar_categoria_atletas();

create or replace function public.camp_trg_atleta()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.cadastrado_por_nome := nome_da_pessoa((select academy_id from camp_competicoes where id = new.competicao_id), new.created_by);
    if new.aluno_id is not null and not exists (
      select 1 from alunos al join camp_competicoes x on x.academy_id = al.academy_id where al.id = new.aluno_id and x.id = new.competicao_id) then
      raise exception 'Este aluno não é desta academia.';
    end if;
  elsif new.created_by is distinct from old.created_by or new.competicao_id is distinct from old.competicao_id then
    raise exception 'Não é permitido mudar a competição ou o autor do atleta.';
  end if;
  return new;
end $$;
drop trigger if exists camp_atleta on public.camp_atletas;
create trigger camp_atleta before insert or update on public.camp_atletas for each row execute function public.camp_trg_atleta();

-- ---------------------------------------------------------------- RLS
alter table public.camp_competicoes enable row level security;
alter table public.camp_membros enable row level security;
alter table public.camp_categorias enable row level security;
alter table public.camp_atletas enable row level security;
alter table public.camp_chaves enable row level security;
alter table public.camp_mesas enable row level security;
alter table public.camp_lutas enable row level security;

-- (a regra de leitura olha as colunas direto, para funcionar logo depois de criar)
drop policy if exists camp_comp_sel on public.camp_competicoes;
create policy camp_comp_sel on public.camp_competicoes for select using (
  owner_id = auth.uid() or tem_papel(academy_id, papeis_gestao())
  or (tem_papel(academy_id) and exists (select 1 from camp_membros m where m.competicao_id = camp_competicoes.id and m.user_id = auth.uid())));
drop policy if exists camp_comp_ins on public.camp_competicoes;
create policy camp_comp_ins on public.camp_competicoes for insert with check (owner_id = auth.uid() and tem_papel(academy_id, papeis_ensino()));
drop policy if exists camp_comp_upd on public.camp_competicoes;
create policy camp_comp_upd on public.camp_competicoes for update
  using (owner_id = auth.uid() or tem_papel(academy_id, papeis_gestao()))
  with check (owner_id = auth.uid() or tem_papel(academy_id, papeis_gestao()));
drop policy if exists camp_comp_del on public.camp_competicoes;
create policy camp_comp_del on public.camp_competicoes for delete using (owner_id = auth.uid() or tem_papel(academy_id, papeis_gestao()));

drop policy if exists camp_membros_sel on public.camp_membros;
create policy camp_membros_sel on public.camp_membros for select using (user_id = auth.uid() or camp_e_dono(competicao_id));
drop policy if exists camp_membros_upd on public.camp_membros;
create policy camp_membros_upd on public.camp_membros for update using (camp_e_dono(competicao_id)) with check (camp_e_dono(competicao_id));
drop policy if exists camp_membros_del on public.camp_membros;
create policy camp_membros_del on public.camp_membros for delete using (user_id = auth.uid() or camp_e_dono(competicao_id));

drop policy if exists camp_cat_sel on public.camp_categorias;
create policy camp_cat_sel on public.camp_categorias for select using (camp_e_membro(competicao_id));
drop policy if exists camp_cat_dono on public.camp_categorias;
create policy camp_cat_dono on public.camp_categorias for all using (camp_e_dono(competicao_id)) with check (camp_e_dono(competicao_id));

drop policy if exists camp_atl_sel on public.camp_atletas;
create policy camp_atl_sel on public.camp_atletas for select
  using (camp_e_dono(competicao_id) or (created_by = auth.uid() and camp_e_professor(competicao_id)));
drop policy if exists camp_atl_ins on public.camp_atletas;
create policy camp_atl_ins on public.camp_atletas for insert with check (created_by = auth.uid() and camp_e_professor(competicao_id));
drop policy if exists camp_atl_upd on public.camp_atletas;
create policy camp_atl_upd on public.camp_atletas for update
  using (camp_e_dono(competicao_id) or (created_by = auth.uid() and camp_e_professor(competicao_id)))
  with check (camp_e_professor(competicao_id));
drop policy if exists camp_atl_del on public.camp_atletas;
create policy camp_atl_del on public.camp_atletas for delete
  using (camp_e_dono(competicao_id) or (created_by = auth.uid() and camp_e_professor(competicao_id)));

drop policy if exists camp_chaves_dono on public.camp_chaves;
create policy camp_chaves_dono on public.camp_chaves for all using (camp_e_dono(competicao_id)) with check (camp_e_dono(competicao_id));
drop policy if exists camp_chaves_equipe on public.camp_chaves;
create policy camp_chaves_equipe on public.camp_chaves for select using (camp_e_membro(competicao_id) and camp_status_da(competicao_id) <> 'inscricoes');

drop policy if exists camp_mesas_sel on public.camp_mesas;
create policy camp_mesas_sel on public.camp_mesas for select using (camp_e_membro(competicao_id));
drop policy if exists camp_lutas_sel on public.camp_lutas;
create policy camp_lutas_sel on public.camp_lutas for select using (camp_e_membro(competicao_id));

grant select, insert, update, delete on public.camp_competicoes, public.camp_membros, public.camp_categorias,
  public.camp_atletas, public.camp_chaves, public.camp_mesas, public.camp_lutas to authenticated;
revoke all on public.camp_competicoes, public.camp_membros, public.camp_categorias,
  public.camp_atletas, public.camp_chaves, public.camp_mesas, public.camp_lutas from anon;

do $$
declare f text;
begin
  foreach f in array array[
    'camp_reservar_categoria(uuid, text, boolean)',
    'camp_registrar_luta(uuid, text, integer, text, text, jsonb, jsonb, text, text, jsonb, text)',
    'camp_apagar_lutas(uuid, text[])', 'camp_concluir_categoria(uuid, jsonb)', 'camp_liberar_categoria(uuid)',
    'camp_reabrir_categoria(uuid)', 'camp_mudar_fase(uuid, text)', 'camp_equipe_disponivel(uuid)',
    'camp_adicionar_membro(uuid, uuid, text)', 'camp_papel_na(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['camp_mesas','camp_lutas'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

select 'Instalação concluída! Agora abra o sistema e crie sua conta.' as resultado;
