// =============================================================================
// Integrações GERENCIADAS pela plataforma (você configura uma vez, as academias
// só leem um QR code e preenchem um formulário).
//
// Secrets necessários (Supabase → Edge Functions → Secrets):
//   EVOLUTION_URL            ex.: https://whats.seudominio.com.br
//   EVOLUTION_API_KEY        a AUTHENTICATION_API_KEY do servidor Evolution
//   EVOLUTION_WEBHOOK_TOKEN  um texto aleatório (o servidor manda de volta nos avisos)
//   ASAAS_API_KEY            chave de API da SUA conta Asaas (conta-pai)
//   ASAAS_AMBIENTE           "sandbox" para testes ou "producao"
//   ASAAS_WEBHOOK_TOKEN      um texto aleatório (vale para os webhooks das subcontas)
//   ASAAS_SAQUE_TOKEN        um texto aleatório (token do "Mecanismo de validação de saque")
// =============================================================================
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { Asaas } from "./asaas.ts";

export const env = (k: string) => Deno.env.get(k) ?? "";
export const urlFuncoes = () => `${env("SUPABASE_URL")}/functions/v1`;
export const asaasSandbox = () => env("ASAAS_AMBIENTE").toLowerCase() !== "producao";
const baseAsaas = () => (asaasSandbox() ? "https://api-sandbox.asaas.com/v3" : "https://api.asaas.com/v3");

// ----------------------------------------------------------------------------- Evolution API
export const nomeInstancia = (academyId: string) => `academia-${academyId}`;

export async function evolution(method: string, path: string, body?: unknown) {
  const base = env("EVOLUTION_URL").replace(/\/$/, "");
  if (!base || !env("EVOLUTION_API_KEY")) throw new Error("Servidor de WhatsApp ainda não configurado pela plataforma (EVOLUTION_URL / EVOLUTION_API_KEY).");
  const r = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", apikey: env("EVOLUTION_API_KEY") },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data: data as any };
}

/** Telefone do WhatsApp conectado, a partir do "ownerJid" (5519999999999@s.whatsapp.net). */
export function numeroDoJid(jid?: string | null) {
  const n = (jid ?? "").split("@")[0].split(":")[0];
  return n ? `+${n}` : null;
}

/** Cria a instância da academia (se ainda não existir) já com o webhook apontado para nós. */
export async function garantirInstancia(academyId: string) {
  const nome = nomeInstancia(academyId);
  const existe = await evolution("GET", `/instance/connectionState/${nome}`);
  if (existe.ok) return { nome, criada: false, qr: null };
  const criada = await evolution("POST", "/instance/create", {
    instanceName: nome,
    integration: "WHATSAPP-BAILEYS",
    qrcode: true,
    webhook: {
      url: `${urlFuncoes()}/webhook-whatsapp?token=${encodeURIComponent(env("EVOLUTION_WEBHOOK_TOKEN"))}`,
      byEvents: false,
      base64: true,
      headers: { "x-token": env("EVOLUTION_WEBHOOK_TOKEN") },
      events: ["CONNECTION_UPDATE", "QRCODE_UPDATED"],
    },
  });
  if (!criada.ok) throw new Error(`Não foi possível criar a conexão de WhatsApp (${criada.status}): ${JSON.stringify(criada.data?.response ?? criada.data)}`);
  return { nome, criada: true, qr: criada.data?.qrcode?.base64 ?? null };
}

// ----------------------------------------------------------------------------- Asaas (conta-pai e subcontas)
async function asaasReq(apiKey: string, method: string, path: string, body?: unknown) {
  if (!apiKey) throw new Error("Chave do Asaas não configurada.");
  const r = await fetch(baseAsaas() + path, {
    method,
    headers: { "Content-Type": "application/json", access_token: apiKey, "User-Agent": "sistema-karate" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = (data?.errors ?? []).map((e: any) => e.description).join(" · ") || JSON.stringify(data);
    throw new Error(`Asaas: ${msg}`);
  }
  return data as any;
}
export const asaasPlataforma = (method: string, path: string, body?: unknown) => asaasReq(env("ASAAS_API_KEY"), method, path, body);
export const asaasSubconta = (apiKey: string, method: string, path: string, body?: unknown) => asaasReq(apiKey, method, path, body);

/** Eventos que cada subconta manda para o nosso webhook-pagamento. */
// Permissões da chave de API de cada subconta (Asaas, "permissões granulares").
// Tudo o que o sistema usa: clientes, cobranças, Pix, saldo, saque/repasse,
// dados e documentos da conta e webhooks. Sem TRANSFER o repasse não funciona.
// Algumas permissões só aceitam leitura (ex.: FINANCIAL_TRANSACTION). Se o Asaas
// recusar o escopo de alguma, criarSubcontaComPermissoes() ajusta e tenta de novo.
export const PERMISSOES_SUBCONTA: { name: string; scope: "READ" | "READ_WRITE" }[] = [
  ["CUSTOMER", "READ_WRITE"], ["CUSTOMER_NOTIFICATION", "READ_WRITE"], ["PAYMENT", "READ_WRITE"],
  ["PIX_QR_CODE", "READ_WRITE"], ["PIX_ADDRESS_KEY", "READ_WRITE"], ["PIX_TRANSACTION", "READ_WRITE"],
  ["TRANSFER", "READ_WRITE"], ["FINANCIAL_TRANSACTION", "READ"], ["ACCOUNT_INFO", "READ_WRITE"],
  ["ACCOUNT_DOCUMENT", "READ_WRITE"], ["WEBHOOK", "READ_WRITE"],
].map(([name, scope]) => ({ name, scope: scope as "READ" | "READ_WRITE" }));

/** Cria a subconta mandando as permissões da chave. Se o Asaas reclamar do escopo
 *  de alguma permissão, troca o escopo (ou tira a permissão) e tenta de novo.
 *  TRANSFER nunca é retirada: sem ela o repasse não funciona. */
export async function criarSubcontaComPermissoes(corpo: Record<string, unknown>) {
  const perms = PERMISSOES_SUBCONTA.map((p) => ({ ...p }));
  for (let tentativa = 0; tentativa < 8; tentativa++) {
    try {
      return await asaasPlataforma("POST", "/accounts", { ...corpo, accessTokenConfig: { name: "Sistema da academia", permissions: perms } });
    } catch (e) {
      const msg = String((e as Error).message ?? e);
      const p = perms.find((x) => new RegExp(`\\b${x.name}\\b`).test(msg));
      if (!p || !/permiss/i.test(msg)) throw e;
      if (/escopo|scope/i.test(msg)) {
        const outro = p.scope === "READ_WRITE" ? "READ" : "READ_WRITE";
        if ((p as any).trocado) { if (p.name === "TRANSFER") throw e; perms.splice(perms.indexOf(p), 1); continue; }
        p.scope = outro; (p as any).trocado = true;
      } else {
        if (p.name === "TRANSFER") throw e;
        perms.splice(perms.indexOf(p), 1);
      }
    }
  }
  throw new Error("Asaas: não foi possível criar a conta com as permissões necessárias. Fale com o suporte.");
}

export const EVENTOS_SUBCONTA = [
  "PAYMENT_RECEIVED", "PAYMENT_CONFIRMED", "PAYMENT_DELETED", "PAYMENT_REFUNDED",
  "TRANSFER_DONE", "TRANSFER_FAILED", "TRANSFER_CANCELLED", "TRANSFER_BLOCKED",
  "ACCOUNT_STATUS_GENERAL_APPROVAL_APPROVED", "ACCOUNT_STATUS_GENERAL_APPROVAL_REJECTED",
  "ACCOUNT_STATUS_GENERAL_APPROVAL_PENDING", "ACCOUNT_STATUS_GENERAL_APPROVAL_AWAITING_APPROVAL",
  "ACCOUNT_STATUS_DOCUMENT_APPROVED", "ACCOUNT_STATUS_DOCUMENT_REJECTED", "ACCOUNT_STATUS_DOCUMENT_PENDING",
  "ACCOUNT_STATUS_DOCUMENT_AWAITING_APPROVAL",
];

/** Traduz o status geral do Asaas para o nosso. */
export function statusPorGeral(general?: string, temDocPendente = false) {
  switch (general) {
    case "APPROVED": return "aprovada";
    case "REJECTED": return "rejeitada";
    case "AWAITING_APPROVAL": return "em_analise";
    default: return temDocPendente ? "documentos_pendentes" : "em_analise";
  }
}

/**
 * Consulta o Asaas e atualiza o status da subconta da academia
 * (aprovação geral + lista de documentos com o link de envio).
 */
export async function sincronizarSubconta(db: SupabaseClient, academyId: string) {
  const { data } = await db.rpc("obter_integracao", { p_academy: academyId, p_tipo: "pagamento" });
  const integ = data?.[0];
  if (!integ?.segredo || !integ.config?.gerenciado) return null;
  let st = await asaasSubconta(integ.segredo, "GET", "/myAccount/status").catch(() => null);
  // Ambiente de testes: aprova a subconta na hora (não existe análise de verdade no Sandbox)
  if (asaasSandbox() && st?.general !== "APPROVED") {
    await asaasSubconta(integ.segredo, "POST", "/sandbox/myAccount/approve", {}).catch(() => null);
    st = await asaasSubconta(integ.segredo, "GET", "/myAccount/status").catch(() => st);
  }
  const docs = st?.general === "APPROVED" ? null : await asaasSubconta(integ.segredo, "GET", "/myAccount/documents").catch(() => null);
  const documentos = ((docs?.data ?? []) as any[]).map((d) => ({
    id: d.id, tipo: d.type, titulo: d.title ?? d.description ?? d.type, status: d.status,
    link: d.onboardingUrl ?? null,
  }));
  const pendente = documentos.some((d) => d.status === "NOT_SENT" || d.status === "PENDING" || d.status === "REJECTED");
  const status = statusPorGeral(st?.general, pendente);
  await db.rpc("gravar_integracao_sistema", {
    p_academy: academyId, p_tipo: "pagamento", p_provedor: "asaas",
    p_config: { status, documentos, status_asaas: st ?? null },
  });
  return { status, documentos };
}

// ----------------------------------------------------------------------------- Repasse
export type Destino =
  | { tipo: "pix"; chave: string; chave_tipo: "CPF" | "CNPJ" | "EMAIL" | "PHONE" | "EVP" }
  | { tipo: "banco"; banco_codigo: string; agencia: string; conta: string; digito: string; titular: string; cpf_cnpj: string; tipo_conta: "CONTA_CORRENTE" | "CONTA_POUPANCA" };

export function corpoTransferencia(valor: number, d: Destino, descricao: string) {
  if (d.tipo === "pix") return { value: valor, pixAddressKey: d.chave, pixAddressKeyType: d.chave_tipo, description: descricao };
  return {
    value: valor, description: descricao,
    bankAccount: {
      bank: { code: d.banco_codigo }, ownerName: d.titular, cpfCnpj: d.cpf_cnpj.replace(/\D/g, ""),
      agency: d.agencia, account: d.conta, accountDigit: d.digito, bankAccountType: d.tipo_conta,
    },
  };
}

/** Confere se a transferência que o Asaas quer fazer vai para o destino cadastrado. */
export function mesmoDestino(d: Destino, t: any) {
  const so = (s?: string) => String(s ?? "").replace(/\D/g, "");
  if (d.tipo === "pix") {
    const chave = String(t?.pixAddressKey ?? t?.bankAccount?.pixAddressKey ?? "");
    return chave !== "" && (chave === d.chave || (so(chave) !== "" && so(chave) === so(d.chave)));
  }
  const b = t?.bankAccount ?? {};
  return so(b.account) === so(d.conta) && so(b.agency) === so(d.agencia);
}

/**
 * Transfere o saldo disponível da subconta para o destino da academia.
 * Antes de chamar o Asaas, grava o repasse como "solicitado": é assim que o
 * webhook de validação de saque sabe que fomos nós que pedimos.
 */
export async function repassarAcademia(db: SupabaseClient, academyId: string, origem: "automatico" | "manual", minimo: number) {
  const { data } = await db.rpc("obter_integracao", { p_academy: academyId, p_tipo: "pagamento" });
  const integ = data?.[0];
  if (!integ?.segredo || !integ.config?.gerenciado) return { academyId, pulado: "sem subconta" };
  if (integ.config.status !== "aprovada") return { academyId, pulado: "subconta ainda não aprovada" };
  const destino = integ.config.destino as Destino | undefined;
  if (!destino) return { academyId, pulado: "sem conta de destino" };

  const { data: emAndamento } = await db.from("repasses").select("id")
    .eq("academy_id", academyId).in("status", ["solicitado", "aprovado"])
    .gte("created_at", new Date(Date.now() - 30 * 60 * 1000).toISOString()).limit(1);
  if (emAndamento?.length) return { academyId, pulado: "já existe um repasse em andamento" };

  const saldo = await asaasSubconta(integ.segredo, "GET", "/finance/balance");
  const valor = Math.floor(Number(saldo?.balance ?? 0) * 100) / 100;
  if (valor < Math.max(minimo, 1)) return { academyId, pulado: `saldo R$ ${valor.toFixed(2)} abaixo do mínimo` };

  const { data: rep, error } = await db.from("repasses")
    .insert({ academy_id: academyId, valor, destino, origem }).select("id").single();
  if (error) throw error;
  try {
    const t = await asaasSubconta(integ.segredo, "POST", "/transfers", corpoTransferencia(valor, destino, "Repasse das mensalidades"));
    await db.from("repasses").update({
      asaas_transfer_id: t.id,
      status: t.status === "DONE" ? "concluido" : t.status === "FAILED" || t.status === "CANCELLED" ? "falhou" : undefined,
      updated_at: new Date().toISOString(),
    }).eq("id", rep.id);
    return { academyId, repassado: valor };
  } catch (e) {
    await db.from("repasses").update({ status: "falhou", erro: (e as Error).message.slice(0, 500), updated_at: new Date().toISOString() }).eq("id", rep.id);
    return { academyId, erro: (e as Error).message };
  }
}

/** Valor que a plataforma ganha por cobrança (split), se configurado. */
export async function splitPlataforma(db: SupabaseClient) {
  const { data } = await db.from("plataforma_config").select("split_valor, split_wallet_id").maybeSingle();
  if (!data?.split_wallet_id || Number(data.split_valor) <= 0) return null;
  return [{ walletId: data.split_wallet_id as string, fixedValue: Number(data.split_valor) }];
}

export { Asaas };
