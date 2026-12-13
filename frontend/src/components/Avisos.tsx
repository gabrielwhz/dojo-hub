import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { useCarregandoAlgo } from '../lib/progresso'

/** Barrinha fina no topo da tela enquanto algum dado está sendo buscado. */
export function BarraProgresso() {
  const ativo = useCarregandoAlgo()
  const [visivel, setVisivel] = useState(false)
  useEffect(() => {
    // só aparece se demorar mais de 150ms (evita "piscar" em buscas rápidas)
    if (!ativo) { setVisivel(false); return }
    const t = setTimeout(() => setVisivel(true), 150)
    return () => clearTimeout(t)
  }, [ativo])
  return (
    <div className={`pointer-events-none fixed inset-x-0 top-0 z-[70] h-0.5 overflow-hidden transition-opacity ${visivel ? 'opacity-100' : 'opacity-0'}`}>
      <div className="h-full w-1/3 animate-[progresso_1.1s_ease-in-out_infinite] bg-brand-500" />
    </div>
  )
}

/**
 * Avisa quando uma versão nova do sistema foi publicada no GitHub Pages.
 * A cada publicação é gerado um arquivo version.json; se ele mudar, mostramos
 * um aviso com o botão "Atualizar" (assim ninguém fica usando a versão antiga).
 */
export function AvisoNovaVersao() {
  const [novaVersao, setNovaVersao] = useState(false)
  useEffect(() => {
    if (import.meta.env.DEV) return
    const verificar = async () => {
      try {
        const r = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' })
        const { versao } = await r.json()
        if (versao && versao !== __VERSAO__) setNovaVersao(true)
      } catch { /* sem internet: tenta depois */ }
    }
    const intervalo = setInterval(verificar, 5 * 60_000)
    const aoVoltar = () => document.visibilityState === 'visible' && verificar()
    document.addEventListener('visibilitychange', aoVoltar)
    verificar()
    return () => { clearInterval(intervalo); document.removeEventListener('visibilitychange', aoVoltar) }
  }, [])
  if (!novaVersao) return null
  return (
    <div className="fixed bottom-4 left-1/2 z-[65] flex -translate-x-1/2 items-center gap-3 rounded-xl border border-brand-200 bg-white px-4 py-3 text-sm shadow-lg">
      <span>Há uma <b>nova versão</b> do sistema disponível.</span>
      <button onClick={() => window.location.reload()} className="flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 font-medium text-white hover:bg-brand-700">
        <RefreshCw className="size-3.5" /> Atualizar
      </button>
    </div>
  )
}
