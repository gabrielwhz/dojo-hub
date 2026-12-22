create table if not exists public.suporte_chamados (
  id           uuid primary key default gen_random_uuid(),
  protocolo    bigint generated always as identity unique,
  academy_id   uuid not null references public.academies(id) on delete cascade,
  user_id      uuid references auth.users(id) on delete set null,
  nome         text not null,
  email        text not null,
  categoria    text not null check (categoria in ('duvida', 'problema', 'financeiro', 'sugestao', 'outro')),
  assunto      text not null check (length(trim(assunto)) between 3 and 120),
  mensagem     text not null check (length(trim(mensagem)) between 10 and 5000),
  contexto     jsonb not null default '{}',
  status       text not null default 'aberto' check (status in ('aberto', 'resolvido')),
  email_enviado boolean not null default false,
  email_erro   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists suporte_chamados_usuario on public.suporte_chamados (user_id, created_at desc);
create index if not exists suporte_chamados_status on public.suporte_chamados (status, created_at desc);
drop trigger if exists trg_suporte_updated on public.suporte_chamados;
create trigger trg_suporte_updated before update on public.suporte_chamados
  for each row execute function public.set_updated_at();

alter table public.suporte_chamados enable row level security;
revoke all on public.suporte_chamados from anon;
revoke insert, update, delete on public.suporte_chamados from authenticated;
grant select on public.suporte_chamados to authenticated;
grant update (status) on public.suporte_chamados to authenticated;

drop policy if exists suporte_ler on public.suporte_chamados;
create policy suporte_ler on public.suporte_chamados for select
  using (user_id = auth.uid() or public.eh_admin_plataforma());
drop policy if exists suporte_status on public.suporte_chamados;
create policy suporte_status on public.suporte_chamados for update
  using (public.eh_admin_plataforma()) with check (public.eh_admin_plataforma());

create or replace function public.abrir_chamado_suporte(
  p_academy uuid, p_categoria text, p_assunto text, p_mensagem text, p_contexto jsonb default '{}')
returns public.suporte_chamados language plpgsql security definer set search_path = public as $$
declare
  v_user auth.users; v_nome text; c public.suporte_chamados;
begin
  if auth.uid() is null or not exists (select 1 from academy_members where academy_id = p_academy and user_id = auth.uid()) then
    raise exception 'Sem permissão para abrir chamado nesta academia';
  end if;
  if (select count(*) from suporte_chamados where user_id = auth.uid() and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Você já enviou 5 mensagens na última hora. Aguarde um pouco para enviar outra.';
  end if;
  if length(trim(coalesce(p_assunto, ''))) < 3 then raise exception 'Escreva um assunto com pelo menos 3 letras'; end if;
  if length(trim(coalesce(p_assunto, ''))) > 120 then raise exception 'O assunto pode ter no máximo 120 caracteres'; end if;
  if length(trim(coalesce(p_mensagem, ''))) < 10 then raise exception 'Conte um pouco mais na mensagem (mínimo de 10 caracteres)'; end if;
  if length(p_mensagem) > 5000 then raise exception 'A mensagem pode ter no máximo 5000 caracteres'; end if;
  select * into v_user from auth.users where id = auth.uid();
  v_nome := coalesce(nullif(trim(v_user.raw_user_meta_data ->> 'nome'), ''), split_part(v_user.email, '@', 1));

  insert into suporte_chamados (academy_id, user_id, nome, email, categoria, assunto, mensagem, contexto)
  values (p_academy, auth.uid(), v_nome, v_user.email, p_categoria, trim(p_assunto), trim(p_mensagem),
          coalesce(p_contexto, '{}') || jsonb_build_object(
            'academia', (select nome from academies where id = p_academy),
            'papel', (select string_agg(papel::text, ', ') from academy_members where academy_id = p_academy and user_id = auth.uid())))
  returning * into c;
  return c;
end $$;
revoke execute on function public.abrir_chamado_suporte(uuid, text, text, text, jsonb) from public, anon;
grant  execute on function public.abrir_chamado_suporte(uuid, text, text, text, jsonb) to authenticated;
