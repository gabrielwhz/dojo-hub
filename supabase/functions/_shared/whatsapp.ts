// Envio de WhatsApp com adaptadores por provedor.
// - meta:      config { phone_number_id, waba_id, api_version? }   segredo = token permanente (usuário do sistema)
//              Envia TEMPLATE aprovado (obrigatório para iniciar conversa pela API oficial).
// - zapi:      config { instance_id, client_token }                segredo = token da instância
// - evolution: config { base_url, instance }                       segredo = apikey
import type { Integracao } from "./comum.ts";

export const VERSAO_GRAPH_PADRAO = "v25.0";

export type MensagemFila = {
  telefone: string;
  texto: string;
  meta_template?: string | null;
  meta_idioma?: string | null;
  meta_parametros?: string[] | null;
};

export async function enviarWhatsApp(integ: Integracao, m: MensagemFila): Promise<string | null> {
  const { provedor, config, segredo } = integ;
  let r: Response;

  switch (provedor) {
    case "meta": {
      const versao = config.api_version || VERSAO_GRAPH_PADRAO;
      const corpo = m.meta_template
        ? {
            messaging_product: "whatsapp",
            recipient_type: "individual",
            to: m.telefone,
            type: "template",
            template: {
              name: m.meta_template,
              language: { code: m.meta_idioma || "pt_BR" },
              components: (m.meta_parametros?.length ?? 0) > 0
                ? [{ type: "body", parameters: m.meta_parametros!.map((p) => ({ type: "text", text: p })) }]
                : [],
            },
          }
        : { messaging_product: "whatsapp", to: m.telefone, type: "text", text: { body: m.texto } };
      r = await fetch(`https://graph.facebook.com/${versao}/${config.phone_number_id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${segredo}` },
        body: JSON.stringify(corpo),
      });
      break;
    }

    case "zapi":
      r = await fetch(`https://api.z-api.io/instances/${config.instance_id}/token/${segredo}/send-text`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Client-Token": config.client_token ?? "" },
        body: JSON.stringify({ phone: m.telefone, message: m.texto }),
      });
      break;

    case "evolution":
      r = await fetch(`${String(config.base_url).replace(/\/$/, "")}/message/sendText/${config.instance}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: segredo ?? "" },
        body: JSON.stringify({ number: m.telefone, text: m.texto }),
      });
      break;

    default:
      throw new Error(`Provedor de WhatsApp não suportado: ${provedor}`);
  }

  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    // Erros da Meta vêm em data.error.message / error_data.details
    const det = data?.error ? `${data.error.message}${data.error.error_data?.details ? ` — ${data.error.error_data.details}` : ""}` : JSON.stringify(data);
    throw new Error(`${provedor}: ${r.status} ${det}`);
  }
  return data?.messages?.[0]?.id ?? data?.messageId ?? data?.key?.id ?? data?.id ?? null;
}
