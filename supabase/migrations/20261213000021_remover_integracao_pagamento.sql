-- =============================================================================
-- 21 · Remover a integração de boleto/Pix (para criar de novo)
-- Pede o nome da academia + a senha da conta (só o dono).
--  • cancela no Asaas os boletos/Pix em aberto (pela fila de limpezas)
--  • as cobranças em aberto voltam a "aguardando boleto/Pix", para serem
--    geradas de novo na conta nova (o histórico de pagos é mantido)
--  • esquece os clientes cadastrados no Asaas (a conta nova não os conhece)
--  • apaga a integração e, depois da fila, a chave guardada no cofre
-- O saldo que estiver na conta antiga NÃO é perdido: continua no Asaas,
-- mas o sistema deixa de enxergá-lo. Por isso a tela bloqueia a remoção
-- com saldo em conta real (fora do ambiente de testes).
-- =============================================================================
create or replace function public.remover_integracao_pagamento(p_academy uuid, p_nome text, p_senha text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  ac public.academies;
  v_erro text;
  v_pg public.integracoes;
  v_gateway text[];
  v_cobrancas int;
begin
  select * into ac from academies where id = p_academy;
  if ac.id is null then return jsonb_build_object('ok', false, 'erro', 'Academia não encontrada.'); end if;
  if not tem_papel(ac.id, array['dono']::papel_membro[]) then
    return jsonb_build_object('ok', false, 'erro', 'Só o dono pode remover a integração de pagamentos.');
  end if;

  v_erro := conferir_senha(p_senha);
  if v_erro is not null then return jsonb_build_object('ok', false, 'erro', v_erro); end if;
  if not mesmo_nome(p_nome, ac.nome) then
    return jsonb_build_object('ok', false, 'erro', 'O nome digitado não é igual ao nome da academia.');
  end if;

  select * into v_pg from integracoes where academy_id = ac.id and tipo = 'pagamento';
  if v_pg.id is null then
    return jsonb_build_object('ok', false, 'erro', 'Esta academia não tem integração de pagamentos.');
  end if;

  -- Boletos/Pix em aberto na conta antiga: cancela no Asaas e apaga a chave depois
  select array_agg(gateway_id) into v_gateway from cobrancas
   where academy_id = ac.id and status = 'aberta' and gateway_id is not null;
  if v_pg.segredo_id is not null then
    insert into limpezas_pendentes (tipo, academy_id, dados, segredo_id)
    values ('cancelar_gateway', ac.id,
            jsonb_build_object('gateway_ids', to_jsonb(coalesce(v_gateway, '{}')),
                               'sandbox', coalesce((v_pg.config ->> 'sandbox')::boolean, false),
                               'apagar_segredo', true),
            v_pg.segredo_id);
  end if;

  -- Cobranças em aberto ficam prontas para gerar de novo na conta nova
  update cobrancas
     set gateway_id = null, gateway_status = null, boleto_url = null, linha_digitavel = null,
         pix_copia_cola = null, fatura_url = null, gateway_erro = null
   where academy_id = ac.id and status = 'aberta' and gateway_id is not null;
  get diagnostics v_cobrancas = row_count;

  -- Os clientes (responsáveis) cadastrados no Asaas eram da conta antiga
  update responsaveis set gateway_cliente_id = null
   where academy_id = ac.id and gateway_cliente_id is not null;

  -- Transferências que ficaram pendentes ou com erro na conta antiga
  update repasses set status = 'cancelado',
         erro = coalesce(erro || ' · ', '') || 'integração removida'
   where academy_id = ac.id and status in ('solicitado', 'aprovado', 'falhou');

  delete from integracoes where id = v_pg.id;

  insert into exclusoes_log (user_id, tipo, academy_id, nome, detalhes)
  values (auth.uid(), 'integracao_pagamento', ac.id, ac.nome,
          jsonb_build_object('provedor', v_pg.provedor, 'config', v_pg.config - 'api_key',
                             'boletos_cancelados', coalesce(array_length(v_gateway, 1), 0)));

  perform disparar_limpezas();
  return jsonb_build_object('ok', true, 'cobrancas_para_gerar', v_cobrancas);
end $$;
revoke execute on function public.remover_integracao_pagamento(uuid, text, text) from public, anon;
grant  execute on function public.remover_integracao_pagamento(uuid, text, text) to authenticated;
