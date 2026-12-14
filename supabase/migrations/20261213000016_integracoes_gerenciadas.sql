-- =============================================================================
-- 16 · INTEGRAÇÕES GERENCIADAS PELA PLATAFORMA
-- =============================================================================
-- O dono do sistema (você) configura UMA vez as contas "mãe":
--   • WhatsApp: um servidor Evolution API. Cada academia lê um QR code e pronto.
--   • Boleto/Pix: uma conta Asaas com subcontas. Cada academia preenche os dados,
--     envia os documentos pelo link do Asaas e o sistema faz o resto, inclusive
--     repassar o dinheiro para a conta bancária / chave Pix da academia.
-- As chaves da plataforma ficam nos "Secrets" das Edge Functions (nunca no banco
-- nem no GitHub). A chave de cada subconta fica criptografada no Vault.
-- Pode rodar de novo sem problema.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Configuração da plataforma (uma linha só) — editada só pelos admins
-- -----------------------------------------------------------------------------
create table if not exists public.plataforma_config (
  id                  boolean primary key default true check (id),
  split_valor         numeric(10,2) not null default 0 check (split_valor >= 0),  -- R$ que você ganha por cobrança paga
  split_wallet_id     text,                                  -- walletId da SUA conta Asaas (conta-pai)
  repasse_automatico  boolean not null default true,         -- transfere o saldo das academias todo dia
  repasse_minimo      numeric(10,2) not null default 10 check (repasse_minimo >= 0),
  updated_at          timestamptz not null default now()
);
insert into public.plataforma_config (id) values (true) on conflict do nothing;
alter table public.plataforma_config enable row level security;
revoke all on public.plataforma_config from anon, authenticated;
grant select, update on public.plataforma_config to authenticated;
drop policy if exists plat_cfg_select on public.plataforma_config;
drop policy if exists plat_cfg_update on public.plataforma_config;
create policy plat_cfg_select on public.plataforma_config for select using (public.eh_admin_plataforma());
create policy plat_cfg_update on public.plataforma_config for update
  using (public.eh_admin_plataforma()) with check (public.eh_admin_plataforma());

-- -----------------------------------------------------------------------------
-- Repasses: transferências do saldo da subconta para a conta da academia
-- -----------------------------------------------------------------------------
create table if not exists public.repasses (
  id                 uuid primary key default gen_random_uuid(),
  academy_id         uuid not null references public.academies(id) on delete cascade,
  valor              numeric(12,2) not null check (valor > 0),
  destino            jsonb not null,           -- cópia do destino no momento do repasse (chave Pix ou banco)
  origem             text not null default 'automatico' check (origem in ('automatico', 'manual')),
  status             text not null default 'solicitado'
                     check (status in ('solicitado', 'aprovado', 'concluido', 'falhou', 'cancelado')),
  asaas_transfer_id  text unique,
  erro               text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists repasses_academia_idx on public.repasses (academy_id, created_at desc);
alter table public.repasses enable row level security;
revoke all on public.repasses from anon;
grant select on public.repasses to authenticated;
drop policy if exists repasses_select on public.repasses;
create policy repasses_select on public.repasses for select
  using (public.tem_papel(academy_id, public.papeis_gestao()) or public.eh_admin_plataforma());

-- -----------------------------------------------------------------------------
-- Status das integrações de uma academia, sem nada secreto (para as telas)
-- -----------------------------------------------------------------------------
create or replace function public.status_integracoes(p_academy uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when not tem_papel(p_academy) then null else jsonb_build_object(
    'whatsapp', (select jsonb_build_object(
        'provedor', i.provedor,
        'gerenciado', coalesce((i.config ->> 'gerenciado')::boolean, false),
        'status', coalesce(i.config ->> 'status', case when i.segredo_id is not null then 'conectado' else 'desconectado' end),
        'numero', i.config ->> 'numero',
        'atualizado_em', i.config ->> 'atualizado_em')
      from integracoes i where i.academy_id = p_academy and i.tipo = 'whatsapp'),
    'pagamento', (select jsonb_build_object(
        'provedor', i.provedor,
        'gerenciado', coalesce((i.config ->> 'gerenciado')::boolean, false),
        'status', coalesce(i.config ->> 'status', case when i.segredo_id is not null then 'aprovada' else 'nao_iniciado' end),
        'sandbox', coalesce((i.config ->> 'sandbox')::boolean, false),
        'titular', i.config ->> 'titular',
        'cpf_cnpj', i.config ->> 'cpf_cnpj_mascarado',
        'destino', i.config -> 'destino',
        'documentos', i.config -> 'documentos',
        'atualizado_em', i.config ->> 'atualizado_em')
      from integracoes i where i.academy_id = p_academy and i.tipo = 'pagamento')
  ) end
$$;
revoke execute on function public.status_integracoes(uuid) from public, anon;
grant  execute on function public.status_integracoes(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Visão geral da plataforma (só admins): todas as academias e suas integrações
-- -----------------------------------------------------------------------------
create or replace function public.plataforma_visao_geral()
returns table (academy_id uuid, nome text, dono_email text, criada_em timestamptz, alunos bigint,
               whatsapp_status text, whatsapp_numero text, pagamento_status text, pagamento_gerenciado boolean,
               recebido_mes numeric, repassado_mes numeric, ultimo_repasse_status text)
language sql stable security definer set search_path = public as $$
  select a.id, a.nome,
         (select u.email::text from academy_members m join auth.users u on u.id = m.user_id
           where m.academy_id = a.id and m.papel = 'dono' limit 1),
         a.created_at,
         (select count(*) from alunos al where al.academy_id = a.id and al.status = 'ativo'),
         coalesce(w.config ->> 'status', case when w.id is null then 'desconectado' else 'conectado' end),
         w.config ->> 'numero',
         coalesce(p.config ->> 'status', case when p.id is null then 'nao_iniciado' else 'aprovada' end),
         coalesce((p.config ->> 'gerenciado')::boolean, false),
         (select coalesce(sum(c.valor_pago), 0) from cobrancas c
           where c.academy_id = a.id and c.status = 'paga' and c.baixa_origem = 'gateway'
             and c.pago_em >= date_trunc('month', current_date)),
         (select coalesce(sum(r.valor), 0) from repasses r
           where r.academy_id = a.id and r.status = 'concluido' and r.created_at >= date_trunc('month', now())),
         (select r.status from repasses r where r.academy_id = a.id order by r.created_at desc limit 1)
  from academies a
  left join integracoes w on w.academy_id = a.id and w.tipo = 'whatsapp'
  left join integracoes p on p.academy_id = a.id and p.tipo = 'pagamento'
  where eh_admin_plataforma()
  order by a.created_at desc
$$;
revoke execute on function public.plataforma_visao_geral() from public, anon;
grant  execute on function public.plataforma_visao_geral() to authenticated;

-- -----------------------------------------------------------------------------
-- Usado só pelas Edge Functions (service_role): grava a integração gerenciada
-- sem exigir login de um gestor (ex.: webhook avisando que o WhatsApp caiu).
-- -----------------------------------------------------------------------------
create or replace function public.gravar_integracao_sistema(
  p_academy uuid, p_tipo text, p_provedor text, p_config jsonb, p_segredo text default null)
returns void language plpgsql security definer set search_path = public as $$
declare i public.integracoes; v_secret uuid;
begin
  select * into i from integracoes where academy_id = p_academy and tipo = p_tipo;
  v_secret := i.segredo_id;
  if p_segredo is not null then
    if v_secret is null then
      v_secret := vault.create_secret(p_segredo, 'integ_' || p_academy || '_' || p_tipo || '_' || extract(epoch from now())::bigint);
    else
      perform vault.update_secret(v_secret, p_segredo);
    end if;
  end if;
  insert into integracoes (academy_id, tipo, provedor, config, segredo_id)
  values (p_academy, p_tipo, p_provedor, coalesce(p_config, '{}') || jsonb_build_object('atualizado_em', now()), v_secret)
  on conflict (academy_id, tipo) do update
    set provedor = excluded.provedor,
        config = integracoes.config || excluded.config,   -- mescla: só troca as chaves enviadas
        segredo_id = excluded.segredo_id, ativo = true;
end $$;
revoke execute on function public.gravar_integracao_sistema(uuid, text, text, jsonb, text) from public, anon, authenticated;

-- Repasse: o saldo de academias com subconta aprovada é transferido todo dia, 10:00 (BRT)
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('repassar-saldos', '0 13 * * *', 'select public.chamar_edge_function(''repassar-saldos'')');
  end if;
exception when others then raise notice 'Agendamento do repasse não criado: %', sqlerrm;
end $$;

select 'Migration 16 aplicada: integrações gerenciadas (WhatsApp por QR code e subcontas Asaas).' as resultado;
