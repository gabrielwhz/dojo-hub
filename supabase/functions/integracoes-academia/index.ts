// Tudo que a tela "Configurações → Integrações" faz com WhatsApp e pagamentos.
// Chamada pelo próprio sistema, com o login de quem está usando (dono/admin).
//
//   { acao: "wa_conectar",   academia }            → cria a conexão e devolve o QR code
//   { acao: "wa_status",     academia }            → conectado? qual número?
//   { acao: "wa_desconectar",academia }
//   { acao: "wa_testar",     academia, telefone }  → manda uma mensagem de teste
//   { acao: "pg_criar",      academia, dados }     → cria a subconta Asaas da academia
//   { acao: "pg_status",     academia }            → atualiza aprovação e documentos
//   { acao: "pg_destino",    academia, destino }   → para onde vai o dinheiro (só o dono)
//   { acao: "pg_saldo",      academia }            → saldo disponível na subconta
//   { acao: "pg_repassar",   academia }            → transfere o saldo agora
//   { acao: "pg_emitir_agora", academia }        → gera agora os boletos/Pix pendentes (sem esperar as 6h15)
//   { acao: "sandbox_pagar", academia, cobranca }  → SÓ NO AMBIENTE DE TESTES: simula o pagamento
//   { acao: "diagnostico" }                         → (admin da plataforma) confere as configurações
//
// Deploy:  supabase functions deploy integracoes-academia
import { adminClient, cors, json, userClient } from "../_shared/comum.ts";
import { enviarWhatsApp } from "../_shared/whatsapp.ts";
import {
  asaasPlataforma, asaasSandbox, asaasSubconta, Destino, env, EVENTOS_SUBCONTA, PERMISSOES_SUBCONTA, evolution, garantirInstancia,
  nomeInstancia, numeroDoJid, repassarAcademia, sincronizarSubconta, urlFuncoes,
} from "../_shared/plataforma.ts";

const so = (s: unknown) => String(s ?? "").replace(/\D/g, "");
const mascarar = (doc: string) => doc.length === 11 ? `***.${doc.slice(3, 6)}.${doc.slice(6, 9)}-**` : `**.${doc.slice(2, 5)}.${doc.slice(5, 8)}/****-**`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const usuario = userClient(req);
    const { data: auth } = await usuario.auth.getUser();
    if (!auth?.user) return json({ erro: "Faça login novamente." }, 401);
    const db = adminClient();
    const corpo = await req.json().catch(() => ({}));
    const { acao, academia } = corpo as { acao: string; academia?: string };

    // ---------- Diagnóstico (só admins da plataforma)
    if (acao === "diagnostico") {
      const { data: ehAdmin } = await usuario.rpc("eh_admin_plataforma");
      if (!ehAdmin) return json({ erro: "Sem permissão" }, 403);
      return json(await diagnostico());
    }

    if (!academia) return json({ erro: "Academia não informada" }, 400);
    const { data: membro } = await db.from("academy_members").select("papel")
      .eq("academy_id", academia).eq("user_id", auth.user.id);
    const papeis = (membro ?? []).map((m: any) => m.papel);
    // Papel "financeiro" só consulta (situação e saldo, na aba Boleto e Pix do Financeiro)
    const soLeitura = acao === "pg_status" || acao === "pg_saldo";
    if (!papeis.some((p: string) => p === "dono" || p === "admin" || (soLeitura && p === "financeiro")))
      return json({ erro: "Só o dono ou um administrador da academia pode mexer nas integrações." }, 403);
    const ehDono = papeis.includes("dono");

    switch (acao) {
      // ======================================================= WHATSAPP
      case "wa_conectar": {
        const inst = await garantirInstancia(academia);
        await db.rpc("gravar_integracao_sistema", {
          p_academy: academia, p_tipo: "whatsapp", p_provedor: "evolution",
          p_config: { gerenciado: true, instance: inst.nome, status: "conectando" },
        });
        let qr = inst.qr;
        if (!qr) {
          const c = await evolution("GET", `/instance/connect/${inst.nome}`);
          if (c.data?.instance?.state === "open") return json(await statusWhats(db, academia));
          qr = c.data?.base64 ?? null;
        }
        return json({ status: "conectando", qr });
      }
      case "wa_status":
        return json(await statusWhats(db, academia));
      case "wa_desconectar": {
        await evolution("DELETE", `/instance/logout/${nomeInstancia(academia)}`);
        await db.rpc("gravar_integracao_sistema", {
          p_academy: academia, p_tipo: "whatsapp", p_provedor: "evolution",
          p_config: { gerenciado: true, instance: nomeInstancia(academia), status: "desconectado", numero: null },
        });
        return json({ status: "desconectado" });
      }
      case "wa_testar": {
        const tel = so(corpo.telefone);
        if (tel.length < 10) return json({ erro: "Informe um celular com DDD." }, 400);
        await enviarWhatsApp(
          { provedor: "evolution", config: { base_url: env("EVOLUTION_URL"), instance: nomeInstancia(academia) }, segredo: env("EVOLUTION_API_KEY") },
          { telefone: tel.startsWith("55") ? tel : `55${tel}`, texto: "✅ Teste do sistema da academia: o WhatsApp está conectado e funcionando!" },
        );
        return json({ ok: true });
      }

      // ======================================================= PAGAMENTOS (subconta Asaas)
      case "pg_criar": {
        const { data: atual } = await db.rpc("obter_integracao", { p_academy: academia, p_tipo: "pagamento" });
        if (atual?.[0]?.config?.gerenciado && atual?.[0]?.segredo) return json({ erro: "Esta academia já tem a conta de recebimento criada." }, 400);
        if (!env("ASAAS_API_KEY")) return json({ erro: "Os pagamentos ainda não foram ativados pela plataforma. Fale com o suporte." }, 400);

        const d = corpo.dados ?? {};
        const doc = so(d.cpfCnpj);
        const pj = doc.length === 14;
        if (doc.length !== 11 && !pj) return json({ erro: "CPF ou CNPJ inválido." }, 400);
        const faltando = ["name", "email", "mobilePhone", "incomeValue", "postalCode", "address", "addressNumber", "province"]
          .filter((k) => !String(d[k] ?? "").trim());
        if (!pj && !d.birthDate) faltando.push("birthDate");
        if (pj && !d.companyType) faltando.push("companyType");
        if (faltando.length) return json({ erro: `Preencha: ${faltando.join(", ")}` }, 400);

        const webhookToken = env("ASAAS_WEBHOOK_TOKEN");
        const conta = await asaasPlataforma("POST", "/accounts", {
          name: d.name, email: d.email, cpfCnpj: doc,
          birthDate: pj ? undefined : d.birthDate, companyType: pj ? d.companyType : undefined,
          mobilePhone: so(d.mobilePhone), incomeValue: Number(d.incomeValue),
          postalCode: so(d.postalCode), address: d.address, addressNumber: d.addressNumber,
          complement: d.complement || undefined, province: d.province,
          // Permissões da chave da subconta. Sem isso o Asaas cria a chave SEM saque
          // (TRANSFER), e o repasse para o Pix do dono falha.
          accessTokenConfig: { name: "Sistema da academia", permissions: PERMISSOES_SUBCONTA },
          webhooks: [{
            name: "Sistema da academia", url: `${urlFuncoes()}/webhook-pagamento?academia=${academia}`,
            email: d.email, enabled: true, interrupted: false, apiVersion: 3, sendType: "SEQUENTIALLY",
            authToken: webhookToken, events: EVENTOS_SUBCONTA,
          }],
        });
        // A chave da subconta só vem AGORA: grava criptografada antes de qualquer outra coisa
        await db.rpc("gravar_integracao_sistema", {
          p_academy: academia, p_tipo: "pagamento", p_provedor: "asaas", p_segredo: conta.apiKey,
          p_config: {
            gerenciado: true, sandbox: asaasSandbox(), status: "documentos_pendentes",
            asaas_account_id: conta.id ?? null, wallet_id: conta.walletId ?? null,
            webhook_token: webhookToken, titular: d.name, cpf_cnpj_mascarado: mascarar(doc),
            cpf_cnpj_titular: doc,
          },
        });
        // O Asaas pede ~15 s antes de consultar os documentos
        await new Promise((r) => setTimeout(r, 15000));
        const sinc = await sincronizarSubconta(db, academia).catch(() => null);
        return json({ ok: true, ...(sinc ?? { status: "documentos_pendentes", documentos: [] }) });
      }
      case "pg_status":
        return json((await sincronizarSubconta(db, academia)) ?? { status: "nao_iniciado" });
      case "pg_destino": {
        if (!ehDono) return json({ erro: "Só o dono da academia pode mudar a conta que recebe o dinheiro." }, 403);
        const d = corpo.destino as Destino;
        const { data: atual } = await db.rpc("obter_integracao", { p_academy: academia, p_tipo: "pagamento" });
        const titular = atual?.[0]?.config?.cpf_cnpj_titular as string | undefined;
        let destino: Destino;
        if (d?.tipo === "pix") {
          const tipos = ["CPF", "CNPJ", "EMAIL", "PHONE", "EVP"];
          if (!tipos.includes(d.chave_tipo) || !String(d.chave ?? "").trim()) return json({ erro: "Informe a chave Pix e o tipo dela." }, 400);
          let chave = String(d.chave).trim();
          if (d.chave_tipo === "CPF" || d.chave_tipo === "CNPJ") chave = so(chave);
          if (d.chave_tipo === "PHONE") chave = so(chave).replace(/^55/, "");
          // Segurança: chave CPF/CNPJ precisa ser do mesmo titular da conta de recebimento
          if ((d.chave_tipo === "CPF" || d.chave_tipo === "CNPJ") && titular && chave !== titular)
            return json({ erro: "A chave Pix de CPF/CNPJ precisa ser do mesmo titular da conta de recebimento." }, 400);
          destino = { tipo: "pix", chave, chave_tipo: d.chave_tipo };
        } else if (d?.tipo === "banco") {
          const b = d as any;
          if (!so(b.banco_codigo) || !so(b.agencia) || !so(b.conta) || !b.titular) return json({ erro: "Preencha banco, agência, conta e titular." }, 400);
          if (titular && so(b.cpf_cnpj) !== titular) return json({ erro: "A conta bancária precisa ser do mesmo titular (CPF/CNPJ) da conta de recebimento." }, 400);
          destino = { tipo: "banco", banco_codigo: so(b.banco_codigo).padStart(3, "0"), agencia: so(b.agencia), conta: so(b.conta),
            digito: String(b.digito ?? "").trim(), titular: String(b.titular).trim(), cpf_cnpj: so(b.cpf_cnpj),
            tipo_conta: b.tipo_conta === "CONTA_POUPANCA" ? "CONTA_POUPANCA" : "CONTA_CORRENTE" };
        } else return json({ erro: "Destino inválido." }, 400);
        await db.rpc("gravar_integracao_sistema", { p_academy: academia, p_tipo: "pagamento", p_provedor: "asaas", p_config: { destino } });
        return json({ ok: true, destino });
      }
      case "pg_saldo": {
        const { data } = await db.rpc("obter_integracao", { p_academy: academia, p_tipo: "pagamento" });
        if (!data?.[0]?.segredo || !data[0].config?.gerenciado) return json({ saldo: null });
        const s = await asaasSubconta(data[0].segredo, "GET", "/finance/balance");
        return json({ saldo: Number(s?.balance ?? 0) });
      }
      case "pg_repassar":
        return json(await repassarAcademia(db, academia, "manual", 1));
      case "pg_emitir_agora": {
        // Roda a mesma rotina das 6h15 (ela é segura para rodar várias vezes)
        const r = await fetch(`${urlFuncoes()}/gerar-cobrancas`, {
          method: "POST", headers: { Authorization: `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}`, "Content-Type": "application/json" }, body: "{}",
        });
        const resultado = await r.json().catch(() => ({}));
        if (!r.ok) return json({ erro: resultado?.erro ?? `Falha ao gerar as cobranças (${r.status}). A função gerar-cobrancas foi publicada?` }, 500);
        return json(resultado);
      }
      case "sandbox_pagar": {
        if (!asaasSandbox()) return json({ erro: "Simular pagamento só funciona no ambiente de testes (ASAAS_AMBIENTE=sandbox)." }, 400);
        const { data: cob } = await db.from("cobrancas").select("id, academy_id, gateway_id, status").eq("id", corpo.cobranca).maybeSingle();
        if (!cob || cob.academy_id !== academia) return json({ erro: "Cobrança não encontrada." }, 404);
        if (!cob.gateway_id) return json({ erro: "Esta cobrança ainda não tem boleto/Pix gerado. Use \"Gerar boletos e Pix agora\" primeiro." }, 400);
        if (cob.status !== "aberta") return json({ erro: "Esta cobrança não está em aberto." }, 400);
        const { data: integ } = await db.rpc("obter_integracao", { p_academy: academia, p_tipo: "pagamento" });
        if (!integ?.[0]?.segredo) return json({ erro: "Academia sem conta de recebimento." }, 400);
        await asaasSubconta(integ[0].segredo, "POST", `/sandbox/payment/${cob.gateway_id}/confirm`);
        return json({ ok: true });
      }

      default:
        return json({ erro: `Ação desconhecida: ${acao}` }, 400);
    }
  } catch (e) {
    return json({ erro: (e as Error).message }, 500);
  }
});

/** Pergunta ao servidor Evolution se o WhatsApp da academia está conectado. */
async function statusWhats(db: ReturnType<typeof adminClient>, academia: string) {
  const nome = nomeInstancia(academia);
  const st = await evolution("GET", `/instance/connectionState/${nome}`);
  if (!st.ok) return { status: "desconectado", numero: null };
  const estado = st.data?.instance?.state ?? st.data?.state;
  let numero: string | null = null;
  if (estado === "open") {
    const info = await evolution("GET", `/instance/fetchInstances?instanceName=${encodeURIComponent(nome)}`);
    const i = Array.isArray(info.data) ? info.data[0] : info.data;
    numero = numeroDoJid(i?.ownerJid ?? i?.instance?.owner ?? i?.owner);
  }
  const status = estado === "open" ? "conectado" : estado === "connecting" ? "conectando" : "desconectado";
  await db.rpc("gravar_integracao_sistema", {
    p_academy: academia, p_tipo: "whatsapp", p_provedor: "evolution",
    p_config: { gerenciado: true, instance: nome, status, ...(numero ? { numero } : {}) },
  });
  return { status, numero };
}

/** Confere, para o admin da plataforma, se cada peça está configurada e respondendo. */
async function diagnostico() {
  const itens: { item: string; ok: boolean; detalhe: string }[] = [];
  const tem = (k: string) => env(k).length > 0;
  for (const k of ["EVOLUTION_URL", "EVOLUTION_API_KEY", "EVOLUTION_WEBHOOK_TOKEN", "ASAAS_API_KEY", "ASAAS_AMBIENTE", "ASAAS_WEBHOOK_TOKEN", "ASAAS_SAQUE_TOKEN"])
    itens.push({ item: `Secret ${k}`, ok: tem(k), detalhe: tem(k) ? "configurado" : "falta cadastrar em Edge Functions → Secrets" });
  if (tem("EVOLUTION_URL") && tem("EVOLUTION_API_KEY")) {
    const r = await evolution("GET", "/instance/fetchInstances").catch((e) => ({ ok: false, status: 0, data: { erro: String(e) } }));
    itens.push({ item: "Servidor de WhatsApp (Evolution)", ok: r.ok,
      detalhe: r.ok ? `respondendo · ${Array.isArray(r.data) ? r.data.length : 0} conexão(ões)` : `erro ${r.status}: ${JSON.stringify(r.data).slice(0, 160)}` });
  }
  if (tem("ASAAS_API_KEY")) {
    try {
      const conta = await asaasPlataforma("GET", "/myAccount/commercialInfo").catch(() => asaasPlataforma("GET", "/finance/balance"));
      itens.push({ item: `Conta Asaas da plataforma (${asaasSandbox() ? "sandbox" : "produção"})`, ok: true, detalhe: conta?.name ? `conectada: ${conta.name}` : "chave válida" });
    } catch (e) {
      itens.push({ item: "Conta Asaas da plataforma", ok: false, detalhe: (e as Error).message.slice(0, 200) });
    }
  }
  return { itens, urls: {
    webhook_saque: `${urlFuncoes()}/asaas-validar-saque`,
    webhook_whatsapp: `${urlFuncoes()}/webhook-whatsapp`,
  } };
}
