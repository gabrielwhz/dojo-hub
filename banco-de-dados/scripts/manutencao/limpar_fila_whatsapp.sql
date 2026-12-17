update public.mensagens_whatsapp
set status = 'cancelada', ultimo_erro = 'Cancelada antes de conectar o WhatsApp'
where status in ('pendente', 'erro');

select status, count(*) from public.mensagens_whatsapp group by status order by status;
