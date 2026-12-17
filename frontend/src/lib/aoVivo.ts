import { useEffect, useRef } from 'react'
import { supabase } from './supabase'

export function useAoVivo(tabelas: string[], aoMudar: () => void, academyId?: string | null) {
  const aoMudarRef = useRef(aoMudar)
  aoMudarRef.current = aoMudar
  const chave = tabelas.join(',')

  useEffect(() => {
    if (!academyId) return
    let espera: ReturnType<typeof setTimeout> | undefined
    const disparar = () => {
      clearTimeout(espera)
      espera = setTimeout(() => aoMudarRef.current(), 700)
    }
    const canal = supabase.channel(`ao-vivo:${chave}:${Math.random().toString(36).slice(2)}`)
    for (const tabela of tabelas) {
      canal.on('postgres_changes' as any, { event: '*', schema: 'public', table: tabela, filter: `academy_id=eq.${academyId}` }, disparar)
    }
    canal.subscribe()
    return () => { clearTimeout(espera); supabase.removeChannel(canal) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [academyId, chave])
}
