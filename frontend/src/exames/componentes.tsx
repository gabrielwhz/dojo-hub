// Peças visuais dos exames de faixa, no visual do sistema da academia.
import { ReactNode, useCallback, useRef, useState } from 'react'
import { AlertTriangle, Eye, EyeOff, Timer } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/Sessao'
import { Botao, Campo, Entrada, Etiqueta, Modal } from '../components/ui'
import {
  COMP, corFaixa, fmtSeg, limparNota, segundosBateria, STATUS, tempoFase, temTempos,
  type Bateria, type DadosExame, type Fase, type StatusBateria,
} from './util'

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

export function FaixaTag({ X, g }: { X: Pick<DadosExame, 'faixas'>; g: string | null | undefined }) {
  if (!g) return <span className="text-xs text-stone-400">sem graduação</span>
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-stone-700">
      <span className="inline-block h-2.5 w-5 shrink-0 rounded-sm ring-1 ring-black/15" style={{ background: corFaixa(X.faixas, g) }} />
      {g}
    </span>
  )
}

export const ChipPcd = ({ obs }: { obs?: string | null }) => (
  <span title={obs || 'Pessoa com deficiência'}><Etiqueta cor="azul">PCD</Etiqueta></span>
)
export const ChipStatus = ({ s }: { s: StatusBateria }) => <Etiqueta cor={STATUS[s]?.c ?? 'cinza'}>{STATUS[s]?.t ?? s}</Etiqueta>

/** Linha "Nome · idade · faixa · Prof." usada nas listas de atletas. */
export function MetaAtleta({ X, a }: { X: DadosExame; a: { graduacao: string | null; idade: number | null; professor_nome: string | null } }) {
  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-stone-500">
      <FaixaTag X={X} g={a.graduacao} />
      {a.idade != null && <span>{a.idade} anos</span>}
      <span>Prof. {a.professor_nome || '—'}</span>
    </div>
  )
}

export function Cron({ b, agora }: { b: Bateria; agora: number }) {
  const s = segundosBateria(b, agora)
  if (s == null) return null
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums',
      b.finalizada_em ? 'bg-stone-100 text-stone-600' : 'bg-brand-50 text-brand-700')}
      title={b.finalizada_em ? 'Duração da bateria' : 'Tempo desde o início'}>
      <Timer className="size-3.5" /> {fmtSeg(s)}
    </span>
  )
}

export function CronFases({ b, agora }: { b: Bateria; agora: number }) {
  if (!b.iniciada_em || !temTempos(b)) return null
  return (
    <span className="inline-flex flex-wrap gap-1.5">
      {b.notas.map((f) => (
        <span key={f} className={cx('rounded-md border px-2 py-0.5 text-center text-xs tabular-nums',
          b.fase === f && !b.finalizada_em ? 'border-brand-300 bg-brand-50 text-brand-800' : 'border-stone-200 text-stone-600')}>
          <small className="block text-[10px] uppercase tracking-wide text-stone-500">{COMP[f]}</small>
          <b>{fmtSeg(tempoFase(b, f, agora))}</b>
        </span>
      ))}
    </span>
  )
}

/** Rodada 1 → Rodada 2 → Rodada 3 */
export function Rodadas({ b, pequeno }: { b: Bateria; pequeno?: boolean }) {
  const fin = b.status === 'finalizada'
  const ativa = b.status !== 'preparando' && !fin
  const i = b.notas.indexOf(b.fase)
  return (
    <div className="flex flex-wrap items-center gap-2">
      {b.notas.map((c, k) => (
        <div key={c} className="flex items-center gap-2">
          {k > 0 && <span className="text-stone-300">→</span>}
          <div className={cx('rounded-lg border text-center', pequeno ? 'px-2 py-1' : 'px-3 py-1.5',
            fin || k < i ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : k === i && ativa ? 'border-brand-400 bg-brand-600 text-white' : 'border-stone-200 bg-white text-stone-600')}>
            <small className={cx('block text-[10px] uppercase tracking-wide', k === i && ativa ? 'text-white/80' : 'text-stone-500')}>Rodada {k + 1}</small>
            <b className="text-sm">{COMP[c]}</b>
          </div>
        </div>
      ))}
    </div>
  )
}

export function Progresso({ X, atletas, b, atual }: { X: DadosExame; atletas: { id: string; faltou: boolean; graduacao: string | null }[]; b: Bateria; atual: Fase | null }) {
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${b.notas.length}, minmax(0, 1fr))` }}>
      {b.notas.map((c) => {
        const faz = atletas.filter((a) => !a.faltou && !(c === 'kumite' && /^(faixa\s+)?branca/i.test(String(a.graduacao ?? '').trim())))
        const feitas = faz.filter((a) => X.notas[a.id]?.[c] != null).length
        const pct = faz.length ? Math.round((feitas / faz.length) * 100) : 0
        return (
          <div key={c} className={cx('relative overflow-hidden rounded-lg border px-3 py-1.5', c === atual ? 'border-brand-300 bg-brand-50/60' : 'border-stone-200')}>
            <div className="flex items-center justify-between text-xs"><span className="text-stone-600">{COMP[c]}</span><b className="tabular-nums">{feitas}/{faz.length}</b></div>
            <i className="absolute bottom-0 left-0 h-1 bg-brand-500 transition-all" style={{ width: `${pct}%` }} />
          </div>
        )
      })}
    </div>
  )
}

/** Campo de nota que só aceita 0 a 10 com até duas casas (vírgula). */
export function CampoNota({ valor, onChange, className, ...p }: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & { valor: string; onChange: (v: string) => void }) {
  const [treme, setTreme] = useState(false)
  return (
    <input {...p} inputMode="decimal" autoComplete="off" value={valor}
      onChange={(e) => {
        const t = limparNota(e.target.value, valor)
        if (t === valor && e.target.value !== valor && e.target.value !== '') { setTreme(true); setTimeout(() => setTreme(false), 300) }
        onChange(t)
      }}
      className={cx('w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-center text-lg font-semibold tabular-nums outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 disabled:bg-stone-100 disabled:text-stone-400',
        treme && 'animate-[treme_.3s]', className)} />
  )
}

// ---------------------------------------------------------------- perguntas
type Pergunta = { titulo: string; texto: ReactNode; ok: string; perigo?: boolean; senha?: boolean }

/**
 * Janela de confirmação (com ou sem senha da conta), igual às do sistema original.
 * Uso: const [janela, perguntar] = usePergunta();  if (await perguntar({...})) …
 */
export function usePergunta(): [ReactNode, (p: Pergunta) => Promise<boolean>] {
  const { sessao } = useAuth()
  const [p, setP] = useState<Pergunta | null>(null)
  const [senha, setSenha] = useState('')
  const [ver, setVer] = useState(false)
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const resolver = useRef<(v: boolean) => void>(() => {})

  const perguntar = useCallback((q: Pergunta) => new Promise<boolean>((res) => {
    resolver.current = res
    setSenha(''); setErro(''); setVer(false); setP(q)
  }), [])
  const fechar = (v: boolean) => { setP(null); resolver.current(v) }
  async function confirmar() {
    if (!p?.senha) return fechar(true)
    if (!senha) return setErro('Digite sua senha.')
    setOcupado(true)
    const { error } = await supabase.auth.signInWithPassword({ email: sessao!.user.email!, password: senha })
    setOcupado(false)
    if (error) { setErro(/Invalid login/i.test(error.message) ? 'Senha incorreta.' : error.message); setSenha(''); return }
    fechar(true)
  }

  const janela = (
    <Modal aberto={!!p} onFechar={() => fechar(false)} titulo={p?.titulo ?? ''}
      rodape={<>
        <Botao variante="secundario" onClick={() => fechar(false)}>Cancelar</Botao>
        <Botao variante={p?.perigo ? 'perigo' : 'primario'} carregando={ocupado} onClick={confirmar}>{p?.ok}</Botao>
      </>}>
      <div className="space-y-4 text-sm text-stone-700">
        {p?.perigo && p.senha
          ? <div className="flex gap-3 rounded-xl bg-red-50 p-4 text-red-900"><AlertTriangle className="mt-0.5 size-5 shrink-0 text-red-600" /><div>{p.texto}</div></div>
          : <div>{p?.texto}</div>}
        {p?.senha && (
          <Campo rotulo="Para confirmar, digite a senha da sua conta">
            <div className="relative">
              <Entrada type={ver ? 'text' : 'password'} value={senha} autoFocus autoComplete="current-password"
                onChange={(e) => setSenha(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && confirmar()} />
              <button type="button" className="absolute right-2 top-2 text-stone-400 hover:text-stone-700" onClick={() => setVer(!ver)} aria-label="Mostrar senha">
                {ver ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </Campo>
        )}
        {erro && <p className="rounded-lg bg-red-50 px-3 py-2 font-medium text-red-700">{erro}</p>}
      </div>
    </Modal>
  )
  return [janela, perguntar]
}

/** Lista de caixinhas de marcar com "Marcar todos / Desmarcar todos". */
export function Chips<T extends string>({ itens, marcados, onChange, todos }: {
  itens: { id: T; rotulo: ReactNode }[]; marcados: T[]; onChange: (v: T[]) => void; todos?: boolean
}) {
  return (
    <div className="space-y-2">
      {todos && (
        <div className="flex gap-2 text-xs">
          <button type="button" className="font-medium text-brand-700 hover:underline" onClick={() => onChange(itens.map((i) => i.id))}>Marcar todos</button>
          <span className="text-stone-300">·</span>
          <button type="button" className="font-medium text-brand-700 hover:underline" onClick={() => onChange([])}>Desmarcar todos</button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {itens.map((i) => {
          const on = marcados.includes(i.id)
          return (
            <label key={i.id} className={cx('inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm transition',
              on ? 'border-brand-400 bg-brand-50 text-brand-900' : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50')}>
              <input type="checkbox" className="accent-brand-600" checked={on}
                onChange={(e) => onChange(e.target.checked ? [...marcados, i.id] : marcados.filter((x) => x !== i.id))} />
              {i.rotulo}
            </label>
          )
        })}
      </div>
    </div>
  )
}

export function Caixa({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <fieldset className="rounded-xl border border-stone-200 p-4">
      <legend className="px-1 text-sm font-semibold text-stone-700">{titulo}</legend>
      <div className="space-y-2">{children}</div>
    </fieldset>
  )
}

export const AvisoCaixa = ({ cor = 'amarelo', children }: { cor?: 'amarelo' | 'verde' | 'azul' | 'vermelho'; children: ReactNode }) => (
  <div className={cx('rounded-lg p-3 text-sm',
    cor === 'amarelo' && 'bg-amber-50 text-amber-900', cor === 'verde' && 'bg-emerald-50 text-emerald-900',
    cor === 'azul' && 'bg-sky-50 text-sky-900', cor === 'vermelho' && 'bg-red-50 text-red-800')}>{children}</div>
)

export const Vazio = ({ titulo, children }: { titulo: string; children?: ReactNode }) => (
  <div className="rounded-xl border border-dashed border-stone-300 bg-white px-6 py-10 text-center">
    <h3 className="font-semibold text-stone-800">{titulo}</h3>
    {children && <div className="mx-auto mt-1 max-w-lg text-sm text-stone-500">{children}</div>}
  </div>
)
