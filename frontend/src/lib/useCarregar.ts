import { useCallback, useEffect, useState } from 'react'

/** Carrega dados assíncronos e expõe { dados, carregando, erro, recarregar }. */
export function useCarregar<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [dados, setDados] = useState<T | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)

  const recarregar = useCallback(async () => {
    setCarregando(true)
    setErro(null)
    try {
      setDados(await fn())
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setCarregando(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  useEffect(() => { recarregar() }, [recarregar])

  return { dados, carregando, erro, recarregar, setDados }
}
