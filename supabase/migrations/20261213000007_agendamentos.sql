-- =============================================================================
-- 07 · AGENDAMENTOS AUTOMÁTICOS (pg_cron + pg_net)
-- =============================================================================
-- Ativa as extensões e agenda as rotinas. Se algo não puder ser ativado, o
-- script só avisa (NOTICE) e segue: o resto do sistema funciona normalmente.
-- Para as rotinas que chamam edge functions, guarde a service role key no Vault
-- (uma vez, depois de publicar as edge functions):
--   select vault.create_secret('SUA_SERVICE_ROLE_KEY', 'service_role_key');
-- Horários em UTC (São Paulo = UTC-3).
-- =============================================================================

do $$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then raise notice 'pg_cron não ativado: %', sqlerrm;
  end;
  begin
    create extension if not exists pg_net;
  exception when others then raise notice 'pg_net não ativado: %', sqlerrm;
  end;
  begin
    if not exists (select 1 from vault.secrets where name = 'project_url') then
      perform vault.create_secret('https://tjitjmimepbveuypklxi.supabase.co', 'project_url');
    end if;
  exception when others then raise notice 'Vault indisponível: %', sqlerrm;
  end;
end $$;

-- Chama uma edge function com a service role key guardada no Vault
create or replace function public.chamar_edge_function(p_nome text, p_body jsonb default '{}'::jsonb)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_url text; v_key text; v_req bigint;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'service_role_key';
  if v_url is null or v_key is null then
    raise notice 'Edge function "%" não chamada: falta project_url/service_role_key no Vault', p_nome;
    return null;
  end if;
  execute 'select net.http_post(url := $1, headers := $2, body := $3)'
    into v_req
    using v_url || '/functions/v1/' || p_nome,
          jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
          p_body;
  return v_req;
end $$;
revoke execute on function public.chamar_edge_function(text, jsonb) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    -- Dia 1º de cada mês, 06:00 (BRT): gera as mensalidades do mês
    perform cron.schedule('gerar-mensalidades', '0 9 1 * *', 'select public.gerar_mensalidades(null, current_date)');
    -- Todo dia 06:15 (BRT): emite boletos no gateway e cancela os pagos em espécie
    perform cron.schedule('emitir-boletos', '15 9 * * *', 'select public.chamar_edge_function(''gerar-cobrancas'')');
    -- Todo dia 09:00 (BRT): régua de cobrança (lembrete, vence hoje, atraso)
    perform cron.schedule('lembretes-cobranca', '0 12 * * *', 'select public.agendar_lembretes_cobranca()');
    -- A cada 5 min, das 08h às 20h (BRT): envia a fila de WhatsApp
    perform cron.schedule('enviar-whatsapp', '*/5 11-23 * * *', 'select public.chamar_edge_function(''processar-whatsapp'')');
  else
    raise notice 'Rotinas automáticas não agendadas (pg_cron ausente). Ative pg_cron e rode este bloco de novo.';
  end if;
end $$;
