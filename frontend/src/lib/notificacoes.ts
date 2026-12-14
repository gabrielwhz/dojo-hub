// =============================================================================
// NOTIFICAÇÕES DO SISTEMA
// - Avisos da plataforma (tabela avisos_sistema): novidades, manutenções, dicas.
//   Quem publica são os administradores da plataforma (tabela admins_plataforma).
// - Convites: academias que convidaram o e-mail de quem está logado.
// O sino no topo e a tela Início usam este mesmo hook.
// =============================================================================
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { checar, supabase } from './supabase'
import { useAuth } from '../contexts/Sessao'

export type Aviso = {
  id: string; titulo: string; mensagem: string; tipo: 'info' | 'novidade' | 'importante' | 'manutencao'
  link: string | null; publicado_em: string; expira_em: string | null; ativo: boolean; lido: boolean
}
export type Convite = { token: string; academia_nome: string; papel: string; dojo_nome: string | null; convidado_em: string; expira_em: string }

// Avisa todos os componentes que usam o hook quando algo muda (ex.: marcou como lido)
let versao = 0
const ouvintes = new Set<() => void>()
export const avisarMudancaNotificacoes = () => { versao++; ouvintes.forEach((f) => f()) }
const useVersao = () => useSyncExternalStore((f) => { ouvintes.add(f); return () => ouvintes.delete(f) }, () => versao)

export function useNotificacoes() {
  const { sessao } = useAuth()
  const v = useVersao()
  const [avisos, setAvisos] = useState<Aviso[]>([])
  const [convites, setConvites] = useState<Convite[]>([])
  const [ehAdmin, setEhAdmin] = useState(false)
  const [carregando, setCarregando] = useState(true)

  const carregar = useCallback(async () => {
    if (!sessao) return
    try {
      const [av, lidos, cv, adm] = await Promise.all([
        supabase.from('avisos_sistema').select('*').order('publicado_em', { ascending: false }).limit(50),
        supabase.from('avisos_lidos').select('aviso_id').eq('user_id', sessao.user.id),
        supabase.rpc('meus_convites'),
        supabase.rpc('eh_admin_plataforma'),
      ])
      const lidosSet = new Set((lidos.data ?? []).map((l: any) => l.aviso_id as string))
      setAvisos(((av.data ?? []) as any[]).map((a) => ({ ...a, lido: lidosSet.has(a.id) })))
      setConvites((cv.data ?? []) as Convite[])
      setEhAdmin(Boolean(adm.data))
    } finally {
      setCarregando(false)
    }
  }, [sessao?.user.id])

  useEffect(() => { carregar() }, [carregar, v])

  // Para o administrador, avisos desativados/expirados aparecem na lista mas não contam como novidade
  const visiveis = avisos.filter((a) => a.ativo && (!a.expira_em || new Date(a.expira_em) > new Date()))
  const naoLidas = visiveis.filter((a) => !a.lido).length + convites.length

  async function marcarTodasLidas() {
    const pendentes = visiveis.filter((a) => !a.lido)
    if (!sessao || pendentes.length === 0) return
    await supabase.from('avisos_lidos').upsert(pendentes.map((a) => ({ aviso_id: a.id, user_id: sessao.user.id })), { onConflict: 'aviso_id,user_id' })
    avisarMudancaNotificacoes()
  }

  async function aceitarConvite(token: string) {
    const id = checar(await supabase.rpc('aceitar_convite', { p_token: token })) as string
    avisarMudancaNotificacoes()
    return id
  }
  async function recusarConvite(token: string) {
    checar(await supabase.rpc('recusar_convite', { p_token: token }))
    avisarMudancaNotificacoes()
  }

  return { avisos, convites, ehAdmin, naoLidas, carregando, recarregar: carregar, marcarTodasLidas, aceitarConvite, recusarConvite }
}
