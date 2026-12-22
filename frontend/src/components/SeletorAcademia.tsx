import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, ChevronsUpDown, House, Plus } from 'lucide-react'
import { useAcademia } from '../contexts/Sessao'
import { PAPEIS, iniciais } from '../lib/formato'

export default function SeletorAcademia() {
  const { academia, academias, trocarAcademia } = useAcademia()
  const nav = useNavigate()
  const [aberto, setAberto] = useState(false)
  const caixa = useRef<HTMLDivElement>(null)
  const botao = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!aberto) return
    const fora = (e: MouseEvent) => { if (!caixa.current?.contains(e.target as Node)) setAberto(false) }
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') { setAberto(false); botao.current?.focus() } }
    document.addEventListener('mousedown', fora)
    document.addEventListener('keydown', tecla)
    setTimeout(() => menu.current?.querySelector<HTMLElement>('[aria-checked="true"], [role^="menuitem"]')?.focus(), 0)
    return () => {
      document.removeEventListener('mousedown', fora)
      document.removeEventListener('keydown', tecla)
    }
  }, [aberto])

  function setas(e: React.KeyboardEvent) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const opcoes = [...(menu.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])]
    const i = opcoes.indexOf(document.activeElement as HTMLElement)
    opcoes[(i + (e.key === 'ArrowDown' ? 1 : -1) + opcoes.length) % opcoes.length]?.focus()
  }

  function ir(destino: () => void) {
    setAberto(false)
    destino()
  }

  const papel = (a: { papel: string; acessoFinanceiro?: boolean }) =>
    `${PAPEIS[a.papel] ?? a.papel}${a.papel === 'professor' && a.acessoFinanceiro ? ', com financeiro' : ''}`
  const item = 'flex w-full items-center gap-3 rounded-md px-2 py-2 text-left text-sm text-stone-700 outline-none transition hover:bg-stone-100 focus-visible:bg-stone-100'

  return (
    <div ref={caixa} className="relative">
      <button ref={botao} type="button" aria-haspopup="menu" aria-expanded={aberto} onClick={() => setAberto((x) => !x)}
        className={`flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left ring-1 ring-white/10 transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 ${aberto ? 'bg-white/10' : 'bg-white/[.07]'}`}>
        <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-md bg-[#E8A93A] text-[13px] font-semibold text-brand-900">
          {iniciais(academia?.nome ?? '?')}
        </span>
        <span className="min-w-0 flex-1">
          <span title={academia?.nome} className="block truncate text-sm font-medium text-white">{academia?.nome}</span>
          {academia && <span className="block truncate text-xs text-brand-300">{papel(academia)}</span>}
        </span>
        <ChevronsUpDown className="size-4 shrink-0 text-brand-300" />
      </button>

      {aberto && (
        <div ref={menu} role="menu" aria-label="Trocar de academia" onKeyDown={setas}
          className="absolute inset-x-0 top-full z-50 mt-1.5 rounded-lg border border-stone-200 bg-white p-1.5 text-stone-900 shadow-xl ring-1 ring-black/5 animate-[menuEntra_.12s_ease-out]">
          <p className="px-2 pb-1 pt-1.5 text-xs font-medium text-stone-500">Suas academias</p>
          <div className="max-h-64 overflow-y-auto">
            {academias.map((a) => {
              const atual = a.id === academia?.id
              return (
                <button key={a.id} type="button" role="menuitemradio" aria-checked={atual} tabIndex={-1}
                  onClick={() => ir(() => { if (!atual) trocarAcademia(a.id); nav('/') })} className={item}>
                  <span aria-hidden className={`flex size-7 shrink-0 items-center justify-center rounded-md text-xs font-semibold ${atual ? 'bg-brand-900 text-white' : 'bg-brand-50 text-brand-800'}`}>
                    {iniciais(a.nome)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span title={a.nome} className={`block truncate ${atual ? 'font-semibold text-stone-900' : ''}`}>{a.nome}</span>
                    <span className="block truncate text-xs text-stone-500">{papel(a)}</span>
                  </span>
                  {atual && <Check className="size-4 shrink-0 text-brand-600" />}
                </button>
              )
            })}
          </div>
          <div className="my-1.5 h-px bg-stone-100" />
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => ir(() => nav('/inicio'))} className={item}>
            <House className="size-4 shrink-0 text-stone-400" />
            <span className="min-w-0 flex-1">
              <span className="block">Página inicial</span>
              <span className="block text-xs text-stone-500">Todas as academias e convites</span>
            </span>
          </button>
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => ir(() => nav('/nova-academia'))} className={item}>
            <Plus className="size-4 shrink-0 text-stone-400" />
            <span>Criar nova academia</span>
          </button>
        </div>
      )}
    </div>
  )
}
