alter table public.planos
  add column if not exists periodicidade_meses smallint not null default 1
  check (periodicidade_meses in (1, 2, 3, 4, 6, 12));

alter table public.matriculas
  add column if not exists periodicidade_meses smallint not null default 1
    check (periodicidade_meses in (1, 2, 3, 4, 6, 12)),
  add column if not exists bolsa_percentual numeric(5,2) not null default 0
    check (bolsa_percentual between 0 and 100),
  add column if not exists bolsa_motivo text,
  add column if not exists bolsa_ate date;

create or replace function public.nome_periodicidade(p_meses int)
returns text language sql immutable as $$
  select case p_meses when 1 then 'mensal' when 2 then 'bimestral' when 3 then 'trimestral'
                      when 4 then 'quadrimestral' when 6 then 'semestral' when 12 then 'anual' end
$$;

create or replace function public.nome_cobranca_periodo(p_meses int)
returns text language sql immutable as $$
  select case p_meses when 1 then 'Mensalidade' when 2 then 'Bimestralidade' when 3 then 'Trimestralidade'
                      when 4 then 'Quadrimestralidade' when 6 then 'Semestralidade' when 12 then 'Anuidade' end
$$;

create or replace function public.trg_matricula_periodicidade()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.plano_id is not null and (tg_op = 'INSERT' or new.plano_id is distinct from old.plano_id) then
    select periodicidade_meses into new.periodicidade_meses from planos where id = new.plano_id;
  end if;
  return new;
end $$;
drop trigger if exists trg_matriculas_periodicidade on public.matriculas;
create trigger trg_matriculas_periodicidade before insert or update of plano_id on public.matriculas
  for each row execute function public.trg_matricula_periodicidade();

update public.matriculas m set periodicidade_meses = p.periodicidade_meses
  from public.planos p where p.id = m.plano_id and m.periodicidade_meses <> p.periodicidade_meses;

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
                         descricao, competencia, vencimento, valor, desconto, forma_cobranca)
  select m.academy_id, m.dojo_id, m.id, m.aluno_id, m.responsavel_financeiro_id, 'mensalidade',
         nome_cobranca_periodo(m.periodicidade_meses) || ' ' || to_char(v_comp, 'MM/YYYY') || ' — ' || a.nome
           || case when b.ativa then ' (bolsa ' || trim_scale(m.bolsa_percentual)::text || '%)' else '' end,
         v_comp,
         make_date(extract(year from v_comp)::int, extract(month from v_comp)::int, m.dia_vencimento),
         m.valor_mensal,
         case when b.ativa then round(m.valor_mensal * m.bolsa_percentual / 100, 2) else 0 end,
         m.forma_cobranca
  from matriculas m
  join alunos a on a.id = m.aluno_id
  cross join lateral (
    select m.bolsa_percentual > 0 and (m.bolsa_ate is null or v_comp <= m.bolsa_ate) as ativa,
           date_trunc('month', coalesce(m.data_inicio, m.created_at::date))::date as inicio
  ) b
  where m.status = 'ativa'
    and m.valor_mensal > 0
    and (p_academy is null or m.academy_id = p_academy)
    and b.inicio <= v_comp
    and ((extract(year from v_comp) - extract(year from b.inicio)) * 12
         + extract(month from v_comp) - extract(month from b.inicio))::int % m.periodicidade_meses = 0
    and not (b.ativa and m.bolsa_percentual >= 100)
  on conflict do nothing;

  get diagnostics v_qtd = row_count;
  return v_qtd;
end $$;

create or replace view public.v_alunos with (security_invoker = true) as
select
  a.id, a.academy_id, a.dojo_id, d.nome as dojo_nome,
  a.nome, a.data_nascimento, public.idade(a.data_nascimento) as idade,
  a.cpf, a.sexo, a.telefone, a.email, a.cidade, a.uf,
  a.graduacao_id, g.nome as graduacao_nome, g.cor_hex as graduacao_cor, g.ordem as graduacao_ordem,
  a.foto_path, a.status,
  m.id as matricula_id, m.status as matricula_status, m.valor_mensal, m.dia_vencimento,
  r.id as responsavel_id, r.nome as responsavel_nome, r.telefone as responsavel_telefone,
  a.created_at,
  m.periodicidade_meses, m.bolsa_percentual
from public.alunos a
join public.dojos d on d.id = a.dojo_id
left join public.graduacoes g on g.id = a.graduacao_id
left join lateral (
  select * from public.matriculas mm
  where mm.aluno_id = a.id and mm.status <> 'cancelada'
  order by mm.created_at desc limit 1
) m on true
left join public.responsaveis r on r.id = m.responsavel_financeiro_id;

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
    'periodicidade', coalesce(nome_periodicidade(p.periodicidade_meses), 'mensal'),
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

drop function if exists public.dojo_publico(uuid);
create function public.dojo_publico(p_token uuid)
returns table (academia_nome text, academia_logo text, dojo_nome text, cidade text, uf text,
               assinatura_na_ficha boolean, exigir_selfie boolean, dia_vencimento int, planos jsonb)
language sql stable security definer set search_path = public as $$
  select a.nome, a.logo_path, d.nome, d.cidade, d.uf, a.assinatura_na_ficha, a.exigir_selfie, a.dia_vencimento_padrao,
         (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome, 'valor_mensal', p.valor_mensal,
                                                       'taxa_matricula', p.taxa_matricula,
                                                       'periodicidade_meses', p.periodicidade_meses) order by p.valor_mensal), '[]')
            from planos p where p.academy_id = a.id and p.ativo and (p.dojo_id is null or p.dojo_id = d.id))
  from dojos d join academies a on a.id = d.academy_id
  where d.token_matricula = p_token and d.ativo and d.matricula_online_ativa
$$;
grant execute on function public.dojo_publico(uuid) to anon, authenticated;

create or replace function public.cadastrar_aluno(
  p_dojo uuid, p_aluno jsonb, p_responsavel jsonb default null, p_matricula jsonb default '{}')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  d public.dojos; ac public.academies; pl public.planos;
  v_aluno_id uuid; v_resp_id uuid; v_mat_id uuid; v_grad uuid;
  v_nasc date; v_cpf_aluno text; v_cpf_resp text; v_parentesco text; v_texto text;
  v_bolsa numeric := coalesce(nullif(p_matricula ->> 'bolsa_percentual', '')::numeric, 0);
  v_valor numeric; v_periodo int; v_dia int; v_inicio date;
begin
  select * into d from dojos where id = p_dojo;
  if d.id is null or not acessa_dojo(d.academy_id, d.id, papeis_ensino()) then
    raise exception 'Dojô não encontrado ou sem permissão';
  end if;
  select * into ac from academies where id = d.academy_id;

  v_nasc := nullif(p_aluno ->> 'data_nascimento', '')::date;
  v_cpf_aluno := so_digitos(p_aluno ->> 'cpf');
  if coalesce(trim(p_aluno ->> 'nome'), '') = '' or v_nasc is null then
    raise exception 'Nome e data de nascimento do aluno são obrigatórios';
  end if;
  if v_cpf_aluno is not null and not cpf_valido(v_cpf_aluno) then raise exception 'CPF do aluno inválido'; end if;
  if v_cpf_aluno is not null and exists (select 1 from alunos where academy_id = d.academy_id and cpf = v_cpf_aluno) then
    raise exception 'Já existe um aluno com este CPF';
  end if;

  if p_responsavel is null or p_responsavel = '{}'::jsonb then
    if idade(v_nasc) < 18 then raise exception 'Aluno menor de idade: informe o responsável financeiro'; end if;
    p_responsavel := jsonb_build_object('nome', p_aluno ->> 'nome', 'cpf', v_cpf_aluno,
                       'telefone', p_aluno ->> 'telefone', 'email', p_aluno ->> 'email');
    v_parentesco := 'próprio aluno';
  else
    v_parentesco := nullif(p_responsavel ->> 'parentesco', '');
  end if;
  v_cpf_resp := so_digitos(p_responsavel ->> 'cpf');
  if v_cpf_resp is null or not cpf_valido(v_cpf_resp) then
    raise exception '%', case when v_parentesco = 'próprio aluno' then 'Informe um CPF válido do aluno para as cobranças' else 'CPF do responsável inválido' end;
  end if;
  if coalesce(length(so_digitos(p_responsavel ->> 'telefone')), 0) < 10 then
    raise exception 'Informe o WhatsApp com DDD de quem recebe as cobranças';
  end if;

  if v_bolsa < 0 or v_bolsa > 100 then raise exception 'Percentual da bolsa deve ficar entre 0 e 100'; end if;
  if nullif(p_matricula ->> 'plano_id', '') is not null then
    select * into pl from planos where id = (p_matricula ->> 'plano_id')::uuid and academy_id = d.academy_id;
    if pl.id is null then raise exception 'Plano não encontrado'; end if;
  end if;
  v_valor := coalesce(nullif(p_matricula ->> 'valor', '')::numeric, pl.valor_mensal, 0);
  v_periodo := coalesce(pl.periodicidade_meses, nullif(p_matricula ->> 'periodicidade_meses', '')::int, 1);
  v_dia := coalesce(nullif(p_matricula ->> 'dia_vencimento', '')::int, ac.dia_vencimento_padrao);
  v_inicio := coalesce(nullif(p_matricula ->> 'data_inicio', '')::date, hoje_academia(d.academy_id));
  if v_valor < 0 then raise exception 'Valor inválido'; end if;
  if v_valor = 0 and v_bolsa < 100 then raise exception 'Escolha um plano ou informe o valor da cobrança'; end if;
  if v_bolsa > 0 and coalesce(trim(p_matricula ->> 'bolsa_motivo'), '') = '' then
    raise exception 'Informe o motivo da bolsa';
  end if;

  v_grad := coalesce(nullif(p_matricula ->> 'graduacao_id', '')::uuid,
    (select id from graduacoes where academy_id = d.academy_id and ativo order by ordem limit 1));

  insert into alunos (academy_id, dojo_id, nome, data_nascimento, cpf, sexo, telefone, email,
                      cep, logradouro, numero, complemento, bairro, cidade, uf, observacoes_saude, status)
  values (d.academy_id, d.id, trim(p_aluno ->> 'nome'), v_nasc, v_cpf_aluno, nullif(p_aluno ->> 'sexo', ''),
          nullif(so_digitos(p_aluno ->> 'telefone'), ''), nullif(p_aluno ->> 'email', ''), so_digitos(p_aluno ->> 'cep'),
          p_aluno ->> 'logradouro', p_aluno ->> 'numero', p_aluno ->> 'complemento', p_aluno ->> 'bairro',
          p_aluno ->> 'cidade', nullif(upper(p_aluno ->> 'uf'), ''), p_aluno ->> 'observacoes_saude', 'ativo')
  returning id into v_aluno_id;

  if v_grad is not null then
    insert into historico_graduacoes (academy_id, aluno_id, graduacao_id, data_exame, observacao, registrado_por)
    values (d.academy_id, v_aluno_id, v_grad, hoje_academia(d.academy_id), 'Faixa inicial (matrícula)', auth.uid());
  end if;

  select id into v_resp_id from responsaveis where academy_id = d.academy_id and cpf = v_cpf_resp;
  if v_resp_id is null then
    insert into responsaveis (academy_id, nome, cpf, telefone, email)
    values (d.academy_id, trim(p_responsavel ->> 'nome'), v_cpf_resp, so_digitos(p_responsavel ->> 'telefone'),
            nullif(p_responsavel ->> 'email', ''))
    returning id into v_resp_id;
  end if;

  insert into aluno_responsaveis (aluno_id, responsavel_id, academy_id, parentesco, responsavel_financeiro)
  values (v_aluno_id, v_resp_id, d.academy_id, v_parentesco, true);

  insert into matriculas (academy_id, dojo_id, aluno_id, responsavel_financeiro_id, status, origem,
                          plano_id, valor_mensal, periodicidade_meses, dia_vencimento, forma_cobranca, data_inicio,
                          bolsa_percentual, bolsa_motivo, bolsa_ate, observacoes,
                          ficha_original, aprovado_por, aprovado_em)
  values (d.academy_id, d.id, v_aluno_id, v_resp_id, 'ativa', 'manual',
          pl.id, v_valor, v_periodo, v_dia,
          coalesce(nullif(p_matricula ->> 'forma_cobranca', ''), 'boleto')::public.forma_pagamento, v_inicio,
          v_bolsa, nullif(trim(p_matricula ->> 'bolsa_motivo'), ''), nullif(p_matricula ->> 'bolsa_ate', '')::date,
          nullif(p_matricula ->> 'observacoes', ''),
          jsonb_build_object('aluno', p_aluno, 'responsavel', p_responsavel, 'matricula', p_matricula),
          auth.uid(), now())
  returning id into v_mat_id;

  if coalesce((p_matricula ->> 'contrato_papel')::boolean, false) then
    v_texto := coalesce(preenche_variaveis(
      (select conteudo_markdown from modelos_contrato where academy_id = d.academy_id and padrao and ativo),
      contrato_vars_ficha(d.id, p_aluno, p_responsavel, pl.id)), 'Contrato de matrícula assinado em papel na secretaria.');
    insert into contratos (academy_id, matricula_id, conteudo_renderizado, status, provedor,
                           signatario_nome, signatario_cpf, signatario_email, signatario_telefone,
                           assinado_em, evidencias)
    values (d.academy_id, v_mat_id, v_texto, 'assinado', 'presencial',
            trim(p_responsavel ->> 'nome'), v_cpf_resp, nullif(p_responsavel ->> 'email', ''), so_digitos(p_responsavel ->> 'telefone'),
            now(), jsonb_build_object('metodo', 'contrato assinado em papel na secretaria', 'registrado_por', auth.uid()));
  end if;

  return v_aluno_id;
end $$;
revoke execute on function public.cadastrar_aluno(uuid, jsonb, jsonb, jsonb) from public, anon;
grant  execute on function public.cadastrar_aluno(uuid, jsonb, jsonb, jsonb) to authenticated;

alter table public.documentos drop constraint if exists documentos_tipo_check;
alter table public.documentos add constraint documentos_tipo_check
  check (tipo in ('contrato_pagamento', 'ficha_assinada', 'atestado', 'documento_identidade', 'comprovante_bolsa', 'outro'));
