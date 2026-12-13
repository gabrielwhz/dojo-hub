-- =============================================================================
-- 05 · RANKING DE ATLETAS E PROFESSORES
-- =============================================================================
-- Mesma lógica do sistema de ranking original:
--   • Tipos de competição definem os pontos de INSCRIÇÃO, OURO, PRATA e BRONZE
--     (padrão: Copas/Municipais, Estaduais, Nacionais, Mundiais — editáveis).
--   • Cada competição tem um tipo. Os resultados são lançados por MODALIDADE:
--       - "inscricao": marca quem se inscreveu (soma os pontos de inscrição)
--       - kata/kumitê (individual, equipe, revezamento): colocação ouro/prata/bronze
--   • Ranking = soma dos pontos; filtros por gênero, categoria de idade,
--     modalidade, dojô (unidade) e professor.
--   • Categorias de idade: Mirim A (até 5) … Sênior C (45+), pela idade atual.
--   • Ranking de professores = soma dos pontos dos alunos vinculados a cada um.
--   • Ranking público opcional (nomes abreviados, sem foto e sem documentos).
-- Os atletas são os ALUNOS da ficha de matrícula (idade calculada pela data
-- de nascimento, sexo e faixa vêm do cadastro).
-- =============================================================================

-- Para quem já rodou a versão provisória anterior deste arquivo:
drop view  if exists public.ranking_v_classificacao, public.ranking_v_pontos, public.ranking_v_atletas;
drop table if exists public.ranking_resultados, public.ranking_competicoes cascade;
drop function if exists public.trg_ranking_idade();
drop type  if exists public.ranking_medalha;

-- -----------------------------------------------------------------------------
-- Categorias de idade e modalidades
-- -----------------------------------------------------------------------------
create or replace function public.ranking_categoria(p_idade int)
returns text language sql immutable as $$
  select case
    when p_idade <= 5  then 'mirim_a'
    when p_idade <= 7  then 'mirim_b'
    when p_idade <= 9  then 'mirim_c'
    when p_idade <= 11 then 'infantil_a'
    when p_idade <= 13 then 'infantil_b'
    when p_idade <= 15 then 'infanto'
    when p_idade <= 17 then 'juvenil'
    when p_idade <= 34 then 'senior_a'
    when p_idade <= 44 then 'senior_b'
    else 'senior_c' end
$$;

create or replace function public.ranking_modalidade_valida(m text)
returns boolean language sql immutable as $$
  select m in ('inscricao', 'kata_individual', 'kata_equipe', 'kumite_individual', 'kumite_equipe', 'kumite_equipe_revezamento')
$$;

-- -----------------------------------------------------------------------------
-- PROFESSORES (podem ou não ter login no sistema)
-- -----------------------------------------------------------------------------
create table public.professores (
  id          uuid primary key default gen_random_uuid(),
  academy_id  uuid not null references public.academies(id) on delete cascade,
  dojo_id     uuid,
  nome        text not null,
  email       text,
  telefone    text,
  user_id     uuid references auth.users(id) on delete set null,
  ativo       boolean not null default true,
  created_at  timestamptz not null default now(),
  foreign key (dojo_id, academy_id) references public.dojos(id, academy_id) on delete set null (dojo_id),
  unique (id, academy_id)
);

create table public.aluno_professores (
  aluno_id     uuid not null,
  professor_id uuid not null,
  academy_id   uuid not null references public.academies(id) on delete cascade,
  primary key (aluno_id, professor_id),
  foreign key (aluno_id, academy_id)     references public.alunos(id, academy_id) on delete cascade,
  foreign key (professor_id, academy_id) references public.professores(id, academy_id) on delete cascade
);

-- -----------------------------------------------------------------------------
-- TIPOS DE COMPETIÇÃO (tabela de pontos)
-- -----------------------------------------------------------------------------
create table public.ranking_tipos_competicao (
  id                uuid primary key default gen_random_uuid(),
  academy_id        uuid not null references public.academies(id) on delete cascade,
  nome              text not null,
  pontos_inscricao  int not null default 0 check (pontos_inscricao >= 0),
  pontos_ouro       int not null default 0 check (pontos_ouro >= 0),
  pontos_prata      int not null default 0 check (pontos_prata >= 0),
  pontos_bronze     int not null default 0 check (pontos_bronze >= 0),
  ordem             int not null default 0,
  created_at        timestamptz not null default now(),
  unique (id, academy_id)
);

-- -----------------------------------------------------------------------------
-- COMPETIÇÕES
-- -----------------------------------------------------------------------------
create table public.ranking_competicoes (
  id          uuid primary key default gen_random_uuid(),
  academy_id  uuid not null references public.academies(id) on delete cascade,
  nome        text not null,
  data        date not null,
  local       text,
  tipo_id     uuid not null,
  criado_por  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  foreign key (tipo_id, academy_id) references public.ranking_tipos_competicao(id, academy_id) on delete restrict,
  unique (id, academy_id)
);
create index on public.ranking_competicoes (academy_id, data desc);

-- -----------------------------------------------------------------------------
-- RESULTADOS (um por atleta + competição + modalidade)
-- -----------------------------------------------------------------------------
create table public.ranking_resultados (
  id            uuid primary key default gen_random_uuid(),
  academy_id    uuid not null references public.academies(id) on delete cascade,
  competicao_id uuid not null,
  aluno_id      uuid not null,
  modalidade    text not null check (public.ranking_modalidade_valida(modalidade)),
  inscrito      boolean not null default false,
  colocacao     text check (colocacao in ('ouro', 'prata', 'bronze')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (competicao_id, academy_id) references public.ranking_competicoes(id, academy_id) on delete cascade,
  foreign key (aluno_id, academy_id)      references public.alunos(id, academy_id) on delete cascade,
  unique (competicao_id, aluno_id, modalidade),
  -- inscrição só marca "inscrito"; modalidades só têm colocação
  check ((modalidade = 'inscricao' and colocacao is null) or (modalidade <> 'inscricao' and not inscrito))
);
create index on public.ranking_resultados (aluno_id);
create trigger trg_ranking_resultados_updated before update on public.ranking_resultados
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- VIEWS
-- -----------------------------------------------------------------------------
-- Atletas = alunos ativos, com idade e categoria (contrato de integração)
create view public.ranking_v_atletas with (security_invoker = true) as
select
  a.id as aluno_id, a.academy_id, a.dojo_id, d.nome as dojo_nome, a.nome, a.data_nascimento,
  public.idade(a.data_nascimento) as idade,
  public.ranking_categoria(public.idade(a.data_nascimento)) as categoria,
  a.sexo, a.graduacao_id, g.nome as graduacao_nome, g.cor_hex as graduacao_cor, g.ordem as graduacao_ordem,
  a.foto_path, a.status
from public.alunos a
join public.dojos d on d.id = a.dojo_id
left join public.graduacoes g on g.id = a.graduacao_id
where a.status = 'ativo';

-- Cada resultado com os pontos calculados pela tabela do tipo de competição
create view public.ranking_v_pontos with (security_invoker = true) as
select
  r.id, r.academy_id, r.competicao_id, r.aluno_id, r.modalidade, r.inscrito, r.colocacao,
  c.nome as competicao_nome, c.data as competicao_data, c.local as competicao_local,
  t.id as tipo_id, t.nome as tipo_nome,
  (case when r.inscrito then t.pontos_inscricao else 0 end)
  + case r.colocacao when 'ouro' then t.pontos_ouro when 'prata' then t.pontos_prata
                     when 'bronze' then t.pontos_bronze else 0 end as pontos
from public.ranking_resultados r
join public.ranking_competicoes c on c.id = r.competicao_id
join public.ranking_tipos_competicao t on t.id = c.tipo_id;

-- -----------------------------------------------------------------------------
-- RANKING GERAL (respeita as permissões de quem consulta)
-- -----------------------------------------------------------------------------
create or replace function public.ranking_geral(
  p_academy uuid,
  p_sexo char(1) default null,
  p_categoria text default null,
  p_modalidade text default null,
  p_dojo uuid default null,
  p_professor uuid default null,
  p_ano int default null)
returns table (
  aluno_id uuid, nome text, sexo char(1), idade int, categoria text,
  graduacao_nome text, graduacao_cor text, graduacao_ordem int,
  dojo_id uuid, dojo_nome text, foto_path text,
  pontos bigint, competicoes bigint, ouros bigint, pratas bigint, bronzes bigint, posicao bigint)
language sql stable security invoker set search_path = public as $$
  with pts as (
    select p.aluno_id,
           sum(p.pontos) as pontos,
           count(distinct p.competicao_id) as competicoes,
           count(*) filter (where p.colocacao = 'ouro')   as ouros,
           count(*) filter (where p.colocacao = 'prata')  as pratas,
           count(*) filter (where p.colocacao = 'bronze') as bronzes
    from ranking_v_pontos p
    where p.academy_id = p_academy
      and (p_modalidade is null or p.modalidade = p_modalidade)
      and (p_ano is null or extract(year from p.competicao_data) = p_ano)
    group by p.aluno_id
  )
  select a.aluno_id, a.nome, a.sexo, a.idade, a.categoria,
         a.graduacao_nome, a.graduacao_cor, a.graduacao_ordem,
         a.dojo_id, a.dojo_nome, a.foto_path,
         coalesce(pts.pontos, 0), coalesce(pts.competicoes, 0),
         coalesce(pts.ouros, 0), coalesce(pts.pratas, 0), coalesce(pts.bronzes, 0),
         rank() over (order by coalesce(pts.pontos, 0) desc)
  from ranking_v_atletas a
  left join pts on pts.aluno_id = a.aluno_id
  where a.academy_id = p_academy
    and (p_sexo is null or a.sexo = p_sexo)
    and (p_categoria is null or a.categoria = p_categoria)
    and (p_dojo is null or a.dojo_id = p_dojo)
    and (p_professor is null or exists (
          select 1 from aluno_professores ap where ap.aluno_id = a.aluno_id and ap.professor_id = p_professor))
  order by coalesce(pts.pontos, 0) desc, a.nome
$$;

-- Ranking de professores: soma dos pontos dos alunos vinculados
create or replace function public.ranking_professores(p_academy uuid, p_ano int default null)
returns table (professor_id uuid, nome text, dojo_nome text, alunos bigint, pontos bigint, posicao bigint)
language sql stable security invoker set search_path = public as $$
  select pr.id, pr.nome, d.nome,
         count(distinct ap.aluno_id),
         coalesce(sum(p.pontos), 0),
         rank() over (order by coalesce(sum(p.pontos), 0) desc)
  from professores pr
  left join dojos d on d.id = pr.dojo_id
  left join aluno_professores ap on ap.professor_id = pr.id
  left join ranking_v_pontos p on p.aluno_id = ap.aluno_id
        and (p_ano is null or extract(year from p.competicao_data) = p_ano)
  where pr.academy_id = p_academy and pr.ativo
  group by pr.id, pr.nome, d.nome
  order by coalesce(sum(p.pontos), 0) desc, pr.nome
$$;

-- Salva os resultados de uma competição + modalidade de uma vez
-- p_linhas: [{ "aluno_id": "...", "inscrito": true, "colocacao": null }, ...]
create or replace function public.ranking_salvar_resultados(p_competicao uuid, p_modalidade text, p_linhas jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare c public.ranking_competicoes; l jsonb; v_qtd int := 0;
begin
  select * into c from ranking_competicoes where id = p_competicao;
  if c.id is null or not tem_papel(c.academy_id, papeis_ensino()) then
    raise exception 'Competição não encontrada ou sem permissão';
  end if;
  if not ranking_modalidade_valida(p_modalidade) then raise exception 'Modalidade inválida'; end if;

  for l in select * from jsonb_array_elements(p_linhas) loop
    if (p_modalidade = 'inscricao' and coalesce((l ->> 'inscrito')::boolean, false))
       or (p_modalidade <> 'inscricao' and nullif(l ->> 'colocacao', '') is not null) then
      insert into ranking_resultados (academy_id, competicao_id, aluno_id, modalidade, inscrito, colocacao)
      values (c.academy_id, c.id, (l ->> 'aluno_id')::uuid, p_modalidade,
              p_modalidade = 'inscricao', case when p_modalidade = 'inscricao' then null else l ->> 'colocacao' end)
      on conflict (competicao_id, aluno_id, modalidade) do update
        set inscrito = excluded.inscrito, colocacao = excluded.colocacao;
      v_qtd := v_qtd + 1;
    else
      delete from ranking_resultados
       where competicao_id = c.id and aluno_id = (l ->> 'aluno_id')::uuid and modalidade = p_modalidade;
    end if;
  end loop;
  return v_qtd;
end $$;
revoke execute on function public.ranking_salvar_resultados(uuid, text, jsonb) from public, anon;
grant  execute on function public.ranking_salvar_resultados(uuid, text, jsonb) to authenticated;

-- -----------------------------------------------------------------------------
-- RANKING PÚBLICO (link aberto, opcional por academia)
-- Mostra só primeiro + segundo nome, categoria, faixa, dojô e pontos.
-- -----------------------------------------------------------------------------
alter table public.academies add column if not exists ranking_publico boolean not null default false;

create or replace function public.ranking_publico_academia(p_slug text)
returns table (academia_nome text, academia_logo text, dojos jsonb)
language sql stable security definer set search_path = public as $$
  select a.nome, a.logo_path,
         (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'nome', d.nome) order by d.nome), '[]')
            from dojos d where d.academy_id = a.id and d.ativo)
  from academies a where a.slug = p_slug and a.ranking_publico
$$;

create or replace function public.ranking_publico(
  p_slug text, p_sexo char(1) default null, p_categoria text default null,
  p_modalidade text default null, p_dojo uuid default null, p_ano int default null)
returns table (nome text, sexo char(1), categoria text, graduacao_nome text, graduacao_cor text,
               dojo_nome text, pontos bigint, competicoes bigint, ouros bigint, pratas bigint, bronzes bigint, posicao bigint)
language sql stable security definer set search_path = public as $$
  with ac as (select id from academies where slug = p_slug and ranking_publico),
  pts as (
    select p.aluno_id, sum(p.pontos) as pontos, count(distinct p.competicao_id) as competicoes,
           count(*) filter (where p.colocacao = 'ouro') as ouros,
           count(*) filter (where p.colocacao = 'prata') as pratas,
           count(*) filter (where p.colocacao = 'bronze') as bronzes
    from ranking_v_pontos p
    where p.academy_id = (select id from ac)
      and (p_modalidade is null or p.modalidade = p_modalidade)
      and (p_ano is null or extract(year from p.competicao_data) = p_ano)
    group by p.aluno_id
  )
  select array_to_string((regexp_split_to_array(trim(a.nome), '\s+'))[1:2], ' '),
         a.sexo, a.categoria, a.graduacao_nome, a.graduacao_cor, a.dojo_nome,
         pts.pontos, pts.competicoes, pts.ouros, pts.pratas, pts.bronzes,
         rank() over (order by pts.pontos desc)
  from ranking_v_atletas a
  join pts on pts.aluno_id = a.aluno_id            -- só quem já pontuou aparece no público
  where a.academy_id = (select id from ac)
    and (p_sexo is null or a.sexo = p_sexo)
    and (p_categoria is null or a.categoria = p_categoria)
    and (p_dojo is null or a.dojo_id = p_dojo)
  order by pts.pontos desc, a.nome
$$;
grant execute on function public.ranking_publico_academia(text) to anon, authenticated;
grant execute on function public.ranking_publico(text, char, text, text, uuid, int) to anon, authenticated;

-- -----------------------------------------------------------------------------
-- Tipos de competição padrão (academias novas e existentes)
-- -----------------------------------------------------------------------------
create or replace function public.ranking_seed_tipos(p_academy uuid)
returns void language sql security definer set search_path = public as $$
  insert into ranking_tipos_competicao (academy_id, nome, pontos_inscricao, pontos_ouro, pontos_prata, pontos_bronze, ordem)
  select p_academy, t.nome, t.pi, t.po, t.pp, t.pb, t.ordem
  from (values ('Copas e Municipais',    25,  50, 25, 15, 1),
               ('Campeonatos Estaduais', 45,  90, 45, 25, 2),
               ('Campeonatos Nacionais', 50, 120, 60, 30, 3),
               ('Campeonatos Mundiais',  75, 150, 75, 35, 4)) as t(nome, pi, po, pp, pb, ordem)
  where not exists (select 1 from ranking_tipos_competicao where academy_id = p_academy)
$$;
revoke execute on function public.ranking_seed_tipos(uuid) from public, anon, authenticated;

create or replace function public.trg_seed_academia_ranking()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform ranking_seed_tipos(new.id);
  return new;
end $$;
create trigger trg_academies_seed_ranking after insert on public.academies
  for each row execute function public.trg_seed_academia_ranking();

select public.ranking_seed_tipos(id) from public.academies;

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.professores               enable row level security;
alter table public.aluno_professores         enable row level security;
alter table public.ranking_tipos_competicao  enable row level security;
alter table public.ranking_competicoes       enable row level security;
alter table public.ranking_resultados        enable row level security;

create policy prof_select on public.professores for select using (public.tem_papel(academy_id));
create policy prof_write  on public.professores for all
  using (public.tem_papel(academy_id, public.papeis_gestao()))
  with check (public.tem_papel(academy_id, public.papeis_gestao()));

create policy alprof_select on public.aluno_professores for select using (public.tem_papel(academy_id));
create policy alprof_write  on public.aluno_professores for all
  using (public.tem_papel(academy_id, public.papeis_ensino()))
  with check (public.tem_papel(academy_id, public.papeis_ensino()));

create policy rk_tipos_select on public.ranking_tipos_competicao for select using (public.tem_papel(academy_id));
create policy rk_tipos_write  on public.ranking_tipos_competicao for all
  using (public.tem_papel(academy_id, public.papeis_gestao()))
  with check (public.tem_papel(academy_id, public.papeis_gestao()));

create policy rk_comp_select on public.ranking_competicoes for select using (public.tem_papel(academy_id));
create policy rk_comp_write  on public.ranking_competicoes for all
  using (public.tem_papel(academy_id, public.papeis_ensino()))
  with check (public.tem_papel(academy_id, public.papeis_ensino()));

create policy rk_res_select on public.ranking_resultados for select using (public.tem_papel(academy_id));
create policy rk_res_write  on public.ranking_resultados for all
  using (public.tem_papel(academy_id, public.papeis_ensino()))
  with check (public.tem_papel(academy_id, public.papeis_ensino()));
