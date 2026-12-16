-- =============================================================================
-- 24 · Campeonatos (o antigo "Shiai Manager", agora dentro da academia)
--
-- Mesmas regras do sistema original:
--  • quem cria a competição é o organizador (dono e admin da academia também)
--  • fases: inscrições → em andamento → finalizada (com volta, se não houver lutas)
--  • com a competição iniciada, inscrições, categorias e súmulas ficam trancadas
--  • professor cadastra e vê só os próprios atletas; mesário só abre a mesa
--  • a mesa reserva a categoria no koto, registra as lutas e conclui
-- Novo: professores e mesários vêm da EQUIPE da academia (sem convite por
-- e-mail) e o atleta pode vir dos alunos da academia.
-- =============================================================================

create table if not exists public.camp_competicoes (
  id            uuid primary key default gen_random_uuid(),
  academy_id    uuid not null references public.academies(id) on delete cascade,
  owner_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nome          text not null check (length(trim(nome)) > 0),
  local         text,
  datas         date[] not null default '{}',
  federacao     text,
  logo          text,
  status        text not null default 'inscricoes' check (status in ('inscricoes','andamento','finalizada')),
  iniciada_em   timestamptz,
  finalizada_em timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists camp_competicoes_academia_idx on public.camp_competicoes (academy_id, created_at desc);

create table if not exists public.camp_membros (
  competicao_id uuid not null references public.camp_competicoes(id) on delete cascade,
  user_id       uuid not null references auth.users(id) on delete cascade,
  nome          text,
  email         text,
  papel         text not null default 'professor' check (papel in ('professor','mesario')),
  created_at    timestamptz not null default now(),
  primary key (competicao_id, user_id)
);

create table if not exists public.camp_categorias (
  id            uuid primary key default gen_random_uuid(),
  competicao_id uuid not null references public.camp_competicoes(id) on delete cascade,
  codigo        int,
  nome          text not null,
  modalidade    text not null check (modalidade in ('kata','kumite')),
  sexo          text not null default 'X' check (sexo in ('M','F','X')),
  idade_min     int,
  idade_max     int,
  faixas        text,
  pcd           boolean not null default false,
  created_at    timestamptz not null default now()
);
create index if not exists camp_categorias_comp_idx on public.camp_categorias (competicao_id);
create unique index if not exists camp_categorias_codigo_idx on public.camp_categorias (competicao_id, codigo) where codigo is not null;

create table if not exists public.camp_atletas (
  id                  uuid primary key default gen_random_uuid(),
  competicao_id       uuid not null references public.camp_competicoes(id) on delete cascade,
  aluno_id            uuid references public.alunos(id) on delete set null,
  created_by          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  cadastrado_por_nome text,
  nome                text not null,
  idade               int,
  sexo                text check (sexo in ('M','F')),
  graduacao           text,
  equipe              text,
  categorias          uuid[] not null default '{}',
  pcd                 boolean not null default false,
  pcd_descricao       text,
  created_at          timestamptz not null default now()
);
create index if not exists camp_atletas_comp_idx on public.camp_atletas (competicao_id);

create table if not exists public.camp_chaves (
  categoria_id  uuid primary key references public.camp_categorias(id) on delete cascade,
  competicao_id uuid not null references public.camp_competicoes(id) on delete cascade,
  dados         jsonb not null,
  updated_at    timestamptz not null default now()
);

create table if not exists public.camp_mesas (
  categoria_id   uuid primary key references public.camp_categorias(id) on delete cascade,
  competicao_id  uuid not null references public.camp_competicoes(id) on delete cascade,
  status         text not null default 'livre' check (status in ('livre','andamento','concluida')),
  koto           text,
  reservado_por  uuid references auth.users(id) on delete set null,
  reservado_nome text,
  reservado_em   timestamptz,
  classificacao  jsonb,
  concluida_em   timestamptz,
  atualizado_em  timestamptz not null default now()
);
create index if not exists camp_mesas_comp_idx on public.camp_mesas (competicao_id);

create table if not exists public.camp_lutas (
  id              uuid primary key default gen_random_uuid(),
  competicao_id   uuid not null references public.camp_competicoes(id) on delete cascade,
  categoria_id    uuid not null references public.camp_categorias(id) on delete cascade,
  chave           text not null,
  numero          int,
  fase            text,
  modalidade      text,
  aka             jsonb,
  ao              jsonb,
  vencedor        text not null check (vencedor in ('aka','ao')),
  vencedor_id     text,
  detalhes        jsonb not null default '{}',
  koto            text,
  registrado_por  uuid references auth.users(id) on delete set null,
  registrado_nome text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (categoria_id, chave)
);
create index if not exists camp_lutas_comp_idx on public.camp_lutas (competicao_id);

-- ---------------------------------------------------------------- quem pode
create or replace function public.camp_e_dono(c uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from camp_competicoes x where x.id = c
                 and (x.owner_id = auth.uid() or tem_papel(x.academy_id, papeis_gestao())));
$$;

create or replace function public.camp_papel_na(c uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when camp_e_dono(c) then 'dono'
    else (select m.papel from camp_membros m join camp_competicoes x on x.id = m.competicao_id
          where m.competicao_id = c and m.user_id = auth.uid() and tem_papel(x.academy_id))
  end;
$$;

create or replace function public.camp_e_membro(c uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select camp_papel_na(c) is not null;
$$;

create or replace function public.camp_e_professor(c uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(camp_papel_na(c) in ('dono', 'professor'), false);
$$;

create or replace function public.camp_status_da(c uuid)
returns text language sql stable security definer set search_path = public as $$
  select status from camp_competicoes where id = c;
$$;

-- ---------------------------------------------------------------- mesa
create or replace function public.camp_pode_registrar(p_categoria uuid)
returns uuid language plpgsql stable security definer set search_path = public as $$
declare v_comp uuid; v_mesa camp_mesas;
begin
  select competicao_id into v_comp from camp_categorias where id = p_categoria;
  if v_comp is null or not camp_e_membro(v_comp) then raise exception 'Você não faz parte desta competição.'; end if;
  if camp_status_da(v_comp) <> 'andamento' then raise exception 'A competição não está em andamento.'; end if;
  select * into v_mesa from camp_mesas where categoria_id = p_categoria;
  if v_mesa.status = 'concluida' then raise exception 'Esta categoria já foi concluída. Para corrigir, reabra a categoria.'; end if;
  if not camp_e_dono(v_comp) and coalesce(v_mesa.reservado_por, '00000000-0000-0000-0000-000000000000'::uuid) <> auth.uid() then
    raise exception 'Abra a categoria na mesa antes de registrar resultados.';
  end if;
  return v_comp;
end $$;

create or replace function public.camp_reservar_categoria(p_categoria uuid, p_koto text, p_forcar boolean default false)
returns public.camp_mesas language plpgsql security definer set search_path = public as $$
declare v_comp uuid; v_mesa camp_mesas; v_nome text; v_acad uuid;
begin
  select c.competicao_id, x.academy_id into v_comp, v_acad from camp_categorias c join camp_competicoes x on x.id = c.competicao_id where c.id = p_categoria;
  if v_comp is null or not camp_e_membro(v_comp) then raise exception 'Você não faz parte desta competição.'; end if;
  if camp_status_da(v_comp) <> 'andamento' then raise exception 'A competição não está em andamento.'; end if;
  if not exists (select 1 from camp_chaves where categoria_id = p_categoria) then raise exception 'Esta categoria ainda não tem súmula sorteada.'; end if;
  insert into camp_mesas (categoria_id, competicao_id) values (p_categoria, v_comp) on conflict (categoria_id) do nothing;
  select * into v_mesa from camp_mesas where categoria_id = p_categoria for update;
  if v_mesa.status = 'concluida' then raise exception 'Esta categoria já foi concluída. Para corrigir, reabra a categoria.'; end if;
  if v_mesa.reservado_por is not null and v_mesa.reservado_por <> auth.uid() and not p_forcar then
    raise exception 'Esta categoria está aberta no % por %.', coalesce(nullif(v_mesa.koto, ''), 'outro koto'), coalesce(v_mesa.reservado_nome, 'outro mesário');
  end if;
  if v_mesa.reservado_por is not null and v_mesa.reservado_por <> auth.uid() and p_forcar
     and not camp_e_dono(v_comp) and v_mesa.atualizado_em > now() - interval '10 minutes' then
    raise exception 'Só o organizador pode assumir uma categoria em uso. Se o outro koto parou, espere 10 minutos sem atividade.';
  end if;
  v_nome := nome_da_pessoa(v_acad, auth.uid());
  update camp_mesas set status = 'andamento', koto = nullif(trim(p_koto), ''), reservado_por = auth.uid(),
         reservado_nome = v_nome, reservado_em = now(), atualizado_em = now()
   where categoria_id = p_categoria returning * into v_mesa;
  return v_mesa;
end $$;

create or replace function public.camp_registrar_luta(p_categoria uuid, p_chave text, p_numero integer, p_fase text, p_modalidade text,
  p_aka jsonb, p_ao jsonb, p_vencedor text, p_vencedor_id text, p_detalhes jsonb, p_koto text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_comp uuid; v_nome text; v_id uuid;
begin
  v_comp := camp_pode_registrar(p_categoria);
  if p_vencedor not in ('aka', 'ao') then raise exception 'Escolha o vencedor da luta.'; end if;
  v_nome := nome_da_pessoa((select academy_id from camp_competicoes where id = v_comp), auth.uid());
  insert into camp_lutas (competicao_id, categoria_id, chave, numero, fase, modalidade, aka, ao,
                          vencedor, vencedor_id, detalhes, koto, registrado_por, registrado_nome)
  values (v_comp, p_categoria, p_chave, p_numero, p_fase, p_modalidade, p_aka, p_ao,
          p_vencedor, p_vencedor_id, coalesce(p_detalhes, '{}'::jsonb), nullif(trim(p_koto), ''), auth.uid(), v_nome)
  on conflict (categoria_id, chave) do update
     set numero = excluded.numero, fase = excluded.fase, modalidade = excluded.modalidade,
         aka = excluded.aka, ao = excluded.ao, vencedor = excluded.vencedor, vencedor_id = excluded.vencedor_id,
         detalhes = excluded.detalhes, koto = excluded.koto, registrado_por = excluded.registrado_por,
         registrado_nome = excluded.registrado_nome, updated_at = now()
  returning id into v_id;
  update camp_mesas set atualizado_em = now() where categoria_id = p_categoria;
  return v_id;
end $$;

create or replace function public.camp_apagar_lutas(p_categoria uuid, p_chaves text[])
returns int language plpgsql security definer set search_path = public as $$
declare v_qtd int;
begin
  perform camp_pode_registrar(p_categoria);
  delete from camp_lutas where categoria_id = p_categoria and chave = any(p_chaves);
  get diagnostics v_qtd = row_count;
  update camp_mesas set atualizado_em = now() where categoria_id = p_categoria;
  return v_qtd;
end $$;

create or replace function public.camp_concluir_categoria(p_categoria uuid, p_classificacao jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform camp_pode_registrar(p_categoria);
  update camp_mesas set status = 'concluida', classificacao = p_classificacao, concluida_em = now(),
         reservado_por = null, atualizado_em = now()
   where categoria_id = p_categoria;
end $$;

create or replace function public.camp_liberar_categoria(p_categoria uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_comp uuid;
begin
  select competicao_id into v_comp from camp_categorias where id = p_categoria;
  update camp_mesas
     set reservado_por = null, atualizado_em = now(),
         status = case when exists (select 1 from camp_lutas where categoria_id = p_categoria) then 'andamento' else 'livre' end
   where categoria_id = p_categoria and status <> 'concluida'
     and (reservado_por = auth.uid() or camp_e_dono(v_comp));
end $$;

create or replace function public.camp_reabrir_categoria(p_categoria uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_comp uuid;
begin
  select competicao_id into v_comp from camp_categorias where id = p_categoria;
  if v_comp is null or not camp_e_membro(v_comp) or camp_papel_na(v_comp) = 'professor' then
    raise exception 'Apenas o organizador ou um mesário pode reabrir a categoria.';
  end if;
  if camp_status_da(v_comp) <> 'andamento' then raise exception 'A competição não está em andamento.'; end if;
  update camp_mesas set status = 'andamento', classificacao = null, concluida_em = null, atualizado_em = now()
   where categoria_id = p_categoria;
end $$;

create or replace function public.camp_mudar_fase(p_competicao uuid, p_status text)
returns text language plpgsql security definer set search_path = public as $$
declare v_atual text;
begin
  if not camp_e_dono(p_competicao) then raise exception 'Apenas o organizador pode mudar a fase da competição.'; end if;
  select status into v_atual from camp_competicoes where id = p_competicao;
  if not ((v_atual = 'inscricoes' and p_status = 'andamento')
       or (v_atual = 'andamento'  and p_status in ('finalizada', 'inscricoes'))
       or (v_atual = 'finalizada' and p_status = 'andamento')) then
    raise exception 'Não é possível passar de % para %.', v_atual, p_status;
  end if;
  if v_atual = 'andamento' and p_status = 'inscricoes' and exists (select 1 from camp_lutas where competicao_id = p_competicao) then
    raise exception 'Já existem lutas registradas. Para voltar às inscrições, apague os resultados das categorias primeiro.';
  end if;
  perform set_config('shiai.mudar_fase', 'sim', true);
  update camp_competicoes
     set status = p_status,
         iniciada_em = case when p_status = 'andamento' and v_atual = 'inscricoes' then now() else iniciada_em end,
         finalizada_em = case when p_status = 'finalizada' then now() else null end
   where id = p_competicao;
  if p_status = 'inscricoes' then delete from camp_mesas where competicao_id = p_competicao; end if;
  perform set_config('shiai.mudar_fase', '', true);
  return p_status;
end $$;

-- ---------------------------------------------------------------- equipe (da academia)
create or replace function public.camp_equipe_disponivel(p_competicao uuid)
returns table (user_id uuid, nome text, email text, papel_academia text)
language sql stable security definer set search_path = public as $$
  select distinct on (m.user_id) m.user_id, nome_da_pessoa(x.academy_id, m.user_id), u.email::text, m.papel::text
  from camp_competicoes x
  join academy_members m on m.academy_id = x.academy_id
  join auth.users u on u.id = m.user_id
  where x.id = p_competicao and camp_e_dono(p_competicao)
  order by m.user_id;
$$;

create or replace function public.camp_adicionar_membro(p_competicao uuid, p_user uuid, p_papel text)
returns text language plpgsql security definer set search_path = public as $$
declare x camp_competicoes; v_nome text; v_email text;
begin
  if p_papel not in ('professor', 'mesario') then raise exception 'Cargo inválido.'; end if;
  select * into x from camp_competicoes where id = p_competicao;
  if x.id is null or not camp_e_dono(p_competicao) then raise exception 'Apenas o organizador da competição pode chamar a equipe.'; end if;
  if p_user = x.owner_id then raise exception 'Essa pessoa já é a organizadora desta competição.'; end if;
  if not exists (select 1 from academy_members where academy_id = x.academy_id and user_id = p_user) then
    raise exception 'Essa pessoa não faz parte da equipe da academia.';
  end if;
  v_nome := nome_da_pessoa(x.academy_id, p_user);
  select email into v_email from auth.users where id = p_user;
  insert into camp_membros (competicao_id, user_id, nome, email, papel)
  values (p_competicao, p_user, v_nome, v_email, p_papel)
  on conflict (competicao_id, user_id) do update set papel = excluded.papel, nome = excluded.nome, email = excluded.email;
  return v_nome;
end $$;

-- ---------------------------------------------------------------- gatilhos
create or replace function public.camp_trg_competicao()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not tem_papel(new.academy_id, papeis_ensino()) then raise exception 'Sem permissão para criar competições nesta academia.'; end if;
    new.status := 'inscricoes'; new.iniciada_em := null; new.finalizada_em := null;
    return new;
  end if;
  if new.academy_id is distinct from old.academy_id or new.owner_id is distinct from old.owner_id then
    raise exception 'Não é permitido mudar a academia ou o organizador da competição.';
  end if;
  if new.status is distinct from old.status and coalesce(current_setting('shiai.mudar_fase', true), '') <> 'sim' then
    raise exception 'Use os botões de iniciar, finalizar ou reabrir a competição.';
  end if;
  return new;
end $$;
drop trigger if exists camp_competicao on public.camp_competicoes;
create trigger camp_competicao before insert or update on public.camp_competicoes for each row execute function public.camp_trg_competicao();

create or replace function public.camp_travar_inscricoes()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_comp uuid; v_status text;
begin
  v_comp := case when tg_op = 'DELETE' then old.competicao_id else new.competicao_id end;
  select status into v_status from camp_competicoes where id = v_comp;
  if v_status is null or v_status = 'inscricoes' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_table_name = 'camp_atletas' and tg_op = 'UPDATE' then
    -- troca de nome do professor ou exclusão de conta mexem só em outros campos
    if to_jsonb(new) - array['cadastrado_por_nome','created_by','aluno_id'] = to_jsonb(old) - array['cadastrado_por_nome','created_by','aluno_id'] then
      return new;
    end if;
  end if;
  raise exception 'A competição já foi iniciada: inscrições, categorias e súmulas ficam trancadas até ela voltar para a fase de inscrições.';
end $$;
drop trigger if exists camp_atletas_trava on public.camp_atletas;
create trigger camp_atletas_trava before insert or update or delete on public.camp_atletas for each row execute function public.camp_travar_inscricoes();
drop trigger if exists camp_categorias_trava on public.camp_categorias;
create trigger camp_categorias_trava before insert or update or delete on public.camp_categorias for each row execute function public.camp_travar_inscricoes();
drop trigger if exists camp_chaves_trava on public.camp_chaves;
create trigger camp_chaves_trava before insert or update or delete on public.camp_chaves for each row execute function public.camp_travar_inscricoes();

create or replace function public.camp_limpar_categoria_atletas()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update camp_atletas set categorias = array_remove(categorias, old.id)
   where competicao_id = old.competicao_id and old.id = any(categorias);
  return old;
end $$;
drop trigger if exists camp_categorias_limpar on public.camp_categorias;
create trigger camp_categorias_limpar after delete on public.camp_categorias for each row execute function public.camp_limpar_categoria_atletas();

create or replace function public.camp_trg_atleta()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.cadastrado_por_nome := nome_da_pessoa((select academy_id from camp_competicoes where id = new.competicao_id), new.created_by);
    if new.aluno_id is not null and not exists (
      select 1 from alunos al join camp_competicoes x on x.academy_id = al.academy_id where al.id = new.aluno_id and x.id = new.competicao_id) then
      raise exception 'Este aluno não é desta academia.';
    end if;
  elsif new.created_by is distinct from old.created_by or new.competicao_id is distinct from old.competicao_id then
    raise exception 'Não é permitido mudar a competição ou o autor do atleta.';
  end if;
  return new;
end $$;
drop trigger if exists camp_atleta on public.camp_atletas;
create trigger camp_atleta before insert or update on public.camp_atletas for each row execute function public.camp_trg_atleta();

-- ---------------------------------------------------------------- RLS
alter table public.camp_competicoes enable row level security;
alter table public.camp_membros enable row level security;
alter table public.camp_categorias enable row level security;
alter table public.camp_atletas enable row level security;
alter table public.camp_chaves enable row level security;
alter table public.camp_mesas enable row level security;
alter table public.camp_lutas enable row level security;

-- (a regra de leitura olha as colunas direto, para funcionar logo depois de criar)
drop policy if exists camp_comp_sel on public.camp_competicoes;
create policy camp_comp_sel on public.camp_competicoes for select using (
  owner_id = auth.uid() or tem_papel(academy_id, papeis_gestao())
  or (tem_papel(academy_id) and exists (select 1 from camp_membros m where m.competicao_id = camp_competicoes.id and m.user_id = auth.uid())));
drop policy if exists camp_comp_ins on public.camp_competicoes;
create policy camp_comp_ins on public.camp_competicoes for insert with check (owner_id = auth.uid() and tem_papel(academy_id, papeis_ensino()));
drop policy if exists camp_comp_upd on public.camp_competicoes;
create policy camp_comp_upd on public.camp_competicoes for update
  using (owner_id = auth.uid() or tem_papel(academy_id, papeis_gestao()))
  with check (owner_id = auth.uid() or tem_papel(academy_id, papeis_gestao()));
drop policy if exists camp_comp_del on public.camp_competicoes;
create policy camp_comp_del on public.camp_competicoes for delete using (owner_id = auth.uid() or tem_papel(academy_id, papeis_gestao()));

drop policy if exists camp_membros_sel on public.camp_membros;
create policy camp_membros_sel on public.camp_membros for select using (user_id = auth.uid() or camp_e_dono(competicao_id));
drop policy if exists camp_membros_upd on public.camp_membros;
create policy camp_membros_upd on public.camp_membros for update using (camp_e_dono(competicao_id)) with check (camp_e_dono(competicao_id));
drop policy if exists camp_membros_del on public.camp_membros;
create policy camp_membros_del on public.camp_membros for delete using (user_id = auth.uid() or camp_e_dono(competicao_id));

drop policy if exists camp_cat_sel on public.camp_categorias;
create policy camp_cat_sel on public.camp_categorias for select using (camp_e_membro(competicao_id));
drop policy if exists camp_cat_dono on public.camp_categorias;
create policy camp_cat_dono on public.camp_categorias for all using (camp_e_dono(competicao_id)) with check (camp_e_dono(competicao_id));

drop policy if exists camp_atl_sel on public.camp_atletas;
create policy camp_atl_sel on public.camp_atletas for select
  using (camp_e_dono(competicao_id) or (created_by = auth.uid() and camp_e_professor(competicao_id)));
drop policy if exists camp_atl_ins on public.camp_atletas;
create policy camp_atl_ins on public.camp_atletas for insert with check (created_by = auth.uid() and camp_e_professor(competicao_id));
drop policy if exists camp_atl_upd on public.camp_atletas;
create policy camp_atl_upd on public.camp_atletas for update
  using (camp_e_dono(competicao_id) or (created_by = auth.uid() and camp_e_professor(competicao_id)))
  with check (camp_e_professor(competicao_id));
drop policy if exists camp_atl_del on public.camp_atletas;
create policy camp_atl_del on public.camp_atletas for delete
  using (camp_e_dono(competicao_id) or (created_by = auth.uid() and camp_e_professor(competicao_id)));

drop policy if exists camp_chaves_dono on public.camp_chaves;
create policy camp_chaves_dono on public.camp_chaves for all using (camp_e_dono(competicao_id)) with check (camp_e_dono(competicao_id));
drop policy if exists camp_chaves_equipe on public.camp_chaves;
create policy camp_chaves_equipe on public.camp_chaves for select using (camp_e_membro(competicao_id) and camp_status_da(competicao_id) <> 'inscricoes');

drop policy if exists camp_mesas_sel on public.camp_mesas;
create policy camp_mesas_sel on public.camp_mesas for select using (camp_e_membro(competicao_id));
drop policy if exists camp_lutas_sel on public.camp_lutas;
create policy camp_lutas_sel on public.camp_lutas for select using (camp_e_membro(competicao_id));

grant select, insert, update, delete on public.camp_competicoes, public.camp_membros, public.camp_categorias,
  public.camp_atletas, public.camp_chaves, public.camp_mesas, public.camp_lutas to authenticated;
revoke all on public.camp_competicoes, public.camp_membros, public.camp_categorias,
  public.camp_atletas, public.camp_chaves, public.camp_mesas, public.camp_lutas from anon;

do $$
declare f text;
begin
  foreach f in array array[
    'camp_reservar_categoria(uuid, text, boolean)',
    'camp_registrar_luta(uuid, text, integer, text, text, jsonb, jsonb, text, text, jsonb, text)',
    'camp_apagar_lutas(uuid, text[])', 'camp_concluir_categoria(uuid, jsonb)', 'camp_liberar_categoria(uuid)',
    'camp_reabrir_categoria(uuid)', 'camp_mudar_fase(uuid, text)', 'camp_equipe_disponivel(uuid)',
    'camp_adicionar_membro(uuid, uuid, text)', 'camp_papel_na(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['camp_mesas','camp_lutas'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;
