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
