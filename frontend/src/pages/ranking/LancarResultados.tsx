import { useEffect, useMemo, useState } from 'react'
import { Lock, Save, Search } from 'lucide-react'
import { checar, supabase } from '../../lib/supabase'
import { useCarregar } from '../../lib/useCarregar'
import { useAcademia } from '../../contexts/Sessao'
import { data } from '../../lib/formato'
import { MODALIDADES, nomeCategoria } from '../../lib/ranking'
import { Botao, Campo, Carregando, Cartao, confirmar, Entrada, Selecao, useAviso, Medalha } from '../../components/ui'

type Linha = { aluno_id: string; inscrito: boolean; colocacao: string }
type Resultado = { aluno_id: string; modalidade: string; inscrito: boolean; colocacao: string | null }

/** Visual de cada medalha: cor quando escolhida e quando não. */
const MEDALHAS = [
  { id: 'ouro',   emoji: '🥇', nome: 'Ouro',   lugar: '1º', ativo: 'border-amber-400 bg-amber-100 text-amber-900 ring-2 ring-amber-300', chip: 'bg-amber-100 text-amber-900' },
  { id: 'prata',  emoji: '🥈', nome: 'Prata',  lugar: '2º', ativo: 'border-slate-400 bg-slate-100 text-slate-800 ring-2 ring-slate-300', chip: 'bg-slate-100 text-slate-800' },
  { id: 'bronze', emoji: '🥉', nome: 'Bronze', lugar: '3º', ativo: 'border-orange-400 bg-orange-100 text-orange-900 ring-2 ring-orange-300', chip: 'bg-orange-100 text-orange-900' },
] as const

/**
 * Lançamento por competição + modalidade:
 * • "Inscrição": marque quem se inscreveu → soma os pontos de inscrição.
 * • Demais modalidades: aparecem os inscritos; clique na medalha de cada um.
 * Professor de um dojô só vê (e só pode lançar) os atletas do dojô dele.
 */
export default function LancarResultados() {
  const { academia, dojoId, dojos } = useAcademia()
  const aviso = useAviso()
  const [compId, setCompId] = useState(localStorage.getItem('ranking_comp') ?? '')
  const [modalidade, setModalidade] = useState('inscricao')
  const [linhas, setLinhas] = useState<Record<string, Linha>>({})
  const [todos, setTodos] = useState<Resultado[]>([])
  const [busca, setBusca] = useState('')
  const [filtro, setFiltro] = useState<'todos' | 'marcados'>('todos')
  const [salvando, setSalvando] = useState(false)
  const [alterado, setAlterado] = useState(false)

  const { dados: base } = useCarregar(async () => {
    const comps = checar(await supabase.from('ranking_competicoes').select('*, ranking_tipos_competicao(*)').eq('academy_id', academia!.id).order('data', { ascending: false })) as any[]
    let q = supabase.from('ranking_v_atletas').select('aluno_id, nome, idade, categoria, sexo, graduacao_nome, graduacao_cor, dojo_id, dojo_nome').eq('academy_id', academia!.id).order('nome')
    if (dojoId) q = q.eq('dojo_id', dojoId)
    const atletas = checar(await q) as any[]
    return { comps, atletas }
  }, [academia?.id, dojoId])

  useEffect(() => {
    if (base && base.comps[0] && !base.comps.some((c) => c.id === compId)) setCompId(base.comps[0].id)
  }, [base, compId])

  const { carregando, recarregar } = useCarregar(async () => {
    if (!compId) return null
    localStorage.setItem('ranking_comp', compId)
    const res = checar(await supabase.from('ranking_resultados').select('aluno_id, modalidade, inscrito, colocacao').eq('competicao_id', compId)) as Resultado[]
    setTodos(res)
    setLinhas(Object.fromEntries(res.filter((r) => r.modalidade === modalidade).map((r) => [r.aluno_id, { aluno_id: r.aluno_id, inscrito: r.inscrito, colocacao: r.colocacao ?? '' }])))
    setAlterado(false)
    return true
  }, [compId, modalidade])

  const comp = base?.comps.find((c) => c.id === compId)
  const tipo = comp?.ranking_tipos_competicao
  const ehInscricao = modalidade === 'inscricao'
  const idsAtletas = useMemo(() => new Set((base?.atletas ?? []).map((a) => a.aluno_id)), [base])
  const inscritos = useMemo(() => new Set(todos.filter((r) => r.modalidade === 'inscricao' && r.inscrito).map((r) => r.aluno_id)), [todos])

  // Quantos marcados em cada modalidade (só dos atletas que a pessoa vê)
  const contagem = useMemo(() => {
    const c: Record<string, number> = {}
    for (const r of todos) if (idsAtletas.has(r.aluno_id) && (r.inscrito || r.colocacao)) c[r.modalidade] = (c[r.modalidade] ?? 0) + 1
    return c
  }, [todos, idsAtletas])

  const marcado = (l?: Linha) => (ehInscricao ? !!l?.inscrito : !!l?.colocacao)
  const lista = useMemo(() => {
    const b = busca.toLowerCase()
    return (base?.atletas ?? []).filter((a) => {
      if (b && !a.nome.toLowerCase().includes(b)) return false
      if (!ehInscricao && inscritos.size > 0 && !inscritos.has(a.aluno_id) && !linhas[a.aluno_id]?.colocacao) return false
      if (filtro === 'marcados' && !marcado(linhas[a.aluno_id])) return false
      return true
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, busca, ehInscricao, inscritos, filtro, linhas])

  const pontosMedalha = (m: string) => (tipo ? ({ ouro: tipo.pontos_ouro, prata: tipo.pontos_prata, bronze: tipo.pontos_bronze } as any)[m] ?? 0 : 0)
  const pontos = (l?: Linha) => (!l || !tipo ? 0 : ehInscricao ? (l.inscrito ? tipo.pontos_inscricao : 0) : pontosMedalha(l.colocacao))
  const set = (aluno_id: string, campos: Partial<Linha>) => {
    setLinhas((x) => ({ ...x, [aluno_id]: { ...(x[aluno_id] ?? { aluno_id, inscrito: false, colocacao: '' }), ...campos } }))
    setAlterado(true)
  }
  const resumo = useMemo(() => {
    const ls = Object.values(linhas).filter((l) => idsAtletas.has(l.aluno_id))
    return {
      inscritos: ls.filter((l) => l.inscrito).length,
      ouro: ls.filter((l) => l.colocacao === 'ouro').length,
      prata: ls.filter((l) => l.colocacao === 'prata').length,
      bronze: ls.filter((l) => l.colocacao === 'bronze').length,
      total: ls.reduce((t, l) => t + pontos(l), 0),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linhas, idsAtletas, tipo, ehInscricao])

  async function trocar(acao: () => void) {
    if (alterado && !await confirmar('Há mudanças não salvas nesta modalidade. Trocar mesmo assim e perder essas mudanças?')) return
    acao()
  }
  function marcarTodosVisiveis(valor: boolean) {
    setLinhas((x) => {
      const n = { ...x }
      for (const a of lista) n[a.aluno_id] = { ...(n[a.aluno_id] ?? { aluno_id: a.aluno_id, inscrito: false, colocacao: '' }), inscrito: valor }
      return n
    })
    setAlterado(true)
  }

  async function salvar() {
    setSalvando(true)
    try {
      // Envia só os atletas que a pessoa vê (o banco confere o dojô de cada um)
      const enviar = Object.values(linhas).filter((l) => idsAtletas.has(l.aluno_id))
      checar(await supabase.rpc('ranking_salvar_resultados', { p_competicao: compId, p_modalidade: modalidade, p_linhas: enviar }))
      aviso.ok('Resultados salvos! O ranking já foi atualizado.')
      recarregar()
    } catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }

  if (!base) return <Carregando />
  if (base.comps.length === 0) return <Cartao className="p-10 text-center text-sm text-stone-500">Cadastre uma competição primeiro (aba Competições).</Cartao>
  const restrito = academia?.dojosRestritos
  const nomesRestritos = restrito ? dojos.filter((d) => restrito.includes(d.id)).map((d) => d.nome).join(', ') : ''

  return (
    <>
      <Cartao className="mb-4 p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_auto] md:items-end">
          <Campo rotulo="Competição">
            <Selecao value={compId} onChange={(e) => { const v = e.target.value; trocar(() => setCompId(v)) }} opcoes={base.comps.map((c) => ({ valor: c.id, rotulo: `${c.nome} — ${data(c.data)}` }))} />
          </Campo>
          <Botao icone={<Save className="size-4" />} carregando={salvando} disabled={!alterado} onClick={salvar}>Salvar resultados</Botao>
        </div>

        <p className="mb-1.5 mt-4 text-sm font-medium text-stone-700">Modalidade</p>
        <div className="flex flex-wrap gap-1.5">
          {MODALIDADES.map((m) => (
            <button key={m.id} onClick={() => m.id !== modalidade && trocar(() => { setModalidade(m.id); setFiltro('todos') })}
              className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition ${m.id === modalidade ? 'border-brand-600 bg-brand-600 text-white' : 'border-stone-200 bg-white text-stone-700 hover:border-brand-300'}`}>
              {m.rotulo}
              {!!contagem[m.id] && <span className={`rounded-full px-1.5 text-[11px] font-semibold ${m.id === modalidade ? 'bg-white/25' : 'bg-brand-100 text-brand-800'}`}>{contagem[m.id]}</span>}
            </button>
          ))}
        </div>

        {tipo && (
          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-stone-600">{tipo.nome}:</span>
            <span className="rounded-full bg-brand-50 px-2 py-0.5 text-brand-800">Inscrição +{tipo.pontos_inscricao}</span>
            {MEDALHAS.map((m) => <span key={m.id} className={`rounded-full px-2 py-0.5 ${m.chip}`}><Medalha tipo={m.id} /> {m.nome} +{pontosMedalha(m.id)}</span>)}
          </div>
        )}
        {restrito && (
          <p className="mt-3 flex items-center gap-1.5 text-xs text-stone-500"><Lock className="size-3.5" /> Você lança pontos só para atletas de <b>{nomesRestritos}</b>.</p>
        )}
        {!ehInscricao && inscritos.size === 0 && (
          <p className="mt-3 text-xs text-amber-700">Ninguém marcado na Inscrição ainda: aparecem todos os atletas. Dica: lance a Inscrição primeiro para a lista ficar menor.</p>
        )}
      </Cartao>

      <Cartao>
        <div className="flex flex-wrap items-center gap-3 border-b border-stone-100 p-4">
          <div className="relative min-w-52 flex-1">
            <Search className="absolute left-3 top-2.5 size-4 text-stone-400" />
            <Entrada className="pl-9" placeholder="Buscar atleta" value={busca} onChange={(e) => setBusca(e.target.value)} />
          </div>
          <div className="inline-flex rounded-lg bg-stone-100 p-0.5 text-sm">
            {(['todos', 'marcados'] as const).map((v) => (
              <button key={v} onClick={() => setFiltro(v)} className={`rounded-md px-3 py-1 ${filtro === v ? 'bg-white font-medium' : 'text-stone-600'}`}>
                {v === 'todos' ? 'Todos' : ehInscricao ? 'Só inscritos' : 'Só medalhistas'}
              </button>
            ))}
          </div>
          {ehInscricao && (
            <div className="flex gap-1">
              <Botao tamanho="sm" variante="fantasma" onClick={() => marcarTodosVisiveis(true)}>Marcar todos</Botao>
              <Botao tamanho="sm" variante="fantasma" onClick={() => marcarTodosVisiveis(false)}>Desmarcar</Botao>
            </div>
          )}
        </div>

        {/* Resumo do que está marcado nesta modalidade */}
        <div className="flex flex-wrap items-center gap-2 border-b border-stone-100 bg-stone-50/70 px-4 py-2 text-sm">
          {ehInscricao ? <span><b>{resumo.inscritos}</b> inscrito(s)</span> : MEDALHAS.map((m) => (
            <span key={m.id} className={`rounded-full px-2.5 py-0.5 font-medium ${m.chip}`}><Medalha tipo={m.id} /> {resumo[m.id]}</span>
          ))}
          <span className="ml-auto font-semibold tabular-nums text-brand-700">+{resumo.total} pts</span>
        </div>

        {carregando ? <Carregando /> : (
          <ul className="divide-y divide-stone-100">
            {lista.length === 0 && <li className="px-5 py-10 text-center text-sm text-stone-500">Nenhum atleta.</li>}
            {lista.map((a) => {
              const l = linhas[a.aluno_id]
              return (
                <li key={a.aluno_id} className={`flex flex-wrap items-center gap-3 px-4 py-3 ${marcado(l) ? 'bg-brand-50/50' : ''}`}>
                  {ehInscricao && (
                    <input type="checkbox" className="size-5 accent-brand-600" checked={!!l?.inscrito} onChange={(e) => set(a.aluno_id, { inscrito: e.target.checked })} aria-label={`Inscrever ${a.nome}`} />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{a.nome}</div>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-stone-500">
                      {a.idade} anos · {nomeCategoria(a.categoria)}
                      {a.graduacao_nome && <><span className="ml-1 h-2 w-4 rounded-sm ring-1 ring-black/10" style={{ background: a.graduacao_cor }} />{a.graduacao_nome.replace('Faixa ', '')}</>}
                      {' · '}{a.dojo_nome}
                    </div>
                  </div>
                  {!ehInscricao && (
                    <div className="grid w-full grid-cols-4 gap-1.5 sm:w-auto" role="radiogroup" aria-label={`Medalha de ${a.nome}`}>
                      <button role="radio" aria-checked={!l?.colocacao} onClick={() => set(a.aluno_id, { colocacao: '' })}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs transition ${!l?.colocacao ? 'border-stone-400 bg-stone-100 font-medium text-stone-700' : 'border-stone-200 bg-white text-stone-400 hover:border-stone-300'}`}>
                        Sem medalha
                      </button>
                      {MEDALHAS.map((m) => {
                        const ativo = l?.colocacao === m.id
                        return (
                          <button key={m.id} role="radio" aria-checked={ativo} onClick={() => set(a.aluno_id, { colocacao: ativo ? '' : m.id })}
                            className={`flex flex-col items-center rounded-lg border px-3 py-1 transition sm:min-w-20 ${ativo ? m.ativo : 'border-stone-200 bg-white text-stone-600 opacity-70 hover:opacity-100'}`}>
                            <Medalha tipo={m.id} className="size-5 text-[10px]" />
                            <span className="text-[11px] font-semibold">{m.lugar} {m.nome}</span>
                          </button>
                        )
                      })}
                    </div>
                  )}
                  <span className="w-14 text-right text-sm font-semibold tabular-nums text-brand-700">{pontos(l) ? `+${pontos(l)}` : ''}</span>
                </li>
              )
            })}
          </ul>
        )}
      </Cartao>
      {alterado && (
        <div className="sticky bottom-4 mt-4 flex justify-end">
          <Botao icone={<Save className="size-4" />} carregando={salvando} onClick={salvar} className="shadow-lg">Salvar resultados</Botao>
        </div>
      )}
    </>
  )
}
