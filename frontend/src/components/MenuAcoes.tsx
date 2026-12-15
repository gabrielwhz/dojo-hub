// =============================================================================
// Menu "⋯" de ações. Abre POR CIMA de tudo (não é cortado pela tabela), se
// posiciona sozinho (abre para cima quando falta espaço embaixo) e fecha ao
// clicar fora, apertar Esc, rolar a página ou escolher uma opção.
// =============================================================================
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { MoreHorizontal } from 'lucide-react'

export type ItemMenu =
  | { tipo?: 'acao'; rotulo: ReactNode; icone?: ReactNode; onClick: () => void; perigo?: boolean; destaque?: boolean }
  | { tipo: 'link'; rotulo: ReactNode; icone?: ReactNode; href: string }
  | { tipo: 'separador' }
  | { tipo: 'nota'; texto: ReactNode }

export function MenuAcoes({ itens, rotulo = 'Mais ações' }: { itens: (ItemMenu | false | null | undefined)[]; rotulo?: string }) {
  const [aberto, setAberto] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number; acima: boolean } | null>(null)
  const botao = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const lista = itens.filter(Boolean) as ItemMenu[]

  // Calcula onde abrir, encostado no botão
  useLayoutEffect(() => {
    if (!aberto || !botao.current) return
    const r = botao.current.getBoundingClientRect()
    const largura = 232
    const altura = menu.current?.offsetHeight ?? 220
    const acima = r.bottom + altura + 8 > window.innerHeight && r.top - altura - 8 > 0
    const left = Math.min(Math.max(8, r.right - largura), window.innerWidth - largura - 8)
    setPos({ top: acima ? r.top - altura - 6 : r.bottom + 6, left, acima })
  }, [aberto])

  useEffect(() => {
    if (!aberto) return
    const fora = (e: MouseEvent) => {
      if (!menu.current?.contains(e.target as Node) && !botao.current?.contains(e.target as Node)) setAberto(false)
    }
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') { setAberto(false); botao.current?.focus() } }
    const fechar = () => setAberto(false)
    document.addEventListener('mousedown', fora)
    document.addEventListener('keydown', tecla)
    window.addEventListener('scroll', fechar, true)
    window.addEventListener('resize', fechar)
    // Foca a primeira opção (teclado)
    setTimeout(() => menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus(), 0)
    return () => {
      document.removeEventListener('mousedown', fora)
      document.removeEventListener('keydown', tecla)
      window.removeEventListener('scroll', fechar, true)
      window.removeEventListener('resize', fechar)
    }
  }, [aberto])

  function navegarTeclado(e: React.KeyboardEvent) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const opcoes = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
    const i = opcoes.indexOf(document.activeElement as HTMLElement)
    opcoes[(i + (e.key === 'ArrowDown' ? 1 : -1) + opcoes.length) % opcoes.length]?.focus()
  }

  if (!lista.length) return null
  const classeItem = 'flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm outline-none transition focus:bg-stone-100 hover:bg-stone-100'
  return (
    <>
      <button ref={botao} type="button" aria-label={rotulo} aria-haspopup="menu" aria-expanded={aberto}
        onClick={() => setAberto((a) => !a)}
        className={`inline-flex size-8 items-center justify-center rounded-lg text-stone-500 transition hover:bg-stone-100 hover:text-stone-900 ${aberto ? 'bg-stone-100 text-stone-900' : ''}`}>
        <MoreHorizontal className="size-4" />
      </button>
      {aberto && createPortal(
        <div ref={menu} role="menu" onKeyDown={navegarTeclado}
          style={{ position: 'fixed', top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: 232, visibility: pos ? 'visible' : 'hidden' }}
          className={`z-[60] rounded-xl border border-stone-200 bg-white p-1.5 shadow-xl ring-1 ring-black/5 ${pos?.acima ? 'origin-bottom-right' : 'origin-top-right'} animate-[menuEntra_.12s_ease-out]`}>
          {lista.map((it, i) => {
            if (it.tipo === 'separador') return <div key={i} className="my-1 h-px bg-stone-100" />
            if (it.tipo === 'nota') return <div key={i} className="px-2.5 py-1.5 text-xs leading-relaxed text-stone-500">{it.texto}</div>
            if (it.tipo === 'link') return (
              <a key={i} role="menuitem" tabIndex={-1} href={it.href} target="_blank" rel="noreferrer" onClick={() => setAberto(false)} className={`${classeItem} text-stone-700`}>
                <span className="text-stone-400">{it.icone}</span>{it.rotulo}
              </a>
            )
            return (
              <button key={i} role="menuitem" tabIndex={-1} type="button"
                onClick={() => { setAberto(false); it.onClick() }}
                className={`${classeItem} ${it.perigo ? 'text-red-700 hover:bg-red-50 focus:bg-red-50' : it.destaque ? 'text-amber-800 hover:bg-amber-50 focus:bg-amber-50' : 'text-stone-700'}`}>
                <span className={it.perigo ? 'text-red-500' : it.destaque ? 'text-amber-600' : 'text-stone-400'}>{it.icone}</span>
                <span className="flex-1">{it.rotulo}</span>
              </button>
            )
          })}
        </div>,
        document.body,
      )}
    </>
  )
}
