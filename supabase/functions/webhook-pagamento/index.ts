// Webhook do Asaas: dá baixa automática quando o boleto/PIX é pago.
//
// Configuração no painel do Asaas (Integrações → Webhooks), por academia:
//   URL:   https://SEU-PROJETO.supabase.co/functions/v1/webhook-pagamento?academia=<academy_id>
//   Token: o mesmo valor salvo em integracoes.config.webhook_token
//   Eventos: PAYMENT_RECEIVED, PAYMENT_CONFIRMED, PAYMENT_DELETED, PAYMENT_REFUNDED
// Deploy com:  supabase functions deploy webhook-pagamento --no-verify-jwt
import { adminClient, integracao, json, mesmoToken } from "../_shared/comum.ts";
import { formaPorBillingType } from "../_shared/asaas.ts";

Deno.serve(async (req) => {
  const academia = new URL(req.url).searchParams.get("academia");
  if (!academia) return json({ erro: "academia ausente" }, 400);

  const db = adminClient();
  const integ = await integracao(db, academia, "pagamento");
  if (!integ || !mesmoToken(req.headers.get("asaas-access-token"), integ.config.webhook_token)) {
    return json({ erro: "não autorizado" }, 401);
  }

  const evento = await req.json();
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
      break;
    }
    case "PAYMENT_DELETED":
    case "PAYMENT_REFUNDED":
    default:
      await db.from("cobrancas").update({ gateway_status: p.status }).eq("id", cob.id);
  }
  return json({ ok: true });
});
