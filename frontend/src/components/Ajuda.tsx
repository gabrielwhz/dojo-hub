import { ReactNode, useState } from 'react'
import { HelpCircle, Lightbulb, X } from 'lucide-react'

/**
 * Quadro "Como funciona esta página", mostrado no topo de cada tela.
 * A pessoa pode fechar (fica lembrado neste navegador) e reabrir pelo link "Como funciona?".
 */
export default function AjudaPagina({ id, passos, titulo = 'Como funciona esta página' }: { id: string; passos: ReactNode[]; titulo?: string }) {
  const chave = `ajuda_fechada_${id}`
  const [aberta, setAberta] = useState(() => localStorage.getItem(chave) !== '1')
  const fechar = () => { localStorage.setItem(chave, '1'); setAberta(false) }
  const abrir = () => { localStorage.removeItem(chave); setAberta(true) }

  if (!aberta) {
    return (
      <button onClick={abrir} className="-mt-3 mb-4 flex items-center gap-1.5 text-xs font-medium text-brand-700 hover:underline">
        <HelpCircle className="size-3.5" /> Como funciona?
      </button>
    )
  }
  return (
    <div className="relative mb-6 rounded-xl border border-brand-200 bg-brand-50 p-4 pr-10">
      <button onClick={fechar} title="Fechar" className="absolute right-3 top-3 rounded p-0.5 text-brand-700/60 hover:bg-brand-100 hover:text-brand-800"><X className="size-4" /></button>
      <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-brand-800"><Lightbulb className="size-4" /> {titulo}</p>
      <ol className="space-y-1.5 text-sm text-stone-700">
        {passos.map((p, i) => (
          <li key={i} className="flex gap-2.5">
            <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-brand-600 text-[11px] font-bold text-white">{i + 1}</span>
            <span>{p}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}
