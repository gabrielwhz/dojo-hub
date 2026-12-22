import { adminClient, cors, json, userClient } from "../_shared/comum.ts";
import { env } from "../_shared/plataforma.ts";

const CATEGORIAS: Record<string, string> = {
  duvida: "Dúvida", problema: "Problema ou erro", financeiro: "Financeiro e cobranças", sugestao: "Sugestão", outro: "Outro",
};

const escapar = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function corpoEmail(c: any) {
  const linha = (rotulo: string, valor: unknown) =>
    `<tr><td style="padding:6px 12px 6px 0;color:#6B7280;white-space:nowrap;vertical-align:top">${rotulo}</td><td style="padding:6px 0;color:#111827">${escapar(valor)}</td></tr>`;
  return `<!DOCTYPE html><html lang="pt-BR"><body style="margin:0;background:#F3F4F6;font-family:'IBM Plex Sans',Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#FFFFFF;border:1px solid #E5E7EB;border-radius:8px">
<tr><td style="background:#1E2B4D;color:#FFFFFF;padding:18px 24px;border-radius:8px 8px 0 0;font-size:16px;font-weight:600">dojohub · Suporte #${c.protocolo}</td></tr>
<tr><td style="padding:24px">
<p style="margin:0 0 4px;font-size:13px;color:#6B7280">${escapar(CATEGORIAS[c.categoria] ?? c.categoria)}</p>
<h1 style="margin:0 0 20px;font-size:20px;color:#111827">${escapar(c.assunto)}</h1>
<div style="white-space:pre-wrap;font-size:15px;line-height:1.6;color:#111827;border-left:3px solid #36497E;padding:4px 0 4px 14px">${escapar(c.mensagem)}</div>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:24px;font-size:13px;border-top:1px solid #E5E7EB;padding-top:12px;width:100%">
${linha("Nome", c.nome)}${linha("E-mail", c.email)}${linha("Academia", c.contexto?.academia)}${linha("Função", c.contexto?.papel)}
${linha("Navegador", c.contexto?.navegador)}${linha("Enviado em", new Date(c.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }))}
</table>
<p style="margin:20px 0 0;font-size:12px;color:#6B7280">Responda este e-mail para falar direto com ${escapar(c.nome)}.</p>
</td></tr></table></td></tr></table></body></html>`;
}

async function enviar(c: any) {
  const chave = env("RESEND_API_KEY");
  if (!chave) throw new Error("RESEND_API_KEY não configurada");
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env("SUPORTE_REMETENTE") || "Dojo Hub Suporte <onboarding@resend.dev>",
      to: [env("SUPORTE_EMAIL") || "gerenciadordeacademias@gmail.com"],
      reply_to: c.email,
      subject: `[Suporte #${c.protocolo}] ${CATEGORIAS[c.categoria] ?? ""}: ${c.assunto}`,
      html: corpoEmail(c),
      text: `${c.assunto}\n\n${c.mensagem}\n\n${c.nome} <${c.email}>\nAcademia: ${c.contexto?.academia ?? ""}`,
    }),
  });
  if (!r.ok) throw new Error(`Resend ${r.status}: ${(await r.text()).slice(0, 300)}`);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const usuario = userClient(req);
    const { data: auth } = await usuario.auth.getUser();
    if (!auth?.user) return json({ erro: "Faça login novamente." }, 401);

    const corpo = await req.json().catch(() => ({}));
    const { academia, categoria, assunto, mensagem, contexto } = corpo as Record<string, any>;
    if (!CATEGORIAS[categoria]) return json({ erro: "Escolha o tipo da mensagem." }, 400);

    const { data: chamado, error } = await usuario.rpc("abrir_chamado_suporte", {
      p_academy: academia, p_categoria: categoria, p_assunto: String(assunto ?? ""), p_mensagem: String(mensagem ?? ""),
      p_contexto: { navegador: String(contexto?.navegador ?? "").slice(0, 300) },
    });
    if (error) return json({ erro: error.message || "Não foi possível registrar a mensagem." }, 400);

    const db = adminClient();
    try {
      await enviar(chamado);
      await db.from("suporte_chamados").update({ email_enviado: true, email_erro: null }).eq("id", chamado.id);
      return json({ protocolo: chamado.protocolo, enviado: true });
    } catch (e) {
      await db.from("suporte_chamados").update({ email_erro: (e as Error).message.slice(0, 500) }).eq("id", chamado.id);
      return json({ protocolo: chamado.protocolo, enviado: false });
    }
  } catch (e) {
    return json({ erro: (e as Error).message }, 500);
  }
});
