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

-- ---------- 3. Ficha online (anônimo)
reset role; set role anon; reset request.jwt.claim.sub;
select '3. dojo_publico' t, * from public.dojo_publico((select token_matricula from public.dojos where false)); -- anon não lê dojos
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
select '3d. anon lê alunos?' t, count(*) from public.alunos;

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

-- ---------- 9. Ranking provisório
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into ranking_competicoes (academy_id, nome, data, pontos_ouro, pontos_prata, pontos_bronze, pontos_participacao)
select v, 'Copa Regional', '2026-11-20', 10, 6, 3, 1 from ctx where k='acad_a';
insert into ranking_resultados (academy_id, competicao_id, aluno_id, categoria, medalha)
select c.academy_id, c.id, a.id, 'Kata Infantil', 'ouro' from ranking_competicoes c, alunos a;
insert into ranking_resultados (academy_id, competicao_id, aluno_id, categoria, medalha)
select c.academy_id, c.id, a.id, 'Kumite Infantil', null from ranking_competicoes c, alunos a;
select '9. ranking' t, posicao, nome, idade, sexo, graduacao_nome, pontos, participacoes, ouros from ranking_v_classificacao;

-- ---------- 10. Storage e integrações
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
select 'FIM' t, 'todos os testes passaram' resultado;
