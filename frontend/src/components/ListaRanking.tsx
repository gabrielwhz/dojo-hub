import { Medalha, Medalhas, Obi } from './ui'
import { Medal } from 'lucide-react'
import { iniciais } from '../lib/formato'
import { nomeCategoria, nomeSexo } from '../lib/ranking'

export type LinhaRanking = {
  aluno_id?: string; nome: string; sexo: string | null; categoria: string | null
  graduacao_nome: string | null; graduacao_cor: string | null; dojo_nome: string | null
  pontos: number; competicoes: number; ouros: number; pratas: number; bronzes: number; posicao: number
}

const Chip = ({ children, destaque }: { children: React.ReactNode; destaque?: boolean }) => (
  <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium ${destaque ? 'bg-brand-100 text-brand-800' : 'bg-stone-100 text-stone-600'}`}>{children}</span>
)

/** Lista em cartões, no estilo do ranking original: 1º ouro, 2º prata, 3º bronze. */
export default function ListaRanking({ linhas, onClicar, vazio = 'Nenhum atleta encontrado.' }: {
  linhas: LinhaRanking[]; onClicar?: (l: LinhaRanking) => void; vazio?: string
}) {
  if (linhas.length === 0) {
    return <div className="rounded-lg border border-dashed border-stone-300 bg-white px-6 py-14 text-center text-sm text-stone-500"><Medal className="mx-auto mb-2 size-8 text-stone-300" />{vazio}</div>
  }
  return (
    <ol className="divide-y divide-stone-100 overflow-hidden rounded-lg border border-stone-200 bg-white">
      {linhas.map((l, i) => {
        const pos = Number(l.posicao)
        const metal = pos === 1 ? 'ouro' : pos === 2 ? 'prata' : pos === 3 ? 'bronze' : null
        return (
          <li key={l.aluno_id ?? i} onClick={() => onClicar?.(l)} role={onClicar ? 'button' : undefined} tabIndex={onClicar ? 0 : undefined}
            onKeyDown={(e) => e.key === 'Enter' && onClicar?.(l)}
            className={`flex items-center gap-3 px-3 py-3 sm:gap-4 sm:px-4 ${onClicar ? 'cursor-pointer hover:bg-stone-50/70' : ''}`}>
            <span className="flex w-8 shrink-0 justify-center">
              {metal ? <Medalha tipo={metal} className="size-7 text-xs" /> : <span className="text-base font-semibold tabular-nums text-stone-400">{pos}</span>}
            </span>
            <div className="hidden size-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700 sm:flex">
              {iniciais(l.nome)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[15px] font-semibold text-stone-900">{l.nome}</div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                <Chip>{nomeSexo(l.sexo)}</Chip>
                {l.categoria && <Chip destaque>{nomeCategoria(l.categoria)}</Chip>}
                {l.graduacao_nome && (
                  <Chip><Obi cor={l.graduacao_cor} className="w-4" />{l.graduacao_nome.replace('Faixa ', '')}</Chip>
                )}
                {l.dojo_nome && <Chip>{l.dojo_nome}</Chip>}
                {Number(l.competicoes) > 0 && <Chip>{l.competicoes} compet.</Chip>}
                {Number(l.ouros) + Number(l.pratas) + Number(l.bronzes) > 0 && (
                  <Chip><Medalhas ouros={l.ouros} pratas={l.pratas} bronzes={l.bronzes} /></Chip>
                )}
              </div>
            </div>
            <div className="shrink-0 text-right">
              <div className="text-lg font-semibold tabular-nums text-stone-900">{l.pontos}</div>
              <div className="text-[11px] text-stone-500">pontos</div>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
