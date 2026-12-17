import { useCallback, useEffect, useRef, useState } from 'react'
import { comecarCarregamento, terminarCarregamento } from './progresso'

export function useCarregar<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [dados, setDados] = useState<T | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [atualizando, setAtualizando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const fnRef = useRef(fn)
  fnRef.current = fn
  const ultimaBusca = useRef(0)
  const sequencia = useRef(0)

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
