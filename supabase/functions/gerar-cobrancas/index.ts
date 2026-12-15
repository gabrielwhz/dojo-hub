// Emite no gateway os boletos/PIX das cobranças em aberto que ainda não têm
// boleto, e cancela no gateway os boletos de cobranças pagas em espécie ou
// canceladas. Chamada diariamente pelo pg_cron (migration 07).
//
// Ao gravar boleto_url/pix, o trigger do banco coloca na fila a mensagem
// "cobranca_gerada" para o WhatsApp do responsável.
import { adminClient, integracao, json, mesmoToken } from "../_shared/comum.ts";
import { Asaas } from "../_shared/asaas.ts";
import { splitPlataforma } from "../_shared/plataforma.ts";

Deno.serve(async (req) => {
  const token = req.headers.get("Authorization")?.replace("Bearer ", "");
  if (!mesmoToken(token, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))) return json({ erro: "não autorizado" }, 401);

  const db = adminClient();
  const corpo = await req.json().catch(() => ({}));
  const soAcademia: string | null = corpo?.academia ?? null;   // botão "Gerar agora" do Financeiro
  const resultado = { emitidas: 0, canceladas: 0, erros: [] as string[] };

  // ---------- 1. Emitir boletos pendentes
  const { data: pendentes, error } = await db
    .from("cobrancas")
    .select(`id, academy_id, valor, desconto, vencimento, descricao, forma_cobranca,
      responsaveis!inner(id, nome, cpf, email, telefone, gateway_cliente_id),
      academies!inner(multa_percentual, juros_mes_percentual)`)
    .eq("status", "aberta")
    .in("forma_cobranca", ["boleto", "pix"])
    .is("gateway_id", null)
    .limit(500);
  // (filtra a academia, quando veio do botão)
  if (error) return json({ erro: error.message }, 500);
  const fila = ((pendentes ?? []) as any[]).filter((c) => !soAcademia || c.academy_id === soAcademia);

  const hoje = new Date().toISOString().slice(0, 10);
  const split = await splitPlataforma(db).catch(() => null); // sua taxa por cobrança (só nas subcontas)
  for (const c of fila) {
    try {
      const integ = await integracao(db, c.academy_id, "pagamento");
      if (!integ || integ.provedor !== "asaas" || !integ.segredo) continue; // academia sem gateway: só controle manual
      if (integ.config.gerenciado && integ.config.status !== "aprovada") continue; // subconta ainda em análise
      const asaas = new Asaas(integ.segredo, !!integ.config.sandbox);
      const r: any = c.responsaveis;

      let clienteId = r.gateway_cliente_id;
      if (!clienteId) {
        clienteId = await asaas.garantirCliente(r);
        await db.from("responsaveis").update({ gateway_cliente_id: clienteId }).eq("id", r.id);
      }

      const emitida = await asaas.criarCobranca({
        cliente: clienteId,
        valor: Number(c.valor) - Number(c.desconto),
        vencimento: c.vencimento < hoje ? hoje : c.vencimento, // gateway não aceita vencimento no passado
        descricao: c.descricao ?? "Mensalidade",
        referencia: c.id,
        multaPct: Number((c as any).academies.multa_percentual),
        jurosMesPct: Number((c as any).academies.juros_mes_percentual),
        tipo: c.forma_cobranca === "pix" ? "PIX" : "BOLETO",
        split: integ.config.gerenciado ? split : null,
      });

      await db.from("cobrancas").update({
        gateway: "asaas",
        gateway_id: emitida.id,
        gateway_status: emitida.status,
        boleto_url: emitida.boletoUrl,
        fatura_url: emitida.faturaUrl,
        linha_digitavel: emitida.linhaDigitavel,
        pix_copia_cola: emitida.pixCopiaCola,
        gateway_erro: null,
      }).eq("id", c.id);
      resultado.emitidas++;
    } catch (e) {
      const msg = (e as Error).message;
      resultado.erros.push(`emitir ${c.id}: ${msg}`);
      // Fica gravado na cobrança para aparecer no Financeiro
      await db.from("cobrancas").update({ gateway_erro: traduzirErro(msg) }).eq("id", c.id);
    }
  }

  // ---------- 2. Cancelar no gateway boletos que não devem mais ser pagos
  const { data: paraCancelar } = await db
    .from("cobrancas")
    .select("id, academy_id, gateway_id, status, baixa_origem")
    .not("gateway_id", "is", null)
    .or("status.eq.cancelada,and(status.eq.paga,baixa_origem.eq.manual)")
    .not("gateway_status", "in", "(DELETED,RECEIVED,CONFIRMED,RECEIVED_IN_CASH)")
    .limit(500);

  for (const c of paraCancelar ?? []) {
    try {
      const integ = await integracao(db, c.academy_id, "pagamento");
      if (!integ?.segredo) continue;
      await new Asaas(integ.segredo, !!integ.config.sandbox).cancelar(c.gateway_id!);
      await db.from("cobrancas").update({ gateway_status: "DELETED" }).eq("id", c.id);
      resultado.canceladas++;
    } catch (e) {
      resultado.erros.push(`cancelar ${c.id}: ${(e as Error).message}`);
    }
  }

  return json(resultado);
});

/** Deixa o erro do banco compreensível para quem usa o Financeiro. */
function traduzirErro(msg: string) {
  if (/Split de pagamento est[aá] desabilitad/i.test(msg)) return "A plataforma precisa habilitar o split no Asaas. Avise o suporte do sistema.";
  if (/cpfCnpj|CPF|CNPJ/i.test(msg) && /inv[aá]lid/i.test(msg)) return "CPF do responsável inválido. Corrija o cadastro do responsável e tente de novo.";
  if (/value|valor/i.test(msg) && /m[ií]nimo/i.test(msg)) return "Valor abaixo do mínimo aceito pelo banco.";
  return msg.replace(/^Asaas (POST|GET|DELETE) \/[a-z/]+: \d+ /i, "").slice(0, 300);
}
