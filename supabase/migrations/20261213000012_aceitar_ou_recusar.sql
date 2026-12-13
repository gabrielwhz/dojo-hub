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
