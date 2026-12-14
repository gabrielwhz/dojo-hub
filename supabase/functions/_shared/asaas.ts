// Cliente mínimo da API do Asaas (boleto + PIX). Docs: https://docs.asaas.com
// Para trocar de gateway (Mercado Pago, Efí, Iugu...), implemente a mesma interface.

export class Asaas {
  private base: string;
  constructor(private apiKey: string, sandbox = false) {
    this.base = sandbox ? "https://api-sandbox.asaas.com/v3" : "https://api.asaas.com/v3";
  }

  private async req(method: string, path: string, body?: unknown) {
    const r = await fetch(this.base + path, {
      method,
      headers: { "Content-Type": "application/json", access_token: this.apiKey, "User-Agent": "sistema-karate" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Asaas ${method} ${path}: ${r.status} ${JSON.stringify(data?.errors ?? data)}`);
    return data;
  }

  /** Cria (ou reaproveita pelo CPF) o cliente = responsável financeiro. */
  async garantirCliente(resp: { nome: string; cpf: string; email?: string | null; telefone?: string | null; id: string }) {
    const existente = await this.req("GET", `/customers?cpfCnpj=${resp.cpf}`);
    if (existente?.data?.length) return existente.data[0].id as string;
    const novo = await this.req("POST", "/customers", {
      name: resp.nome,
      cpfCnpj: resp.cpf,
      email: resp.email ?? undefined,
      mobilePhone: resp.telefone ?? undefined,
      externalReference: resp.id,
      notificationDisabled: true, // os avisos saem pelo nosso WhatsApp
    });
    return novo.id as string;
  }

  /** Cria a cobrança. BOLETO no Asaas já traz QR Code PIX na fatura. */
  async criarCobranca(p: {
    cliente: string; valor: number; vencimento: string; descricao: string; referencia: string;
    multaPct: number; jurosMesPct: number; tipo: "BOLETO" | "PIX";
    split?: { walletId: string; fixedValue: number }[] | null;
  }) {
    const pay = await this.req("POST", "/payments", {
      customer: p.cliente,
      billingType: p.tipo,
      value: p.valor,
      dueDate: p.vencimento,
      description: p.descricao,
      externalReference: p.referencia,
      fine: { value: p.multaPct },
      interest: { value: p.jurosMesPct },
      ...(p.split?.length ? { split: p.split } : {}),
    });
    let linha: string | null = null;
    let pix: string | null = null;
    if (p.tipo === "BOLETO") {
      try { linha = (await this.req("GET", `/payments/${pay.id}/identificationField`)).identificationField; } catch { /* opcional */ }
    }
    try { pix = (await this.req("GET", `/payments/${pay.id}/pixQrCode`)).payload; } catch { /* conta sem chave PIX */ }
    return {
      id: pay.id as string,
      status: pay.status as string,
      boletoUrl: (pay.bankSlipUrl ?? null) as string | null,
      faturaUrl: (pay.invoiceUrl ?? null) as string | null,
      linhaDigitavel: linha,
      pixCopiaCola: pix,
    };
  }

  async cancelar(id: string) {
    return this.req("DELETE", `/payments/${id}`);
  }
}

export const formaPorBillingType: Record<string, "boleto" | "pix" | "cartao" | "transferencia"> = {
  BOLETO: "boleto",
  PIX: "pix",
  CREDIT_CARD: "cartao",
  DEBIT_CARD: "cartao",
  TRANSFER: "transferencia",
  UNDEFINED: "boleto",
};
