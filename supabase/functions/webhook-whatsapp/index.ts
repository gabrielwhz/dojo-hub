// Avisos do servidor de WhatsApp (Evolution API): conectou, caiu, QR novo.
// O próprio sistema configura este endereço ao criar a conexão de cada academia.
// Deploy:  supabase functions deploy webhook-whatsapp --no-verify-jwt
import { adminClient, json, mesmoToken } from "../_shared/comum.ts";
import { env, evolution, numeroDoJid } from "../_shared/plataforma.ts";

Deno.serve(async (req) => {
  const token = new URL(req.url).searchParams.get("token") ?? req.headers.get("x-token");
  if (!mesmoToken(token, env("EVOLUTION_WEBHOOK_TOKEN"))) return json({ erro: "não autorizado" }, 401);

  const ev = await req.json().catch(() => ({}));
  const instancia = String(ev.instance ?? ev.instanceName ?? ev.data?.instance ?? "");
  if (!instancia.startsWith("academia-")) return json({ ok: true, ignorado: "instância de fora do sistema" });
  const academia = instancia.slice("academia-".length);
  const evento = String(ev.event ?? "").toLowerCase().replace("_", ".");

  if (evento === "connection.update") {
    const estado = ev.data?.state;
    const status = estado === "open" ? "conectado" : estado === "connecting" ? "conectando" : "desconectado";
    let numero: string | null = numeroDoJid(ev.data?.wuid ?? ev.sender);
    if (status === "conectado" && !numero) {
      const info = await evolution("GET", `/instance/fetchInstances?instanceName=${encodeURIComponent(instancia)}`).catch(() => null);
      const i = Array.isArray(info?.data) ? info!.data[0] : info?.data;
      numero = numeroDoJid(i?.ownerJid);
    }
    const db = adminClient();
    const { data: existe } = await db.from("academies").select("id").eq("id", academia).maybeSingle();
    if (!existe) return json({ ok: true, ignorado: "academia não encontrada" });
    await db.rpc("gravar_integracao_sistema", {
      p_academy: academia, p_tipo: "whatsapp", p_provedor: "evolution",
      p_config: { gerenciado: true, instance: instancia, status, ...(numero ? { numero } : {}) },
    });
  }
  return json({ ok: true });
});
