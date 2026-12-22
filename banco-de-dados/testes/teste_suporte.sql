\set ON_ERROR_STOP 1
\pset footer off

insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'dono@academia-a.com', '{"nome":"Sensei Carlos"}'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'intruso@outra.com', '{}'),
  ('cccccccc-0000-0000-0000-000000000003', 'admin@plataforma.com', '{}');
insert into admins_plataforma values ('cccccccc-0000-0000-0000-000000000003');

create temp table ctx (k text primary key, v uuid);
grant all on ctx to public;

set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into ctx select 'acad', public.criar_academia('Academia Bushido');

select '1. abrir' t, protocolo > 0 protocolo, nome, email, categoria, status, contexto ->> 'academia' academia, contexto ->> 'papel' papel, email_enviado
  from abrir_chamado_suporte((select v from ctx where k = 'acad'), 'problema', 'Boleto não gerado', 'O boleto do aluno João não apareceu.', '{"navegador":"teste"}');

do $$ begin
  perform abrir_chamado_suporte((select v from ctx where k = 'acad'), 'duvida', 'Oi', 'Mensagem curta mas válida');
  raise exception 'deveria falhar';
exception when others then raise notice '2a. assunto curto: %', sqlerrm; end $$;
do $$ begin
  perform abrir_chamado_suporte((select v from ctx where k = 'acad'), 'duvida', 'Assunto ok', 'curta');
  raise exception 'deveria falhar';
exception when others then raise notice '2b. mensagem curta: %', sqlerrm; end $$;
do $$ begin
  perform abrir_chamado_suporte((select v from ctx where k = 'acad'), 'xyz', 'Assunto ok', 'Mensagem longa o suficiente');
  raise exception 'deveria falhar';
exception when check_violation then raise notice '2c. categoria inválida bloqueada'; end $$;

do $$ begin
  insert into suporte_chamados (academy_id, nome, email, categoria, assunto, mensagem)
    values ((select v from ctx where k = 'acad'), 'x', 'x@x', 'outro', 'Direto na tabela', 'Tentando gravar sem a função');
  raise exception 'deveria falhar';
exception when insufficient_privilege then raise notice '3. gravar direto bloqueado'; end $$;

update suporte_chamados set status = 'resolvido';
select '4. dono não muda status' t, status from suporte_chamados;

select abrir_chamado_suporte((select v from ctx where k = 'acad'), 'duvida', 'Pergunta ' || g, 'Mensagem número ' || g || ' do teste') from generate_series(2, 5) g \g /dev/null
do $$ begin
  perform abrir_chamado_suporte((select v from ctx where k = 'acad'), 'duvida', 'Sexta mensagem', 'Passou do limite por hora');
  raise exception 'deveria falhar';
exception when others then raise notice '5. limite por hora: %', sqlerrm; end $$;

reset role; set role authenticated; set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
select '6. outro usuário não vê' t, count(*) from suporte_chamados;
do $$ begin
  perform abrir_chamado_suporte((select v from ctx where k = 'acad'), 'duvida', 'Assunto ok', 'Mensagem longa o suficiente');
  raise exception 'deveria falhar';
exception when others then raise notice '6b. fora da academia: %', sqlerrm; end $$;

reset role; set role authenticated; set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000003';
select '7. admin vê tudo' t, count(*) from suporte_chamados;
update suporte_chamados set status = 'resolvido' where assunto = 'Boleto não gerado';
select '7. admin resolve' t, status from suporte_chamados where assunto = 'Boleto não gerado';

select 'FIM |' t;
