// Todo dia (pg_cron, 10:00 BRT): transfere o saldo de cada academia com subconta
// aprovada para a chave Pix / conta bancária cadastrada por ela.
// No modo "a cada pagamento" o repasse já acontece na hora (webhook-pagamento);
// esta rotina continua como rede de segurança para saldos que ficaram para trás.
// Deploy:  supabase functions deploy repassar-saldos
import { adminClient, json, mesmoToken } from "../_shared/comum.ts";
import { repassarAcademia } from "../_shared/plataforma.ts";

Deno.serve(async (req) => {
  const token = req.headers.get("Authorization")?.replace("Bearer ", "");
  if (!mesmoToken(token, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))) return json({ erro: "não autorizado" }, 401);

  const db = adminClient();
  const { data: cfg } = await db.from("plataforma_config").select("repasse_automatico, repasse_minimo").maybeSingle();
  if (cfg && !cfg.repasse_automatico) return json({ ok: true, pulado: "repasse automático desligado na tela Plataforma" });

  const { data: lista } = await db.from("integracoes").select("academy_id")
    .eq("tipo", "pagamento").eq("ativo", true).contains("config", { gerenciado: true, status: "aprovada" });
  const resultado = [];
  for (const i of lista ?? []) {
    try { resultado.push(await repassarAcademia(db, i.academy_id, "automatico", Number(cfg?.repasse_minimo ?? 10))); }
    catch (e) { resultado.push({ academyId: i.academy_id, erro: (e as Error).message }); }
  }
  return json({ ok: true, resultado });
});
