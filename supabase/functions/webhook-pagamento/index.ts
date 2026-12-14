// Webhook do Asaas: dá baixa automática quando o boleto/PIX é pago.
// Nas academias com conta de recebimento criada pelo sistema (subconta), este
// webhook é configurado sozinho e também recebe a aprovação da conta e o
// resultado dos repasses.
//
// Configuração no painel do Asaas (Integrações → Webhooks), por academia:
//   URL:   https://SEU-PROJETO.supabase.co/functions/v1/webhook-pagamento?academia=<academy_id>
//   Token: o mesmo valor salvo em integracoes.config.webhook_token
//   Eventos: PAYMENT_RECEIVED, PAYMENT_CONFIRMED, PAYMENT_DELETED, PAYMENT_REFUNDED
// Deploy com:  supabase functions deploy webhook-pagamento --no-verify-jwt
import { adminClient, integracao, json, mesmoToken } from "../_shared/comum.ts";
import { formaPorBillingType } from "../_shared/asaas.ts";
import { repassarAcademia, sincronizarSubconta } from "../_shared/plataforma.ts";

Deno.serve(async (req) => {
  const academia = new URL(req.url).searchParams.get("academia");
  if (!academia) return json({ erro: "academia ausente" }, 400);

  const db = adminClient();
  const integ = await integracao(db, academia, "pagamento");
  if (!integ || !mesmoToken(req.headers.get("asaas-access-token"), integ.config.webhook_token)) {
    return json({ erro: "não autorizado" }, 401);
  }

  const evento = await req.json();

  // Subconta gerenciada: aprovação da conta e documentos
  if (String(evento.event ?? "").startsWith("ACCOUNT_STATUS_")) {
    await sincronizarSubconta(db, academia).catch(() => null);
    return json({ ok: true });
  }
  // Subconta gerenciada: resultado do repasse para a conta da academia
  if (String(evento.event ?? "").startsWith("TRANSFER_") && evento.transfer?.id) {
    const mapa: Record<string, string> = { TRANSFER_DONE: "concluido", TRANSFER_FAILED: "falhou", TRANSFER_CANCELLED: "cancelado", TRANSFER_BLOCKED: "falhou" };
    const status = mapa[evento.event];
    if (status) {
      await db.from("repasses").update({
        status, erro: evento.transfer.failReason ?? null, updated_at: new Date().toISOString(),
      }).eq("asaas_transfer_id", evento.transfer.id).eq("academy_id", academia);
    }
    // Se entraram outros pagamentos enquanto esta transferência andava, manda o que sobrou
    if (evento.event === "TRANSFER_DONE" && integ.config.gerenciado) {
      const { data: cfg } = await db.from("plataforma_config").select("repasse_automatico, repasse_modo, repasse_minimo").maybeSingle();
      if (!cfg || (cfg.repasse_automatico && cfg.repasse_modo === "a_cada_pagamento")) {
        const tarefa = repassarAcademia(db, academia, "automatico", Number(cfg?.repasse_minimo ?? 10)).catch(() => null);
        const er = (globalThis as any).EdgeRuntime;
        if (er?.waitUntil) er.waitUntil(tarefa); else await tarefa;
      }
    }
    return json({ ok: true });
  }

  const p = evento.payment;
  if (!p?.id) return json({ ok: true, ignorado: "sem pagamento" });

  // Garante que a cobrança pertence a esta academia
  const { data: cob } = await db.from("cobrancas").select("id, academy_id").eq("gateway_id", p.id).maybeSingle();
  if (!cob || cob.academy_id !== academia) return json({ ok: true, ignorado: "cobrança desconhecida" });

  switch (evento.event) {
    case "PAYMENT_RECEIVED":
    case "PAYMENT_CONFIRMED": {
      const { error } = await db.rpc("baixar_cobranca_gateway", {
        p_gateway_id: p.id,
        p_valor: p.value,
        p_data: (p.paymentDate ?? p.clientPaymentDate ?? p.confirmedDate ?? new Date().toISOString()).slice(0, 10),
        p_forma: formaPorBillingType[p.billingType] ?? "boleto",
        p_gateway_status: p.status,
      });
      if (error) return json({ erro: error.message }, 500);

      // Conta de recebimento criada pelo sistema: manda o dinheiro para a academia na hora
      if (evento.event === "PAYMENT_RECEIVED" && integ.config.gerenciado) {
        const { data: cfg } = await db.from("plataforma_config").select("repasse_automatico, repasse_modo, repasse_minimo").maybeSingle();
        if (!cfg || (cfg.repasse_automatico && cfg.repasse_modo === "a_cada_pagamento")) {
          const tarefa = repassarAcademia(db, academia, "automatico", Number(cfg?.repasse_minimo ?? 10)).catch(() => null);
          // Responde logo ao Asaas e termina a transferência em segundo plano
          const er = (globalThis as any).EdgeRuntime;
          if (er?.waitUntil) er.waitUntil(tarefa); else await tarefa;
        }
      }
      break;
    }
    case "PAYMENT_DELETED":
    case "PAYMENT_REFUNDED":
    default:
      await db.from("cobrancas").update({ gateway_status: p.status }).eq("id", cob.id);
  }
  return json({ ok: true });
});
