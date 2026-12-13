import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Search, X } from 'lucide-react'
import { checar, supabase } from '../../lib/supabase'
import { useCarregar } from '../../lib/useCarregar'
import { useAoVivo } from '../../lib/aoVivo'
import { useAcademia } from '../../contexts/Sessao'
import { data } from '../../lib/formato'
import { CATEGORIAS_IDADE, COLOCACOES, MODALIDADES, SEXOS, nomeCategoria, nomeModalidade } from '../../lib/ranking'
import ListaRanking, { LinhaRanking } from '../../components/ListaRanking'
import { Botao, Carregando, Entrada, Erro, Modal, Selecao, Tabela, Td } from '../../components/ui'

export function FiltrosRanking({ f, setF, busca, setBusca, professores, dojos }: {
  f: Record<string, string>; setF: (f: Record<string, string>) => void; busca: string; setBusca: (s: string) => void
  professores?: { id: string; nome: string }[]; dojos?: { id: string; nome: string }[]
}) {
  const ano = new Date().getFullYear()
  const temFiltro = Object.values(f).some(Boolean) || busca
  const set = (k: string, v: string) => setF({ ...f, [k]: v })
  return (
    <div className="mb-5 rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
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
        {professores && <Selecao className="w-48" value={f.professor} onChange={(e) => set('professor', e.target.value)} vazio="Todos os professores" opcoes={professores.map((p) => ({ valor: p.id, rotulo: p.nome }))} />}
        {dojos && dojos.length > 1 && <Selecao className="w-44" value={f.dojo} onChange={(e) => set('dojo', e.target.value)} vazio="Todos os dojôs" opcoes={dojos.map((d) => ({ valor: d.id, rotulo: d.nome }))} />}
        <Selecao className="w-48" value={f.ano} onChange={(e) => set('ano', e.target.value)} vazio="Todas as temporadas"
          opcoes={[0, 1, 2, 3, 4].map((n) => ({ valor: String(ano - n), rotulo: String(ano - n) }))} />
        {temFiltro && <Botao variante="fantasma" tamanho="sm" icone={<X className="size-3.5" />} onClick={() => { setF({}); setBusca('') }}>Limpar tudo</Botao>}
      </div>
    </div>
  )
}

export default function RankingGeral() {
  const { academia, dojoId } = useAcademia()
  const [f, setF] = useState<Record<string, string>>({})
  const [busca, setBusca] = useState('')
  const [atleta, setAtleta] = useState<LinhaRanking | null>(null)

  const { dados: professores } = useCarregar(async () =>
    checar(await supabase.from('professores').select('id, nome').eq('academy_id', academia!.id).eq('ativo', true).order('nome')) as any[], [academia?.id])

  const { dados, carregando, erro, recarregar } = useCarregar(async () => checar(await supabase.rpc('ranking_geral', {
    p_academy: academia!.id, p_sexo: f.sexo || null, p_categoria: f.categoria || null, p_modalidade: f.modalidade || null,
    p_dojo: dojoId || null, p_professor: f.professor || null, p_ano: f.ano ? Number(f.ano) : null,
  })) as LinhaRanking[], [academia?.id, dojoId, f.sexo, f.categoria, f.modalidade, f.professor, f.ano])
  // Resultado lançado por outro professor aparece sozinho
  useAoVivo(['ranking_resultados'], recarregar, academia?.id)

  const lista = useMemo(() => {
    const b = busca.trim().toLowerCase()
    return (dados ?? []).filter((l) => !b || l.nome.toLowerCase().includes(b))
  }, [dados, busca])

  return (
    <>
      <FiltrosRanking f={f} setF={setF} busca={busca} setBusca={setBusca} professores={professores ?? []} />
      {carregando ? <Carregando texto="Carregando ranking…" /> : erro ? <Erro msg={erro} /> : (
        <ListaRanking linhas={lista} onClicar={setAtleta}
          vazio={busca ? `Nenhum atleta encontrado para "${busca}"` : 'Nenhum atleta ativo com esses filtros.'} />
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
        <div className="rounded-lg bg-brand-50 p-3"><div className="text-2xl font-extrabold text-brand-700">{total}</div><div className="text-xs text-stone-500">pontos</div></div>
        <div className="rounded-lg bg-stone-50 p-3"><div className="text-2xl font-bold">{new Set((dados ?? []).map((r) => r.competicao_id)).size}</div><div className="text-xs text-stone-500">competições</div></div>
        <div className="rounded-lg bg-stone-50 p-3"><div className="text-lg font-bold">{nomeCategoria(atleta.categoria)}</div><div className="text-xs text-stone-500">categoria atual</div></div>
      </div>
      {carregando ? <Carregando /> : (
        <Tabela colunas={['Data', 'Competição', 'Modalidade', 'Resultado', 'Pts']} vazio="Ainda não participou de competições.">
          {(dados ?? []).map((r) => (
            <tr key={r.id}>
              <Td className="whitespace-nowrap text-stone-600">{data(r.competicao_data)}</Td>
              <Td><div className="font-medium">{r.competicao_nome}</div><div className="text-xs text-stone-500">{r.tipo_nome}</div></Td>
              <Td>{nomeModalidade(r.modalidade)}</Td>
              <Td>{r.modalidade === 'inscricao' ? 'Inscrito' : (() => { const c = COLOCACOES.find((x) => x.id === r.colocacao); return c ? `${c.emoji} ${c.curto}` : '—' })()}</Td>
              <Td className="font-bold tabular-nums text-brand-700">+{r.pontos}</Td>
            </tr>
          ))}
        </Tabela>
      )}
    </Modal>
  )
}
