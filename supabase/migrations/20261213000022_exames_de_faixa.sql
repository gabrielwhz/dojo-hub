-- =============================================================================
-- 22 · Exames de faixa (o antigo sistema "Exame de Faixa", agora dentro da academia)
--
-- Mesmas regras do sistema original:
--  • o professor que cria o exame é o "professor mestre" (dono e admin da
--    academia também podem tudo, como mestre)
--  • os professores do exame vêm da EQUIPE da academia (sem convite por e-mail)
--  • baterias → grupos (mesas) → rodízio Kihon → Katá → Kumitê entre avaliadores
--  • cada avaliador lança a nota do grupo que está com ele e confirma
--  • o mestre só gira os grupos quando todos confirmam
--  • ao finalizar a bateria, as médias são calculadas (regra do exame)
--  • faixa branca não faz Kumitê
-- Novo: o atleta pode vir dos alunos da academia e, se aprovado, a faixa nova
-- vai para a ficha do aluno (histórico de graduações).
-- =============================================================================

-- ---------------------------------------------------------------- tabelas
create table if not exists public.exames (
  id             uuid primary key default gen_random_uuid(),
  academy_id     uuid not null references public.academies(id) on delete cascade,
  owner_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nome           text not null check (length(trim(nome)) > 0),
  data           date,
  local          text,
  componentes    text[] not null default array['kihon','kata','kumite','teorica'],
  media_minima   numeric(4,2) not null default 7 check (media_minima between 0 and 10),
  casas_decimais int not null default 1 check (casas_decimais in (1, 2)),
  arredondamento text not null default 'cima' check (arredondamento in ('cima', 'normal')),
  avaliadores    uuid[] not null default '{}',
  created_at     timestamptz not null default now(),
  check (componentes <@ array['kihon','kata','kumite','teorica'] and cardinality(componentes) > 0)
);
create index if not exists exames_academia_idx on public.exames (academy_id, data desc);

create table if not exists public.exame_membros (
  exame_id   uuid not null references public.exames(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  nome       text,
  email      text,
  papel      text not null default 'professor' check (papel in ('mestre', 'professor')),
  created_at timestamptz not null default now(),
  primary key (exame_id, user_id)
);

create table if not exists public.exame_baterias (
  id            uuid primary key default gen_random_uuid(),
  exame_id      uuid not null references public.exames(id) on delete cascade,
  nome          text not null,
  ordem         int not null default 1,
  status        text not null default 'preparando' check (status in ('preparando','em_andamento','pausada','finalizada')),
  fase          text not null default 'kihon' check (fase in ('kihon','kata','kumite')),
  notas         text[] not null default array['kihon','kata','kumite'],
  iniciada_em   timestamptz,
  finalizada_em timestamptz,
  tempos        jsonb not null default '{}',
  fase_desde    timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists exame_baterias_exame_idx on public.exame_baterias (exame_id, ordem);

create table if not exists public.exame_mesas (
  id            uuid primary key default gen_random_uuid(),
  bateria_id    uuid not null references public.exame_baterias(id) on delete cascade,
  exame_id      uuid not null references public.exames(id) on delete cascade,
  numero        int not null default 1,
  examinador_id uuid references auth.users(id) on delete set null,
  ativa         boolean not null default true,
  created_at    timestamptz not null default now()
);
create index if not exists exame_mesas_bateria_idx on public.exame_mesas (bateria_id, numero);
create index if not exists exame_mesas_exame_idx on public.exame_mesas (exame_id);

create table if not exists public.exame_atletas (
  id             uuid primary key default gen_random_uuid(),
  exame_id       uuid not null references public.exames(id) on delete cascade,
  aluno_id       uuid references public.alunos(id) on delete set null,
  nome           text not null check (length(trim(nome)) > 0),
  idade          int check (idade between 0 and 120),
  graduacao      text,
  nota_teorica   numeric(4,2) check (nota_teorica between 0 and 10),
  professor_nome text,
  created_by     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  bateria_id     uuid references public.exame_baterias(id) on delete set null,
  mesa_id        uuid references public.exame_mesas(id) on delete set null,
  ordem          int not null default 0,
  faltou         boolean not null default false,
  presenca       text not null default 'pendente' check (presenca in ('pendente','presente','ausente')),
  pcd            boolean not null default false,
  pcd_obs        text,
  graduacao_aplicada_em timestamptz,
  created_at     timestamptz not null default now()
);
create index if not exists exame_atletas_exame_idx on public.exame_atletas (exame_id);
create index if not exists exame_atletas_bateria_idx on public.exame_atletas (bateria_id);
create unique index if not exists exame_atletas_aluno_idx on public.exame_atletas (exame_id, aluno_id) where aluno_id is not null;

create table if not exists public.exame_notas (
  atleta_id  uuid primary key references public.exame_atletas(id) on delete cascade,
  exame_id   uuid not null references public.exames(id) on delete cascade,
  kihon      numeric(4,2) check (kihon between 0 and 10),
  kata       numeric(4,2) check (kata between 0 and 10),
  kumite     numeric(4,2) check (kumite between 0 and 10),
  kihon_por  uuid references auth.users(id) on delete set null,
  kata_por   uuid references auth.users(id) on delete set null,
  kumite_por uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index if not exists exame_notas_exame_idx on public.exame_notas (exame_id);

create table if not exists public.exame_confirmacoes (
  mesa_id        uuid not null references public.exame_mesas(id) on delete cascade,
  fase           text not null check (fase in ('kihon','kata','kumite')),
  bateria_id     uuid not null references public.exame_baterias(id) on delete cascade,
  exame_id       uuid not null references public.exames(id) on delete cascade,
  confirmado_por uuid references auth.users(id) on delete set null,
  confirmado_em  timestamptz not null default now(),
  primary key (mesa_id, fase)
);
create index if not exists exame_confirmacoes_exame_idx on public.exame_confirmacoes (exame_id);

create table if not exists public.exame_resultados (
  atleta_id    uuid primary key references public.exame_atletas(id) on delete cascade,
  exame_id     uuid not null references public.exames(id) on delete cascade,
  bateria_id   uuid references public.exame_baterias(id) on delete cascade,
  kihon        numeric(4,2),
  kata         numeric(4,2),
  kumite       numeric(4,2),
  teorica      numeric(4,2),
  componentes  text[] not null,
  media_minima numeric(4,2) not null,
  media        numeric(4,2),
  situacao     text not null check (situacao in ('aprovado','reprovado','faltou','incompleto')),
  calculado_em timestamptz not null default now()
);
create index if not exists exame_resultados_exame_idx on public.exame_resultados (exame_id);

-- ---------------------------------------------------------------- quem pode
-- Nome de uma pessoa da equipe (cadastro de professor > nome da conta > e-mail)
create or replace function public.nome_da_pessoa(p_academy uuid, p_user uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(
    (select nullif(trim(nome), '') from professores where academy_id = p_academy and user_id = p_user and ativo order by created_at limit 1),
    (select nullif(trim(coalesce(raw_user_meta_data ->> 'nome', raw_user_meta_data ->> 'full_name', raw_user_meta_data ->> 'name')), '') from auth.users where id = p_user),
    (select split_part(email, '@', 1) from auth.users where id = p_user));
$$;

create or replace function public.exame_e_mestre(p_exame uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from exames e where e.id = p_exame
                 and (e.owner_id = auth.uid() or tem_papel(e.academy_id, papeis_gestao())));
$$;

create or replace function public.exame_e_membro(p_exame uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.exame_e_mestre(p_exame)
      or exists (select 1 from exame_membros m join exames e on e.id = m.exame_id
                 where m.exame_id = p_exame and m.user_id = auth.uid() and tem_papel(e.academy_id));
$$;

create or replace function public.exame_sem_kumite(p_graduacao text)
returns boolean language sql immutable as $$
  select regexp_replace(lower(trim(coalesce(p_graduacao, ''))), '^faixa\s+', '') like 'branca%';
$$;

-- ---------------------------------------------------------------- rodízio
create or replace function public.exame_mesa_atual(p_atleta uuid)
returns uuid language plpgsql stable security definer set search_path = public as $$
declare a exame_atletas; b exame_baterias; v_mesas uuid[]; v_pos int; v_rot int; v_n int;
begin
  select * into a from exame_atletas where id = p_atleta;
  if not found or a.mesa_id is null then return null; end if;
  select * into b from exame_baterias where id = a.bateria_id;
  select array_agg(id order by numero, created_at) into v_mesas from exame_mesas where bateria_id = a.bateria_id and ativa;
  v_n := coalesce(array_length(v_mesas, 1), 0);
  v_pos := array_position(v_mesas, a.mesa_id);
  if v_n = 0 or v_pos is null then return null; end if;
  v_rot := coalesce(array_position(b.notas, b.fase), 1) - 1;
  return v_mesas[((v_pos - 1 + v_rot) % v_n) + 1];
end $$;

create or replace function public.exame_pendencias_fase(p_bateria uuid, p_fase text)
returns text language plpgsql stable security definer set search_path = public as $$
declare r record; v text := '';
begin
  for r in select m.id, m.numero, coalesce(nullif(mb.nome, ''), 'sem avaliador') as quem
           from exame_mesas m
           left join exame_membros mb on mb.exame_id = m.exame_id and mb.user_id = m.examinador_id
           where m.bateria_id = p_bateria and m.ativa order by m.numero, m.created_at loop
    if exists (select 1 from exame_atletas a
               where a.bateria_id = p_bateria and not a.faltou and exame_mesa_atual(a.id) = r.id
                 and not (p_fase = 'kumite' and exame_sem_kumite(a.graduacao)))
       and not exists (select 1 from exame_confirmacoes c where c.mesa_id = r.id and c.fase = p_fase) then
      v := v || case when v = '' then '' else ', ' end || 'Avaliador ' || r.numero || ' (' || r.quem || ')';
    end if;
  end loop;
  return v;
end $$;

-- ---------------------------------------------------------------- resultado
create or replace function public.exame_recalcular_resultado(p_atleta uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  a exame_atletas; b exame_baterias; e exames; n exame_notas;
  v_soma numeric := 0; v_qtd int := 0; v_falta boolean := false;
  v_val numeric; v_comp text; v_media numeric; v_sit text; v_usadas text[] := '{}'; v_fator numeric;
begin
  select * into a from exame_atletas where id = p_atleta;
  if not found then return; end if;
  if a.bateria_id is not null then select * into b from exame_baterias where id = a.bateria_id; end if;
  if a.bateria_id is null or b.status is distinct from 'finalizada' then
    delete from exame_resultados where atleta_id = p_atleta;
    return;
  end if;
  select * into e from exames where id = a.exame_id;
  select * into n from exame_notas where atleta_id = p_atleta;

  foreach v_comp in array e.componentes loop
    if v_comp <> 'teorica' and not (v_comp = any (b.notas)) then continue; end if;
    if v_comp = 'kumite' and exame_sem_kumite(a.graduacao) then continue; end if;
    v_usadas := v_usadas || v_comp;
    v_val := case v_comp when 'kihon' then n.kihon when 'kata' then n.kata when 'kumite' then n.kumite when 'teorica' then a.nota_teorica end;
    if v_val is null then v_falta := true; else v_soma := v_soma + v_val; v_qtd := v_qtd + 1; end if;
  end loop;

  if a.faltou then
    v_sit := 'faltou'; v_media := null;
  elsif v_falta or v_qtd = 0 then
    v_sit := 'incompleto'; v_media := null;
  else
    v_fator := power(10, e.casas_decimais);
    if e.arredondamento = 'cima' then v_media := ceil(v_soma * v_fator / v_qtd) / v_fator;
    else v_media := round(v_soma / v_qtd, e.casas_decimais); end if;
    v_sit := case when v_media >= e.media_minima then 'aprovado' else 'reprovado' end;
  end if;

  insert into exame_resultados (atleta_id, exame_id, bateria_id, kihon, kata, kumite, teorica,
                                componentes, media_minima, media, situacao, calculado_em)
  values (a.id, a.exame_id, a.bateria_id, n.kihon, n.kata, n.kumite, a.nota_teorica,
          v_usadas, e.media_minima, v_media, v_sit, now())
  on conflict (atleta_id) do update set
    exame_id = excluded.exame_id, bateria_id = excluded.bateria_id,
    kihon = excluded.kihon, kata = excluded.kata, kumite = excluded.kumite, teorica = excluded.teorica,
    componentes = excluded.componentes, media_minima = excluded.media_minima,
    media = excluded.media, situacao = excluded.situacao, calculado_em = now();
end $$;

-- ---------------------------------------------------------------- ações (RPC)
create or replace function public.exame_criar_baterias(p_exame uuid, p_plano jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_ordem int; v_bat jsonb; v_mesa jsonb; v_bid uuid; v_mid uuid; v_num int; v_pos int;
  v_atl text; v_qtd int := 0; v_notas text[];
begin
  if not exame_e_mestre(p_exame) then raise exception 'Só o professor mestre pode criar baterias.'; end if;
  select coalesce(max(ordem), 0) into v_ordem from exame_baterias where exame_id = p_exame;
  for v_bat in select * from jsonb_array_elements(p_plano) loop
    v_ordem := v_ordem + 1;
    v_notas := array(select f from unnest(array['kihon','kata','kumite']) f where v_bat -> 'notas' is null or (v_bat -> 'notas') ? f);
    if cardinality(v_notas) = 0 then raise exception 'Escolha pelo menos uma nota para a bateria.'; end if;
    insert into exame_baterias (exame_id, nome, ordem, notas, fase)
    values (p_exame, coalesce(nullif(trim(v_bat ->> 'nome'), ''), 'Bateria ' || v_ordem), v_ordem, v_notas, v_notas[1])
    returning id into v_bid;
    v_qtd := v_qtd + 1; v_num := 0;
    for v_mesa in select * from jsonb_array_elements(coalesce(v_bat -> 'mesas', '[]'::jsonb)) loop
      v_num := v_num + 1;
      insert into exame_mesas (bateria_id, exame_id, numero, examinador_id)
      values (v_bid, p_exame, v_num, nullif(v_mesa ->> 'examinador_id', '')::uuid) returning id into v_mid;
      v_pos := 0;
      for v_atl in select * from jsonb_array_elements_text(coalesce(v_mesa -> 'atletas', '[]'::jsonb)) loop
        v_pos := v_pos + 1;
        update exame_atletas set mesa_id = v_mid, bateria_id = v_bid, ordem = v_pos where id = v_atl::uuid and exame_id = p_exame;
      end loop;
    end loop;
  end loop;
  return v_qtd;
end $$;

create or replace function public.exame_lancar_nota(p_atleta uuid, p_campo text, p_valor numeric)
returns void language plpgsql security definer set search_path = public as $$
declare
  a exame_atletas; b exame_baterias; m exame_mesas; v_mestre boolean;
  v_nome text := case p_campo when 'kihon' then 'Kihon' when 'kata' then 'Katá' else 'Kumitê' end;
begin
  if p_campo not in ('kihon','kata','kumite') then raise exception 'Nota inválida.'; end if;
  if p_valor is not null and (p_valor < 0 or p_valor > 10) then raise exception 'A nota precisa ser de 0 a 10.'; end if;
  select * into a from exame_atletas where id = p_atleta;
  if not found or not exame_e_membro(a.exame_id) then raise exception 'Atleta não encontrado.'; end if;
  v_mestre := exame_e_mestre(a.exame_id);
  if a.bateria_id is not null then
    select * into b from exame_baterias where id = a.bateria_id;
    if not (p_campo = any (b.notas)) then raise exception 'Esta bateria não tem nota de %.', v_nome; end if;
  end if;
  if p_campo = 'kumite' and exame_sem_kumite(a.graduacao) and p_valor is not null then raise exception 'Faixa branca não faz Kumitê.'; end if;
  if not v_mestre then
    if a.mesa_id is null or a.bateria_id is null then raise exception 'Este atleta não está com nenhum avaliador.'; end if;
    if b.status = 'pausada' then raise exception 'A bateria está pausada.'; end if;
    if b.status <> 'em_andamento' then raise exception 'A bateria não está em andamento.'; end if;
    if b.fase <> p_campo then
      raise exception 'Agora a bateria está na fase de %. A nota de % não pode ser lançada.',
        case b.fase when 'kihon' then 'Kihon' when 'kata' then 'Katá' else 'Kumitê' end, v_nome;
    end if;
    select * into m from exame_mesas where id = exame_mesa_atual(a.id);
    if m.examinador_id is distinct from auth.uid() then raise exception 'Este atleta não está com você nesta fase.'; end if;
    if exists (select 1 from exame_confirmacoes c where c.mesa_id = m.id and c.fase = p_campo) then
      raise exception 'Você já confirmou as notas desta fase. Toque em “Corrigir” para alterar.';
    end if;
    if a.faltou then raise exception 'O atleta está marcado como falta.'; end if;
  end if;
  insert into exame_notas (atleta_id, exame_id, updated_by) values (a.id, a.exame_id, auth.uid()) on conflict (atleta_id) do nothing;
  update exame_notas set
    kihon  = case when p_campo = 'kihon'  then p_valor else kihon end,
    kata   = case when p_campo = 'kata'   then p_valor else kata end,
    kumite = case when p_campo = 'kumite' then p_valor else kumite end,
    kihon_por  = case when p_campo = 'kihon'  then auth.uid() else kihon_por end,
    kata_por   = case when p_campo = 'kata'   then auth.uid() else kata_por end,
    kumite_por = case when p_campo = 'kumite' then auth.uid() else kumite_por end,
    updated_by = auth.uid(), updated_at = now()
  where atleta_id = a.id;
end $$;

create or replace function public.exame_confirmar_mesa(p_mesa uuid, p_fase text)
returns void language plpgsql security definer set search_path = public as $$
declare m exame_mesas; b exame_baterias; v_falta text; v_mestre boolean;
begin
  select * into m from exame_mesas where id = p_mesa;
  if not found or not exame_e_membro(m.exame_id) then raise exception 'Avaliador não encontrado.'; end if;
  v_mestre := exame_e_mestre(m.exame_id);
  if not v_mestre and m.examinador_id is distinct from auth.uid() then raise exception 'Este grupo não está com você.'; end if;
  if not m.ativa then raise exception 'Este avaliador está desativado.'; end if;
  select * into b from exame_baterias where id = m.bateria_id;
  if b.status not in ('em_andamento','pausada') or (b.status = 'pausada' and not v_mestre) then raise exception 'A bateria não está em andamento.'; end if;
  if b.fase <> p_fase then raise exception 'A bateria já está em outra fase.'; end if;
  select string_agg(a.nome, ', ' order by a.nome) into v_falta
  from exame_atletas a left join exame_notas n on n.atleta_id = a.id
  where a.bateria_id = b.id and not a.faltou and exame_mesa_atual(a.id) = m.id
    and not (p_fase = 'kumite' and exame_sem_kumite(a.graduacao))
    and (case p_fase when 'kihon' then n.kihon when 'kata' then n.kata else n.kumite end) is null;
  if v_falta is not null then raise exception 'Faltam notas de: %.', v_falta; end if;
  insert into exame_confirmacoes (mesa_id, fase, bateria_id, exame_id, confirmado_por)
  values (m.id, p_fase, b.id, m.exame_id, auth.uid()) on conflict (mesa_id, fase) do nothing;
end $$;

create or replace function public.exame_desfazer_confirmacao(p_mesa uuid, p_fase text)
returns void language plpgsql security definer set search_path = public as $$
declare m exame_mesas; b exame_baterias;
begin
  select * into m from exame_mesas where id = p_mesa;
  if not found or not exame_e_membro(m.exame_id) then raise exception 'Avaliador não encontrado.'; end if;
  if not exame_e_mestre(m.exame_id) and m.examinador_id is distinct from auth.uid() then raise exception 'Este grupo não está com você.'; end if;
  select * into b from exame_baterias where id = m.bateria_id;
  if b.status = 'finalizada' or b.fase <> p_fase then
    raise exception 'Esta fase já foi encerrada pelo professor mestre. Peça a ele para corrigir a nota.';
  end if;
  delete from exame_confirmacoes where mesa_id = m.id and fase = p_fase;
end $$;

create or replace function public.exame_desativar_mesa(p_mesa uuid)
returns int language plpgsql security definer set search_path = public as $$
declare m exame_mesas; b exame_baterias; r record; v_dest uuid; v_qtd int := 0;
begin
  select * into m from exame_mesas where id = p_mesa;
  if not found or not exame_e_mestre(m.exame_id) then raise exception 'Só o professor mestre pode desativar avaliadores.'; end if;
  select * into b from exame_baterias where id = m.bateria_id;
  if b.status = 'finalizada' then raise exception 'A bateria já foi finalizada.'; end if;
  if not m.ativa then return 0; end if;
  if (select count(*) from exame_mesas where bateria_id = m.bateria_id and ativa and id <> m.id) = 0 then
    raise exception 'A bateria precisa de pelo menos um avaliador ativo.';
  end if;
  update exame_mesas set ativa = false where id = m.id;
  for r in select id from exame_atletas where mesa_id = m.id order by graduacao, idade, nome loop
    select x.id into v_dest from exame_mesas x where x.bateria_id = m.bateria_id and x.ativa
    order by (select count(*) from exame_atletas a where a.mesa_id = x.id), x.numero limit 1;
    update exame_atletas set mesa_id = v_dest,
      ordem = coalesce((select max(ordem) from exame_atletas where mesa_id = v_dest), 0) + 1
    where id = r.id;
    v_qtd := v_qtd + 1;
  end loop;
  delete from exame_confirmacoes where mesa_id = m.id;
  return v_qtd;
end $$;

create or replace function public.exame_reativar_mesa(p_mesa uuid)
returns void language plpgsql security definer set search_path = public as $$
declare m exame_mesas;
begin
  select * into m from exame_mesas where id = p_mesa;
  if not found or not exame_e_mestre(m.exame_id) then raise exception 'Só o professor mestre pode reativar avaliadores.'; end if;
  update exame_mesas set ativa = true where id = m.id;
end $$;

create or replace function public.exame_marcar_presenca(p_atleta uuid, p_presenca text)
returns void language plpgsql security definer set search_path = public as $$
declare a exame_atletas; b exame_baterias;
begin
  if p_presenca not in ('pendente','presente','ausente') then raise exception 'Opção inválida.'; end if;
  select * into a from exame_atletas where id = p_atleta;
  if not found or not exame_e_membro(a.exame_id) then raise exception 'Atleta não encontrado.'; end if;
  if a.bateria_id is not null then
    select * into b from exame_baterias where id = a.bateria_id;
    if b.status = 'finalizada' then raise exception 'A bateria já foi finalizada. Peça ao professor mestre para reabrir.'; end if;
  end if;
  perform set_config('app.presenca', '1', true);
  update exame_atletas set presenca = p_presenca where id = a.id;
  perform set_config('app.presenca', '', true);
end $$;

create or replace function public.exame_reiniciar_bateria(p_bateria uuid)
returns void language plpgsql security definer set search_path = public as $$
declare b exame_baterias;
begin
  select * into b from exame_baterias where id = p_bateria;
  if not found or not exame_e_mestre(b.exame_id) then raise exception 'Só o professor mestre pode reiniciar a bateria.'; end if;
  delete from exame_confirmacoes where bateria_id = b.id;
  delete from exame_notas where atleta_id in (select id from exame_atletas where bateria_id = b.id);
  delete from exame_resultados where bateria_id = b.id;
  update exame_atletas set faltou = false, presenca = 'pendente' where bateria_id = b.id;
  update exame_baterias set status = 'preparando', fase = notas[1], iniciada_em = null, finalizada_em = null where id = b.id;
  update exame_baterias set tempos = '{}'::jsonb, fase_desde = null where id = b.id;
end $$;

-- Professores da academia que podem entrar no exame (e quem já está nele)
create or replace function public.exame_equipe_disponivel(p_exame uuid)
returns table (user_id uuid, nome text, email text, papel_academia text, no_exame boolean)
language sql stable security definer set search_path = public as $$
  select distinct on (m.user_id) m.user_id, nome_da_pessoa(e.academy_id, m.user_id), u.email::text, m.papel::text,
         exists (select 1 from exame_membros x where x.exame_id = e.id and x.user_id = m.user_id)
  from exames e
  join academy_members m on m.academy_id = e.academy_id and m.papel in ('dono','admin','professor')
  join auth.users u on u.id = m.user_id
  where e.id = p_exame and exame_e_membro(p_exame)
  order by m.user_id;
$$;

create or replace function public.exame_adicionar_membro(p_exame uuid, p_user uuid)
returns text language plpgsql security definer set search_path = public as $$
declare e exames; v_nome text; v_email text;
begin
  select * into e from exames where id = p_exame;
  if e.id is null or not exame_e_mestre(p_exame) then raise exception 'Só o professor mestre pode chamar professores.'; end if;
  if not exists (select 1 from academy_members where academy_id = e.academy_id and user_id = p_user and papel in ('dono','admin','professor')) then
    raise exception 'Essa pessoa não é professora desta academia.';
  end if;
  v_nome := nome_da_pessoa(e.academy_id, p_user);
  select email into v_email from auth.users where id = p_user;
  insert into exame_membros (exame_id, user_id, nome, email, papel)
  values (p_exame, p_user, v_nome, v_email, case when p_user = e.owner_id then 'mestre' else 'professor' end)
  on conflict (exame_id, user_id) do update set nome = excluded.nome, email = excluded.email;
  return v_nome;
end $$;

-- Aprovados que são alunos da academia: a faixa nova vai para a ficha (histórico)
create or replace function public.exame_aplicar_graduacoes(p_exame uuid, p_data date, p_itens jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare e exames; it jsonb; a exame_atletas; v_al alunos; v_qtd int := 0; v_examinador text;
begin
  select * into e from exames where id = p_exame;
  if e.id is null or not exame_e_mestre(p_exame) then raise exception 'Só o professor mestre pode aplicar as graduações.'; end if;
  if p_data is null or p_data > hoje_academia(e.academy_id) then raise exception 'Informe uma data de exame que não seja no futuro.'; end if;
  v_examinador := nome_da_pessoa(e.academy_id, e.owner_id);
  for it in select * from jsonb_array_elements(p_itens) loop
    select * into a from exame_atletas where id = (it ->> 'atleta_id')::uuid and exame_id = p_exame;
    if a.id is null or a.aluno_id is null or a.graduacao_aplicada_em is not null then continue; end if;
    if not exists (select 1 from exame_resultados where atleta_id = a.id and situacao = 'aprovado') then continue; end if;
    select * into v_al from alunos where id = a.aluno_id and academy_id = e.academy_id;
    if v_al.id is null then continue; end if;
    if not exists (select 1 from graduacoes where id = (it ->> 'graduacao_id')::uuid and academy_id = e.academy_id) then continue; end if;
    insert into historico_graduacoes (academy_id, aluno_id, graduacao_id, data_exame, examinador, observacao, registrado_por)
    values (e.academy_id, v_al.id, (it ->> 'graduacao_id')::uuid, p_data, v_examinador, 'Exame de faixa: ' || e.nome, auth.uid());
    perform set_config('app.aplicar_grad', '1', true);
    update exame_atletas set graduacao_aplicada_em = now() where id = a.id;
    perform set_config('app.aplicar_grad', '', true);
    v_qtd := v_qtd + 1;
  end loop;
  return v_qtd;
end $$;

-- ---------------------------------------------------------------- gatilhos
create or replace function public.exame_trg_criado()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not tem_papel(new.academy_id, papeis_ensino()) then raise exception 'Sem permissão para criar exames nesta academia.'; end if;
  insert into exame_membros (exame_id, user_id, nome, email, papel)
  select new.id, new.owner_id, nome_da_pessoa(new.academy_id, new.owner_id), u.email, 'mestre' from auth.users u where u.id = new.owner_id
  on conflict (exame_id, user_id) do update set papel = 'mestre';
  return new;
end $$;
drop trigger if exists exame_criado on public.exames;
create trigger exame_criado after insert on public.exames for each row execute function public.exame_trg_criado();

create or replace function public.exame_trg_regras()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if new.academy_id is distinct from old.academy_id or new.owner_id is distinct from old.owner_id then
    raise exception 'Não é permitido mudar a academia ou o professor mestre do exame.';
  end if;
  if new.componentes is distinct from old.componentes or new.media_minima is distinct from old.media_minima
     or new.casas_decimais is distinct from old.casas_decimais or new.arredondamento is distinct from old.arredondamento then
    for r in select a.id from exame_atletas a join exame_baterias b on b.id = a.bateria_id
             where a.exame_id = new.id and b.status = 'finalizada' loop
      perform exame_recalcular_resultado(r.id);
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists exame_regras on public.exames;
create trigger exame_regras after update on public.exames for each row execute function public.exame_trg_regras();

create or replace function public.exame_trg_atleta_antes()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not exame_e_mestre(new.exame_id) then
      new.bateria_id := null; new.mesa_id := null; new.ordem := 0; new.faltou := false; new.presenca := 'pendente';
    end if;
    new.graduacao_aplicada_em := null;
    if new.aluno_id is not null and not exists (
      select 1 from alunos al join exames e on e.academy_id = al.academy_id where al.id = new.aluno_id and e.id = new.exame_id) then
      raise exception 'Este aluno não é desta academia.';
    end if;
  else
    if new.exame_id is distinct from old.exame_id or new.created_by is distinct from old.created_by then
      raise exception 'Não é permitido mudar o exame ou o autor do atleta.';
    end if;
    if new.graduacao_aplicada_em is distinct from old.graduacao_aplicada_em
       and coalesce(current_setting('app.aplicar_grad', true), '') <> '1' then
      new.graduacao_aplicada_em := old.graduacao_aplicada_em;
    end if;
    if not exame_e_mestre(new.exame_id) and coalesce(current_setting('app.presenca', true), '') <> '1' and (
         new.bateria_id is distinct from old.bateria_id or new.mesa_id is distinct from old.mesa_id
      or new.ordem is distinct from old.ordem or new.faltou is distinct from old.faltou
      or new.presenca is distinct from old.presenca) then
      raise exception 'Só o professor mestre pode mudar avaliador, bateria ou falta.';
    end if;
    if new.presenca is distinct from old.presenca then
      new.faltou := new.presenca = 'ausente';
    elsif new.faltou is distinct from old.faltou then
      new.presenca := case when new.faltou then 'ausente' when old.presenca = 'ausente' then 'presente' else old.presenca end;
    end if;
  end if;
  if new.mesa_id is not null then select bateria_id into new.bateria_id from exame_mesas where id = new.mesa_id; end if;
  return new;
end $$;
drop trigger if exists exame_atleta_antes on public.exame_atletas;
create trigger exame_atleta_antes before insert or update on public.exame_atletas for each row execute function public.exame_trg_atleta_antes();

create or replace function public.exame_trg_atleta_depois()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.nota_teorica is distinct from old.nota_teorica or new.faltou is distinct from old.faltou
     or new.bateria_id is distinct from old.bateria_id or new.graduacao is distinct from old.graduacao then
    perform exame_recalcular_resultado(new.id);
  end if;
  return new;
end $$;
drop trigger if exists exame_atleta_depois on public.exame_atletas;
create trigger exame_atleta_depois after update on public.exame_atletas for each row execute function public.exame_trg_atleta_depois();

create or replace function public.exame_trg_bateria_antes()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_pend text; v_ini int; v_fim int;
begin
  if new.notas is distinct from old.notas then
    new.notas := array(select f from unnest(array['kihon','kata','kumite']) f where f = any (new.notas));
  end if;
  if not (new.fase = any (new.notas)) then new.fase := new.notas[1]; end if;
  if old.status in ('em_andamento','pausada') then
    v_ini := array_position(old.notas, old.fase);
    v_fim := array_position(new.notas, new.fase);
    if new.fase is distinct from old.fase and v_fim > v_ini and new.status <> 'finalizada' then
      v_pend := exame_pendencias_fase(old.id, old.fase);
      if v_pend <> '' then
        raise exception 'Ainda faltam confirmações de %: %.', case old.fase when 'kihon' then 'Kihon' when 'kata' then 'Katá' else 'Kumitê' end, v_pend;
      end if;
    end if;
    if new.status = 'finalizada' then
      if old.fase is distinct from old.notas[array_length(old.notas, 1)] then raise exception 'Só dá para finalizar na última fase da bateria.'; end if;
      v_pend := exame_pendencias_fase(old.id, old.fase);
      if v_pend <> '' then
        raise exception 'Ainda faltam confirmações de %: %.', case old.fase when 'kihon' then 'Kihon' when 'kata' then 'Katá' else 'Kumitê' end, v_pend;
      end if;
    end if;
  end if;
  if new.status is distinct from old.status then
    if new.status = 'em_andamento' and old.status = 'preparando' then
      new.iniciada_em := now(); new.tempos := '{}'::jsonb; new.fase_desde := now();
    end if;
    if new.status = 'finalizada' then new.finalizada_em := now(); end if;
    if old.status = 'finalizada' then new.finalizada_em := null; end if;
  end if;
  if old.status in ('em_andamento','pausada') and old.fase_desde is not null
     and (new.fase is distinct from old.fase or new.status in ('finalizada','preparando')) then
    new.tempos := coalesce(new.tempos, '{}'::jsonb) || jsonb_build_object(old.fase,
      coalesce((new.tempos ->> old.fase)::numeric, 0) + extract(epoch from now() - old.fase_desde));
    new.fase_desde := case when new.status in ('em_andamento','pausada') then now() else null end;
  end if;
  if old.status = 'finalizada' and new.status in ('em_andamento','pausada') then new.fase_desde := now(); end if;
  if new.status = 'preparando' then new.fase_desde := null; end if;
  return new;
end $$;
drop trigger if exists exame_bateria_antes on public.exame_baterias;
create trigger exame_bateria_antes before update on public.exame_baterias for each row execute function public.exame_trg_bateria_antes();

create or replace function public.exame_trg_bateria_depois()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if (new.status is distinct from old.status and (new.status = 'finalizada' or old.status = 'finalizada'))
     or (new.status = 'finalizada' and new.notas is distinct from old.notas) then
    for r in select id from exame_atletas where bateria_id = new.id loop perform exame_recalcular_resultado(r.id); end loop;
  end if;
  return new;
end $$;
drop trigger if exists exame_bateria_depois on public.exame_baterias;
create trigger exame_bateria_depois after update on public.exame_baterias for each row execute function public.exame_trg_bateria_depois();

create or replace function public.exame_trg_nota_depois()
returns trigger language plpgsql security definer set search_path = public as $$
begin perform exame_recalcular_resultado(new.atleta_id); return new; end $$;
drop trigger if exists exame_nota_depois on public.exame_notas;
create trigger exame_nota_depois after insert or update on public.exame_notas for each row execute function public.exame_trg_nota_depois();

-- ---------------------------------------------------------------- RLS
alter table public.exames enable row level security;
alter table public.exame_membros enable row level security;
alter table public.exame_baterias enable row level security;
alter table public.exame_mesas enable row level security;
alter table public.exame_atletas enable row level security;
alter table public.exame_notas enable row level security;
alter table public.exame_confirmacoes enable row level security;
alter table public.exame_resultados enable row level security;

drop policy if exists exames_sel on public.exames;
create policy exames_sel on public.exames for select using (exame_e_membro(id));
drop policy if exists exames_ins on public.exames;
create policy exames_ins on public.exames for insert with check (owner_id = auth.uid() and tem_papel(academy_id, papeis_ensino()));
drop policy if exists exames_upd on public.exames;
create policy exames_upd on public.exames for update using (exame_e_mestre(id)) with check (exame_e_mestre(id));
drop policy if exists exames_del on public.exames;
create policy exames_del on public.exames for delete using (exame_e_mestre(id));

drop policy if exists exame_membros_sel on public.exame_membros;
create policy exame_membros_sel on public.exame_membros for select using (exame_e_membro(exame_id));
drop policy if exists exame_membros_del on public.exame_membros;
create policy exame_membros_del on public.exame_membros for delete
  using (papel <> 'mestre' and (exame_e_mestre(exame_id) or user_id = auth.uid()));

drop policy if exists exame_baterias_sel on public.exame_baterias;
create policy exame_baterias_sel on public.exame_baterias for select using (exame_e_membro(exame_id));
drop policy if exists exame_baterias_all on public.exame_baterias;
create policy exame_baterias_all on public.exame_baterias for all using (exame_e_mestre(exame_id)) with check (exame_e_mestre(exame_id));

drop policy if exists exame_mesas_sel on public.exame_mesas;
create policy exame_mesas_sel on public.exame_mesas for select using (exame_e_membro(exame_id));
drop policy if exists exame_mesas_all on public.exame_mesas;
create policy exame_mesas_all on public.exame_mesas for all using (exame_e_mestre(exame_id)) with check (exame_e_mestre(exame_id));

drop policy if exists exame_atletas_sel on public.exame_atletas;
create policy exame_atletas_sel on public.exame_atletas for select using (exame_e_membro(exame_id));
drop policy if exists exame_atletas_ins on public.exame_atletas;
create policy exame_atletas_ins on public.exame_atletas for insert with check (created_by = auth.uid() and exame_e_membro(exame_id));
drop policy if exists exame_atletas_upd on public.exame_atletas;
create policy exame_atletas_upd on public.exame_atletas for update
  using (exame_e_mestre(exame_id) or created_by = auth.uid()) with check (exame_e_membro(exame_id));
drop policy if exists exame_atletas_del on public.exame_atletas;
create policy exame_atletas_del on public.exame_atletas for delete using (exame_e_mestre(exame_id) or created_by = auth.uid());

drop policy if exists exame_notas_sel on public.exame_notas;
create policy exame_notas_sel on public.exame_notas for select using (exame_e_membro(exame_id));
drop policy if exists exame_confirmacoes_sel on public.exame_confirmacoes;
create policy exame_confirmacoes_sel on public.exame_confirmacoes for select using (exame_e_membro(exame_id));
drop policy if exists exame_resultados_sel on public.exame_resultados;
create policy exame_resultados_sel on public.exame_resultados for select using (exame_e_membro(exame_id));

grant select, insert, update, delete on public.exames, public.exame_membros, public.exame_baterias, public.exame_mesas,
  public.exame_atletas, public.exame_notas, public.exame_confirmacoes, public.exame_resultados to authenticated;
revoke all on public.exames, public.exame_membros, public.exame_baterias, public.exame_mesas,
  public.exame_atletas, public.exame_notas, public.exame_confirmacoes, public.exame_resultados from anon;

do $$
declare f text;
begin
  foreach f in array array[
    'exame_criar_baterias(uuid, jsonb)', 'exame_lancar_nota(uuid, text, numeric)', 'exame_confirmar_mesa(uuid, text)',
    'exame_desfazer_confirmacao(uuid, text)', 'exame_desativar_mesa(uuid)', 'exame_reativar_mesa(uuid)',
    'exame_marcar_presenca(uuid, text)', 'exame_reiniciar_bateria(uuid)', 'exame_equipe_disponivel(uuid)',
    'exame_adicionar_membro(uuid, uuid)', 'exame_aplicar_graduacoes(uuid, date, jsonb)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------- tempo real
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['exames','exame_membros','exame_baterias','exame_mesas','exame_atletas','exame_notas','exame_confirmacoes','exame_resultados'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;
