create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule(jobname)
from cron.job
where jobname in ('gerar-mensalidades', 'emitir-boletos', 'lembretes-cobranca', 'enviar-whatsapp', 'repassar-saldos', 'processar-limpezas');

select cron.schedule('gerar-mensalidades', '0 9 1 * *',       'select public.gerar_mensalidades(null, current_date)');
select cron.schedule('emitir-boletos',     '15 9 * * *',      'select public.chamar_edge_function(''gerar-cobrancas'')');
select cron.schedule('lembretes-cobranca', '0 12 * * *',      'select public.agendar_lembretes_cobranca()');
select cron.schedule('enviar-whatsapp',    '*/5 11-23 * * *', 'select public.chamar_edge_function(''processar-whatsapp'')');
select cron.schedule('repassar-saldos',    '0 13 * * *',      'select public.chamar_edge_function(''repassar-saldos'')');
select cron.schedule('processar-limpezas', '30 6 * * *',      'select public.chamar_edge_function(''processar-limpezas'')');

select jobname, schedule, active from cron.job order by jobname;
