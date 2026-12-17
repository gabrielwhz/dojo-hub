select a.nome as academia, i.tipo, i.provedor, i.ativo,
       i.config ->> 'status' as situacao,
       coalesce((i.config ->> 'sandbox')::boolean, false) as ambiente_de_testes,
       i.segredo_id is not null as tem_chave_guardada,
       i.created_at
from public.integracoes i
join public.academies a on a.id = i.academy_id
order by a.nome, i.tipo;

select a.nome as academia, r.valor, r.status, r.erro, r.created_at
from public.repasses r
join public.academies a on a.id = r.academy_id
order by r.created_at desc
limit 30;
