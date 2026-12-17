import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { Loader2, X, CheckCircle2, AlertCircle } from 'lucide-react'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

/*
 * Componentes base do sistema (identidade "Aizome").
 * Regras: estrutura por linhas finas (bordas de 1px), quase sem sombra;
 * raio de 6px em controles e 8px em blocos; índigo só onde há ação ou destaque.
 */

// ---------------------------------------------------------------- Botões
type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variante?: 'primario' | 'secundario' | 'perigo' | 'fantasma'
  tamanho?: 'sm' | 'md'
  carregando?: boolean
  icone?: ReactNode
}
export function Botao({ variante = 'primario', tamanho = 'md', carregando, icone, className, children, disabled, type = 'button', ...p }: BtnProps) {
  return (
    <button
      type={type}
      {...p}
      disabled={disabled || carregando}
      className={cx(
        'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        tamanho === 'sm' ? 'h-8 px-2.5 text-[13px]' : 'h-9 px-3.5 text-sm',
        variante === 'primario' && 'bg-brand-600 text-white hover:bg-brand-700 active:bg-brand-800',
        variante === 'secundario' && 'border border-stone-300 bg-white text-stone-800 hover:border-stone-400 hover:bg-stone-50',
        variante === 'perigo' && 'border border-red-200 bg-white text-red-700 hover:border-red-300 hover:bg-red-50',
        variante === 'fantasma' && 'text-stone-600 hover:bg-stone-100 hover:text-stone-900',
        className,
      )}
    >
      {carregando ? <Loader2 className="size-4 animate-spin" /> : icone}
      {children}
    </button>
  )
}

// ---------------------------------------------------------------- Formulário
export function Campo({ rotulo, erro, ajuda, children, className }: { rotulo?: ReactNode; erro?: string; ajuda?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      {rotulo && <span className="mb-1.5 block text-[13px] font-medium text-stone-700">{rotulo}</span>}
      {children}
      {ajuda && !erro && <span className="mt-1 block text-xs text-stone-500">{ajuda}</span>}
      {erro && <span className="mt-1 block text-xs font-medium text-red-700">{erro}</span>}
    </label>
  )
}

const baseInput = 'h-9 rounded-md border border-stone-300 bg-white px-3 text-sm text-stone-900 outline-none transition-colors placeholder:text-stone-400 hover:border-stone-400 focus:border-brand-500 focus:ring-[3px] focus:ring-brand-100 disabled:bg-stone-100 disabled:text-stone-500'

// largura total por padrão, a menos que a classe já defina uma largura (w-…)
const largura = (c?: string) => (c && /(^|\s)w-/.test(c) ? '' : 'w-full')
export const Entrada = (p: React.InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(baseInput, largura(p.className), p.className)} />
export const AreaTexto = (p: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={cx(baseInput, 'h-auto py-2', largura(p.className), p.className)} />
export function Selecao({ opcoes, vazio, ...p }: React.SelectHTMLAttributes<HTMLSelectElement> & { opcoes: { valor: string; rotulo: string }[]; vazio?: string }) {
  return (
    <select {...p} className={cx(baseInput, 'pr-8', largura(p.className), p.className)}>
      {vazio !== undefined && <option value="">{vazio}</option>}
      {opcoes.map((o) => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
    </select>
  )
}

// ---------------------------------------------------------------- Estrutura
export function Cartao({ children, className, titulo, acao }: { children: ReactNode; className?: string; titulo?: ReactNode; acao?: ReactNode }) {
  return (
    <section className={cx('min-w-0 rounded-lg border border-stone-200 bg-white', className)}>
      {(titulo || acao) && (
        <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-stone-100 px-4 py-3 sm:px-5">
          <h2 className="text-[15px] font-semibold text-stone-900">{titulo}</h2>
          {acao}
        </div>
      )}
      {children}
    </section>
  )
}

/** Título da página: nome à esquerda, contexto ao lado, ações à direita. */
export function Cabecalho({ titulo, subtitulo, acoes }: { titulo: string; subtitulo?: ReactNode; acoes?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-[-0.01em] text-stone-900">{titulo}</h1>
        {subtitulo && <p className="mt-0.5 text-sm text-stone-500">{subtitulo}</p>}
      </div>
      {acoes && <div className="flex flex-wrap gap-2">{acoes}</div>}
    </div>
  )
}

export function Abas({ abas, ativa, onChange }: { abas: { id: string; rotulo: string }[]; ativa: string; onChange: (id: string) => void }) {
  return (
    <div role="tablist" className="-mx-4 mb-6 flex gap-1 overflow-x-auto border-b border-stone-200 px-4 sm:mx-0 sm:px-0">
      {abas.map((a) => (
        <button key={a.id} role="tab" aria-selected={ativa === a.id} onClick={() => onChange(a.id)}
          className={cx('-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors',
            ativa === a.id ? 'border-brand-700 text-stone-900' : 'border-transparent text-stone-500 hover:text-stone-800')}>
          {a.rotulo}
        </button>
      ))}
    </div>
  )
}

export function Tabela({ colunas, children, vazio }: { colunas: ReactNode[]; children: ReactNode; vazio?: ReactNode }) {
  const temLinhas = Array.isArray(children) ? children.flat().filter(Boolean).length > 0 : Boolean(children)
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-stone-200 bg-stone-50/70 text-left text-[12.5px] font-medium text-stone-500">
            {colunas.map((c, i) => <th key={i} className="whitespace-nowrap px-4 py-2.5 font-medium">{c}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-100">{children}</tbody>
      </table>
      {!temLinhas && <div className="px-4 py-12 text-center text-sm text-stone-500">{vazio ?? 'Nada por aqui ainda.'}</div>}
    </div>
  )
}
export const Td = ({ children, className }: { children?: ReactNode; className?: string }) => <td className={cx('px-4 py-3 align-middle', className)}>{children}</td>

type Cor = 'verde' | 'amarelo' | 'vermelho' | 'cinza' | 'azul' | 'roxo'
const cores: Record<Cor, string> = {
  verde: 'bg-emerald-50 text-emerald-800',
  amarelo: 'bg-amber-50 text-amber-800',
  vermelho: 'bg-red-50 text-red-700',
  cinza: 'bg-stone-100 text-stone-600',
  azul: 'bg-brand-50 text-brand-700',
  roxo: 'bg-violet-50 text-violet-700',
}
export const Etiqueta = ({ cor = 'cinza', children }: { cor?: Cor; children: ReactNode }) => (
  <span className={cx('inline-flex items-center whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium', cores[cor])}>{children}</span>
)

export function SituacaoCobranca({ s }: { s: string }) {
  const m: Record<string, [Cor, string]> = {
    pago: ['verde', 'Pago'], no_prazo: ['azul', 'No prazo'], pendente: ['vermelho', 'Em atraso'],
    cancelado: ['cinza', 'Cancelado'], em_dia: ['verde', 'Em dia'],
  }
  const [cor, txt] = m[s] ?? ['cinza', s]
  return <Etiqueta cor={cor}>{txt}</Etiqueta>
}

export function StatusMatricula({ s }: { s: string }) {
  const m: Record<string, [Cor, string]> = {
    aguardando_aprovacao: ['amarelo', 'Aguardando aprovação'], aguardando_assinatura: ['roxo', 'Aguardando assinatura'],
    ativa: ['verde', 'Ativa'], trancada: ['cinza', 'Trancada'], cancelada: ['cinza', 'Cancelada'],
    pendente: ['amarelo', 'Pendente'], ativo: ['verde', 'Ativo'], inativo: ['cinza', 'Inativo'],
  }
  const [cor, txt] = m[s] ?? ['cinza', s]
  return <Etiqueta cor={cor}>{txt}</Etiqueta>
}

export function Carregando({ texto = 'Carregando…' }: { texto?: string }) {
  return <div role="status" className="flex items-center justify-center gap-2 py-16 text-sm text-stone-500"><Loader2 className="size-4 animate-spin" />{texto}</div>
}

export function Erro({ msg }: { msg: string }) {
  return <div role="alert" className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"><AlertCircle className="mt-0.5 size-4 shrink-0" />{msg}</div>
}

/**
 * Faixa de números: um bloco só, dividido por linhas finas (em vez de vários cartões soltos).
 * Use com <Indicador> dentro.
 */
export function Numeros({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx('grid grid-cols-2 overflow-hidden rounded-lg border border-stone-200 bg-white [&>*]:border-stone-100 max-sm:[&>*:nth-child(n+3)]:border-t sm:auto-cols-fr sm:grid-flow-col sm:grid-cols-none sm:[&>*+*]:border-l max-sm:[&>*:nth-child(even)]:border-l', className)}>
      {children}
    </div>
  )
}

export function Indicador({ rotulo, valor, detalhe, cor = 'stone', icone }: { rotulo: string; valor: ReactNode; detalhe?: ReactNode; cor?: 'stone' | 'verde' | 'vermelho' | 'azul' | 'amarelo'; icone?: ReactNode }) {
  const c = { stone: 'text-stone-900', verde: 'text-emerald-700', vermelho: 'text-red-700', azul: 'text-brand-700', amarelo: 'text-amber-700' }[cor]
  return (
    <div className="min-w-0 px-4 py-4 sm:px-5">
      <div className="flex items-center justify-between gap-2 text-[13px] text-stone-500"><span className="truncate">{rotulo}</span>{icone && <span className="text-stone-400">{icone}</span>}</div>
      <div className={cx('mt-1 truncate text-xl font-semibold tabular-nums tracking-[-0.01em] sm:text-[22px]', c)}>{valor}</div>
      {detalhe && <div className="mt-0.5 truncate text-xs text-stone-500">{detalhe}</div>}
    </div>
  )
}

export function Avatar({ nome, url, tamanho = 'md' }: { nome: string; url?: string | null; tamanho?: 'sm' | 'md' | 'lg' }) {
  const t = { sm: 'size-8 text-xs', md: 'size-10 text-sm', lg: 'size-24 text-2xl' }[tamanho]
  if (url) return <img src={url} alt={nome} className={cx(t, 'shrink-0 rounded-full object-cover')} />
  const ini = nome.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase()
  return <div aria-hidden className={cx(t, 'flex shrink-0 items-center justify-center rounded-full bg-brand-50 font-semibold text-brand-700')}>{ini}</div>
}

/** Faixa (obi) desenhada na cor da graduação. */
export function Obi({ cor, className }: { cor?: string | null; className?: string }) {
  return <span aria-hidden className={cx('inline-block h-1.5 w-6 shrink-0 rounded-[2px] shadow-[inset_0_0_0_1px_rgba(20,27,45,.16)]', className)} style={{ background: cor || '#E5E7EB' }} />
}

// ---------------------------------------------------------------- Modal
/** Janela sobre a tela. Segura o foco do teclado dentro dela e trava a rolagem da página de trás. */
export function Modal({ aberto, onFechar, titulo, children, rodape, largura = 'max-w-lg' }: {
  aberto: boolean; onFechar: () => void; titulo: string; children: ReactNode; rodape?: ReactNode; largura?: string
}) {
  const caixa = useRef<HTMLDivElement>(null)
  const fecharRef = useRef(onFechar)
  fecharRef.current = onFechar
  useEffect(() => {
    if (!aberto) return
    const anterior = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const focaveis = () => Array.from(caixa.current?.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])') ?? [])
    // foca o primeiro campo (ou a janela), sem roubar o foco se já estiver dentro
    requestAnimationFrame(() => {
      if (caixa.current?.contains(document.activeElement)) return
      const campo = caixa.current?.querySelector<HTMLElement>('input:not([disabled]), select, textarea') ?? caixa.current
      campo?.focus()
    })
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); fecharRef.current() }
      if (e.key === 'Tab') {
        const l = focaveis(); if (!l.length) return
        const prim = l[0], ult = l[l.length - 1]
        if (e.shiftKey && document.activeElement === prim) { e.preventDefault(); ult.focus() }
        else if (!e.shiftKey && document.activeElement === ult) { e.preventDefault(); prim.focus() }
      }
    }
    window.addEventListener('keydown', tecla)
    return () => { window.removeEventListener('keydown', tecla); document.body.style.overflow = overflow; anterior?.focus?.() }
  }, [aberto])
  if (!aberto) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-stone-950/45 sm:items-center sm:p-4" onMouseDown={onFechar}>
      <div ref={caixa} role="dialog" aria-modal="true" aria-label={titulo} tabIndex={-1}
        className={cx('flex max-h-[92vh] w-full flex-col rounded-t-xl bg-white shadow-2xl outline-none animate-[janelaEntra_.16s_ease-out] sm:max-h-[88vh] sm:rounded-lg', largura)}
        onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-4 border-b border-stone-100 px-5 py-3.5">
          <h2 className="text-base font-semibold text-stone-900">{titulo}</h2>
          <button onClick={onFechar} aria-label="Fechar" className="rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"><X className="size-5" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {rodape && <div className="flex flex-wrap justify-end gap-2 border-t border-stone-100 bg-stone-50 px-5 py-3 sm:rounded-b-lg">{rodape}</div>}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- Confirmação
// Substitui a janelinha cinza do navegador (window.confirm) por uma janela do próprio sistema.
// Uso: if (!await confirmar('Excluir este lançamento?')) return
type PedidoConfirmacao = { msg: string; perigo: boolean; ok: string; resolver: (v: boolean) => void }
let abrirConfirmacao: ((p: Omit<PedidoConfirmacao, 'resolver'>) => Promise<boolean>) | null = null

export function confirmar(msg: string, opcoes?: { ok?: string; perigo?: boolean }): Promise<boolean> {
  const perigo = opcoes?.perigo ?? /excluir|remover|apagar|recusar|desconectar/i.test(msg)
  const ok = opcoes?.ok ?? (perigo ? (msg.match(/^(Excluir|Remover|Apagar|Recusar|Desconectar)/i)?.[1] ?? 'Confirmar') : 'Confirmar')
  if (!abrirConfirmacao) return Promise.resolve(window.confirm(msg))
  return abrirConfirmacao({ msg, perigo, ok })
}

export function ProvedorConfirmacao({ children }: { children: ReactNode }) {
  const [pedido, setPedido] = useState<PedidoConfirmacao | null>(null)
  useEffect(() => {
    abrirConfirmacao = (p) => new Promise<boolean>((resolver) => setPedido({ ...p, resolver }))
    return () => { abrirConfirmacao = null }
  }, [])
  const responder = (v: boolean) => { pedido?.resolver(v); setPedido(null) }
  return (
    <>
      {children}
      <Modal aberto={!!pedido} onFechar={() => responder(false)} titulo={pedido?.perigo ? 'Confirmar exclusão' : 'Confirmar'} largura="max-w-md"
        rodape={<>
          <Botao variante="secundario" onClick={() => responder(false)}>Cancelar</Botao>
          <Botao autoFocus variante={pedido?.perigo ? 'perigo' : 'primario'} className={pedido?.perigo ? '!border-red-700 !bg-red-700 !text-white hover:!bg-red-800' : ''} onClick={() => responder(true)}>{pedido?.ok}</Botao>
        </>}>
        <p className="text-sm leading-relaxed text-stone-700">{pedido?.msg}</p>
      </Modal>
    </>
  )
}

// ---------------------------------------------------------------- Avisos (toast)
type Aviso = { id: number; tipo: 'ok' | 'erro'; texto: string }
const AvisoCtx = createContext<{ ok: (t: string) => void; erro: (t: string | Error) => void }>({ ok: () => {}, erro: () => {} })
export const useAviso = () => useContext(AvisoCtx)

export function ProvedorAvisos({ children }: { children: ReactNode }) {
  const [lista, setLista] = useState<Aviso[]>([])
  const add = useCallback((tipo: Aviso['tipo'], texto: string) => {
    const id = Date.now() + Math.random()
    setLista((l) => [...l, { id, tipo, texto }])
    setTimeout(() => setLista((l) => l.filter((a) => a.id !== id)), tipo === 'erro' ? 7000 : 4500)
  }, [])
  const ok = useCallback((t: string) => add('ok', t), [add])
  const erro = useCallback((t: string | Error) => add('erro', typeof t === 'string' ? t : t.message), [add])
  return (
    <AvisoCtx.Provider value={{ ok, erro }}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-3 bottom-3 z-[60] flex flex-col items-end gap-2 sm:inset-x-auto sm:right-4 sm:bottom-4 sm:w-96">
        {lista.map((a) => (
          <div key={a.id} role={a.tipo === 'erro' ? 'alert' : 'status'} className="pointer-events-auto flex w-full items-start gap-2.5 rounded-lg border border-stone-200 bg-white px-4 py-3 text-sm text-stone-800 shadow-lg animate-[janelaEntra_.16s_ease-out]">
            {a.tipo === 'ok' ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" /> : <AlertCircle className="mt-0.5 size-4 shrink-0 text-red-600" />}
            <span className="flex-1">{a.texto}</span>
            <button aria-label="Fechar aviso" onClick={() => setLista((l) => l.filter((x) => x.id !== a.id))} className="-mr-1 rounded p-0.5 text-stone-400 hover:text-stone-700"><X className="size-4" /></button>
          </div>
        ))}
      </div>
    </AvisoCtx.Provider>
  )
}

// ---------------------------------------------------------------- Medalhas
const METAIS = { ouro: ['#D4A72C', '#F3D77A', '1'], prata: ['#9AA3B2', '#DCE1E8', '2'], bronze: ['#B0703F', '#E2B48D', '3'] } as const
/** Medalha desenhada (ouro, prata ou bronze), com o número da colocação. */
export function Medalha({ tipo, className }: { tipo: 'ouro' | 'prata' | 'bronze'; className?: string }) {
  const [borda, fundo, n] = METAIS[tipo]
  return (
    <span role="img" aria-label={tipo === 'ouro' ? 'Ouro' : tipo === 'prata' ? 'Prata' : 'Bronze'}
      className={cx('inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[9px] font-semibold leading-none text-stone-900', className)}
      style={{ background: fundo, boxShadow: `inset 0 0 0 1.5px ${borda}` }}>{n}</span>
  )
}
/** Contagem de medalhas: [ouro] 3  [prata] 1  [bronze] 2 (omite as zeradas). */
export function Medalhas({ ouros, pratas, bronzes, sempre }: { ouros: number | string; pratas: number | string; bronzes: number | string; sempre?: boolean }) {
  const l = [['ouro', +ouros], ['prata', +pratas], ['bronze', +bronzes]] as const
  return (
    <span className="inline-flex items-center gap-2.5 tabular-nums">
      {l.filter(([, q]) => sempre || q > 0).map(([t, q]) => <span key={t} className="inline-flex items-center gap-1"><Medalha tipo={t} />{q}</span>)}
    </span>
  )
}
