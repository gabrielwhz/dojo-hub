select a.nome as academia, m.status, count(*) as mensagens, min(m.agendada_para) as mais_antiga
from public.mensagens_whatsapp m
join public.academies a on a.id = m.academy_id
group by a.nome, m.status
order by a.nome, m.status;

select a.nome as academia, m.gatilho, m.telefone, m.tentativas, m.ultimo_erro, m.agendada_para
from public.mensagens_whatsapp m
join public.academies a on a.id = m.academy_id
where m.status = 'erro'
order by m.agendada_para desc
limit 30;
