// Webhook do ZapSign: quando o responsável assina, salva o PDF assinado no
// Storage, guarda as evidências e ativa a matrícula (trigger no banco).
//
// Configuração no ZapSign (Configurações → Webhooks), por academia:
//   URL: https://SEU-PROJETO.supabase.co/functions/v1/webhook-zapsign?academia=<academy_id>
//   Header: x-webhook-token = valor salvo em integracoes.config.webhook_token (tipo "assinatura")
// Deploy com:  supabase functions deploy webhook-zapsign --no-verify-jwt
import { adminClient, integracao, json, mesmoToken } from "../_shared/comum.ts";

Deno.serve(async (req) => {
  const academia = new URL(req.url).searchParams.get("academia");
  if (!academia) return json({ erro: "academia ausente" }, 400);

  const db = adminClient();
  const integ = await integracao(db, academia, "assinatura");
  if (!integ || !mesmoToken(req.headers.get("x-webhook-token"), integ.config.webhook_token)) {
    return json({ erro: "não autorizado" }, 401);
  }

  const ev = await req.json();
  const { data: c } = await db.from("contratos").select("id, academy_id, matricula_id, status")
    .eq("external_token", ev.token).eq("academy_id", academia).maybeSingle();
  if (!c) return json({ ok: true, ignorado: "contrato desconhecido" });

  const evidencias = {
    evento: ev.event_type,
    status: ev.status,
    signatarios: (ev.signers ?? []).map((s: any) => ({
      nome: s.name, email: s.email, telefone: s.phone_number, cpf: s.cpf,
      assinado_em: s.signed_at, ip: s.ip, geolocalizacao: s.geo_latitude ? [s.geo_latitude, s.geo_longitude] : null,
      selfie: s.selfie_photo_url, documento: s.document_photo_url, documento_verso: s.document_verse_photo_url,
    })),
    recebido_em: new Date().toISOString(),
  };

  if (ev.event_type === "doc_signed" || ev.status === "signed") {
    let caminho: string | null = null;
    if (ev.signed_file) {
      // links do ZapSign expiram em 60 min: copiamos o PDF para o nosso Storage
      const pdf = await fetch(ev.signed_file);
      if (pdf.ok) {
        caminho = `${c.academy_id}/${c.matricula_id}/${c.id}.pdf`;
        await db.storage.from("contratos").upload(caminho, await pdf.arrayBuffer(), {
          contentType: "application/pdf", upsert: true,
        });
      }
    }
    await db.from("contratos").update({
      status: "assinado",
      assinado_em: new Date().toISOString(),
      arquivo_assinado_path: caminho,
      evidencias,
    }).eq("id", c.id);
  } else if (ev.event_type === "doc_refused" || ev.status === "refused") {
    await db.from("contratos").update({ status: "recusado", evidencias }).eq("id", c.id);
  }
  return json({ ok: true });
});
