-- =============================================================================
-- 19 · BOLETOS E PIX GERADOS SOZINHOS + REENVIAR PELO WHATSAPP
-- =============================================================================
-- • Criou uma cobrança com forma "boleto" ou "pix" (avulsa ou mensalidade) numa
--   academia que recebe pelo Asaas? O boleto/Pix é gerado na hora, sem botão.
--   A rotina das 06:15 continua como rede de segurança.
-- • Se o banco recusar, o motivo fica gravado na própria cobrança (gateway_erro)
--   e aparece no Financeiro, com o botão "Tentar de novo".
-- • "Reenviar pelo WhatsApp": manda de novo o link do boleto/Pix ao responsável.
-- Pode rodar de novo sem problema.
-- =============================================================================

alter table public.cobrancas add column if not exists gateway_erro text;

-- A academia tem por onde gerar boleto/Pix?
create or replace function public.academia_tem_gateway(p_academy uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from integracoes i
    where i.academy_id = p_academy and i.tipo = 'pagamento' and i.provedor = 'asaas' and i.ativo
      and i.segredo_id is not null
      and (not coalesce((i.config ->> 'gerenciado')::boolean, false) or i.config ->> 'status' = 'aprovada'))
$$;
grant execute on function public.academia_tem_gateway(uuid) to authenticated;

-- Depois de inserir cobranças (uma ou muitas de uma vez), chama a emissão UMA vez
create or replace function public.trg_cobrancas_emitir()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from novas n
              where n.status = 'aberta' and n.forma_cobranca in ('boleto', 'pix') and n.gateway_id is null
                and academia_tem_gateway(n.academy_id)) then
    perform chamar_edge_function('gerar-cobrancas');
  end if;
  return null;
exception when others then return null;   -- nunca impede a criação da cobrança
end $$;
drop trigger if exists trg_cobrancas_emitir on public.cobrancas;
create trigger trg_cobrancas_emitir after insert on public.cobrancas
  referencing new table as novas for each statement execute function public.trg_cobrancas_emitir();

-- Botão "Gerar agora / Tentar de novo" do Financeiro
create or replace function public.emitir_cobrancas_agora(p_academy uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v int;
begin
  if not exists (
       select 1 from academy_members m where m.academy_id = p_academy and m.user_id = auth.uid()
         and (m.papel in ('dono', 'admin', 'financeiro') or (m.papel = 'professor' and m.acesso_financeiro))) then
    raise exception 'Sem permissão';
  end if;
  if not academia_tem_gateway(p_academy) then
    raise exception 'A academia ainda não está recebendo por boleto/Pix. Ative em Configurações → Integrações.';
  end if;
  update cobrancas set gateway_erro = null
   where academy_id = p_academy and status = 'aberta' and gateway_id is null and forma_cobranca in ('boleto', 'pix');
  get diagnostics v = row_count;
  perform chamar_edge_function('gerar-cobrancas', jsonb_build_object('academia', p_academy));
  return v;
end $$;
revoke execute on function public.emitir_cobrancas_agora(uuid) from public, anon;
grant  execute on function public.emitir_cobrancas_agora(uuid) to authenticated;

-- Reenviar o boleto/Pix pelo WhatsApp
create or replace function public.reenviar_cobranca_whatsapp(p_cobranca uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.cobrancas; v_id uuid; v_wa boolean;
begin
  select * into c from cobrancas where id = p_cobranca;
  if c.id is null then raise exception 'Cobrança não encontrada'; end if;
  if not acessa_financeiro(c.academy_id, c.dojo_id) then raise exception 'Sem permissão'; end if;
  if c.status <> 'aberta' then raise exception 'Esta cobrança não está em aberto'; end if;
  if c.boleto_url is null and c.pix_copia_cola is null and c.fatura_url is null and c.forma_cobranca <> 'dinheiro' then
    raise exception 'O boleto/Pix desta cobrança ainda não foi gerado';
  end if;
  v_id := enfileirar_mensagem(c.academy_id, 'cobranca_gerada', 0, c.responsavel_id, vars_cobranca(c.id),
                              'reenvio:' || c.id || ':' || extract(epoch from now())::bigint, c.id);
  if v_id is null then
    raise exception 'O responsável não tem celular cadastrado ou não autorizou receber mensagens no WhatsApp';
  end if;
  select exists (select 1 from integracoes where academy_id = c.academy_id and tipo = 'whatsapp' and ativo
                   and (segredo_id is not null or config ->> 'status' = 'conectado')) into v_wa;
  return jsonb_build_object('ok', true, 'whatsapp_conectado', v_wa);
end $$;
revoke execute on function public.reenviar_cobranca_whatsapp(uuid) from public, anon;
grant  execute on function public.reenviar_cobranca_whatsapp(uuid) to authenticated;

-- A view do Financeiro passa a trazer o erro (recriada para incluir a coluna nova)
drop view if exists public.v_alunos_financeiro;
drop view if exists public.v_cobrancas;
create view public.v_cobrancas with (security_invoker = true) as
select
  c.*,
  public.situacao_cobranca(c.status, c.vencimento, public.hoje_academia(c.academy_id)) as situacao,
  greatest(public.hoje_academia(c.academy_id) - c.vencimento, 0) * (c.status = 'aberta')::int as dias_atraso,
  case when c.status = 'aberta' then public.valor_atualizado(c) end as valor_atualizado_hoje,
  a.nome  as aluno_nome,
  r.nome  as responsavel_nome,
  r.telefone as responsavel_telefone,
  d.nome  as dojo_nome
from public.cobrancas c
join public.alunos a       on a.id = c.aluno_id
join public.responsaveis r on r.id = c.responsavel_id
join public.dojos d        on d.id = c.dojo_id;
grant select on public.v_cobrancas to authenticated;

create view public.v_alunos_financeiro with (security_invoker = true) as
select
  a.id as aluno_id, a.academy_id, a.dojo_id, a.nome,
  count(*) filter (where vc.situacao = 'pendente')                    as cobrancas_pendentes,
  coalesce(sum(vc.valor - vc.desconto) filter (where vc.situacao = 'pendente'), 0) as total_pendente,
  count(*) filter (where vc.situacao = 'no_prazo')                    as cobrancas_no_prazo,
  case
    when count(*) filter (where vc.situacao = 'pendente') > 0 then 'pendente'
    when count(*) filter (where vc.situacao = 'no_prazo') > 0 then 'no_prazo'
    else 'em_dia' end as situacao_geral
from public.alunos a
left join public.v_cobrancas vc on vc.aluno_id = a.id
group by a.id;
grant select on public.v_alunos_financeiro to authenticated;

select 'Migration 19 aplicada: boletos e Pix gerados sozinhos e reenvio pelo WhatsApp.' as resultado;
