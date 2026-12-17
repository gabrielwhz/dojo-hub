import { adminClient, json, mesmoToken, ehChaveDeServico } from "../_shared/comum.ts";
import { repassarAcademia } from "../_shared/plataforma.ts";

Deno.serve(async (req) => {
  const token = req.headers.get("Authorization")?.replace("Bearer ", "");
  if (!(await ehChaveDeServico(req))) return json({ erro: "não autorizado" }, 401);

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
