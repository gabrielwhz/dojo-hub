import { useEffect, useMemo, useState } from 'react'
import { Save, Search } from 'lucide-react'
import { checar, supabase } from '../../lib/supabase'
import { useCarregar } from '../../lib/useCarregar'
import { useAcademia } from '../../contexts/Sessao'
import { data } from '../../lib/formato'
import { COLOCACOES, MODALIDADES, nomeCategoria } from '../../lib/ranking'
import { Botao, Campo, Carregando, Cartao, Entrada, Selecao, useAviso } from '../../components/ui'

type Linha = { aluno_id: string; inscrito: boolean; colocacao: string }

/**
 * Lançamento por competição + modalidade (como no sistema original):
 * • "Inscrição": marque quem se inscreveu → soma os pontos de inscrição.
 * • Demais modalidades: só aparecem os inscritos; escolha 1º, 2º ou 3º lugar.
 */
export default function LancarResultados() {
  const { academia, dojoId } = useAcademia()
  const aviso = useAviso()
  const [compId, setCompId] = useState(localStorage.getItem('ranking_comp') ?? '')
  const [modalidade, setModalidade] = useState('inscricao')
  const [linhas, setLinhas] = useState<Record<string, Linha>>({})
  const [inscritos, setInscritos] = useState<Set<string>>(new Set())
  const [busca, setBusca] = useState('')
  const [soInscritos, setSoInscritos] = useState(false)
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

  const { carregando } = useCarregar(async () => {
    if (!compId) return null
    localStorage.setItem('ranking_comp', compId)
    const res = checar(await supabase.from('ranking_resultados').select('aluno_id, modalidade, inscrito, colocacao').eq('competicao_id', compId)) as any[]
    setInscritos(new Set(res.filter((r) => r.modalidade === 'inscricao' && r.inscrito).map((r) => r.aluno_id)))
    const doModo = Object.fromEntries(res.filter((r) => r.modalidade === modalidade).map((r) => [r.aluno_id, { aluno_id: r.aluno_id, inscrito: r.inscrito, colocacao: r.colocacao ?? '' }]))
    setLinhas(doModo); setAlterado(false)
    return true
  }, [compId, modalidade])

  const comp = base?.comps.find((c) => c.id === compId)
  const tipo = comp?.ranking_tipos_competicao
  const ehInscricao = modalidade === 'inscricao'

  const lista = useMemo(() => {
    const b = busca.toLowerCase()
    return (base?.atletas ?? []).filter((a) => {
      if (b && !a.nome.toLowerCase().includes(b)) return false
      if (!ehInscricao && inscritos.size > 0 && !inscritos.has(a.aluno_id)) return false
      if (ehInscricao && soInscritos && !linhas[a.aluno_id]?.inscrito) return false
      return true
    })
  }, [base, busca, ehInscricao, inscritos, soInscritos, linhas])

  const pontos = (l?: Linha) => {
    if (!l || !tipo) return 0
    if (ehInscricao) return l.inscrito ? tipo.pontos_inscricao : 0
    return ({ ouro: tipo.pontos_ouro, prata: tipo.pontos_prata, bronze: tipo.pontos_bronze } as any)[l.colocacao] ?? 0
  }
  const set = (aluno_id: string, campos: Partial<Linha>) => {
    setLinhas((x) => ({ ...x, [aluno_id]: { ...(x[aluno_id] ?? { aluno_id, inscrito: false, colocacao: '' }), ...campos } }))
    setAlterado(true)
  }
  const qtdInscritos = Object.values(linhas).filter((l) => l.inscrito).length

  async function salvar() {
    setSalvando(true)
    try {
      checar(await supabase.rpc('ranking_salvar_resultados', { p_competicao: compId, p_modalidade: modalidade, p_linhas: Object.values(linhas) }))
      aviso.ok('Resultados salvos! O ranking já foi atualizado.')
      setAlterado(false)
      if (ehInscricao) setInscritos(new Set(Object.values(linhas).filter((l) => l.inscrito).map((l) => l.aluno_id)))
    } catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }

  if (!base) return <Carregando />
  if (base.comps.length === 0) return <Cartao className="p-10 text-center text-sm text-stone-500">Cadastre uma competição primeiro (aba Competições).</Cartao>

  return (
    <>
      <Cartao className="mb-4 p-4">
        <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end">
          <Campo rotulo="Competição">
            <Selecao value={compId} onChange={(e) => setCompId(e.target.value)} opcoes={base.comps.map((c) => ({ valor: c.id, rotulo: `${c.nome} — ${data(c.data)}` }))} />
          </Campo>
          <Campo rotulo="Modalidade">
            <Selecao value={modalidade} onChange={(e) => { setModalidade(e.target.value); setSoInscritos(false) }} opcoes={MODALIDADES.map((m) => ({ valor: m.id, rotulo: m.rotulo }))} />
          </Campo>
          <Botao icone={<Save className="size-4" />} carregando={salvando} disabled={!alterado} onClick={salvar}>Salvar resultados</Botao>
        </div>
        {tipo && (
          <p className="mt-3 text-xs text-stone-500">
            <b>{tipo.nome}</b>: inscrição {tipo.pontos_inscricao} pts · ouro {tipo.pontos_ouro} · prata {tipo.pontos_prata} · bronze {tipo.pontos_bronze}
            {!ehInscricao && inscritos.size === 0 && <span className="ml-2 text-amber-700">Nenhum inscrito ainda — lance a "Inscrição" primeiro ou escolha entre todos os atletas.</span>}
          </p>
        )}
      </Cartao>

      <Cartao>
        <div className="flex flex-wrap items-center gap-3 border-b border-stone-100 p-4">
          <div className="relative min-w-52 flex-1">
            <Search className="absolute left-3 top-2.5 size-4 text-stone-400" />
            <Entrada className="pl-9" placeholder="Buscar atleta" value={busca} onChange={(e) => setBusca(e.target.value)} />
          </div>
          {ehInscricao && (
            <>
              <span className="text-sm text-stone-600"><b>{qtdInscritos}</b> inscrito(s)</span>
              <label className="flex items-center gap-2 text-sm text-stone-600">
                <input type="checkbox" className="size-4 accent-brand-600" checked={soInscritos} onChange={(e) => setSoInscritos(e.target.checked)} /> Ver apenas inscritos
              </label>
            </>
          )}
        </div>
        {carregando ? <Carregando /> : (
          <ul className="divide-y divide-stone-100">
            {lista.length === 0 && <li className="px-5 py-10 text-center text-sm text-stone-500">Nenhum atleta.</li>}
            {lista.map((a) => {
              const l = linhas[a.aluno_id]
              return (
                <li key={a.aluno_id} className={`flex flex-wrap items-center gap-3 px-4 py-2.5 ${(ehInscricao ? l?.inscrito : l?.colocacao) ? 'bg-brand-50/60' : ''}`}>
                  {ehInscricao && (
                    <input type="checkbox" className="size-5 accent-brand-600" checked={!!l?.inscrito} onChange={(e) => set(a.aluno_id, { inscrito: e.target.checked })} />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{a.nome}</div>
                    <div className="flex items-center gap-1.5 text-xs text-stone-500">
                      {a.idade} anos · {nomeCategoria(a.categoria)}
                      {a.graduacao_nome && <><span className="ml-1 h-2 w-4 rounded-sm ring-1 ring-black/10" style={{ background: a.graduacao_cor }} />{a.graduacao_nome.replace('Faixa ', '')}</>}
                      {' · '}{a.dojo_nome}
                    </div>
                  </div>
                  {!ehInscricao && (
                    <div className="flex gap-1">
                      {COLOCACOES.map((c) => (
                        <button key={c.id} onClick={() => set(a.aluno_id, { colocacao: l?.colocacao === c.id ? '' : c.id })}
                          className={`rounded-lg border px-2.5 py-1 text-sm transition ${l?.colocacao === c.id ? 'border-brand-600 bg-brand-600 text-white' : 'border-stone-200 bg-white hover:border-brand-300'}`}>
                          {c.emoji} {c.curto}
                        </button>
                      ))}
                    </div>
                  )}
                  <span className="w-16 text-right text-sm font-bold tabular-nums text-brand-700">{pontos(l) ? `+${pontos(l)}` : ''}</span>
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
