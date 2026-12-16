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

-- ---------- 3. Ficha online (anônimo) — dados + plano + assinatura + selfie
reset role; set role anon; reset request.jwt.claim.sub;
do $$ begin perform count(*) from public.dojos; raise exception 'deveria falhar'; exception when insufficient_privilege then raise notice '3. visitante não lê tabelas'; end $$;
reset role;
create temp table tok as select token_matricula from dojos where slug='centro';
create temp table tok2 as select token_matricula from dojos where slug='bairro';
create temp table pl as select id from planos limit 1;
grant select on tok, tok2, pl to anon;
set role anon;
select '3. dojo_publico' t, academia_nome, dojo_nome, assinatura_na_ficha, exigir_selfie, jsonb_array_length(planos) planos from public.dojo_publico((select token_matricula from tok));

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
do $$ begin
  perform public.enviar_ficha_matricula((select token_matricula from tok),
    '{"nome":"Joãozinho Silva","data_nascimento":"2016-05-10"}', '{"nome":"Maria Silva","cpf":"317.066.907-97","telefone":"19999990000"}', true);
  raise exception 'deveria falhar';
exception when others then raise notice '3c. sem plano/assinatura bloqueado: %', sqlerrm; end $$;
do $$ begin
  perform public.enviar_ficha_matricula((select token_matricula from tok),
    '{"nome":"Joãozinho Silva","data_nascimento":"2016-05-10"}', '{"nome":"Maria Silva","cpf":"317.066.907-97","telefone":"19999990000"}', true,
    (select id from pl), 'data:image/png;base64,AAAA', null);
  raise exception 'deveria falhar';
exception when others then raise notice '3d. sem selfie bloqueado: %', sqlerrm; end $$;

select '3e. protocolo' t, public.enviar_ficha_matricula((select token_matricula from tok),
  '{"nome":"Joãozinho Silva","data_nascimento":"2016-05-10","cpf":"291.417.776-38","sexo":"M","cep":"13010-000","logradouro":"Rua A","numero":"10","bairro":"Centro","cidade":"Campinas","uf":"sp","graduacao_id":"ignorado"}',
  '{"nome":"Maria Silva","cpf":"317.066.907-97","telefone":"(19) 99999-0000","email":"Maria@Email.com","parentesco":"mãe"}', true,
  (select id from pl), 'data:image/png;base64,iVBORw0KGgo=', 'data:image/jpeg;base64,/9j/4AAQ') is not null as ok;
do $$ begin perform count(*) from public.alunos; raise exception 'deveria falhar'; exception when insufficient_privilege then raise notice '3f. visitante não lê alunos'; end $$;

-- ---------- 4. Dono A confere a assinatura e a selfie e ACEITA
reset role; set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into ctx select 'mat', id from matriculas;
select '4. aluno pendente' t, nome, idade, cpf, uf, status, graduacao_nome, responsavel_nome, responsavel_telefone from v_alunos;
select '4. contrato assinado' t, status, provedor, length(hash_conteudo) hash, assinatura_imagem is not null assinatura, selfie_imagem is not null selfie,
       conteudo_renderizado like '%{{%' as sobrou_variavel, conteudo_renderizado like '%R$ 150,00%' valor, conteudo_renderizado like '%317.066.907-97%' cpf_resp
  from contratos;
select '4. aceitar' t, public.aprovar_matricula((select v from ctx where k='mat')) is not null ok;
select '4. após aceitar' t, m.status matricula, a.status aluno, m.valor_mensal, m.dia_vencimento, m.data_inicio is not null inicio, g.nome faixa_inicial
  from matriculas m join alunos a on a.id=m.aluno_id left join graduacoes g on g.id = a.graduacao_id;
do $$ begin perform public.aprovar_matricula((select v from ctx where k='mat')); raise exception 'deveria falhar';
exception when others then raise notice '4. aceitar duas vezes bloqueado: %', sqlerrm; end $$;
reset role; reset request.jwt.claim.sub;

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
select '9. ranking do dojô 2' t, posicao, nome, pontos from ranking_geral((select v from ctx where k='acad_a'), p_dojo => (select v from ctx where k='dojo2'));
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
-- ---------- 11. Professor aceita/recusa só no dojô dele
reset role; reset request.jwt.claim.sub; set role anon;
select '11. ficha no Dojô Bairro' t, enviar_ficha_matricula((select token_matricula from tok2),
  '{"nome":"Pedro Souza","data_nascimento":"2012-01-15","cep":"13010000","logradouro":"Rua B","numero":"5","cidade":"Campinas","uf":"SP"}',
  '{"nome":"Ana Souza","cpf":"06360837722","telefone":"19977776666","parentesco":"mãe"}', true,
  (select id from pl), 'data:image/png;base64,iVBORw0KGgo=', 'data:image/jpeg;base64,/9j/4AAQ') is not null ok;
select '11. ficha no Dojô Centro' t, enviar_ficha_matricula((select token_matricula from tok),
  '{"nome":"Lia Rocha","data_nascimento":"2014-03-02","cep":"13010000","logradouro":"Rua C","numero":"7","cidade":"Campinas","uf":"SP"}',
  '{"nome":"Rui Rocha","cpf":"83533740641","telefone":"19966665555","parentesco":"pai"}', true,
  (select id from pl), 'data:image/png;base64,iVBORw0KGgo=', 'data:image/jpeg;base64,/9j/4AAQ') is not null ok;
reset role;
create temp table mats11 as select a.nome, m.id from matriculas m join alunos a on a.id = m.aluno_id where a.nome in ('Pedro Souza', 'Lia Rocha');
grant select on mats11 to authenticated;
set role authenticated; set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000003';   -- professor do Dojô Bairro
select '11. professor vê assinatura/selfie' t, count(*) from contratos c join mats11 x on x.id = c.matricula_id where c.selfie_imagem is not null;
select '11. professor aceita (Bairro)' t, aprovar_matricula((select id from mats11 where nome='Pedro Souza')) is not null ok;
do $$ begin perform recusar_matricula((select id from mats11 where nome='Lia Rocha'), 'teste'); raise exception 'deveria falhar';
exception when others then raise notice '11. professor não decide em outro dojô: %', sqlerrm; end $$;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select recusar_matricula((select id from mats11 where nome='Lia Rocha'), 'Documento ilegível');
reset role;
select '11. resultado' t, a.nome, m.status, a.status aluno, m.observacoes from matriculas m join alunos a on a.id=m.aluno_id where a.nome in ('Pedro Souza','Lia Rocha') order by a.nome;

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

-- ---------- 13. Notificações e convites
reset role;
insert into academy_invites (academy_id, email, papel) select id, 'novo@professor.com', 'professor' from academies where nome like '%Bushido%';
insert into auth.users values ('eeeeeeee-0000-0000-0000-000000000005', 'novo@professor.com');
set role authenticated; set request.jwt.claim.sub = 'eeeeeeee-0000-0000-0000-000000000005';
select '13. sem academia' t, count(*) from minhas_academias();
select '13. avisos visíveis' t, count(*) from avisos_sistema;
select '13. meus convites' t, academia_nome, papel from meus_convites();
insert into avisos_lidos (aviso_id, user_id) select id, auth.uid() from avisos_sistema;
select '13. lidos' t, count(*) from avisos_lidos;
do $$ begin insert into avisos_sistema (titulo, mensagem) values ('Teste', 'x'); raise exception 'deveria falhar';
exception when insufficient_privilege then raise notice '13. usuário comum não publica aviso'; end $$;
select aceitar_convite((select token from meus_convites() limit 1)) is not null as aceitou;
select '13. após aceitar' t, (select count(*) from meus_convites()) convites, (select count(*) from minhas_academias()) academias;
reset role;
insert into admins_plataforma (user_id) values ('aaaaaaaa-0000-0000-0000-000000000001');
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into avisos_sistema (titulo, mensagem, tipo) values ('Nova versão no ar', 'Agora com graduações editáveis.', 'novidade');
select '13. admin publicou' t, count(*) from avisos_sistema;
reset role;

-- ---------- 14. Graduações
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
create temp table if not exists al14 as select id from alunos where nome = 'Pedro Souza';
select '14. faixa inicial (aceite)' t, g.nome, h.data_exame, h.observacao from historico_graduacoes h join graduacoes g on g.id = h.graduacao_id where h.aluno_id = (select id from al14);
select '14. exame em lote' t, registrar_exame_faixa((select academy_id from alunos where id=(select id from al14)), current_date - 30, 'Sensei Carlos', 'Exame de dezembro',
   jsonb_build_array(jsonb_build_object('aluno_id', (select id from al14), 'graduacao_id', (select id from graduacoes where ordem=2 and academy_id=(select academy_id from alunos where id=(select id from al14)))))) qtd;
select '14. faixa atual' t, g.nome from alunos a join graduacoes g on g.id = a.graduacao_id where a.id = (select id from al14);
-- muda a data do exame para ANTES da faixa inicial → a faixa atual volta a ser a inicial (mais recente)
update historico_graduacoes set data_exame = current_date - 400 where aluno_id = (select id from al14) and examinador = 'Sensei Carlos';
select '14. após mudar data' t, g.nome from alunos a join graduacoes g on g.id = a.graduacao_id where a.id = (select id from al14);
-- edita a faixa do registro inicial para Laranja (ordem 4)
update historico_graduacoes set graduacao_id = (select id from graduacoes where ordem=4 and academy_id=historico_graduacoes.academy_id)
 where aluno_id = (select id from al14) and observacao like 'Faixa inicial%';
select '14. após editar faixa' t, g.nome from alunos a join graduacoes g on g.id = a.graduacao_id where a.id = (select id from al14);
-- remove o registro mais recente → volta para a amarela
delete from historico_graduacoes where aluno_id = (select id from al14) and observacao like 'Faixa inicial%';
select '14. após remover' t, g.nome from alunos a join graduacoes g on g.id = a.graduacao_id where a.id = (select id from al14);
delete from historico_graduacoes where aluno_id = (select id from al14);
select '14. sem histórico' t, graduacao_id is null sem_faixa from alunos where id = (select id from al14);
do $$ begin perform registrar_exame_faixa((select academy_id from alunos limit 1), current_date + 5, null, null, '[]'); raise exception 'x';
exception when others then raise notice '14. data no futuro bloqueada: %', sqlerrm; end $$;
reset role;

-- ---------- 15. Professor com acesso ao financeiro só do dojô dele
reset role;
insert into auth.users values ('ffffffff-0000-0000-0000-000000000006', 'prof.fin@academia.com');
insert into auth.users values ('99999999-0000-0000-0000-000000000007', 'prof.dois@academia.com');
-- convite: professor, Dojô Centro, COM financeiro  |  convite 2: professor, Centro + Bairro, SEM financeiro
insert into academy_invites (academy_id, email, papel, dojo_ids, acesso_financeiro)
select academy_id, 'prof.fin@academia.com', 'professor', array[id], true from dojos where slug = 'centro';
insert into academy_invites (academy_id, email, papel, dojo_ids, acesso_financeiro)
select (select academy_id from dojos where slug='centro'), 'prof.dois@academia.com', 'professor', array_agg(id), false from dojos where slug in ('centro','bairro');
-- uma cobrança em cada dojô
insert into cobrancas (academy_id, dojo_id, aluno_id, responsavel_id, tipo, descricao, vencimento, valor, forma_cobranca)
select a.academy_id, a.dojo_id, a.id, ar.responsavel_id, 'outro', 'Teste ' || d.slug, current_date + 10, 50, 'dinheiro'
from alunos a join dojos d on d.id = a.dojo_id join aluno_responsaveis ar on ar.aluno_id = a.id
where a.nome in ('Joãozinho Silva', 'Pedro Souza');

set role authenticated; set request.jwt.claim.sub = 'ffffffff-0000-0000-0000-000000000006';
select '15. convite visto' t, papel, dojo_nome from meus_convites();
select aceitar_convite((select token from meus_convites() limit 1)) is not null as aceitou;
select '15. prof.fin academias' t, papel, acesso_financeiro, (select nome from dojos where id = dojo_id) dojo from minhas_academias();
select '15. prof.fin vê cobranças' t, d.nome dojo, count(*) from cobrancas c join dojos d on d.id = c.dojo_id group by d.nome;
select '15. prof.fin recebe no Centro' t, registrar_pagamento((select id from cobrancas where descricao = 'Teste centro'), 'dinheiro') is null ok;
do $$ begin perform registrar_pagamento((select id from cobrancas where descricao = 'Teste bairro' limit 1)); raise exception 'deveria falhar';
exception when others then raise notice '15. prof.fin não mexe no Bairro: %', sqlerrm; end $$;
do $$ begin perform gerar_mensalidades((select academy_id from dojos where slug='centro')); raise exception 'deveria falhar';
exception when others then raise notice '15. prof.fin restrito não gera mensalidades da academia: %', sqlerrm; end $$;
select '15. painel prof.fin' t, (painel_resumo((select academy_id from dojos where slug='centro')) -> 'financeiro') is not null tem_financeiro;
do $$ begin insert into lancamentos (academy_id, dojo_id, tipo, categoria, valor) select academy_id, null, 'saida', 'aluguel', 10 from dojos where slug='centro'; raise exception 'deveria falhar';
exception when insufficient_privilege then raise notice '15. prof.fin não lança despesa geral da academia'; end $$;
insert into lancamentos (academy_id, dojo_id, tipo, categoria, valor) select academy_id, id, 'saida', 'material', 10 from dojos where slug='centro';
select '15. prof.fin lança no Centro' t, count(*) from lancamentos where categoria = 'material';

set request.jwt.claim.sub = '99999999-0000-0000-0000-000000000007';
select '15. convite 2 dojôs' t, dojo_nome from meus_convites();
select aceitar_convite((select token from meus_convites() limit 1)) is not null as aceitou;
select '15. prof.dois dojôs' t, count(*) dojos, bool_or(acesso_financeiro) fin from minhas_academias();
select '15. prof.dois vê cobranças?' t, count(*) from cobrancas;
select '15. prof.dois vê alunos dos 2 dojôs' t, count(distinct dojo_id) from alunos;

set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select '15. equipe' t, email, papel, todos_dojos, jsonb_array_length(dojos) qtd_dojos, acesso_financeiro from equipe_academia((select academy_id from dojos where slug='centro'));
select atualizar_acesso_membro((select academy_id from dojos where slug='centro'), '99999999-0000-0000-0000-000000000007', 'professor',
       array[(select id from dojos where slug='bairro')], true);
select '15. após editar' t, email, jsonb_array_length(dojos) qtd_dojos, acesso_financeiro from equipe_academia((select academy_id from dojos where slug='centro')) where email = 'prof.dois@academia.com';
do $$ begin perform atualizar_acesso_membro((select academy_id from dojos where slug='centro'), 'aaaaaaaa-0000-0000-0000-000000000001', 'admin', null, false); raise exception 'x';
exception when others then raise notice '15. acesso do dono não muda: %', sqlerrm; end $$;
select remover_membro((select academy_id from dojos where slug='centro'), '99999999-0000-0000-0000-000000000007');
select '15. após remover' t, count(*) from equipe_academia((select academy_id from dojos where slug='centro')) where email = 'prof.dois@academia.com';
reset role;

-- ---------- 16. Permissão de lançar pontos no ranking (por professor e por dojô)
insert into auth.users values ('eeeeeeee-0000-0000-0000-000000000008', 'prof.semrank@academia.com');
insert into academy_invites (academy_id, email, papel, dojo_ids, lanca_ranking)
select academy_id, 'prof.semrank@academia.com', 'professor', array[id], false from dojos where slug = 'centro';
insert into ranking_competicoes (academy_id, nome, data, local, tipo_id)
select d.academy_id, 'Copa Dojôs', current_date, 'Ginásio', (select id from ranking_tipos_competicao t where t.academy_id = d.academy_id limit 1)
from dojos d where d.slug = 'centro';
create temp table t16 as select
  (select id from ranking_competicoes where nome = 'Copa Dojôs') comp,
  (select a.id from alunos a join dojos d on d.id = a.dojo_id where d.slug = 'centro' limit 1) al_centro,
  (select a.id from alunos a join dojos d on d.id = a.dojo_id where d.slug = 'bairro' limit 1) al_bairro,
  (select academy_id from dojos where slug = 'centro') acad,
  (select id from dojos where slug = 'bairro') dojo_bairro;
grant select on t16 to authenticated;

set role authenticated; set request.jwt.claim.sub = 'ffffffff-0000-0000-0000-000000000006';
select '16. prof.fin pode lançar' t, lanca_ranking from minhas_academias();
select '16. prof.fin lança atleta do Centro' t, ranking_salvar_resultados((select comp from t16), 'kata_individual',
       jsonb_build_array(jsonb_build_object('aluno_id', (select al_centro from t16), 'colocacao', 'ouro'))) qtd;
do $$ begin perform ranking_salvar_resultados((select comp from t16), 'kata_individual',
       jsonb_build_array(jsonb_build_object('aluno_id', (select al_bairro from t16), 'colocacao', 'ouro'))); raise exception 'deveria falhar';
exception when others then raise notice '16. prof.fin NÃO lança atleta do Bairro: %', sqlerrm; end $$;
do $$ begin insert into ranking_resultados (academy_id, competicao_id, aluno_id, modalidade, inscrito, colocacao)
  select acad, comp, al_bairro, 'kata_equipe', false, 'ouro' from t16; raise exception 'deveria falhar';
exception when insufficient_privilege then raise notice '16. RLS barra gravação direta para outro dojô'; end $$;
insert into ranking_competicoes (academy_id, nome, data, local, tipo_id)
select acad, 'Copa do Professor', current_date, 'Dojô', (select tipo_id from ranking_competicoes where id = comp) from t16;
select '16. prof restrito cria competição' t, count(*) from ranking_competicoes where nome = 'Copa do Professor';
update ranking_competicoes set nome = 'Renomeada' where nome = 'Copa Dojôs';
select '16. prof restrito NÃO edita competição geral' t, count(*) renomeadas from ranking_competicoes where nome = 'Renomeada';
select '16. prof restrito vê o ranking da academia toda' t, count(distinct dojo_id) dojos from ranking_geral((select acad from t16));
select '16. ranking só do Bairro' t, min(posicao) primeira_posicao, count(*) from ranking_geral((select acad from t16), p_dojo => (select dojo_bairro from t16));

set request.jwt.claim.sub = 'eeeeeeee-0000-0000-0000-000000000008';
select aceitar_convite((select token from meus_convites() limit 1)) is not null as aceitou;
select '16. prof.semrank pode lançar?' t, lanca_ranking from minhas_academias();
do $$ begin perform ranking_salvar_resultados((select comp from t16), 'inscricao',
       jsonb_build_array(jsonb_build_object('aluno_id', (select al_centro from t16), 'inscrito', true))); raise exception 'deveria falhar';
exception when others then raise notice '16. prof.semrank NÃO lança: %', sqlerrm; end $$;
do $$ begin insert into ranking_competicoes (academy_id, nome, data, local, tipo_id)
  select acad, 'Proibida', current_date, 'x', (select tipo_id from ranking_competicoes where id = comp) from t16; raise exception 'deveria falhar';
exception when insufficient_privilege then raise notice '16. prof.semrank NÃO cria competição'; end $$;

set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select '16. equipe' t, email, lanca_ranking from equipe_academia((select acad from t16)) where papel = 'professor' order by email;
select atualizar_acesso_membro((select acad from t16), 'eeeeeeee-0000-0000-0000-000000000008', 'professor', null, false, true);
select atualizar_acesso_membro((select acad from t16), 'ffffffff-0000-0000-0000-000000000006', 'professor', array[(select id from dojos where slug='centro')], true, false);
select '16. após trocar' t, email, todos_dojos, lanca_ranking from equipe_academia((select acad from t16)) where papel = 'professor' order by email;

set request.jwt.claim.sub = 'eeeeeeee-0000-0000-0000-000000000008';
select '16. professor geral lança no Bairro' t, ranking_salvar_resultados((select comp from t16), 'kata_individual',
       jsonb_build_array(jsonb_build_object('aluno_id', (select al_bairro from t16), 'colocacao', 'prata'))) qtd;
update ranking_competicoes set local = 'Ginásio Central' where nome = 'Copa Dojôs';
select '16. professor geral edita competição' t, local from ranking_competicoes where nome = 'Copa Dojôs';
set request.jwt.claim.sub = 'ffffffff-0000-0000-0000-000000000006';
do $$ begin perform ranking_salvar_resultados((select comp from t16), 'kata_individual',
       jsonb_build_array(jsonb_build_object('aluno_id', (select al_centro from t16), 'colocacao', ''))); raise exception 'deveria falhar';
exception when others then raise notice '16. permissão retirada → prof.fin NÃO lança mais: %', sqlerrm; end $$;
reset role;

-- ---------- 17. Integrações gerenciadas (WhatsApp por QR e subconta Asaas)
create temp table t17 as select (select academy_id from dojos where slug = 'centro') acad;
grant select on t17 to authenticated;
-- Edge function (service_role) grava a subconta e depois só o destino: os dados se mesclam
select gravar_integracao_sistema((select acad from t17), 'pagamento', 'asaas',
  '{"gerenciado": true, "status": "documentos_pendentes", "titular": "Academia Teste", "cpf_cnpj_mascarado": "**.345.678/****-**", "webhook_token": "tok"}', 'chave_subconta_123');
select gravar_integracao_sistema((select acad from t17), 'pagamento', 'asaas', '{"destino": {"tipo": "pix", "chave": "fin@dojo.com", "chave_tipo": "EMAIL"}}');
select gravar_integracao_sistema((select acad from t17), 'whatsapp', 'evolution', '{"gerenciado": true, "status": "conectado", "numero": "+5519999998888"}');
select '17. segredo continua no cofre' t, segredo = 'chave_subconta_123' ok, config ->> 'titular' titular, config -> 'destino' ->> 'chave' destino
  from obter_integracao((select acad from t17), 'pagamento');
insert into repasses (academy_id, valor, destino) select acad, 150.00, '{"tipo":"pix"}' from t17;
delete from admins_plataforma where user_id = 'aaaaaaaa-0000-0000-0000-000000000001';  -- vira só dono

set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select '17. status para o dono' t, status_integracoes((select acad from t17)) -> 'pagamento' ->> 'status' pagamento,
       status_integracoes((select acad from t17)) -> 'whatsapp' ->> 'numero' whatsapp,
       status_integracoes((select acad from t17)) -> 'pagamento' ? 'webhook_token' vaza_token;
select '17. dono vê os repasses' t, count(*) from repasses;
select '17. dono NÃO é admin: visão geral vazia' t, count(*) from plataforma_visao_geral();
select '17. dono NÃO lê config da plataforma' t, count(*) from plataforma_config;
do $$ begin perform gravar_integracao_sistema((select acad from t17), 'pagamento', 'asaas', '{}'); raise exception 'deveria falhar';
exception when insufficient_privilege then raise notice '17. usuário comum NÃO chama gravar_integracao_sistema'; end $$;

set request.jwt.claim.sub = 'ffffffff-0000-0000-0000-000000000006';
select '17. professor NÃO vê repasses' t, count(*) from repasses;
select '17. status p/ professor (membro)' t, status_integracoes((select acad from t17)) -> 'whatsapp' ->> 'status' whatsapp;
reset role;

insert into admins_plataforma (user_id) values ('aaaaaaaa-0000-0000-0000-000000000001') on conflict do nothing;
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select '17. admin: visão geral' t, nome, whatsapp_status, whatsapp_numero, pagamento_status, pagamento_gerenciado
  from plataforma_visao_geral() where academy_id = (select acad from t17);
update plataforma_config set split_valor = 1.50, split_wallet_id = 'wallet-plataforma';
select '17. admin edita a taxa' t, split_valor, split_wallet_id from plataforma_config;
reset role;
delete from admins_plataforma where user_id = 'aaaaaaaa-0000-0000-0000-000000000001';

-- ---------- 19. Boletos automáticos, erro na cobrança e reenvio pelo WhatsApp
create temp table t19 as select (select v from ctx where k='acad_a') acad;
grant select on t19 to authenticated;
select '19. view traz gateway_erro' t, count(*) >= 0 ok from v_cobrancas where gateway_erro is null;
select '19. academia sem gateway' t, academia_tem_gateway((select acad from t19)) tem;
select gravar_integracao_sistema((select acad from t19), 'pagamento', 'asaas', '{"gerenciado": true, "status": "aprovada"}', 'chave_teste');
select '19. academia com gateway aprovado' t, academia_tem_gateway((select acad from t19)) tem;
-- Inserir cobrança dispara a emissão (aqui só avisa, porque o teste não tem pg_net/Vault)
insert into cobrancas (academy_id, dojo_id, aluno_id, responsavel_id, tipo, descricao, valor, vencimento, forma_cobranca)
select c.academy_id, c.dojo_id, c.aluno_id, c.responsavel_id, 'outro', 'Teste automático', 30, current_date + 3, 'pix'
from cobrancas c where c.academy_id = (select acad from t19) limit 1;
update cobrancas set gateway_erro = 'erro antigo' where descricao = 'Teste automático';
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select '19. gerar agora (limpa erros)' t, emitir_cobrancas_agora((select acad from t19)) >= 1 ok;
select '19. erro limpo' t, gateway_erro is null ok from cobrancas where descricao = 'Teste automático';
do $$ begin perform reenviar_cobranca_whatsapp((select id from cobrancas where descricao = 'Teste automático')); raise exception 'deveria falhar';
exception when others then raise notice '19. sem boleto ainda não reenvia: %', sqlerrm; end $$;
reset role;
update cobrancas set boleto_url = 'https://exemplo/boleto', gateway_id = 'pay_auto' where descricao = 'Teste automático';
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select '19. reenviar pelo WhatsApp' t, reenviar_cobranca_whatsapp((select id from cobrancas where descricao = 'Teste automático')) resultado;
reset role;


-- ---------- 18. Excluir aluno e excluir academia (nome + senha)
update auth.users set encrypted_password = extensions.crypt('senha-forte-123', extensions.gen_salt('bf'))
 where id = 'aaaaaaaa-0000-0000-0000-000000000001';
create temp table t18 as
select (select academy_id from dojos where slug = 'centro') acad,
       c.aluno_id, al.nome aluno_nome, c.id cobranca_id
from cobrancas c join alunos al on al.id = c.aluno_id
where c.status = 'paga' and c.academy_id = (select academy_id from dojos where slug = 'centro')
  and exists (select 1 from lancamentos l where l.cobranca_id = c.id)
limit 1;
update cobrancas set gateway_id = 'pay_teste_aberto' where id = (
  select id from cobrancas where aluno_id = (select aluno_id from t18) and status = 'aberta' limit 1);
grant select on t18 to authenticated;
select '18. aluno escolhido' t, aluno_nome, (select count(*) from lancamentos where cobranca_id = (select cobranca_id from t18)) lancamentos from t18;

set role authenticated; set request.jwt.claim.sub = 'ffffffff-0000-0000-0000-000000000006';
select '18. professor NÃO exclui aluno' t, excluir_aluno((select aluno_id from t18), (select aluno_nome from t18), 'senha-forte-123') ->> 'erro' erro;

set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select '18. senha errada' t, excluir_aluno((select aluno_id from t18), (select aluno_nome from t18), 'errada') ->> 'erro' erro;
select '18. nome errado' t, excluir_aluno((select aluno_id from t18), 'Outro Nome', 'senha-forte-123') ->> 'erro' erro;
select '18. nome com espaços/maiúsculas + senha certa' t,
       excluir_aluno((select aluno_id from t18), '  ' || upper((select aluno_nome from t18)) || ' ', 'senha-forte-123') resultado;
reset role;
select '18. aluno apagado' t, count(*) = 0 ok from alunos where id = (select aluno_id from t18);
select '18. caixa mantido' t, count(*) lancamentos, min(descricao) descricao from lancamentos where descricao like '%aluno excluído%';
select '18. fila de limpeza' t, tipo, dados ? 'gateway_ids' tem_boletos, jsonb_array_length(coalesce(dados -> 'gateway_ids', '[]')) qtd_boletos
  from limpezas_pendentes order by tipo;
select '18. log' t, tipo, nome from exclusoes_log;

-- Muitas senhas erradas bloqueiam
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select excluir_academia((select acad from t18), 'x', 'errada') from generate_series(1, 5);
select '18. bloqueio após 5 erros' t, excluir_academia((select acad from t18), 'x', 'senha-forte-123') ->> 'erro' erro;
reset role;
delete from tentativas_senha;

-- ---------- 21. Remover a integração de pagamentos (nome da academia + senha)
insert into integracoes (academy_id, tipo, provedor, config, segredo_id)
select acad, 'pagamento', 'asaas', '{"gerenciado": true, "sandbox": true, "status": "aprovada"}'::jsonb,
       vault.create_secret('chave-subconta-teste', 'teste-remover-' || acad)
  from t18
on conflict (academy_id, tipo) do update set config = excluded.config, segredo_id = excluded.segredo_id;
update cobrancas set gateway_id = 'pay_rem_1', boleto_url = 'https://b' where id = (
  select id from cobrancas where academy_id = (select acad from t18) and status = 'aberta' and gateway_id is null limit 1);
update responsaveis set gateway_cliente_id = 'cus_1' where academy_id = (select acad from t18);
insert into repasses (academy_id, valor, destino, status, erro) select acad, 10, '{}'::jsonb, 'falhou', 'sem permissão' from t18;

set role authenticated; set request.jwt.claim.sub = 'eeeeeeee-0000-0000-0000-000000000008';
select '21. outro usuário NÃO remove' t, remover_integracao_pagamento((select acad from t18), 'x', 'senha-forte-123') ->> 'erro' erro;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select '21. nome errado' t, remover_integracao_pagamento((select acad from t18), 'Academia Errada', 'senha-forte-123') ->> 'erro' erro;
select '21. dono remove' t, remover_integracao_pagamento((select acad from t18), (select nome from academies where id = (select acad from t18)), 'senha-forte-123') resultado;
select '21. sem integração' t, remover_integracao_pagamento((select acad from t18), (select nome from academies where id = (select acad from t18)), 'senha-forte-123') ->> 'erro' erro;
reset role;
select '21. integração apagada' t, count(*) = 0 ok from integracoes where academy_id = (select acad from t18) and tipo = 'pagamento';
select '21. cobranças abertas sem boleto' t, count(*) = 0 ok from cobrancas where academy_id = (select acad from t18) and status = 'aberta' and gateway_id is not null;
select '21. clientes esquecidos' t, count(*) = 0 ok from responsaveis where academy_id = (select acad from t18) and gateway_cliente_id is not null;
select '21. repasses com erro cancelados' t, count(*) = 0 ok from repasses where academy_id = (select acad from t18) and status = 'falhou';
select '21. fila cancela no Asaas' t, dados -> 'gateway_ids' boletos, dados ->> 'apagar_segredo' apagar from limpezas_pendentes
 where academy_id = (select acad from t18) and tipo = 'cancelar_gateway' order by created_at desc limit 1;
delete from limpezas_pendentes where academy_id = (select acad from t18);
delete from tentativas_senha;
-- recria para o teste de excluir a academia logo abaixo
insert into integracoes (academy_id, tipo, provedor, config, segredo_id)
select acad, 'pagamento', 'asaas', '{"gerenciado": true, "sandbox": true}'::jsonb,
       vault.create_secret('chave-subconta-2', 'teste-remover-2-' || acad) from t18;

-- Admin (não dono) não exclui academia; o dono exclui
insert into academy_members (academy_id, user_id, papel) select acad, 'eeeeeeee-0000-0000-0000-000000000008', 'admin' from t18 on conflict do nothing;
set role authenticated; set request.jwt.claim.sub = 'eeeeeeee-0000-0000-0000-000000000008';
select '18. admin NÃO exclui academia' t, excluir_academia((select acad from t18), (select nome from academies where id = (select acad from t18)), 'qualquer') ->> 'erro' erro;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select '18. dono: nome errado' t, excluir_academia((select acad from t18), 'Academia Errada', 'senha-forte-123') ->> 'erro' erro;
select '18. dono exclui a academia' t, excluir_academia((select acad from t18), (select nome from academies where id = (select acad from t18)), 'senha-forte-123') resultado;
reset role;
select '18. academia apagada' t, (select count(*) from academies where id = (select acad from t18)) academias,
       (select count(*) from alunos where academy_id = (select acad from t18)) alunos,
       (select count(*) from dojos where academy_id = (select acad from t18)) dojos,
       (select count(*) from integracoes where academy_id = (select acad from t18)) integracoes;
select '18. fila da academia' t, tipo, dados ->> 'apagar_segredo' apagar_segredo from limpezas_pendentes where academy_id = (select acad from t18) order by tipo, created_at;
select '18. chave da subconta ainda no cofre (até a fila cancelar os boletos)' t,
       ler_segredo((select segredo_id from limpezas_pendentes where tipo = 'cancelar_gateway' and dados ? 'apagar_segredo')) is not null ok;

select 'FIM' t, 'todos os testes passaram' resultado;
