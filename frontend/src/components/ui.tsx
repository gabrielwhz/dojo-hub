import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react'
import { Loader2, X, CheckCircle2, AlertCircle } from 'lucide-react'

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

// ---------------------------------------------------------------- Botões
type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variante?: 'primario' | 'secundario' | 'perigo' | 'fantasma'
  tamanho?: 'sm' | 'md'
  carregando?: boolean
  icone?: ReactNode
}
export function Botao({ variante = 'primario', tamanho = 'md', carregando, icone, className, children, disabled, ...p }: BtnProps) {
  return (
    <button
      {...p}
      disabled={disabled || carregando}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap',
        tamanho === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-4 py-2 text-sm',
        variante === 'primario' && 'bg-brand-600 text-white hover:bg-brand-700 shadow-sm',
        variante === 'secundario' && 'bg-white text-stone-700 border border-stone-300 hover:bg-stone-50 shadow-sm',
        variante === 'perigo' && 'bg-white text-red-700 border border-red-200 hover:bg-red-50',
        variante === 'fantasma' && 'text-stone-600 hover:bg-stone-100',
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
      {rotulo && <span className="mb-1 block text-sm font-medium text-stone-700">{rotulo}</span>}
      {children}
      {ajuda && !erro && <span className="mt-1 block text-xs text-stone-500">{ajuda}</span>}
      {erro && <span className="mt-1 block text-xs text-red-600">{erro}</span>}
    </label>
  )
}

const baseInput = 'rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm shadow-sm outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-100 disabled:bg-stone-100'

// largura total por padrão, a menos que a classe já defina uma largura (w-…)
const largura = (c?: string) => (c && /(^|\s)w-/.test(c) ? '' : 'w-full')
export const Entrada = (p: React.InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(baseInput, largura(p.className), p.className)} />
export const AreaTexto = (p: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={cx(baseInput, largura(p.className), p.className)} />
export function Selecao({ opcoes, vazio, ...p }: React.SelectHTMLAttributes<HTMLSelectElement> & { opcoes: { valor: string; rotulo: string }[]; vazio?: string }) {
  return (
    <select {...p} className={cx(baseInput, largura(p.className), p.className)}>
      {vazio !== undefined && <option value="">{vazio}</option>}
      {opcoes.map((o) => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
    </select>
  )
}

// ---------------------------------------------------------------- Estrutura
export function Cartao({ children, className, titulo, acao }: { children: ReactNode; className?: string; titulo?: ReactNode; acao?: ReactNode }) {
  return (
    <div className={cx('rounded-xl border border-stone-200 bg-white shadow-sm', className)}>
      {(titulo || acao) && (
        <div className="flex items-center justify-between gap-3 border-b border-stone-100 px-5 py-3.5">
          <h3 className="font-semibold text-stone-800">{titulo}</h3>
          {acao}
        </div>
      )}
      {children}
    </div>
  )
}

export function Cabecalho({ titulo, subtitulo, acoes }: { titulo: string; subtitulo?: ReactNode; acoes?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-stone-900">{titulo}</h1>
        {subtitulo && <p className="mt-1 text-sm text-stone-500">{subtitulo}</p>}
      </div>
      {acoes && <div className="flex flex-wrap gap-2">{acoes}</div>}
    </div>
  )
}

export function Abas({ abas, ativa, onChange }: { abas: { id: string; rotulo: string }[]; ativa: string; onChange: (id: string) => void }) {
  return (
    <div className="mb-5 flex gap-1 overflow-x-auto border-b border-stone-200">
      {abas.map((a) => (
        <button key={a.id} onClick={() => onChange(a.id)}
          className={cx('-mb-px whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium transition',
            ativa === a.id ? 'border-brand-600 text-brand-700' : 'border-transparent text-stone-500 hover:text-stone-800')}>
          {a.rotulo}
        </button>
      ))}
    </div>
  )
}

export function Tabela({ colunas, children, vazio }: { colunas: ReactNode[]; children: ReactNode; vazio?: ReactNode }) {
  const temLinhas = Array.isArray(children) ? children.length > 0 : Boolean(children)
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-stone-200 bg-stone-50 text-left text-xs font-semibold uppercase tracking-wide text-stone-500">
            {colunas.map((c, i) => <th key={i} className="px-4 py-2.5">{c}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-100">{children}</tbody>
      </table>
      {!temLinhas && <div className="px-4 py-10 text-center text-sm text-stone-500">{vazio ?? 'Nada por aqui ainda.'}</div>}
    </div>
  )
}
export const Td = ({ children, className }: { children?: ReactNode; className?: string }) => <td className={cx('px-4 py-3 align-middle', className)}>{children}</td>

type Cor = 'verde' | 'amarelo' | 'vermelho' | 'cinza' | 'azul' | 'roxo'
const cores: Record<Cor, string> = {
  verde: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  amarelo: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  vermelho: 'bg-red-50 text-red-700 ring-red-600/20',
  cinza: 'bg-stone-100 text-stone-600 ring-stone-500/20',
  azul: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  roxo: 'bg-violet-50 text-violet-700 ring-violet-600/20',
}
export const Etiqueta = ({ cor = 'cinza', children }: { cor?: Cor; children: ReactNode }) => (
  <span className={cx('inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', cores[cor])}>{children}</span>
)

export function SituacaoCobranca({ s }: { s: string }) {
  const m: Record<string, [Cor, string]> = {
    pago: ['verde', 'Pago'], no_prazo: ['azul', 'No prazo'], pendente: ['vermelho', 'Pendente'],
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
  return <div className="flex items-center justify-center gap-2 py-16 text-sm text-stone-500"><Loader2 className="size-4 animate-spin" />{texto}</div>
}

export function Erro({ msg }: { msg: string }) {
  return <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{msg}</div>
}

export function Indicador({ rotulo, valor, detalhe, cor = 'stone', icone }: { rotulo: string; valor: ReactNode; detalhe?: ReactNode; cor?: 'stone' | 'verde' | 'vermelho' | 'azul' | 'amarelo'; icone?: ReactNode }) {
  const c = { stone: 'text-stone-900', verde: 'text-emerald-700', vermelho: 'text-red-700', azul: 'text-sky-700', amarelo: 'text-amber-700' }[cor]
  return (
    <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between text-sm text-stone-500">{rotulo}{icone}</div>
      <div className={cx('mt-2 text-2xl font-bold tabular-nums', c)}>{valor}</div>
      {detalhe && <div className="mt-1 text-xs text-stone-500">{detalhe}</div>}
    </div>
  )
}

export function Avatar({ nome, url, tamanho = 'md' }: { nome: string; url?: string | null; tamanho?: 'sm' | 'md' | 'lg' }) {
  const t = { sm: 'size-8 text-xs', md: 'size-10 text-sm', lg: 'size-24 text-2xl' }[tamanho]
  if (url) return <img src={url} alt={nome} className={cx(t, 'rounded-full object-cover ring-2 ring-white')} />
  const ini = nome.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase()
  return <div className={cx(t, 'flex shrink-0 items-center justify-center rounded-full bg-stone-200 font-semibold text-stone-600')}>{ini}</div>
}

// ---------------------------------------------------------------- Modal
export function Modal({ aberto, onFechar, titulo, children, rodape, largura = 'max-w-lg' }: {
  aberto: boolean; onFechar: () => void; titulo: string; children: ReactNode; rodape?: ReactNode; largura?: string
}) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onFechar()
    if (aberto) window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [aberto, onFechar])
  if (!aberto) return null
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-stone-900/40 p-4 sm:items-center" onMouseDown={onFechar}>
      <div className={cx('w-full rounded-xl bg-white shadow-xl', largura)} onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-stone-100 px-5 py-4">
          <h2 className="text-lg font-semibold">{titulo}</h2>
          <button onClick={onFechar} className="rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-600"><X className="size-5" /></button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto px-5 py-4">{children}</div>
        {rodape && <div className="flex justify-end gap-2 border-t border-stone-100 bg-stone-50 px-5 py-3 rounded-b-xl">{rodape}</div>}
      </div>
    </div>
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
    setTimeout(() => setLista((l) => l.filter((a) => a.id !== id)), 5000)
  }, [])
  const ok = useCallback((t: string) => add('ok', t), [add])
  const erro = useCallback((t: string | Error) => add('erro', typeof t === 'string' ? t : t.message), [add])
  return (
    <AvisoCtx.Provider value={{ ok, erro }}>
      {children}
      <div className="fixed bottom-4 right-4 z-[60] flex w-80 flex-col gap-2">
        {lista.map((a) => (
          <div key={a.id} className={cx('flex items-start gap-2 rounded-lg border px-4 py-3 text-sm shadow-lg',
            a.tipo === 'ok' ? 'border-emerald-200 bg-white text-emerald-800' : 'border-red-200 bg-white text-red-700')}>
            {a.tipo === 'ok' ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" /> : <AlertCircle className="mt-0.5 size-4 shrink-0" />}
            <span>{a.texto}</span>
          </div>
        ))}
      </div>
    </AvisoCtx.Provider>
  )
}

export function confirmar(msg: string) {
  return window.confirm(msg)
}
