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
