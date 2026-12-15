// Executa a fila "limpezas_pendentes", criada quando um aluno ou uma academia é
// excluída: apaga os arquivos, cancela no Asaas os boletos/Pix em aberto e
// desconecta o WhatsApp. Chamada na hora da exclusão e todo dia às 03:30 (BRT).
// Deploy:  supabase functions deploy processar-limpezas
import { adminClient, json, mesmoToken } from "../_shared/comum.ts";
import { Asaas } from "../_shared/asaas.ts";
import { evolution } from "../_shared/plataforma.ts";

type Item = { bucket: string; caminhos?: string[]; prefixo?: string };

Deno.serve(async (req) => {
  const token = req.headers.get("Authorization")?.replace("Bearer ", "");
  if (!mesmoToken(token, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))) return json({ erro: "não autorizado" }, 401);

  const db = adminClient();
  const { data: fila } = await db.from("limpezas_pendentes").select("*").lt("tentativas", 10).order("created_at").limit(50);
  const resultado: unknown[] = [];

  for (const l of fila ?? []) {
    try {
      if (l.tipo === "arquivos") {
        for (const it of (l.dados?.itens ?? []) as Item[]) {
          const caminhos = new Set<string>((it.caminhos ?? []).filter(Boolean));
          if (it.prefixo) for (const c of await listarTudo(db, it.bucket, it.prefixo)) caminhos.add(c);
          const lista = [...caminhos];
          for (let i = 0; i < lista.length; i += 100) {
            const { error } = await db.storage.from(it.bucket).remove(lista.slice(i, i + 100));
            if (error) throw new Error(`${it.bucket}: ${error.message}`);
          }
        }
      } else if (l.tipo === "cancelar_gateway") {
        const { data: chave } = await db.rpc("ler_segredo", { p_id: l.segredo_id });
        if (chave) {
          const asaas = new Asaas(chave as string, Boolean(l.dados?.sandbox));
          for (const id of (l.dados?.gateway_ids ?? []) as string[]) {
            // Já pago ou já removido no Asaas não é erro: segue para o próximo
            await asaas.cancelar(id).catch((e: Error) => { if (!/not.?found|removid|pago|received|404/i.test(e.message)) throw e; });
          }
        }
        if (l.dados?.apagar_segredo && l.segredo_id) await db.rpc("apagar_segredo", { p_id: l.segredo_id });
      } else if (l.tipo === "whatsapp_logout" && l.dados?.instance) {
        await evolution("DELETE", `/instance/logout/${l.dados.instance}`).catch(() => null);
        const r = await evolution("DELETE", `/instance/delete/${l.dados.instance}`);
        if (!r.ok && r.status !== 404) throw new Error(`Evolution ${r.status}: ${JSON.stringify(r.data).slice(0, 200)}`);
      }
      await db.from("limpezas_pendentes").delete().eq("id", l.id);
      resultado.push({ id: l.id, tipo: l.tipo, ok: true });
    } catch (e) {
      await db.from("limpezas_pendentes").update({ tentativas: l.tentativas + 1, erro: (e as Error).message.slice(0, 500) }).eq("id", l.id);
      resultado.push({ id: l.id, tipo: l.tipo, erro: (e as Error).message });
    }
  }
  return json({ ok: true, resultado });
});

/** Lista todos os arquivos de uma pasta do Storage, incluindo subpastas. */
async function listarTudo(db: ReturnType<typeof adminClient>, bucket: string, prefixo: string): Promise<string[]> {
  const saida: string[] = [];
  const pastas = [prefixo.replace(/\/$/, "")];
  while (pastas.length) {
    const pasta = pastas.pop()!;
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await db.storage.from(bucket).list(pasta, { limit: 1000, offset });
      if (error || !data?.length) break;
      for (const f of data) {
        const caminho = `${pasta}/${f.name}`;
        if (f.id) saida.push(caminho); else pastas.push(caminho);   // sem id = subpasta
      }
      if (data.length < 1000) break;
    }
  }
  return saida;
}
