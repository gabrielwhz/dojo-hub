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
