import { createClient } from '@supabase/supabase-js'
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../config'

export const supabaseConfigurado = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY)

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
})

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
  if (/permission denied for (table|function|schema)/i.test(msg)) return 'O banco ainda não liberou o acesso a este recurso. Confira se todas as migrations foram aplicadas.'
  if (/row-level security/i.test(msg)) return 'Você não tem permissão para esta ação.'
  if (/Invalid API key|No API key/i.test(msg)) return 'Chave do Supabase inválida. Confira a configuração do projeto.'
  if (/Error sending (confirmation|recovery|magic link) email/i.test(msg)) return 'Não foi possível enviar o e-mail. Confira o SMTP no Supabase (Authentication → Emails → SMTP Settings).'
  if (/rate limit/i.test(msg)) return 'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente de novo.'
  if (/Failed to fetch/i.test(msg)) return 'Sem conexão com o servidor. Verifique a sua internet e tente de novo.'
  if (/Password should be/i.test(msg)) return 'A senha precisa ter pelo menos 6 caracteres.'
  return msg
}

export async function urlAssinada(bucket: string, path?: string | null) {
  if (!path) return null
  const { data } = await supabase.storage.from(bucket).createSignedUrl(path, 3600)
  return data?.signedUrl ?? null
}

export function urlPublicaLogo(path?: string | null) {
  if (!path) return null
  return supabase.storage.from('logos').getPublicUrl(path).data.publicUrl
}
