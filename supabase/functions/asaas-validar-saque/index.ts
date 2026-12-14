// "Mecanismo de validação de saque" do Asaas.
// Antes de executar QUALQUER transferência feita por API (da sua conta ou das
// subcontas), o Asaas pergunta aqui se pode. Só aprovamos os repasses que o
// próprio sistema pediu, para o destino cadastrado e com o valor certo.
// Assim, mesmo que alguém roube a chave de uma subconta, não consegue sacar.
//
// Configure no Asaas da SUA conta: Menu do usuário → Integrações → Mecanismos de segurança
//   URL:   https://SEU-PROJETO.supabase.co/functions/v1/asaas-validar-saque
//   Token: o mesmo valor do secret ASAAS_SAQUE_TOKEN
// Deploy:  supabase functions deploy asaas-validar-saque --no-verify-jwt
import { adminClient, json, mesmoToken } from "../_shared/comum.ts";
import { env, mesmoDestino } from "../_shared/plataforma.ts";

const recusar = (motivo: string) => json({ status: "REFUSED", refuseReason: motivo });

Deno.serve(async (req) => {
  if (!mesmoToken(req.headers.get("asaas-access-token"), env("ASAAS_SAQUE_TOKEN"))) return json({ erro: "não autorizado" }, 401);
  const corpo = await req.json().catch(() => ({}));

  // Split das cobranças (sua taxa por pagamento): criado pelo próprio sistema
  if (corpo.type === "PAYMENT_SPLIT") return json({ status: "APPROVED" });
  if (corpo.type !== "TRANSFER") return recusar("Operação não permitida por este sistema");

  const t = corpo.transfer ?? {};
  const valor = Number(t.value ?? 0);
  const db = adminClient();
  const desde = new Date(Date.now() - 20 * 60 * 1000).toISOString();

  // Procura um repasse pedido pelo sistema nos últimos 20 minutos, com o mesmo valor
  const { data: candidatos } = await db.from("repasses").select("id, valor, destino, asaas_transfer_id")
    .eq("status", "solicitado").gte("created_at", desde).order("created_at", { ascending: false });
  const rep = (candidatos ?? []).find((r: any) =>
    Math.abs(Number(r.valor) - valor) < 0.005 &&
    (!r.asaas_transfer_id || r.asaas_transfer_id === t.id) &&
    mesmoDestino(r.destino, t));

  if (!rep) return recusar("Transferência não reconhecida pelo sistema da academia");
  await db.from("repasses").update({ status: "aprovado", asaas_transfer_id: t.id ?? rep.asaas_transfer_id, updated_at: new Date().toISOString() }).eq("id", rep.id);
  return json({ status: "APPROVED" });
});
