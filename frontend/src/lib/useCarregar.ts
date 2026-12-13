import { useCallback, useEffect, useRef, useState } from 'react'
import { comecarCarregamento, terminarCarregamento } from './progresso'

/**
 * Busca dados e mantém a tela atualizada.
 *
 * Como funciona:
 * - `carregando` só é true na PRIMEIRA busca (mostra o "Carregando…").
 * - Nas atualizações seguintes, os dados antigos continuam na tela (sem piscar)
 *   e só aparece a barrinha de progresso no topo. `atualizando` indica isso.
 * - Quando a pessoa volta para a aba do navegador depois de 30s, os dados são
 *   buscados de novo automaticamente.
 * - `recarregar()` pode ser chamado depois de salvar algo (ou pelo useAoVivo).
 */
export function useCarregar<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [dados, setDados] = useState<T | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [atualizando, setAtualizando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const fnRef = useRef(fn)
  fnRef.current = fn
  const ultimaBusca = useRef(0)
  const sequencia = useRef(0)   // ignora respostas antigas se outra busca começou depois

  const recarregar = useCallback(async () => {
    const minha = ++sequencia.current
    setAtualizando(true)
    comecarCarregamento()
    try {
      const resultado = await fnRef.current()
      if (minha === sequencia.current) { setDados(resultado); setErro(null) }
    } catch (e) {
      if (minha === sequencia.current) setErro((e as Error).message)
    } finally {
      terminarCarregamento()
      if (minha === sequencia.current) {
        setCarregando(false)
        setAtualizando(false)
        ultimaBusca.current = Date.now()
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  useEffect(() => { recarregar() }, [recarregar])

  // Voltou para a aba? Atualiza se a última busca tiver mais de 30 segundos.
  useEffect(() => {
    const aoVoltar = () => {
      if (document.visibilityState === 'visible' && Date.now() - ultimaBusca.current > 30_000) recarregar()
    }
    window.addEventListener('focus', aoVoltar)
    document.addEventListener('visibilitychange', aoVoltar)
    return () => {
      window.removeEventListener('focus', aoVoltar)
      document.removeEventListener('visibilitychange', aoVoltar)
    }
  }, [recarregar])

  return { dados, carregando, atualizando, erro, recarregar, setDados }
}
