-- Teste de ponta a ponta (rodar num banco com stubs.sql + migrations 01–05)
\set ON_ERROR_STOP 1
\pset footer off

insert into auth.users values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'dono@academia-a.com'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'dono@academia-b.com'),
  ('cccccccc-0000-0000-0000-000000000003', 'prof@academia-a.com'),
  ('dddddddd-0000-0000-0000-000000000004', 'fin@academia-a.com');

create temp table ctx (k text primary key, v uuid);
grant all on ctx to public;

-- ---------- 1. Dono A cria academia e 2 dojôs
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into ctx select 'acad_a', public.criar_academia('Academia Bushido Karatê');
insert into public.dojos (academy_id, nome, slug, cidade, uf) select v, 'Dojô Centro', 'centro', 'Campinas', 'SP' from ctx where k='acad_a';
insert into public.dojos (academy_id, nome, slug, cidade, uf) select v, 'Dojô Bairro', 'bairro', 'Campinas', 'SP' from ctx where k='acad_a';
insert into ctx select 'dojo1', id from dojos where slug='centro';
insert into ctx select 'dojo2', id from dojos where slug='bairro';
select '1. seeds' t, (select count(*) from graduacoes) graduacoes, (select count(*) from modelos_mensagem) modelos_msg,
       (select count(*) from modelos_contrato) modelos_contrato, (select papel from minhas_academias()) papel;

-- Equipe: professor só do Dojô Bairro, financeiro da academia toda
reset role;
insert into academy_members (academy_id, user_id, papel, dojo_id)
  select (select v from ctx where k='acad_a'), 'cccccccc-0000-0000-0000-000000000003', 'professor', (select v from ctx where k='dojo2');
insert into academy_members (academy_id, user_id, papel)
  select (select v from ctx where k='acad_a'), 'dddddddd-0000-0000-0000-000000000004', 'financeiro';
insert into planos (academy_id, nome, valor_mensal) select v, 'Infantil 2x', 150 from ctx where k='acad_a';
insert into ctx select 'plano', id from planos;

-- ---------- 2. Dono B cria outra academia e não enxerga A
set role authenticated; set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
insert into ctx select 'acad_b', public.criar_academia('Academia Shotokan Sul');
select '2. isolamento B' t, (select count(*) from academies) academias_visiveis, (select count(*) from dojos) dojos_visiveis,
       (select count(*) from graduacoes) graduacoes_visiveis;

-- ---------- 3. Ficha online (anônimo) — fluxo clássico (assinatura depois)
reset role; update academies set assinatura_na_ficha = false;
reset role; set role anon; reset request.jwt.claim.sub;
do $$ begin perform count(*) from public.dojos; raise exception 'deveria falhar'; exception when insufficient_privilege then raise notice '3. visitante não lê tabelas'; end $$;
reset role;
create temp table tok as select token_matricula from dojos where slug='centro';
grant select on tok to anon;
set role anon;
select '3. dojo_publico' t, * from public.dojo_publico((select token_matricula from tok));

do $$ begin
  perform public.enviar_ficha_matricula((select token_matricula from tok),
    '{"nome":"Joãozinho Silva","data_nascimento":"2016-05-10"}', null, true);
  raise exception 'deveria falhar';
exception when others then raise notice '3a. menor sem responsável bloqueado: %', sqlerrm; end $$;

do $$ begin
  perform public.enviar_ficha_matricula((select token_matricula from tok),
    '{"nome":"Joãozinho Silva","data_nascimento":"2016-05-10"}', '{"nome":"Maria Silva","cpf":"111.111.111-11","telefone":"19999990000"}', true);
  raise exception 'deveria falhar';
exception when others then raise notice '3b. CPF inválido bloqueado: %', sqlerrm; end $$;

select '3c. protocolo' t, public.enviar_ficha_matricula((select token_matricula from tok),
  '{"nome":"Joãozinho Silva","data_nascimento":"2016-05-10","cpf":"291.417.776-38","sexo":"M","cep":"13010-000","logradouro":"Rua A","numero":"10","bairro":"Centro","cidade":"Campinas","uf":"sp","graduacao_id":"ignorado"}',
  '{"nome":"Maria Silva","cpf":"317.066.907-97","telefone":"(19) 99999-0000","email":"Maria@Email.com","parentesco":"mãe"}', true) is not null as ok;
do $$ begin perform count(*) from public.alunos; raise exception 'deveria falhar'; exception when insufficient_privilege then raise notice '3d. visitante não lê alunos'; end $$;

-- ---------- 4. Dono A aprova e gera contrato
reset role; set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into ctx select 'mat', id from matriculas;
select '4. aluno pendente' t, nome, idade, cpf, uf, status, graduacao_nome, responsavel_nome, responsavel_telefone from v_alunos;
insert into ctx select 'contrato', public.aprovar_matricula((select v from ctx where k='mat'), (select v from ctx where k='plano'),
   null, 10, 'boleto', (select id from graduacoes where ordem=1), 'zapsign');
select '4. contrato' t, status, signatario_nome, left(regexp_replace(conteudo_renderizado, '\s+', ' ', 'g'), 160) trecho,
       conteudo_renderizado like '%{{%' as sobrou_variavel from contratos;
select '4. contrato contém' t, conteudo_renderizado like '%R$ 150,00%' valor, conteudo_renderizado like '%317.066.907-97%' cpf_resp from contratos;

-- edge function preencheu o link do ZapSign (backend, sem usuário)
reset role; reset request.jwt.claim.sub;
update contratos set status='enviado', sign_url='https://app.zapsign.co/verificar/abc', external_token='doc123';
-- webhook: assinado
update contratos set status='assinado' where external_token='doc123';
select '4. após assinatura' t, m.status matricula, a.status aluno, m.data_inicio is not null inicio from matriculas m join alunos a on a.id=m.aluno_id;

-- ---------- 5. Mensalidades
select '5. gera' t, gerar_mensalidades(null, '2026-12-01') geradas, gerar_mensalidades(null, '2026-12-01') de_novo;
select '5. gera jan' t, gerar_mensalidades(null, '2027-01-01');
insert into ctx select 'cob_dez', id from cobrancas where competencia='2026-12-01';
insert into ctx select 'cob_jan', id from cobrancas where competencia='2027-01-01';
select '5. situação' t, competencia, vencimento, situacao, dias_atraso, valor, valor_atualizado_hoje from v_cobrancas order by competencia;

-- gateway emitiu o boleto de janeiro
update cobrancas set gateway='asaas', gateway_id='pay_1', boleto_url='https://asaas/boleto/1', fatura_url='https://asaas/i/1'
 where id=(select v from ctx where k='cob_jan');

-- ---------- 6. Financeiro registra pagamento em espécie da de dezembro (vencida)
set role authenticated; set request.jwt.claim.sub = 'dddddddd-0000-0000-0000-000000000004';
select '6. financeiro vê' t, count(*) cobrancas from v_cobrancas;
select public.registrar_pagamento((select v from ctx where k='cob_dez'), 'dinheiro', null, null, 'Pago na secretaria');
select '6. após baixa' t, competencia, situacao, valor_pago, forma_pagamento, baixa_origem from v_cobrancas order by competencia;
select '6. caixa' t, tipo, categoria, valor, forma from lancamentos;
select '6. resumo' t, mes, previsto, recebido, recebido_especie, a_receber_no_prazo, inadimplente from v_resumo_financeiro order by mes;
select '6. aluno' t, situacao_geral, cobrancas_pendentes, cobrancas_no_prazo from v_alunos_financeiro;

-- webhook do gateway paga a de janeiro
reset role; set role service_role;
select '6. webhook' t, baixar_cobranca_gateway('pay_1', 150, '2027-01-05', 'pix', 'RECEIVED') is not null ok;

-- ---------- 7. Professor do outro dojô / isolamento financeiro
reset role; set role authenticated; set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000003';
select '7. professor (Dojô Bairro)' t, (select count(*) from alunos) alunos_dojo_centro, (select count(*) from cobrancas) cobrancas,
       (select count(*) from dojos) dojos_visiveis;
do $$ begin
  perform public.registrar_pagamento((select v from ctx where k='cob_dez'));
  raise exception 'deveria falhar';
exception when others then raise notice '7. professor não dá baixa: %', sqlerrm; end $$;

-- ---------- 8. Fila de WhatsApp
reset role;
select '8. fila' t, gatilho, telefone, status, left(texto, 90) texto from mensagens_whatsapp order by created_at;
-- régua: cobrança avulsa vencendo em 3 dias
insert into cobrancas (academy_id, dojo_id, aluno_id, responsavel_id, tipo, descricao, vencimento, valor, forma_cobranca)
select academy_id, dojo_id, aluno_id, responsavel_financeiro_id, 'exame_faixa', 'Exame de faixa', current_date + 3, 80, 'pix' from matriculas;
select '8. régua' t, agendar_lembretes_cobranca() enfileiradas, agendar_lembretes_cobranca() de_novo;
set role service_role;
select '8. worker pega' t, count(*) from pegar_mensagens_pendentes(10);
select marcar_mensagem(id, true, 'wamid.1') from mensagens_whatsapp where status='enviando';
reset role;
select '8. status' t, status, count(*) from mensagens_whatsapp group by status;

-- ---------- 9. Ranking (modelo ASDOKS)
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select '9. tipos padrão' t, count(*) from ranking_tipos_competicao;
insert into professores (academy_id, nome) select v, 'Sensei Carlos' from ctx where k='acad_a';
insert into aluno_professores (aluno_id, professor_id, academy_id) select a.id, p.id, a.academy_id from alunos a, professores p;
insert into ranking_competicoes (academy_id, nome, data, local, tipo_id)
select v, 'Copa Campinas', '2026-11-20', 'Campinas', (select id from ranking_tipos_competicao where nome like 'Copas%') from ctx where k='acad_a';
insert into ranking_competicoes (academy_id, nome, data, local, tipo_id)
select v, 'Paulista', '2026-12-05', 'SP', (select id from ranking_tipos_competicao where nome like '%Estaduais') from ctx where k='acad_a';
-- inscrições e colocações
select '9. salvar' t, ranking_salvar_resultados(c.id, 'inscricao', jsonb_build_array(jsonb_build_object('aluno_id', a.id, 'inscrito', true)))
  from ranking_competicoes c, alunos a;
select ranking_salvar_resultados((select id from ranking_competicoes where nome='Copa Campinas'), 'kata_individual',
  jsonb_build_array(jsonb_build_object('aluno_id', (select id from alunos), 'colocacao', 'ouro')));
select ranking_salvar_resultados((select id from ranking_competicoes where nome='Paulista'), 'kumite_individual',
  jsonb_build_array(jsonb_build_object('aluno_id', (select id from alunos), 'colocacao', 'bronze')));
-- esperado: Copa 25 + 50  |  Paulista 45 + 25  => 145
select '9. ranking geral' t, posicao, nome, idade, categoria, graduacao_nome, pontos, competicoes, ouros, bronzes from ranking_geral((select v from ctx where k='acad_a'));
select '9. só kata' t, pontos from ranking_geral((select v from ctx where k='acad_a'), p_modalidade => 'kata_individual');
select '9. categoria errada' t, count(*) from ranking_geral((select v from ctx where k='acad_a'), p_categoria => 'senior_a');
select '9. professores' t, nome, alunos, pontos from ranking_professores((select v from ctx where k='acad_a'));
-- desmarcar colocação remove o resultado
select ranking_salvar_resultados((select id from ranking_competicoes where nome='Paulista'), 'kumite_individual',
  jsonb_build_array(jsonb_build_object('aluno_id', (select id from alunos), 'colocacao', '')));
select '9. após remover bronze' t, pontos from ranking_geral((select v from ctx where k='acad_a'));
-- ranking público: desligado → vazio; ligado → nome abreviado
reset role; create temp table slug_pub as select slug from academies where nome like '%Bushido%'; grant select on slug_pub to anon; set role anon;
select '9. público desligado' t, count(*) from ranking_publico((select slug from slug_pub));
reset role; update academies set ranking_publico = true; set role anon;
select '9. público' t, nome, categoria, pontos, posicao from ranking_publico((select slug from slug_pub));
reset role;

-- ---------- 10. Storage e integrações
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into storage.objects (bucket_id, name) select 'fotos-alunos', v || '/foto.jpg' from ctx where k='acad_a';
do $$ begin
  insert into storage.objects (bucket_id, name) select 'fotos-alunos', v || '/foto.jpg' from ctx where k='acad_b';
  raise exception 'deveria falhar';
exception when insufficient_privilege then raise notice '10. upload em academia alheia bloqueado'; end $$;
select '10. integração' t, salvar_integracao((select v from ctx where k='acad_a'), 'pagamento', 'asaas', '{"sandbox":true}', 'chave_secreta') is not null ok;
select '10. dono lê segredo?' t, (select count(*) from integracoes) linhas, (select count(*) from integracoes where segredo_id is not null) com_ref;
reset role; set role service_role;
select '10. edge lê' t, provedor, config, segredo from obter_integracao((select v from ctx where k='acad_a'), 'pagamento');
reset role; set role authenticated;
do $$ begin
  perform * from obter_integracao((select v from ctx where k='acad_a'), 'pagamento');
  raise exception 'deveria falhar';
exception when insufficient_privilege then raise notice '10. usuário comum não lê segredo'; end $$;
reset role;
-- ---------- 11. Assinatura no ato da matrícula
reset role; reset request.jwt.claim.sub;
update academies set assinatura_na_ficha = true, exigir_selfie = true where nome like '%Bushido%';
create temp table pl as select id from planos limit 1; grant select on pl to anon;
set role anon;
select '11. dojo_publico c/ planos' t, assinatura_na_ficha, exigir_selfie, jsonb_array_length(planos) planos from dojo_publico((select token_matricula from tok));
select '11. prévia' t, left(regexp_replace(previa_contrato_ficha((select token_matricula from tok),
  '{"nome":"Pedro Souza","data_nascimento":"2012-01-15","cep":"13010000","logradouro":"Rua B","numero":"5","cidade":"Campinas","uf":"SP"}',
  '{"nome":"Ana Souza","cpf":"06360837722","telefone":"19977776666"}', (select id from pl)), '\s+', ' ', 'g'), 120) trecho;
do $$ begin
  perform enviar_ficha_matricula((select token_matricula from tok),
    '{"nome":"Pedro Souza","data_nascimento":"2012-01-15"}', '{"nome":"Ana Souza","cpf":"06360837722","telefone":"19977776666"}', true);
  raise exception 'deveria falhar';
exception when others then raise notice '11a. sem plano/assinatura bloqueado: %', sqlerrm; end $$;
do $$ begin
  perform enviar_ficha_matricula((select token_matricula from tok),
    '{"nome":"Pedro Souza","data_nascimento":"2012-01-15"}', '{"nome":"Ana Souza","cpf":"06360837722","telefone":"19977776666"}', true,
    (select id from pl), 'data:image/png;base64,AAAA', null);
  raise exception 'deveria falhar';
exception when others then raise notice '11b. sem selfie bloqueado: %', sqlerrm; end $$;
select '11c. ficha assinada' t, enviar_ficha_matricula((select token_matricula from tok),
  '{"nome":"Pedro Souza","data_nascimento":"2012-01-15","cep":"13010000","logradouro":"Rua B","numero":"5","cidade":"Campinas","uf":"SP"}',
  '{"nome":"Ana Souza","cpf":"06360837722","telefone":"19977776666","parentesco":"mãe"}', true,
  (select id from pl), 'data:image/png;base64,iVBORw0KGgo=', 'data:image/jpeg;base64,/9j/4AAQ') is not null ok;
reset role;
select '11d. contrato' t, c.status, c.provedor, length(c.hash_conteudo) hash, c.assinatura_imagem is not null assinatura, c.selfie_imagem is not null selfie,
       m.status matricula, m.valor_mensal, m.dia_vencimento
  from contratos c join matriculas m on m.id = c.matricula_id join alunos a on a.id = m.aluno_id where a.nome = 'Pedro Souza';
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select '11e. aprovar' t, aprovar_matricula((select m.id from matriculas m join alunos a on a.id=m.aluno_id where a.nome='Pedro Souza'),
  null, null, null, 'boleto', (select id from graduacoes where ordem=1 limit 1)) is not null ok;
select '11f. após aprovar' t, m.status, a.status aluno, (select count(*) from contratos c where c.matricula_id = m.id) contratos
  from matriculas m join alunos a on a.id = m.aluno_id where a.nome = 'Pedro Souza';
reset role;

-- ---------- 12. Selfie pelo celular (QR Code)
set role anon;
create temp table if not exists x (id uuid);
select '12. cria sessão' t, criar_sessao_selfie((select token_matricula from tok), 'Ana Souza') is not null ok;
do $$ declare v uuid; f text; begin
  v := criar_sessao_selfie((select token_matricula from tok), 'Ana Souza');
  if buscar_selfie_sessao(v) is not null then raise exception 'não devia ter foto ainda'; end if;
  if (select situacao from info_sessao_selfie(v)) <> 'aguardando' then raise exception 'situação errada'; end if;
  perform enviar_selfie_sessao(v, 'data:image/jpeg;base64,/9j/AAAA');
  f := buscar_selfie_sessao(v);
  if f is null then raise exception 'foto não chegou'; end if;
  if (select situacao from info_sessao_selfie(v)) <> 'enviada' then raise exception 'situação errada 2'; end if;
  raise notice '12. foto do celular chegou no computador: %', left(f, 30);
  begin perform enviar_selfie_sessao(gen_random_uuid(), 'data:image/jpeg;base64,/9j/'); raise exception 'x';
  exception when others then raise notice '12. código inválido recusado: %', sqlerrm; end;
end $$;
do $$ begin perform count(*) from selfie_sessoes; raise exception 'deveria falhar';
exception when insufficient_privilege then raise notice '12. visitante não lê a tabela de selfies'; end $$;
reset role;

select 'FIM' t, 'todos os testes passaram' resultado;
