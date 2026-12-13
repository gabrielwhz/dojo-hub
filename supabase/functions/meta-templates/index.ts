// Gerencia os templates do WhatsApp na Meta, a partir do painel do ADM:
//   { acao: "status" }                   → lista os templates da conta e o status de aprovação
//   { acao: "criar" }                    → envia para aprovação os templates que ainda não existem
//   { acao: "teste", telefone: "5519…" } → manda o template "hello_world" (já vem aprovado na conta)
// Chamada pelo painel:  supabase.functions.invoke('meta-templates', { body: { academy_id, acao } })
import { adminClient, cors, integracao, json, userClient } from "../_shared/comum.ts";
import { TEMPLATES_META } from "../_shared/metaTemplates.ts";
import { VERSAO_GRAPH_PADRAO } from "../_shared/whatsapp.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const { academy_id, acao, telefone } = await req.json();

  const { data: pode } = await userClient(req).rpc("tem_papel", { p_academy: academy_id, p_papeis: ["dono", "admin"] });
  if (!pode) return json({ erro: "Sem permissão" }, 403);

  const integ = await integracao(adminClient(), academy_id, "whatsapp");
  if (!integ || integ.provedor !== "meta" || !integ.segredo) return json({ erro: "Configure a integração do WhatsApp com o provedor Meta" }, 400);
  const { waba_id, phone_number_id } = integ.config;
  const base = `https://graph.facebook.com/${integ.config.api_version || VERSAO_GRAPH_PADRAO}`;
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${integ.segredo}` };

  async function listar() {
    if (!waba_id) throw new Error("Informe o ID da conta do WhatsApp Business (WABA ID) na integração");
    const r = await fetch(`${base}/${waba_id}/message_templates?fields=name,status,language,category,rejected_reason&limit=200`, { headers });
    const d = await r.json();
    if (!r.ok) throw new Error(d?.error?.message ?? "Erro ao listar templates");
    return d.data as { name: string; status: string; language: string; category: string; rejected_reason?: string }[];
  }

  try {
    if (acao === "status") {
      const existentes = await listar();
      return json({
        templates: TEMPLATES_META.map((t) => {
          const e = existentes.find((x) => x.name === t.nome && x.language === "pt_BR");
          return { nome: t.nome, gatilho: t.gatilho, texto: t.texto, status: e?.status ?? "NAO_CRIADO", categoria: e?.category, motivo: e?.rejected_reason };
        }),
      });
    }

    if (acao === "criar") {
      const existentes = await listar();
      const resultado: Record<string, string> = {};
      for (const t of TEMPLATES_META) {
        if (existentes.some((x) => x.name === t.nome && x.language === "pt_BR")) { resultado[t.nome] = "já existe"; continue; }
        const r = await fetch(`${base}/${waba_id}/message_templates`, {
          method: "POST", headers,
          body: JSON.stringify({
            name: t.nome, language: "pt_BR", category: "UTILITY",
            components: [{ type: "BODY", text: t.texto, example: { body_text: [t.exemplos] } }],
          }),
        });
        const d = await r.json();
        resultado[t.nome] = r.ok ? `enviado (${d.status ?? "PENDING"})` : `erro: ${d?.error?.error_user_msg ?? d?.error?.message}`;
      }
      return json({ resultado });
    }

    if (acao === "teste") {
      const numero = String(telefone ?? "").replace(/\D/g, "");
      if (numero.length < 12) return json({ erro: "Informe o número com DDI e DDD, ex.: 5519999990000" }, 400);
      const r = await fetch(`${base}/${phone_number_id}/messages`, {
        method: "POST", headers,
        body: JSON.stringify({ messaging_product: "whatsapp", to: numero, type: "template", template: { name: "hello_world", language: { code: "en_US" } } }),
      });
      const d = await r.json();
      if (!r.ok) return json({ erro: d?.error?.message ?? "Falha no envio", detalhe: d?.error?.error_data?.details }, 400);
      return json({ ok: true, id: d?.messages?.[0]?.id });
    }

    return json({ erro: "Ação inválida" }, 400);
  } catch (e) {
    return json({ erro: (e as Error).message }, 400);
  }
});
