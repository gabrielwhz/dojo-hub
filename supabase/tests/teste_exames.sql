-- Teste dos exames de faixa (rodar num banco novo: stubs.sql + todas as migrations)
\set ON_ERROR_STOP 1
\pset footer off

insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'dono@a.com', '{"nome":"Sensei Dono"}'),
  ('cccccccc-0000-0000-0000-000000000003', 'prof@a.com', '{"nome":"Prof Carlos"}'),
  ('eeeeeeee-0000-0000-0000-000000000005', 'fora@x.com', '{"nome":"De Fora"}');
create temp table ctx (k text primary key, v uuid);
grant all on ctx to public;

set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into ctx select 'acad', public.criar_academia('Academia Teste');
insert into dojos (academy_id, nome, slug, cidade, uf) select v, 'Dojô Centro', 'centro', 'Campinas', 'SP' from ctx where k='acad';
reset role;
insert into academy_members (academy_id, user_id, papel) select v, 'cccccccc-0000-0000-0000-000000000003', 'professor' from ctx where k='acad';
insert into alunos (academy_id, dojo_id, nome, data_nascimento, graduacao_id)
  select (select v from ctx where k='acad'), (select id from dojos where slug='centro'), 'Aluno Ana', '2014-01-01',
         (select id from graduacoes where academy_id=(select v from ctx where k='acad') order by ordem limit 1);
insert into ctx select 'aluno', id from alunos;

-- 1. dono cria exame (vira mestre) e chama o professor da equipe
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into exames (academy_id, nome) select v, 'Exame Dezembro' from ctx where k='acad' returning nome as "1. criado (com retorno)";
insert into ctx select 'ex', id from exames;
select '1. mestre' t, papel, nome from exame_membros;
select '1. equipe disponível' t, nome, papel_academia, no_exame from exame_equipe_disponivel((select v from ctx where k='ex')) order by nome;
select '1. chamar professor' t, exame_adicionar_membro((select v from ctx where k='ex'), 'cccccccc-0000-0000-0000-000000000003') nome;
\set ON_ERROR_STOP 0
select '1. chamar alguém de fora (erro)' t, exame_adicionar_membro((select v from ctx where k='ex'), 'eeeeeeee-0000-0000-0000-000000000005');
\set ON_ERROR_STOP 1

-- 2. atletas: um aluno da academia + avulsos
insert into exame_atletas (exame_id, aluno_id, nome, idade, graduacao, nota_teorica, professor_nome)
  select (select v from ctx where k='ex'), (select v from ctx where k='aluno'), 'Aluno Ana', 12, 'Faixa Amarela', 9, 'Sensei Dono';
insert into exame_atletas (exame_id, nome, idade, graduacao, nota_teorica, professor_nome)
  select (select v from ctx where k='ex'), n, 10, g, 8, 'Prof Carlos'
  from (values ('Bia','Faixa Amarela'), ('Caio','Faixa Branca'), ('Duda','Faixa Amarela')) x(n,g);

-- professor de fora não vê nada
reset role; set role authenticated; set request.jwt.claim.sub = 'eeeeeeee-0000-0000-0000-000000000005';
select '2. de fora vê' t, (select count(*) from exames) exames, (select count(*) from exame_atletas) atletas;

-- 3. mestre cria bateria: mesa 1 = dono (Ana, Bia), mesa 2 = prof (Caio, Duda)
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select '3. baterias' t, exame_criar_baterias((select v from ctx where k='ex'), jsonb_build_array(jsonb_build_object(
  'nome', 'Bateria 1', 'mesas', jsonb_build_array(
    jsonb_build_object('examinador_id', 'aaaaaaaa-0000-0000-0000-000000000001', 'atletas', (select jsonb_agg(id order by nome) from exame_atletas where nome in ('Aluno Ana','Bia'))),
    jsonb_build_object('examinador_id', 'cccccccc-0000-0000-0000-000000000003', 'atletas', (select jsonb_agg(id order by nome) from exame_atletas where nome in ('Caio','Duda'))))))) criadas;
update exame_baterias set status = 'em_andamento';

-- 4. professor lança kihon só do grupo dele; confirma
set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000003';
select exame_lancar_nota(id, 'kihon', 8) from exame_atletas where nome in ('Caio','Duda');
\set ON_ERROR_STOP 0
select '4. nota de quem não é dele (erro)' t, exame_lancar_nota(id, 'kihon', 8) from exame_atletas where nome = 'Bia';
select '4. kata fora da fase (erro)' t, exame_lancar_nota(id, 'kata', 8) from exame_atletas where nome = 'Caio';
\set ON_ERROR_STOP 1
select exame_confirmar_mesa((select id from exame_mesas where numero = 2), 'kihon');
select '4. professor marca presença' t, exame_marcar_presenca((select id from exame_atletas where nome='Duda'), 'presente');

-- 5. mestre não gira antes da mesa 1 confirmar
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
\set ON_ERROR_STOP 0
update exame_baterias set fase = 'kata';
\set ON_ERROR_STOP 1
select exame_lancar_nota(id, 'kihon', 9) from exame_atletas where nome in ('Aluno Ana','Bia');
select exame_confirmar_mesa((select id from exame_mesas where numero = 1), 'kihon');
update exame_baterias set fase = 'kata';
select '5. rodízio kata' t, a.nome, (select numero from exame_mesas where id = exame_mesa_atual(a.id)) mesa from exame_atletas a order by nome;

-- 6. termina kata e kumite (branca não faz kumite) e finaliza
select exame_lancar_nota(id, 'kata', 8) from exame_atletas;
select exame_confirmar_mesa(id, 'kata') from exame_mesas;
update exame_baterias set fase = 'kumite';
select exame_lancar_nota(id, 'kumite', 7) from exame_atletas where nome <> 'Caio';
\set ON_ERROR_STOP 0
select '6. kumite da branca (erro)' t, exame_lancar_nota(id, 'kumite', 7) from exame_atletas where nome = 'Caio';
\set ON_ERROR_STOP 1
select exame_confirmar_mesa(id, 'kumite') from exame_mesas;
update exame_baterias set status = 'finalizada';
select '6. resultados' t, a.nome, r.media, r.situacao, r.componentes from exame_resultados r join exame_atletas a on a.id = r.atleta_id order by a.nome;

-- 7. aplica a graduação do aluno aprovado (e só dele)
select '7. aplicar' t, exame_aplicar_graduacoes((select v from ctx where k='ex'), current_date,
  (select jsonb_agg(jsonb_build_object('atleta_id', a.id, 'graduacao_id',
     (select id from graduacoes where academy_id=(select v from ctx where k='acad') order by ordem offset 1 limit 1)))
   from exame_atletas a)) aplicadas;
select '7. de novo não duplica' t, exame_aplicar_graduacoes((select v from ctx where k='ex'), current_date,
  (select jsonb_agg(jsonb_build_object('atleta_id', a.id, 'graduacao_id',
     (select id from graduacoes where academy_id=(select v from ctx where k='acad') order by ordem offset 1 limit 1)))
   from exame_atletas a)) aplicadas;
select '7. histórico' t, count(*) from historico_graduacoes where observacao like 'Exame de faixa%';
update exame_atletas set graduacao_aplicada_em = null where nome = 'Aluno Ana';
select '7. cliente não apaga a marca' t, graduacao_aplicada_em is not null ok from exame_atletas where nome = 'Aluno Ana';

-- 8. reiniciar
select exame_reiniciar_bateria(id) from exame_baterias;
select '8. reiniciada' t, status, (select count(*) from exame_notas) notas, (select count(*) from exame_resultados) res from exame_baterias;

-- 9. professor sai, não vê mais; excluir exame
set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000003';
delete from exame_membros where user_id = auth.uid();
select '9. professor depois de sair' t, count(*) from exames;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
delete from exames;
select '9. exame excluído' t, (select count(*) from exame_atletas) atletas;
reset role;
select 'FIM' t, 'exames ok' resultado;
