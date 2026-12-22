\set ON_ERROR_STOP 1
\pset footer off

insert into auth.users values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'dono@academia-a.com'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'dono@academia-b.com');

create temp table ctx (k text primary key, v uuid);
grant all on ctx to public;

set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into ctx select 'acad', public.criar_academia('Academia Bushido');
insert into dojos (academy_id, nome, slug) select v, 'Dojô Centro', 'centro' from ctx where k = 'acad';
insert into ctx select 'dojo', id from dojos where slug = 'centro';
insert into planos (academy_id, nome, valor_mensal) select v, 'Mensal', 150 from ctx where k = 'acad';
insert into planos (academy_id, nome, valor_mensal, periodicidade_meses) select v, 'Trimestral', 420, 3 from ctx where k = 'acad';
insert into ctx select 'mensal', id from planos where nome = 'Mensal';
insert into ctx select 'tri', id from planos where nome = 'Trimestral';

do $$ begin
  insert into planos (academy_id, nome, valor_mensal, periodicidade_meses) select v, 'Errado', 100, 5 from ctx where k = 'acad';
  raise exception 'deveria falhar';
exception when check_violation then raise notice '1. periodicidade inválida bloqueada'; end $$;

do $$ begin
  perform cadastrar_aluno((select v from ctx where k = 'dojo'), '{"nome":"Pedro Menor","data_nascimento":"2016-01-01"}', null,
    jsonb_build_object('plano_id', (select v from ctx where k = 'mensal')));
  raise exception 'deveria falhar';
exception when others then raise notice '2a. menor sem responsável: %', sqlerrm; end $$;

do $$ begin
  perform cadastrar_aluno((select v from ctx where k = 'dojo'), '{"nome":"Carlos Adulto","data_nascimento":"1990-01-01","telefone":"19999990001"}', null,
    jsonb_build_object('plano_id', (select v from ctx where k = 'mensal')));
  raise exception 'deveria falhar';
exception when others then raise notice '2b. adulto sem CPF: %', sqlerrm; end $$;

do $$ begin
  perform cadastrar_aluno((select v from ctx where k = 'dojo'), '{"nome":"Carlos Adulto","data_nascimento":"1990-01-01","cpf":"291.417.776-38","telefone":"19999990001"}', null,
    '{"bolsa_percentual":50}');
  raise exception 'deveria falhar';
exception when others then raise notice '2c. sem plano nem valor: %', sqlerrm; end $$;

insert into ctx select 'adulto', cadastrar_aluno((select v from ctx where k = 'dojo'),
  '{"nome":"Carlos Adulto","data_nascimento":"1990-01-01","cpf":"291.417.776-38","telefone":"(19) 99999-0001","email":"carlos@email.com","cep":"13010-000","logradouro":"Rua A","numero":"1","cidade":"Campinas","uf":"sp"}',
  null, jsonb_build_object('plano_id', (select v from ctx where k = 'tri'), 'data_inicio', '2027-01-10', 'contrato_papel', true));

select '3. adulto paga a própria' t, a.status aluno, m.status, m.origem, m.periodicidade_meses periodo, m.valor_mensal,
       r.nome = a.nome resp_e_o_aluno, r.cpf, ar.parentesco, c.status contrato, c.provedor,
       (select count(*) from historico_graduacoes h where h.aluno_id = a.id) faixa_inicial
  from alunos a join matriculas m on m.aluno_id = a.id join responsaveis r on r.id = m.responsavel_financeiro_id
  join aluno_responsaveis ar on ar.aluno_id = a.id left join contratos c on c.matricula_id = m.id
 where a.id = (select v from ctx where k = 'adulto');

insert into ctx select 'menor', cadastrar_aluno((select v from ctx where k = 'dojo'),
  '{"nome":"Ana Bolsista","data_nascimento":"2015-03-01"}',
  '{"nome":"Maria Mãe","cpf":"317.066.907-97","telefone":"19999990000","parentesco":"mãe"}',
  jsonb_build_object('plano_id', (select v from ctx where k = 'mensal'), 'data_inicio', '2027-01-05',
                     'bolsa_percentual', 50, 'bolsa_motivo', 'Atleta da equipe', 'bolsa_ate', '2027-02-01'));

insert into ctx select 'integral', cadastrar_aluno((select v from ctx where k = 'dojo'),
  '{"nome":"Bruno Integral","data_nascimento":"2014-03-01"}',
  '{"nome":"Maria Mãe","cpf":"317.066.907-97","telefone":"19999990000","parentesco":"mãe"}',
  '{"bolsa_percentual":100,"bolsa_motivo":"Projeto social","data_inicio":"2027-01-05"}');

do $$ begin
  perform cadastrar_aluno((select v from ctx where k = 'dojo'), '{"nome":"Sem Motivo","data_nascimento":"2014-03-01"}',
    '{"nome":"Maria Mãe","cpf":"317.066.907-97","telefone":"19999990000"}', '{"bolsa_percentual":100}');
  raise exception 'deveria falhar';
exception when others then raise notice '4a. bolsa sem motivo: %', sqlerrm; end $$;

select '4. responsável reaproveitado' t, count(distinct responsavel_financeiro_id) responsaveis, count(*) matriculas
  from matriculas where aluno_id in ((select v from ctx where k = 'menor'), (select v from ctx where k = 'integral'));

select '5. jan' t, gerar_mensalidades((select v from ctx where k = 'acad'), '2027-01-01') geradas;
select '5. fev' t, gerar_mensalidades((select v from ctx where k = 'acad'), '2027-02-01') geradas;
select '5. mar' t, gerar_mensalidades((select v from ctx where k = 'acad'), '2027-03-01') geradas;
select '5. abr' t, gerar_mensalidades((select v from ctx where k = 'acad'), '2027-04-01') geradas;
select '5. cobranças' t, a.nome, to_char(c.competencia, 'MM/YYYY') comp, c.valor, c.desconto, c.valor - c.desconto liquido, c.descricao
  from cobrancas c join alunos a on a.id = c.aluno_id order by a.nome, c.competencia;

select '6. v_alunos' t, nome, periodicidade_meses, bolsa_percentual from v_alunos order by nome;

update matriculas set plano_id = (select v from ctx where k = 'mensal') where aluno_id = (select v from ctx where k = 'adulto');
select '7. troca de plano copia período' t, periodicidade_meses from matriculas where aluno_id = (select v from ctx where k = 'adulto');

reset role;
create temp table tok as select token_matricula from dojos where slug = 'centro';
grant select on tok to anon;
set role anon;
select '8. ficha pública' t, (select string_agg((p ->> 'periodicidade_meses'), ',' order by p ->> 'nome') from jsonb_array_elements(planos) p) periodos
  from dojo_publico((select token_matricula from tok));

reset role; set role authenticated; set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
insert into ctx select 'acad_b', public.criar_academia('Outra Academia');
do $$ begin
  perform cadastrar_aluno((select v from ctx where k = 'dojo'), '{"nome":"Intruso Teste","data_nascimento":"1990-01-01"}', null, '{}');
  raise exception 'deveria falhar';
exception when others then raise notice '9. outra academia bloqueada: %', sqlerrm; end $$;

reset role; set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into documentos (academy_id, aluno_id, tipo, nome_arquivo, storage_path)
  select (select v from ctx where k = 'acad'), (select v from ctx where k = 'menor'), 'comprovante_bolsa', 'bolsa.pdf', 'x/y/bolsa.pdf';
select '10. documento' t, count(*) from documentos;

select 'FIM |' t;
