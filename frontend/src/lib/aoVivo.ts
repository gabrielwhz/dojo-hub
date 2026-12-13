import { useEffect, useRef } from 'react'
import { supabase } from './supabase'

/**
 * Atualização em TEMPO REAL.
 * Fica "escutando" mudanças nas tabelas informadas (só da academia atual) e
 * chama `aoMudar` quando alguém cria, altera ou apaga um registro — por exemplo,
 * quando os pais enviam uma ficha nova ou um boleto é pago.
 * Várias mudanças seguidas viram uma única atualização (espera 0,7s).
 *
 * Uso:  useAoVivo(['matriculas'], recarregar, academia?.id)
 */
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
