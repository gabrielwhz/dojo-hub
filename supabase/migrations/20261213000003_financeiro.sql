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
