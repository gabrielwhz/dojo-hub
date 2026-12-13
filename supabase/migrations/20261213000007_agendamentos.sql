-- =============================================================================
-- 07 · AGENDAMENTOS AUTOMÁTICOS (pg_cron + pg_net)
-- =============================================================================
-- Antes de rodar: no painel do Supabase, em Database → Extensions, ative
-- "pg_cron" e "pg_net". Depois guarde no Vault a URL do projeto e a service
-- role key (SQL Editor):
--
--   select vault.create_secret('https://SEU-PROJETO.supabase.co', 'project_url');
--   select vault.create_secret('SUA_SERVICE_ROLE_KEY',            'service_role_key');
--
-- Horários em UTC (São Paulo = UTC-3).
-- =============================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Chama uma edge function com a service role key
create or replace function public.chamar_edge_function(p_nome text, p_body jsonb default '{}'::jsonb)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_url text; v_key text; v_req bigint;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'service_role_key';
  select net.http_post(
    url := v_url || '/functions/v1/' || p_nome,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
    body := p_body) into v_req;
  return v_req;
end $$;
revoke execute on function public.chamar_edge_function(text, jsonb) from public, anon, authenticated;

-- Dia 1º de cada mês, 06:00 (BRT): gera as mensalidades do mês
select cron.schedule('gerar-mensalidades', '0 9 1 * *',
  $$ select public.gerar_mensalidades(null, current_date); $$);

-- Todo dia 06:15 (BRT): emite boletos pendentes no gateway e cancela os pagos em espécie
select cron.schedule('emitir-boletos', '15 9 * * *',
  $$ select public.chamar_edge_function('gerar-cobrancas'); $$);

-- Todo dia 09:00 (BRT): régua de cobrança (lembrete, vence hoje, atraso)
select cron.schedule('lembretes-cobranca', '0 12 * * *',
  $$ select public.agendar_lembretes_cobranca(); $$);

-- A cada 5 minutos, das 08h às 20h (BRT): envia a fila de WhatsApp
select cron.schedule('enviar-whatsapp', '*/5 11-23 * * *',
  $$ select public.chamar_edge_function('processar-whatsapp'); $$);
