create table if not exists public.limpezas_pendentes (
  id          uuid primary key default gen_random_uuid(),
  tipo        text not null check (tipo in ('arquivos', 'cancelar_gateway', 'whatsapp_logout')),
  academy_id  uuid,
  dados       jsonb not null default '{}',
  segredo_id  uuid,
  tentativas  int not null default 0,
  erro        text,
  created_at  timestamptz not null default now()
);
alter table public.limpezas_pendentes enable row level security;
revoke all on public.limpezas_pendentes from anon, authenticated;

create table if not exists public.exclusoes_log (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid,
  tipo        text not null,
  academy_id  uuid,
  nome        text,
  detalhes    jsonb,
  created_at  timestamptz not null default now()
);
alter table public.exclusoes_log enable row level security;
revoke all on public.exclusoes_log from anon, authenticated;

create table if not exists public.tentativas_senha (
  user_id     uuid not null,
  em          timestamptz not null default now()
);
create index if not exists tentativas_senha_idx on public.tentativas_senha (user_id, em);
alter table public.tentativas_senha enable row level security;
revoke all on public.tentativas_senha from anon, authenticated;

create or replace function public.conferir_senha(p_senha text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare v_hash text;
begin
  if auth.uid() is null then return 'Faça login novamente.'; end if;
  if (select count(*) from tentativas_senha where user_id = auth.uid() and em > now() - interval '15 minutes') >= 5 then
    return 'Muitas tentativas com senha errada. Espere 15 minutos e tente de novo.';
  end if;
  select encrypted_password into v_hash from auth.users where id = auth.uid();
  if v_hash is null or v_hash = '' then
    return 'Sua conta ainda não tem senha. Saia, use "Esqueci minha senha" para criar uma e tente de novo.';
  end if;
  if coalesce(p_senha, '') = '' or extensions.crypt(p_senha, v_hash) <> v_hash then
    insert into tentativas_senha (user_id) values (auth.uid());
    return 'Senha incorreta.';
  end if;
  delete from tentativas_senha where user_id = auth.uid();
  return null;
end $$;
revoke execute on function public.conferir_senha(text) from public, anon, authenticated;

create or replace function public.mesmo_nome(a text, b text)
returns boolean language sql immutable as $$
  select lower(regexp_replace(trim(coalesce(a, '')), '\s+', ' ', 'g')) = lower(regexp_replace(trim(coalesce(b, '')), '\s+', ' ', 'g'))
$$;

create or replace function public.disparar_limpezas()
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.chamar_edge_function('processar-limpezas');
exception when others then null;
end $$;
revoke execute on function public.disparar_limpezas() from public, anon, authenticated;

create or replace function public.excluir_aluno(p_aluno uuid, p_nome text, p_senha text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.alunos;
  v_erro text;
  v_gateway text[];
  v_segredo uuid;
  v_arquivos jsonb;
  v_resps uuid[];
  v_caixa int;
begin
  select * into a from alunos where id = p_aluno;
  if a.id is null then return jsonb_build_object('ok', false, 'erro', 'Aluno não encontrado.'); end if;
  if not acessa_dojo(a.academy_id, a.dojo_id, papeis_gestao()) then
    return jsonb_build_object('ok', false, 'erro', 'Só o dono ou um administrador pode excluir alunos.');
  end if;

  v_erro := conferir_senha(p_senha);
  if v_erro is not null then return jsonb_build_object('ok', false, 'erro', v_erro); end if;
  if not mesmo_nome(p_nome, a.nome) then
    return jsonb_build_object('ok', false, 'erro', 'O nome digitado não é igual ao nome do aluno.');
  end if;

  select array_agg(gateway_id) into v_gateway from cobrancas
   where aluno_id = a.id and status = 'aberta' and gateway_id is not null;
  if v_gateway is not null then
    select segredo_id into v_segredo from integracoes where academy_id = a.academy_id and tipo = 'pagamento';
    if v_segredo is not null then
      insert into limpezas_pendentes (tipo, academy_id, dados, segredo_id)
      values ('cancelar_gateway', a.academy_id,
              jsonb_build_object('gateway_ids', to_jsonb(v_gateway),
                                 'sandbox', coalesce((select (config ->> 'sandbox')::boolean from integracoes where academy_id = a.academy_id and tipo = 'pagamento'), false)),
              v_segredo);
    end if;
  end if;

  v_arquivos := jsonb_build_array(
    jsonb_build_object('bucket', 'fotos-alunos', 'caminhos', coalesce((select jsonb_agg(foto_path) from alunos where id = a.id and foto_path is not null), '[]')),
    jsonb_build_object('bucket', 'documentos', 'prefixo', a.academy_id || '/' || a.id || '/',
                       'caminhos', coalesce((select jsonb_agg(d.storage_path) from documentos d left join matriculas m on m.id = d.matricula_id where (d.aluno_id = a.id or m.aluno_id = a.id) and d.storage_path is not null), '[]')),
    jsonb_build_object('bucket', 'contratos', 'caminhos', coalesce((select jsonb_agg(ct.arquivo_assinado_path) from contratos ct join matriculas m on m.id = ct.matricula_id where m.aluno_id = a.id and ct.arquivo_assinado_path is not null), '[]'))
  );
  insert into limpezas_pendentes (tipo, academy_id, dados) values ('arquivos', a.academy_id, jsonb_build_object('itens', v_arquivos));

  update lancamentos l set cobranca_id = null,
         descricao = coalesce(nullif(l.descricao, ''), 'Mensalidade') || ' · aluno excluído: ' || a.nome
   where l.cobranca_id in (select id from cobrancas where aluno_id = a.id);
  get diagnostics v_caixa = row_count;

  select array_agg(responsavel_id) into v_resps from aluno_responsaveis where aluno_id = a.id;

  delete from alunos where id = a.id;

  delete from responsaveis r
   where r.id = any(coalesce(v_resps, '{}'))
     and not exists (select 1 from aluno_responsaveis ar where ar.responsavel_id = r.id)
     and not exists (select 1 from cobrancas c where c.responsavel_id = r.id)
     and not exists (select 1 from matriculas m where m.responsavel_financeiro_id = r.id);

  insert into exclusoes_log (user_id, tipo, academy_id, nome, detalhes)
  values (auth.uid(), 'aluno', a.academy_id, a.nome,
          jsonb_build_object('aluno_id', a.id, 'boletos_cancelados', coalesce(array_length(v_gateway, 1), 0), 'lancamentos_mantidos', v_caixa));

  perform disparar_limpezas();
  return jsonb_build_object('ok', true, 'boletos_cancelados', coalesce(array_length(v_gateway, 1), 0), 'lancamentos_mantidos', v_caixa);
end $$;
revoke execute on function public.excluir_aluno(uuid, text, text) from public, anon;
grant  execute on function public.excluir_aluno(uuid, text, text) to authenticated;

create or replace function public.excluir_academia(p_academy uuid, p_nome text, p_senha text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  ac public.academies;
  v_erro text;
  v_gateway text[];
  v_pg public.integracoes;
  v_wa public.integracoes;
  v_alunos int;
begin
  select * into ac from academies where id = p_academy;
  if ac.id is null then return jsonb_build_object('ok', false, 'erro', 'Academia não encontrada.'); end if;
  if not tem_papel(ac.id, array['dono']::papel_membro[]) then
    return jsonb_build_object('ok', false, 'erro', 'Só o dono pode excluir a academia.');
  end if;

  v_erro := conferir_senha(p_senha);
  if v_erro is not null then return jsonb_build_object('ok', false, 'erro', v_erro); end if;
  if not mesmo_nome(p_nome, ac.nome) then
    return jsonb_build_object('ok', false, 'erro', 'O nome digitado não é igual ao nome da academia.');
  end if;

  select * into v_pg from integracoes where academy_id = ac.id and tipo = 'pagamento';
  select * into v_wa from integracoes where academy_id = ac.id and tipo = 'whatsapp';

  select array_agg(gateway_id) into v_gateway from cobrancas
   where academy_id = ac.id and status = 'aberta' and gateway_id is not null;
  if v_pg.segredo_id is not null then
    insert into limpezas_pendentes (tipo, academy_id, dados, segredo_id)
    values ('cancelar_gateway', ac.id,
            jsonb_build_object('gateway_ids', to_jsonb(coalesce(v_gateway, '{}')),
                               'sandbox', coalesce((v_pg.config ->> 'sandbox')::boolean, false),
                               'apagar_segredo', true),
            v_pg.segredo_id);
  end if;

  if coalesce((v_wa.config ->> 'gerenciado')::boolean, false) then
    insert into limpezas_pendentes (tipo, academy_id, dados)
    values ('whatsapp_logout', ac.id, jsonb_build_object('instance', v_wa.config ->> 'instance'));
  end if;

  delete from vault.secrets where id in (
    select segredo_id from integracoes where academy_id = ac.id and segredo_id is not null
      and segredo_id is distinct from v_pg.segredo_id);

  insert into limpezas_pendentes (tipo, academy_id, dados)
  values ('arquivos', ac.id, jsonb_build_object('itens', jsonb_build_array(
    jsonb_build_object('bucket', 'fotos-alunos', 'prefixo', ac.id || '/'),
    jsonb_build_object('bucket', 'documentos',   'prefixo', ac.id || '/'),
    jsonb_build_object('bucket', 'contratos',    'prefixo', ac.id || '/'),
    jsonb_build_object('bucket', 'logos',        'prefixo', ac.id || '/'))));

  select count(*) into v_alunos from alunos where academy_id = ac.id;
  delete from academies where id = ac.id;

  insert into exclusoes_log (user_id, tipo, academy_id, nome, detalhes)
  values (auth.uid(), 'academia', ac.id, ac.nome,
          jsonb_build_object('alunos', v_alunos, 'boletos_cancelados', coalesce(array_length(v_gateway, 1), 0)));

  perform disparar_limpezas();
  return jsonb_build_object('ok', true, 'alunos', v_alunos);
end $$;
revoke execute on function public.excluir_academia(uuid, text, text) from public, anon;
grant  execute on function public.excluir_academia(uuid, text, text) to authenticated;

create or replace function public.ler_segredo(p_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select decrypted_secret from vault.decrypted_secrets where id = p_id
$$;
revoke execute on function public.ler_segredo(uuid) from public, anon, authenticated;

create or replace function public.apagar_segredo(p_id uuid)
returns void language sql security definer set search_path = public as $$
  delete from vault.secrets where id = p_id
    and not exists (select 1 from integracoes where segredo_id = p_id)
$$;
revoke execute on function public.apagar_segredo(uuid) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('processar-limpezas', '30 6 * * *', 'select public.chamar_edge_function(''processar-limpezas'')');
  end if;
exception when others then raise notice 'Agendamento da limpeza não criado: %', sqlerrm;
end $$;

select 'Migration 18 aplicada: excluir aluno e excluir academia.' as resultado;
