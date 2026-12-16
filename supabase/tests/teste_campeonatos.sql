-- Teste dos campeonatos (banco novo: stubs.sql + todas as migrations)
\set ON_ERROR_STOP 1
\pset footer off
insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'dono@a.com', '{"nome":"Sensei Dono"}'),
  ('cccccccc-0000-0000-0000-000000000003', 'prof@a.com', '{"nome":"Prof Carlos"}'),
  ('dddddddd-0000-0000-0000-000000000004', 'mesa@a.com', '{"nome":"Mesária Ana"}'),
  ('eeeeeeee-0000-0000-0000-000000000005', 'fora@x.com', '{"nome":"De Fora"}');
create temp table ctx (k text primary key, v uuid); grant all on ctx to public;
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into ctx select 'acad', public.criar_academia('Academia Teste');
reset role;
insert into academy_members (academy_id, user_id, papel) select v, 'cccccccc-0000-0000-0000-000000000003', 'professor' from ctx where k='acad';
insert into academy_members (academy_id, user_id, papel) select v, 'dddddddd-0000-0000-0000-000000000004', 'financeiro' from ctx where k='acad';

set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into camp_competicoes (academy_id, nome) select v, 'Copa Teste' from ctx where k='acad' returning nome as "1. criada com retorno", status;
insert into ctx select 'c', id from camp_competicoes;
select '1. equipe disponível' t, count(*) from camp_equipe_disponivel((select v from ctx where k='c'));
select '1. chama professor' t, camp_adicionar_membro((select v from ctx where k='c'), 'cccccccc-0000-0000-0000-000000000003', 'professor');
select '1. chama mesária' t, camp_adicionar_membro((select v from ctx where k='c'), 'dddddddd-0000-0000-0000-000000000004', 'mesario');
\set ON_ERROR_STOP 0
select '1. de fora (erro)' t, camp_adicionar_membro((select v from ctx where k='c'), 'eeeeeeee-0000-0000-0000-000000000005', 'professor');
update camp_competicoes set status = 'andamento';
\set ON_ERROR_STOP 1
insert into camp_categorias (competicao_id, codigo, nome, modalidade, sexo) select v, 1, 'Kata Infantil', 'kata', 'M' from ctx where k='c';
insert into camp_atletas (competicao_id, nome, idade, sexo, categorias)
  select v, n, 10, 'M', array[(select id from camp_categorias)] from ctx, (values ('Dono A1'), ('Dono A2')) x(n) where k='c';

set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000003';
insert into camp_atletas (competicao_id, nome, idade, sexo, categorias)
  select v, 'Do Prof', 11, 'M', array[(select id from camp_categorias)] from ctx where k='c';
select '2. professor vê só os seus' t, count(*) from camp_atletas;
select '2. professor vê categorias' t, count(*) from camp_categorias;
set request.jwt.claim.sub = 'dddddddd-0000-0000-0000-000000000004';
select '2. mesária vê atletas' t, count(*) from camp_atletas;
select '2. mesária papel' t, camp_papel_na((select v from ctx where k='c'));
set request.jwt.claim.sub = 'eeeeeeee-0000-0000-0000-000000000005';
select '2. de fora vê' t, count(*) from camp_competicoes;

set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into camp_chaves (categoria_id, competicao_id, dados) select id, competicao_id, '{"slots":[]}' from camp_categorias;
select '3. iniciar' t, camp_mudar_fase((select v from ctx where k='c'), 'andamento');
\set ON_ERROR_STOP 0
insert into camp_categorias (competicao_id, codigo, nome, modalidade) select v, 2, 'Trancada', 'kata' from ctx where k='c';
\set ON_ERROR_STOP 1
set request.jwt.claim.sub = 'dddddddd-0000-0000-0000-000000000004';
select '4. mesária reserva' t, status, koto, reservado_nome from camp_reservar_categoria((select id from camp_categorias), 'Koto 1');
select '4. registra luta' t, camp_registrar_luta((select id from camp_categorias), 'r1-1', 1, 'Final', 'kata', '{"nome":"A"}', '{"nome":"B"}', 'aka', 'x', '{}', 'Koto 1') is not null ok;
set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000003';
\set ON_ERROR_STOP 0
select '4. professor sem reservar (erro)' t, camp_registrar_luta((select id from camp_categorias), 'r1-1', 1, 'Final', 'kata', '{}', '{}', 'ao', 'x', '{}', 'K2');
select '4. professor tenta pegar (erro)' t, camp_reservar_categoria((select id from camp_categorias), 'Koto 2');
\set ON_ERROR_STOP 1
set request.jwt.claim.sub = 'dddddddd-0000-0000-0000-000000000004';
select '5. conclui' t, camp_concluir_categoria((select id from camp_categorias), '[{"nome":"A"}]');
select '5. reabre' t, camp_reabrir_categoria((select id from camp_categorias));
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
\set ON_ERROR_STOP 0
select '6. voltar inscrições com lutas (erro)' t, camp_mudar_fase((select v from ctx where k='c'), 'inscricoes');
\set ON_ERROR_STOP 1
select '6. finalizar' t, camp_mudar_fase((select v from ctx where k='c'), 'finalizada');
select '6. reabrir' t, camp_mudar_fase((select v from ctx where k='c'), 'andamento');
delete from camp_competicoes;
select '7. excluída' t, (select count(*) from camp_lutas) lutas;
reset role;
select 'FIM' t, 'campeonatos ok' resultado;
