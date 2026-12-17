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

  if (String(evento.event ?? "").startsWith("ACCOUNT_STATUS_")) {
    await sincronizarSubconta(db, academia).catch(() => null);
    return json({ ok: true });
  }

  if (String(evento.event ?? "").startsWith("TRANSFER_") && evento.transfer?.id) {
    const mapa: Record<string, string> = { TRANSFER_DONE: "concluido", TRANSFER_FAILED: "falhou", TRANSFER_CANCELLED: "cancelado", TRANSFER_BLOCKED: "falhou" };
    const status = mapa[evento.event];
    if (status) {
      await db.from("repasses").update({
        status, erro: evento.transfer.failReason ?? null, updated_at: new Date().toISOString(),
      }).eq("asaas_transfer_id", evento.transfer.id).eq("academy_id", academia);
    }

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

      if (evento.event === "PAYMENT_RECEIVED" && integ.config.gerenciado) {
        const { data: cfg } = await db.from("plataforma_config").select("repasse_automatico, repasse_modo, repasse_minimo").maybeSingle();
        if (!cfg || (cfg.repasse_automatico && cfg.repasse_modo === "a_cada_pagamento")) {
          const tarefa = repassarAcademia(db, academia, "automatico", Number(cfg?.repasse_minimo ?? 10)).catch(() => null);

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
