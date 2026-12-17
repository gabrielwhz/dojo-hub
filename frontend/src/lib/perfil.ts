import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'

const EVENTO = 'perfil-atualizado'

export const avisarPerfilAtualizado = () => window.dispatchEvent(new Event(EVENTO))

export function nomeDoUsuario(sessao: Session | null) {
  const meta = sessao?.user.user_metadata ?? {}
  const email = sessao?.user.email ?? ''
  return ((meta.nome || meta.full_name || meta.name) as string | undefined)?.trim() || email.split('@')[0]
}

export function useFotoPerfil(sessao: Session | null) {
  const caminho = sessao?.user.user_metadata?.avatar_path as string | undefined
  const [url, setUrl] = useState<string | null>(null)
  const [versao, setVersao] = useState(0)
  useEffect(() => {
    const f = () => setVersao((v) => v + 1)
    window.addEventListener(EVENTO, f)
    return () => window.removeEventListener(EVENTO, f)
  }, [])
  useEffect(() => {
    let vivo = true
    if (!caminho) { setUrl(null); return }
    supabase.storage.from('avatares').createSignedUrl(caminho, 3600).then(({ data }) => { if (vivo) setUrl(data?.signedUrl ?? null) })
    return () => { vivo = false }
  }, [caminho, versao])
  return url
}
