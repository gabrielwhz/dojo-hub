// Envia o contrato (gerado por aprovar_matricula) para assinatura no ZapSign,
// exigindo selfie + foto do documento do responsável. Chamada pelo painel do ADM:
//
//   await supabase.functions.invoke('enviar-contrato', { body: { contrato_id } })
//
// Ao gravar sign_url, o trigger do banco coloca na fila o WhatsApp com o link.
import { adminClient, integracao, json, cors, userClient } from "../_shared/comum.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  const { contrato_id } = await req.json();
  const usuario = userClient(req);

  // Lê com o JWT do usuário (RLS) e confere se é dono/admin da academia
  const { data: c, error } = await usuario.from("contratos").select("*").eq("id", contrato_id).maybeSingle();
  if (error || !c) return json({ erro: "Contrato não encontrado" }, 404);
  const { data: podeGerir } = await usuario.rpc("tem_papel", { p_academy: c.academy_id, p_papeis: ["dono", "admin"] });
  if (!podeGerir) return json({ erro: "Sem permissão" }, 403);
  if (c.provedor !== "zapsign") return json({ erro: "Este contrato usa assinatura manual (gov.br/presencial)" }, 400);
  if (!["rascunho", "enviado"].includes(c.status)) return json({ erro: `Contrato está ${c.status}` }, 400);

  const db = adminClient();
  const integ = await integracao(db, c.academy_id, "assinatura");
  if (!integ?.segredo) return json({ erro: "Configure a integração com o ZapSign" }, 400);

  const base = integ.config.sandbox ? "https://sandbox.api.zapsign.com.br" : "https://api.zapsign.com.br";
  const signatario: Record<string, unknown> = {
    name: c.signatario_nome,
    email: c.signatario_email ?? "",
    phone_country: "55",
    phone_number: c.signatario_telefone ?? "",
    cpf: c.signatario_cpf,
    lock_name: true,
    auth_mode: integ.config.auth_mode ?? "assinaturaTela",
    require_selfie_photo: true,
    require_document_photo: true,
    send_automatic_email: false,    // o link vai pelo WhatsApp do sistema
    send_automatic_whatsapp: false,
    external_id: c.id,
  };
  // Biometria facial comparando selfie x documento (custo extra no ZapSign)
  if (integ.config.biometria) signatario.selfie_validation_type = "liveness-document-match";

  const r = await fetch(`${base}/api/v1/docs/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${integ.segredo}` },
    body: JSON.stringify({
      name: `Contrato de matrícula — ${c.signatario_nome}`,
      markdown_text: c.conteudo_renderizado,
      lang: "pt-br",
      external_id: c.id,
      signers: [signatario],
      metadata: [{ key: "academy_id", value: c.academy_id }],
    }),
  });
  const doc = await r.json();
  if (!r.ok) return json({ erro: "ZapSign recusou", detalhe: doc }, 502);

  await db.from("contratos").update({
    status: "enviado",
    external_token: doc.token,
    sign_url: doc.signers?.[0]?.sign_url,
    enviado_em: new Date().toISOString(),
  }).eq("id", c.id);

  return json({ ok: true, sign_url: doc.signers?.[0]?.sign_url });
});
