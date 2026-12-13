// Conexão com o Supabase. A URL e a chave ficam em src/config.ts.
import { createClient } from '@supabase/supabase-js'
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../config'

export const supabaseConfigurado = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY)

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  // PKCE devolve o código de login em "?code=" (fora do #), compatível com as rotas do GitHub Pages
  auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
})

/** Lança o erro do Supabase traduzindo as mensagens mais comuns. */
export function checar<T>(res: { data: T; error: any }): T {
  if (res.error) throw new Error(traduzirErro(res.error.message))
  return res.data
}

export function traduzirErro(msg: string): string {
  if (/Invalid login credentials/i.test(msg)) return 'E-mail ou senha incorretos.'
  if (/Email not confirmed/i.test(msg)) return 'Confirme seu e-mail antes de entrar (veja sua caixa de entrada).'
  if (/User already registered/i.test(msg)) return 'Já existe uma conta com este e-mail.'
  if (/duplicate key.*cpf/i.test(msg)) return 'Já existe um cadastro com este CPF.'
  if (/duplicate key/i.test(msg)) return 'Registro duplicado.'
  if (/permission denied for (table|function|schema)/i.test(msg)) return 'O banco ainda não liberou o acesso. Rode o arquivo supabase/migrations/…08_permissoes_api.sql no SQL Editor do Supabase.'
  if (/row-level security/i.test(msg)) return 'Você não tem permissão para esta ação.'
  if (/Invalid API key|No API key/i.test(msg)) return 'Chave do Supabase inválida. Confira SUPABASE_ANON_KEY em frontend/src/config.ts.'
  if (/Error sending (confirmation|recovery|magic link) email/i.test(msg)) return 'Não foi possível enviar o e-mail. Confira o SMTP no Supabase (Authentication → Emails → SMTP Settings).'
  if (/rate limit/i.test(msg)) return 'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente de novo.'
  if (/Failed to fetch/i.test(msg)) return 'Sem conexão com o servidor. Verifique a internet ou a URL do Supabase em frontend/src/config.ts.'
  if (/Password should be/i.test(msg)) return 'A senha precisa ter pelo menos 6 caracteres.'
  return msg
}

/** URL temporária (1h) para arquivos de buckets privados. */
export async function urlAssinada(bucket: string, path?: string | null) {
  if (!path) return null
  const { data } = await supabase.storage.from(bucket).createSignedUrl(path, 3600)
  return data?.signedUrl ?? null
}

export function urlPublicaLogo(path?: string | null) {
  if (!path) return null
  return supabase.storage.from('logos').getPublicUrl(path).data.publicUrl
}
