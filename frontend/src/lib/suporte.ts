import { supabase } from './supabase'

export const EMAIL_SUPORTE = 'gerenciadordeacademias@gmail.com'

export const CATEGORIAS_SUPORTE: Record<string, string> = {
  duvida: 'Dúvida', problema: 'Problema ou erro', financeiro: 'Financeiro e cobranças', sugestao: 'Sugestão', outro: 'Outro',
}

export async function enviarMensagem(corpo: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('enviar-suporte', { body: corpo })
  if (error) {
    let msg = 'Não foi possível enviar agora. Tente de novo em instantes.'
    try { const r = await (error as any).context?.json?.(); if (r?.erro) msg = r.erro } catch {  }
    throw new Error(msg)
  }
  return data as { protocolo: number; enviado: boolean }
}
