import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Building2, MapPin, Search, X } from 'lucide-react'
import { checar, supabase } from '../../lib/supabase'
import { useCarregar } from '../../lib/useCarregar'
import { useAoVivo } from '../../lib/aoVivo'
import { useAcademia } from '../../contexts/Sessao'
import { data } from '../../lib/formato'
import { CATEGORIAS_IDADE, COLOCACOES, MODALIDADES, SEXOS, nomeCategoria, nomeModalidade } from '../../lib/ranking'
import ListaRanking, { LinhaRanking } from '../../components/ListaRanking'
import { Botao, Carregando, Entrada, Erro, Modal, Selecao, Tabela, Td, Medalha, Medalhas } from '../../components/ui'

export function FiltrosRanking({ f, setF, busca, setBusca }: {
  f: Record<string, string>; setF: (f: Record<string, string>) => void; busca: string; setBusca: (s: string) => void
}) {
  const ano = new Date().getFullYear()
  const temFiltro = Object.values(f).some(Boolean) || busca
  const set = (k: string, v: string) => setF({ ...f, [k]: v })
  return (
    <div className="mb-5 rounded-lg border border-stone-200 bg-white p-4">
      <div className="relative mb-3">
        <Search className="absolute left-3 top-2.5 size-4 text-stone-400" />
        <Entrada className="pl-9" placeholder="Buscar atleta pelo nome…" value={busca} onChange={(e) => setBusca(e.target.value)} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Selecao className="w-44" value={f.sexo} onChange={(e) => set('sexo', e.target.value)} vazio="Todos os gêneros" opcoes={SEXOS} />
        <Selecao className="w-48" value={f.categoria} onChange={(e) => set('categoria', e.target.value)} vazio="Todas as categorias"
          opcoes={CATEGORIAS_IDADE.map((c) => ({ valor: c.id, rotulo: `${c.rotulo} (${c.faixa})` }))} />
        <Selecao className="w-56" value={f.modalidade} onChange={(e) => set('modalidade', e.target.value)} vazio="Todas as modalidades"
          opcoes={MODALIDADES.map((m) => ({ valor: m.id, rotulo: m.rotulo }))} />
        <Selecao className="w-48" value={f.ano} onChange={(e) => set('ano', e.target.value)} vazio="Todas as temporadas"
          opcoes={[0, 1, 2, 3, 4].map((n) => ({ valor: String(ano - n), rotulo: String(ano - n) }))} />
        {temFiltro && <Botao variante="fantasma" tamanho="sm" icone={<X className="size-3.5" />} onClick={() => { setF({}); setBusca('') }}>Limpar tudo</Botao>}
      </div>
    </div>
  )
}

/**
 * Escolha do ranking: da academia inteira ou de um dojô.
 * No ranking de um dojô, as posições são contadas só entre os atletas daquele dojô.
 */
export function EscolhaVisao({ dojos, dojo, setDojo }: { dojos: { id: string; nome: string }[]; dojo: string; setDojo: (id: string) => void }) {
  if (dojos.length < 2) return null
  const porDojo = !!dojo
  const aba = (ativo: boolean) => `flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${ativo ? 'bg-white text-brand-800 ring-1 ring-stone-200' : 'text-stone-600 hover:text-stone-900'}`
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <div className="inline-flex rounded-lg bg-stone-100 p-1">
        <button className={aba(!porDojo)} onClick={() => setDojo('')}><Building2 className="size-4" /> Academia inteira</button>
        <button className={aba(porDojo)} onClick={() => setDojo(dojo || dojos[0].id)}><MapPin className="size-4" /> Por dojô</button>
      </div>
      {porDojo && (
        <div className="flex flex-wrap gap-1.5">
          {dojos.map((d) => (
            <button key={d.id} onClick={() => setDojo(d.id)}
              className={`rounded-full border px-3 py-1 text-sm transition ${d.id === dojo ? 'border-brand-600 bg-brand-600 text-white' : 'border-stone-200 bg-white text-stone-700 hover:border-brand-300'}`}>
              {d.nome}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** Placar dos dojôs: soma dos pontos e medalhas dos atletas de cada dojô (respeita os filtros). */
export function PlacarDojos({ linhas, onEscolher }: { linhas: LinhaRanking[]; onEscolher?: (nome: string) => void }) {
  const placar = useMemo(() => {
    const m = new Map<string, { nome: string; pontos: number; atletas: number; ouros: number; pratas: number; bronzes: number }>()
    for (const l of linhas) {
      const k = l.dojo_nome ?? '—'
      const x = m.get(k) ?? { nome: k, pontos: 0, atletas: 0, ouros: 0, pratas: 0, bronzes: 0 }
      x.pontos += Number(l.pontos); x.ouros += Number(l.ouros); x.pratas += Number(l.pratas); x.bronzes += Number(l.bronzes)
      if (Number(l.pontos) > 0) x.atletas++
      m.set(k, x)
    }
    return [...m.values()].sort((a, b) => b.pontos - a.pontos)
  }, [linhas])
  if (placar.length < 2) return null
  return (
    <div className="mb-5">
      <h3 className="mb-2 text-[13px] font-semibold text-stone-700">Placar dos dojôs</h3>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {placar.map((d, i) => (
          <button key={d.nome} onClick={() => onEscolher?.(d.nome)} disabled={!onEscolher}
            className={`flex items-center gap-3 rounded-lg border p-3 text-left transition border-stone-200 bg-white ${onEscolher ? 'hover:border-brand-300' : ''}`}>
            <span className="flex w-7 justify-center">{i === 0 && d.pontos > 0 ? <Medalha tipo="ouro" className="size-6 text-[11px]" /> : <span className="text-base font-semibold text-stone-400">{i + 1}</span>}</span>
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold">{d.nome}</div>
              <div className="text-xs text-stone-500"><span className="flex flex-wrap items-center gap-x-3">{d.atletas} atleta(s) pontuando <Medalhas ouros={d.ouros} pratas={d.pratas} bronzes={d.bronzes} /></span></div>
            </div>
            <div className="text-right"><div className="text-lg font-semibold tabular-nums">{d.pontos}</div><div className="text-[11px] text-stone-500">pontos</div></div>
          </button>
        ))}
      </div>
    </div>
  )
}

export default function RankingGeral() {
  const { academia, dojos, dojoId } = useAcademia()
  const [f, setF] = useState<Record<string, string>>({})
  const [busca, setBusca] = useState('')
  const [dojo, setDojo] = useState(dojoId ?? '')
  const [atleta, setAtleta] = useState<LinhaRanking | null>(null)
  // Se trocar o dojô no topo da tela, o ranking acompanha
  useEffect(() => { setDojo(dojoId ?? '') }, [dojoId])

  const { dados, carregando, erro, recarregar } = useCarregar(async () => checar(await supabase.rpc('ranking_geral', {
    p_academy: academia!.id, p_sexo: f.sexo || null, p_categoria: f.categoria || null, p_modalidade: f.modalidade || null,
    p_dojo: dojo || null, p_ano: f.ano ? Number(f.ano) : null,
  })) as LinhaRanking[], [academia?.id, dojo, f.sexo, f.categoria, f.modalidade, f.ano])
  // Resultado lançado por outro professor aparece sozinho
  useAoVivo(['ranking_resultados'], recarregar, academia?.id)

  const lista = useMemo(() => {
    const b = busca.trim().toLowerCase()
    return (dados ?? []).filter((l) => !b || l.nome.toLowerCase().includes(b))
  }, [dados, busca])
  const nomeDojo = dojos.find((d) => d.id === dojo)?.nome

  return (
    <>
      <EscolhaVisao dojos={dojos} dojo={dojo} setDojo={setDojo} />
      <FiltrosRanking f={f} setF={setF} busca={busca} setBusca={setBusca} />
      {carregando ? <Carregando texto="Carregando ranking…" /> : erro ? <Erro msg={erro} /> : (
        <>
          {!dojo && !busca && <PlacarDojos linhas={dados ?? []} onEscolher={(nome) => setDojo(dojos.find((d) => d.nome === nome)?.id ?? '')} />}
          {dojo && <h3 className="mb-2 text-[13px] font-semibold text-stone-700">Ranking do {nomeDojo}</h3>}
          {!dojo && dojos.length > 1 && <h3 className="mb-2 text-[13px] font-semibold text-stone-700">Ranking da academia</h3>}
          <ListaRanking linhas={lista} onClicar={setAtleta}
            vazio={busca ? `Nenhum atleta encontrado para "${busca}"` : 'Nenhum atleta ativo com esses filtros.'} />
        </>
      )}
      {atleta && <HistoricoAtleta atleta={atleta} filtroAno={f.ano} onFechar={() => setAtleta(null)} />}
    </>
  )
}

function HistoricoAtleta({ atleta, filtroAno, onFechar }: { atleta: LinhaRanking; filtroAno?: string; onFechar: () => void }) {
  const { dados, carregando } = useCarregar(async () => {
    let q = supabase.from('ranking_v_pontos').select('*').eq('aluno_id', atleta.aluno_id).order('competicao_data', { ascending: false })
    if (filtroAno) q = q.gte('competicao_data', `${filtroAno}-01-01`).lte('competicao_data', `${filtroAno}-12-31`)
    return checar(await q) as any[]
  }, [atleta.aluno_id, filtroAno])
  const total = (dados ?? []).reduce((t, r) => t + Number(r.pontos), 0)

  return (
    <Modal aberto onFechar={onFechar} titulo={atleta.nome} largura="max-w-2xl"
      rodape={<><Link to={`/alunos/${atleta.aluno_id}`} className="mr-auto"><Botao variante="fantasma">Ficha do aluno</Botao></Link><Botao onClick={onFechar}>Fechar</Botao></>}>
      <div className="mb-4 grid grid-cols-3 gap-3 text-center">
        <div className="rounded-lg bg-brand-50 p-3"><div className="text-2xl font-semibold tabular-nums text-stone-900">{total}</div><div className="text-xs text-stone-500">pontos</div></div>
        <div className="rounded-lg bg-stone-50 p-3"><div className="text-2xl font-semibold">{new Set((dados ?? []).map((r) => r.competicao_id)).size}</div><div className="text-xs text-stone-500">competições</div></div>
        <div className="rounded-lg bg-stone-50 p-3"><div className="text-lg font-semibold">{nomeCategoria(atleta.categoria)}</div><div className="text-xs text-stone-500">categoria atual</div></div>
      </div>
      {carregando ? <Carregando /> : (
        <Tabela colunas={['Data', 'Competição', 'Modalidade', 'Resultado', 'Pts']} vazio="Ainda não participou de competições.">
          {(dados ?? []).map((r) => (
            <tr key={r.id}>
              <Td className="whitespace-nowrap text-stone-600">{data(r.competicao_data)}</Td>
              <Td><div className="font-medium">{r.competicao_nome}</div><div className="text-xs text-stone-500">{r.tipo_nome}</div></Td>
              <Td>{nomeModalidade(r.modalidade)}</Td>
              <Td>{r.modalidade === 'inscricao' ? 'Inscrito' : (() => { const c = COLOCACOES.find((x) => x.id === r.colocacao); return c ? <span className="inline-flex items-center gap-1.5"><Medalha tipo={c.id as 'ouro'} />{c.curto}</span> : '—' })()}</Td>
              <Td className="font-semibold tabular-nums text-brand-700">+{r.pontos}</Td>
            </tr>
          ))}
        </Tabela>
      )}
    </Modal>
  )
}
