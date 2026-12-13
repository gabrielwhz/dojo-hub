-- =============================================================================
-- 11 · SELFIE PELO CELULAR (QR Code)
-- =============================================================================
-- Quando os pais preenchem a ficha no COMPUTADOR, a selfie é tirada pelo
-- CELULAR: o computador mostra um QR Code, o celular abre uma página só com a
-- câmera, tira a foto e envia. O computador fica perguntando ao banco
-- ("já chegou?") a cada 2 segundos e, quando chega, usa a foto na assinatura.
--
-- Cada "sessão de selfie" tem um código aleatório (UUID) impossível de adivinhar
-- e vale por 15 minutos. Visitantes não acessam a tabela: só as funções abaixo.
-- =============================================================================

create table if not exists public.selfie_sessoes (
  id          uuid primary key default gen_random_uuid(),
  dojo_id     uuid not null references public.dojos(id) on delete cascade,
  nome        text,                          -- quem vai tirar a selfie (mostrado no celular)
  selfie      text,                          -- JPEG em base64, preenchido pelo celular
  navegador_celular text,                    -- prova: aparelho que tirou a foto
  ip_celular  text,
  criada_em   timestamptz not null default now(),
  enviada_em  timestamptz,
  expira_em   timestamptz not null default now() + interval '15 minutes'
);
create index if not exists selfie_sessoes_dojo on public.selfie_sessoes (dojo_id, criada_em);
alter table public.selfie_sessoes enable row level security;   -- sem políticas: ninguém lê direto
revoke all on public.selfie_sessoes from anon, authenticated;

-- Computador: cria a sessão e recebe o código que vai no QR Code
create or replace function public.criar_sessao_selfie(p_token_dojo uuid, p_nome text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare d public.dojos; v_id uuid;
begin
  select * into d from dojos where token_matricula = p_token_dojo and ativo and matricula_online_ativa;
  if d.id is null then raise exception 'Link de matrícula inválido ou desativado'; end if;
  -- limpeza de sessões antigas e proteção contra abuso
  delete from selfie_sessoes where criada_em < now() - interval '1 day';
  if (select count(*) from selfie_sessoes where dojo_id = d.id and criada_em > now() - interval '10 minutes') >= 60 then
    raise exception 'Muitas tentativas. Aguarde alguns minutos.';
  end if;
  insert into selfie_sessoes (dojo_id, nome) values (d.id, left(p_nome, 120)) returning id into v_id;
  return v_id;
end $$;

-- Celular: dados para mostrar na tela ("Selfie de Fulana — Academia X")
create or replace function public.info_sessao_selfie(p_sessao uuid)
returns table (academia_nome text, nome text, situacao text)
language sql stable security definer set search_path = public as $$
  select a.nome, s.nome,
         case when s.selfie is not null then 'enviada'
              when s.expira_em < now() then 'expirada'
              else 'aguardando' end
  from selfie_sessoes s
  join dojos d on d.id = s.dojo_id
  join academies a on a.id = d.academy_id
  where s.id = p_sessao
$$;

-- Celular: envia a foto
create or replace function public.enviar_selfie_sessao(p_sessao uuid, p_selfie text)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  s public.selfie_sessoes;
  v_headers json := nullif(current_setting('request.headers', true), '')::json;
begin
  select * into s from selfie_sessoes where id = p_sessao for update;
  if s.id is null then raise exception 'Código inválido. Gere um novo QR Code no computador.'; end if;
  if s.expira_em < now() then raise exception 'Este QR Code expirou. Gere um novo no computador.'; end if;
  if p_selfie is null or p_selfie not like 'data:image/jpeg;base64,%' or length(p_selfie) > 1200000 then
    raise exception 'Foto inválida';
  end if;
  update selfie_sessoes set
    selfie = p_selfie, enviada_em = now(),
    navegador_celular = v_headers ->> 'user-agent',
    ip_celular = split_part(coalesce(v_headers ->> 'x-forwarded-for', ''), ',', 1)
  where id = s.id;
  return true;
end $$;

-- Computador: pergunta se a foto já chegou (devolve null enquanto não chegou)
create or replace function public.buscar_selfie_sessao(p_sessao uuid)
returns text language sql stable security definer set search_path = public as $$
  select selfie from selfie_sessoes where id = p_sessao and criada_em > now() - interval '1 hour'
$$;

revoke execute on function public.criar_sessao_selfie(uuid, text)    from public;
revoke execute on function public.info_sessao_selfie(uuid)          from public;
revoke execute on function public.enviar_selfie_sessao(uuid, text)  from public;
revoke execute on function public.buscar_selfie_sessao(uuid)        from public;
grant  execute on function public.criar_sessao_selfie(uuid, text)    to anon, authenticated;
grant  execute on function public.info_sessao_selfie(uuid)          to anon, authenticated;
grant  execute on function public.enviar_selfie_sessao(uuid, text)  to anon, authenticated;
grant  execute on function public.buscar_selfie_sessao(uuid)        to anon, authenticated;
