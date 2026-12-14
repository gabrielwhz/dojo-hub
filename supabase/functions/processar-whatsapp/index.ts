// Envia a fila de mensagens de WhatsApp (tabela mensagens_whatsapp).
// Chamada a cada 5 minutos pelo pg_cron. Falhas são re-tentadas 3x (15 min de intervalo).
import { adminClient, integracao, json, mesmoToken } from "../_shared/comum.ts";
import { enviarWhatsApp } from "../_shared/whatsapp.ts";

Deno.serve(async (req) => {
  const token = req.headers.get("Authorization")?.replace("Bearer ", "");
  if (!mesmoToken(token, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))) return json({ erro: "não autorizado" }, 401);

  const db = adminClient();
  const { data: lote, error } = await db.rpc("pegar_mensagens_pendentes", { p_limite: 50 });
  if (error) return json({ erro: error.message }, 500);

  let enviadas = 0, falhas = 0;
  for (const m of lote ?? []) {
    try {
      let integ = await integracao(db, m.academy_id, "whatsapp");
      if (!integ) throw new Error("Academia sem WhatsApp configurado");
      // WhatsApp conectado por QR code: usa o servidor da plataforma
      if (integ.config?.gerenciado) {
        if (integ.config.status !== "conectado") throw new Error("WhatsApp da academia desconectado: conecte de novo em Configurações → Integrações");
        integ = { provedor: "evolution", config: { base_url: Deno.env.get("EVOLUTION_URL"), instance: integ.config.instance }, segredo: Deno.env.get("EVOLUTION_API_KEY") ?? null };
      }
      const idProvedor = await enviarWhatsApp(integ, m);
      await db.rpc("marcar_mensagem", { p_id: m.id, p_ok: true, p_provider_id: idProvedor });
      enviadas++;
      await new Promise((r) => setTimeout(r, 1500)); // ritmo humano: reduz risco de bloqueio do número
    } catch (e) {
      await db.rpc("marcar_mensagem", { p_id: m.id, p_ok: false, p_erro: (e as Error).message.slice(0, 500) });
      falhas++;
    }
  }
  return json({ processadas: lote?.length ?? 0, enviadas, falhas });
});
