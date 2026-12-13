// Envio de WhatsApp com adaptadores por provedor.
// - zapi:      config { instance_id, client_token }        segredo = token da instância
// - evolution: config { base_url, instance }               segredo = apikey
// - meta:      config { phone_number_id }                  segredo = access token permanente
//   (API oficial da Meta exige TEMPLATES aprovados para iniciar conversa;
//    o texto livre só funciona dentro da janela de 24h. Use zapi/evolution
//    para texto livre ou cadastre os modelos na Meta.)
import type { Integracao } from "./comum.ts";

export async function enviarWhatsApp(integ: Integracao, telefone: string, texto: string): Promise<string | null> {
  const { provedor, config, segredo } = integ;
  let r: Response;

  switch (provedor) {
    case "zapi":
      r = await fetch(`https://api.z-api.io/instances/${config.instance_id}/token/${segredo}/send-text`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Client-Token": config.client_token ?? "" },
        body: JSON.stringify({ phone: telefone, message: texto }),
      });
      break;

    case "evolution":
      r = await fetch(`${String(config.base_url).replace(/\/$/, "")}/message/sendText/${config.instance}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: segredo ?? "" },
        body: JSON.stringify({ number: telefone, text: texto }),
      });
      break;

    case "meta":
      r = await fetch(`https://graph.facebook.com/v21.0/${config.phone_number_id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${segredo}` },
        body: JSON.stringify({ messaging_product: "whatsapp", to: telefone, type: "text", text: { body: texto } }),
      });
      break;

    default:
      throw new Error(`Provedor de WhatsApp não suportado: ${provedor}`);
  }

  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${provedor}: ${r.status} ${JSON.stringify(data)}`);
  return data?.messageId ?? data?.key?.id ?? data?.messages?.[0]?.id ?? data?.id ?? null;
}
