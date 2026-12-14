// Chamadas à edge function "integracoes-academia" (WhatsApp por QR code e
// conta de recebimento Asaas). As chaves ficam só no servidor.
import { supabase } from './supabase'

export type StatusWhats = 'desconectado' | 'conectando' | 'conectado'
export type StatusPagamento = 'nao_iniciado' | 'documentos_pendentes' | 'em_analise' | 'aprovada' | 'rejeitada'
export type Documento = { id: string; tipo: string; titulo: string; status: string; link: string | null }
export type Destino =
  | { tipo: 'pix'; chave: string; chave_tipo: 'CPF' | 'CNPJ' | 'EMAIL' | 'PHONE' | 'EVP' }
  | { tipo: 'banco'; banco_codigo: string; agencia: string; conta: string; digito: string; titular: string; cpf_cnpj: string; tipo_conta: 'CONTA_CORRENTE' | 'CONTA_POUPANCA' }

export type StatusIntegracoes = {
  whatsapp: null | { provedor: string; gerenciado: boolean; status: StatusWhats; numero: string | null }
  pagamento: null | {
    provedor: string; gerenciado: boolean; status: StatusPagamento; sandbox: boolean
    titular: string | null; cpf_cnpj: string | null; destino: Destino | null; documentos: Documento[] | null
  }
}

/** Chama a edge function e devolve o JSON; erros viram Error com a mensagem em português. */
export async function integracao<T = any>(acao: string, dados: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke('integracoes-academia', { body: { acao, ...dados } })
  if (error) {
    let msg = error.message
    try { const corpo = await (error as any).context?.json?.(); if (corpo?.erro) msg = corpo.erro } catch { /* mantém a mensagem original */ }
    if (/Failed to send a request|FunctionsFetchError/i.test(msg))
      msg = 'Não foi possível falar com o servidor de integrações. A função "integracoes-academia" já foi publicada? (veja o guia de integrações)'
    throw new Error(msg)
  }
  if ((data as any)?.erro) throw new Error((data as any).erro)
  return data as T
}

export const ROTULO_STATUS_PAGAMENTO: Record<StatusPagamento, string> = {
  nao_iniciado: 'Não ativado',
  documentos_pendentes: 'Falta enviar documentos',
  em_analise: 'Em análise',
  aprovada: 'Pronto para receber',
  rejeitada: 'Recusado',
}

export const ROTULO_DOC: Record<string, string> = {
  NOT_SENT: 'Não enviado', PENDING: 'Pendente', AWAITING_APPROVAL: 'Em análise', APPROVED: 'Aprovado', REJECTED: 'Recusado', IGNORED: 'Dispensado',
}

export function descreverDestino(d: Destino | null | undefined) {
  if (!d) return null
  if (d.tipo === 'pix') {
    const nomes = { CPF: 'CPF', CNPJ: 'CNPJ', EMAIL: 'e-mail', PHONE: 'celular', EVP: 'chave aleatória' }
    return `Pix (${nomes[d.chave_tipo]}): ${d.chave}`
  }
  return `Banco ${d.banco_codigo} · ag. ${d.agencia} · conta ${d.conta}${d.digito ? `-${d.digito}` : ''} · ${d.titular}`
}
