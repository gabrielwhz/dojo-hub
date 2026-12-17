\set ON_ERROR_STOP 1
\pset footer off
insert into auth.users (id, email, encrypted_password, raw_user_meta_data) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'dono@a.com', extensions.crypt('senha-dono', extensions.gen_salt('bf')), '{"nome":"Sensei Dono"}'),
  ('cccccccc-0000-0000-0000-000000000003', 'prof@a.com', extensions.crypt('senha-prof', extensions.gen_salt('bf')), '{"nome":"Prof Carlos"}');
create temp table ctx (k text primary key, v uuid); grant all on ctx to public;
grant select, insert, update, delete on storage.objects to authenticated;
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into ctx select 'acad', public.criar_academia('Academia Teste');
reset role;
insert into academy_members (academy_id, user_id, papel) select v, 'cccccccc-0000-0000-0000-000000000003', 'professor' from ctx where k='acad';

set role authenticated; set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000003';
insert into exames (academy_id, nome) select v, 'Exame do Prof' from ctx where k='acad';
insert into exame_atletas (exame_id, nome) select id, 'Atleta X' from exames;
insert into camp_competicoes (academy_id, nome) select v, 'Copa do Prof' from ctx where k='acad';
insert into camp_atletas (competicao_id, nome, idade, sexo) select id, 'Atleta Y', 10, 'M' from camp_competicoes;
insert into storage.objects (bucket_id, name) values ('avatares', 'cccccccc-0000-0000-0000-000000000003/foto.jpg');
select '1. vê a própria foto' t, count(*) from storage.objects where bucket_id = 'avatares';

\set ON_ERROR_STOP 0
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select '2. outro não vê a foto' t, count(*) from storage.objects where bucket_id = 'avatares';
insert into storage.objects (bucket_id, name) values ('avatares', 'cccccccc-0000-0000-0000-000000000003/x.jpg');
select '3. dono não pode excluir a conta (erro)' t, public.excluir_minha_conta('senha-dono');
set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000003';
select '4. senha errada (erro)' t, public.excluir_minha_conta('errada');
\set ON_ERROR_STOP 1
select '5. exclui a conta' t, public.excluir_minha_conta('senha-prof');
reset role;
select '6. usuário apagado' t, count(*) = 0 as ok from auth.users where id = 'cccccccc-0000-0000-0000-000000000003';
select '7. exame passou para o dono' t, owner_id = 'aaaaaaaa-0000-0000-0000-000000000001' as ok, (select count(*) from exame_atletas) atletas from exames;
select '8. campeonato passou para o dono' t, owner_id = 'aaaaaaaa-0000-0000-0000-000000000001' as ok, (select count(*) from camp_atletas) atletas from camp_competicoes;
select '9. saiu da equipe' t, count(*) from academy_members;
select 'FIM | conta ok';
