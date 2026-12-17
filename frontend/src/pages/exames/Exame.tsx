// Um exame de faixa: abas Fichas, Baterias, Atletas, Resultados e Exame.
import { useEffect } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, ClipboardPen, LayoutGrid, Settings2, Trophy, Users } from 'lucide-react'
import { useAcademia } from '../../contexts/Sessao'
import { Carregando, Erro, useAviso } from '../../components/ui'
import { useExame } from '../../exames/useExame'
import { fmtDataLonga, minhasMesasAtivas, type DadosExame } from '../../exames/util'
import AbaFichas from './AbaFichas'
import AbaBaterias from './AbaBaterias'
import AbaAtletas from './AbaAtletas'
import AbaResultados from './AbaResultados'
import AbaExame from './AbaExame'

export type CtxExame = {
  X: DadosExame
  recarregar: () => Promise<boolean>
  avisar: () => void
  /** Recarrega e avisa os outros professores. */
  atualizar: () => Promise<void>
  mexer: (f: (x: DadosExame) => DadosExame) => void
  sub: string | null
  irPara: (aba: string, sub?: string | null) => void
}

const ABAS = [
  { k: 'fichas', nome: 'Fichas', ic: ClipboardPen },
  { k: 'baterias', nome: 'Baterias', ic: LayoutGrid },
  { k: 'atletas', nome: 'Atletas', ic: Users },
  { k: 'resultados', nome: 'Resultados', ic: Trophy },
  { k: 'exame', nome: 'Exame', ic: Settings2 },
]

export default function ExamePagina() {
  const { id = '', aba, sub } = useParams()
  const { academia } = useAcademia()
  const nav = useNavigate()
  const aviso = useAviso()
  const { X, erro, naoExiste, aoVivo, recarregar, avisar, mexer } = useExame(id, academia?.id)

  useEffect(() => {
    if (naoExiste) { aviso.erro('Este exame não existe mais ou você não faz parte dele.'); nav('/exames', { replace: true }) }
  }, [naoExiste]) // eslint-disable-line react-hooks/exhaustive-deps

  // Aba inicial: quem está avaliando vai direto para as fichas
  useEffect(() => {
    if (X && !aba) nav(`/exames/${id}/${minhasMesasAtivas(X).length ? 'fichas' : X.mestre ? 'baterias' : 'atletas'}`, { replace: true })
  }, [X, aba]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (X) document.title = `${X.ex.nome} — Exames de faixa` }, [X?.ex.nome]) // eslint-disable-line react-hooks/exhaustive-deps

  if (erro && !X) return <Erro msg={erro} />
  if (!X) return <Carregando texto="Carregando o exame…" />

  const atual = ABAS.find((a) => a.k === aba) ?? ABAS[0]
  const ctx: CtxExame = {
    X, recarregar, avisar, mexer, sub: sub ?? null,
    atualizar: async () => { await recarregar(); avisar() },
    irPara: (a, s) => { nav(`/exames/${id}/${a}${s ? `/${s}` : ''}`); window.scrollTo(0, 0) },
  }
  const avaliando = minhasMesasAtivas(X).length > 0

  return (
    <div className="pb-20 lg:pb-0">
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Link to="/exames" className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 hover:text-stone-800" aria-label="Voltar para os exames"><ArrowLeft className="size-5" /></Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-semibold tracking-tight text-stone-900">{X.ex.nome}</h1>
          <p className="text-sm text-stone-500">{[X.ex.data ? fmtDataLonga(X.ex.data) : '', X.ex.local, X.mestre ? 'Professor mestre' : 'Professor'].filter(Boolean).join(', ')}</p>
        </div>
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${aoVivo ? 'bg-emerald-50 text-emerald-700' : 'bg-stone-100 text-stone-500'}`}
          title={aoVivo ? 'Conectado: as mudanças aparecem na hora' : 'Reconectando…'}>
          <i className={`size-2 rounded-full ${aoVivo ? 'animate-pulse bg-emerald-500' : 'bg-stone-400'}`} />{aoVivo ? 'ao vivo' : 'offline'}
        </span>
      </div>

      {/* Abas: em cima no computador, embaixo no celular (como no app original) */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-stone-200 bg-white lg:static lg:mb-5 lg:flex lg:gap-1 lg:border-b lg:border-t-0 lg:bg-transparent" aria-label="Seções do exame">
        {ABAS.map((a) => {
          const on = a.k === atual.k
          return (
            <Link key={a.k} to={`/exames/${id}/${a.k}`}
              className={`relative flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium lg:-mb-px lg:flex-row lg:gap-2 lg:border-b-2 lg:px-4 lg:text-sm ${on ? 'text-brand-700 lg:border-brand-600' : 'text-stone-500 hover:text-stone-800 lg:border-transparent'}`}>
              <a.ic className="size-5 lg:size-4" />{a.nome}
              {a.k === 'fichas' && avaliando && <i className="absolute right-[30%] top-1.5 size-2 rounded-full bg-red-500 lg:static lg:size-1.5" />}
            </Link>
          )
        })}
      </nav>

      {atual.k === 'fichas' && <AbaFichas c={ctx} />}
      {atual.k === 'baterias' && <AbaBaterias c={ctx} />}
      {atual.k === 'atletas' && <AbaAtletas c={ctx} />}
      {atual.k === 'resultados' && <AbaResultados c={ctx} />}
      {atual.k === 'exame' && <AbaExame c={ctx} />}
    </div>
  )
}
