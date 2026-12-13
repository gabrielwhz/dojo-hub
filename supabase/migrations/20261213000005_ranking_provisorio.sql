-- =============================================================================
-- 05 · RANKING — MÓDULO EM ABERTO (PROVISÓRIO)
-- =============================================================================
-- Este módulo foi deixado propositalmente simples e ISOLADO (prefixo ranking_)
-- para ser substituído/adaptado quando o sistema de ranking existente for
-- recuperado. Nada das outras migrations depende destas tabelas: dá para
-- apagar tudo com o bloco "DROP" no final do arquivo sem quebrar o resto.
--
-- O que é ESTÁVEL (contrato de integração): a view ranking_v_atletas, que
-- entrega cada aluno da ficha de matrícula já vinculado à idade, sexo,
-- graduação e dojô. Qualquer versão futura do ranking deve ler dela.
-- =============================================================================

-- ---------------- CONTRATO DE INTEGRAÇÃO (manter) ----------------------------
create view public.ranking_v_atletas with (security_invoker = true) as
select
  a.id            as aluno_id,
  a.academy_id,
  a.dojo_id,
  d.nome          as dojo_nome,
  a.nome,
  a.data_nascimento,
  public.idade(a.data_nascimento) as idade,
  extract(year from current_date)::int - extract(year from a.data_nascimento)::int as idade_no_ano, -- muitas federações usam idade no ano
  a.sexo,
  a.graduacao_id,
  g.nome          as graduacao_nome,
  g.ordem         as graduacao_ordem,
  a.foto_path,
  a.status
from public.alunos a
join public.dojos d on d.id = a.dojo_id
left join public.graduacoes g on g.id = a.graduacao_id
where a.status = 'ativo';

-- ---------------- ESBOÇO (substituível) --------------------------------------
create type public.ranking_medalha as enum ('ouro', 'prata', 'bronze');

-- Competições criadas pelo professor, com a pontuação de cada medalha
-- e a pontuação por participação.
create table public.ranking_competicoes (
  id              uuid primary key default gen_random_uuid(),
  academy_id      uuid not null references public.academies(id) on delete cascade,
  nome            text not null,
  data            date not null,
  local           text,
  pontos_ouro     int not null default 0 check (pontos_ouro >= 0),
  pontos_prata    int not null default 0 check (pontos_prata >= 0),
  pontos_bronze   int not null default 0 check (pontos_bronze >= 0),
  pontos_participacao int not null default 0 check (pontos_participacao >= 0),
  criado_por      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  unique (id, academy_id)
);

create table public.ranking_resultados (
  id              uuid primary key default gen_random_uuid(),
  academy_id      uuid not null references public.academies(id) on delete cascade,
  competicao_id   uuid not null,
  aluno_id        uuid not null,
  categoria       text,                   -- ex.: "Kata Infantil 10-11 anos"
  medalha         public.ranking_medalha, -- null = só participou
  idade_na_competicao int,                -- foto da idade no dia (preenchida por trigger)
  created_at      timestamptz not null default now(),
  foreign key (competicao_id, academy_id) references public.ranking_competicoes(id, academy_id) on delete cascade,
  foreign key (aluno_id, academy_id)      references public.alunos(id, academy_id) on delete cascade,
  unique nulls not distinct (competicao_id, aluno_id, categoria)
);

create or replace function public.trg_ranking_idade()
returns trigger language plpgsql as $$
begin
  select public.idade(a.data_nascimento, c.data) into new.idade_na_competicao
  from public.alunos a, public.ranking_competicoes c
  where a.id = new.aluno_id and c.id = new.competicao_id;
  return new;
end $$;
create trigger trg_ranking_resultados_idade before insert or update on public.ranking_resultados
  for each row execute function public.trg_ranking_idade();

-- Pontos por resultado = participação + medalha
create view public.ranking_v_pontos with (security_invoker = true) as
select
  r.academy_id, r.competicao_id, c.nome as competicao, c.data, r.aluno_id, r.categoria, r.medalha,
  r.idade_na_competicao,
  c.pontos_participacao
  + case r.medalha when 'ouro' then c.pontos_ouro when 'prata' then c.pontos_prata
                   when 'bronze' then c.pontos_bronze else 0 end as pontos
from public.ranking_resultados r
join public.ranking_competicoes c on c.id = r.competicao_id;

-- Classificação geral por ano (filtre por idade/sexo/dojô no app)
create view public.ranking_v_classificacao with (security_invoker = true) as
select
  p.academy_id, extract(year from p.data)::int as ano, p.aluno_id,
  at.nome, at.dojo_id, at.dojo_nome, at.idade, at.sexo, at.graduacao_nome,
  sum(p.pontos)                                   as pontos,
  count(*)                                        as participacoes,
  count(*) filter (where p.medalha = 'ouro')      as ouros,
  count(*) filter (where p.medalha = 'prata')     as pratas,
  count(*) filter (where p.medalha = 'bronze')    as bronzes,
  rank() over (partition by p.academy_id, extract(year from p.data)
               order by sum(p.pontos) desc,
                        count(*) filter (where p.medalha = 'ouro') desc,
                        count(*) filter (where p.medalha = 'prata') desc) as posicao
from public.ranking_v_pontos p
join public.ranking_v_atletas at on at.aluno_id = p.aluno_id
group by p.academy_id, extract(year from p.data), p.aluno_id,
         at.nome, at.dojo_id, at.dojo_nome, at.idade, at.sexo, at.graduacao_nome;

alter table public.ranking_competicoes enable row level security;
alter table public.ranking_resultados  enable row level security;

create policy rk_comp_select on public.ranking_competicoes for select using (public.tem_papel(academy_id));
create policy rk_comp_write  on public.ranking_competicoes for all
  using (public.tem_papel(academy_id, public.papeis_ensino()))
  with check (public.tem_papel(academy_id, public.papeis_ensino()));
create policy rk_res_select on public.ranking_resultados for select using (public.tem_papel(academy_id));
create policy rk_res_write  on public.ranking_resultados for all
  using (public.tem_papel(academy_id, public.papeis_ensino()))
  with check (public.tem_papel(academy_id, public.papeis_ensino()));

-- ---------------- Para remover o esboço (mantém ranking_v_atletas) ----------
-- drop view  if exists public.ranking_v_classificacao, public.ranking_v_pontos;
-- drop table if exists public.ranking_resultados, public.ranking_competicoes;
-- drop function if exists public.trg_ranking_idade();
-- drop type  if exists public.ranking_medalha;
