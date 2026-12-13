import { Medal } from 'lucide-react'
import { iniciais } from '../lib/formato'
import { nomeCategoria, nomeSexo } from '../lib/ranking'

export type LinhaRanking = {
  aluno_id?: string; nome: string; sexo: string | null; categoria: string | null
  graduacao_nome: string | null; graduacao_cor: string | null; dojo_nome: string | null
  pontos: number; competicoes: number; ouros: number; pratas: number; bronzes: number; posicao: number
}

const Chip = ({ children, destaque }: { children: React.ReactNode; destaque?: boolean }) => (
  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${destaque ? 'bg-brand-100 text-brand-800' : 'bg-stone-100 text-stone-600'}`}>{children}</span>
)

/** Lista em cartões, no estilo do ranking original: 1º ouro, 2º prata, 3º bronze. */
export default function ListaRanking({ linhas, onClicar, vazio = 'Nenhum atleta encontrado.' }: {
  linhas: LinhaRanking[]; onClicar?: (l: LinhaRanking) => void; vazio?: string
}) {
  if (linhas.length === 0) {
    return <div className="rounded-xl border border-dashed border-stone-300 bg-white px-6 py-14 text-center text-sm text-stone-500"><Medal className="mx-auto mb-2 size-8 text-stone-300" />{vazio}</div>
  }
  return (
    <div className="flex flex-col gap-2">
      {linhas.map((l, i) => {
        const pos = Number(l.posicao)
        const estilo =
          pos === 1 ? 'border-amber-300 bg-amber-50' :
          pos === 2 ? 'border-slate-300 bg-slate-50' :
          pos === 3 ? 'border-orange-200 bg-orange-50/60' : 'border-stone-200 bg-white hover:border-brand-300'
        const corPos = pos === 1 ? 'text-amber-600' : pos === 2 ? 'text-slate-500' : pos === 3 ? 'text-orange-700' : 'text-stone-400'
        return (
          <div key={l.aluno_id ?? i} onClick={() => onClicar?.(l)} role={onClicar ? 'button' : undefined}
            className={`flex items-center gap-4 rounded-xl border p-3.5 shadow-sm transition sm:p-4 ${estilo} ${onClicar ? 'cursor-pointer hover:-translate-y-px' : ''}`}>
            <span className={`w-8 shrink-0 text-center text-xl font-extrabold tabular-nums ${corPos}`}>{pos}</span>
            <div className={`flex size-10 shrink-0 items-center justify-center rounded-full border-2 text-sm font-bold ${pos === 1 ? 'border-amber-300 bg-amber-100 text-amber-800' : 'border-brand-200 bg-brand-50 text-brand-700'}`}>
              {iniciais(l.nome)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[15px] font-bold text-stone-900">{l.nome}</div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                <Chip>{nomeSexo(l.sexo)}</Chip>
                {l.categoria && <Chip destaque>{nomeCategoria(l.categoria)}</Chip>}
                {l.graduacao_nome && (
                  <Chip><span className="h-2 w-4 rounded-sm ring-1 ring-black/10" style={{ background: l.graduacao_cor ?? '#ccc' }} />{l.graduacao_nome.replace('Faixa ', '')}</Chip>
                )}
                {l.dojo_nome && <Chip>{l.dojo_nome}</Chip>}
                {Number(l.competicoes) > 0 && <Chip>{l.competicoes} compet.</Chip>}
                {Number(l.ouros) + Number(l.pratas) + Number(l.bronzes) > 0 && (
                  <Chip>{Number(l.ouros) > 0 && `🥇${l.ouros} `}{Number(l.pratas) > 0 && `🥈${l.pratas} `}{Number(l.bronzes) > 0 && `🥉${l.bronzes}`}</Chip>
                )}
              </div>
            </div>
            <div className="shrink-0 text-right">
              <div className={`text-xl font-extrabold tabular-nums ${pos === 1 ? 'text-amber-600' : 'text-brand-700'}`}>{l.pontos}</div>
              <div className="text-[10px] font-bold uppercase tracking-widest text-stone-400">pts</div>
            </div>
          </div>
        )
      })}
    </div>
  )
}
