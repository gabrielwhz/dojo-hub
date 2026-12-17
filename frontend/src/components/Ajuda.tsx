import { ReactNode, useState } from 'react'
import { ChevronDown, X } from 'lucide-react'

/**
 * Explicação curta de como a página funciona.
 * Aparece aberta na primeira visita; depois de fechada vira só um link discreto
 * (fica lembrado neste navegador).
 */
export default function AjudaPagina({ id, passos, titulo = 'Como funciona esta página' }: { id: string; passos: ReactNode[]; titulo?: string }) {
  const chave = `ajuda_fechada_${id}`
  const [aberta, setAberta] = useState(() => localStorage.getItem(chave) !== '1')
  const fechar = () => { localStorage.setItem(chave, '1'); setAberta(false) }
  const abrir = () => { localStorage.removeItem(chave); setAberta(true) }

  if (!aberta) {
    return (
      <button onClick={abrir} className="-mt-4 mb-5 inline-flex items-center gap-1 text-[13px] text-stone-500 hover:text-brand-700">
        {titulo}<ChevronDown className="size-3.5" />
      </button>
    )
  }
  return (
    <div className="relative -mt-1 mb-6 rounded-lg border border-brand-100 bg-brand-50/60 py-3 pl-4 pr-10">
      <button onClick={fechar} aria-label="Fechar explicação" className="absolute right-2.5 top-2.5 rounded p-1 text-brand-700/60 hover:bg-brand-100 hover:text-brand-900"><X className="size-4" /></button>
      <p className="text-[13px] font-semibold text-brand-900">{titulo}</p>
      <ul className="mt-1.5 grid gap-x-8 gap-y-1 text-[13px] leading-relaxed text-stone-700 lg:grid-cols-2">
        {passos.map((p, i) => <li key={i} className="relative pl-3.5 before:absolute before:left-0 before:top-[0.6em] before:size-1.5 before:rounded-full before:bg-brand-300">{p}</li>)}
      </ul>
    </div>
  )
}
