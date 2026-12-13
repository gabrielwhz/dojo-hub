import { useMemo, useState } from 'react'
import { Plus, Search, Trophy, Users } from 'lucide-react'
import { checar, supabase } from '../../lib/supabase'
import { useCarregar } from '../../lib/useCarregar'
import { useAcademia } from '../../contexts/Sessao'
import { iniciais, mascaraTelefone } from '../../lib/formato'
import { Botao, Campo, Carregando, Cartao, Entrada, Erro, Modal, Selecao, useAviso } from '../../components/ui'

export default function RankingProfessores() {
  const { academia, dojos, pode } = useAcademia()
  const aviso = useAviso()
  const [ano, setAno] = useState('')
  const [ed, setEd] = useState<any | null>(null)
  const [vinculando, setVinculando] = useState<any | null>(null)

  const { dados, carregando, erro, recarregar } = useCarregar(async () => {
    const ranking = checar(await supabase.rpc('ranking_professores', { p_academy: academia!.id, p_ano: ano ? Number(ano) : null })) as any[]
    const todos = checar(await supabase.from('professores').select('*').eq('academy_id', academia!.id).order('nome')) as any[]
    return { ranking, todos }
  }, [academia?.id, ano])

  async function salvar() {
    try {
      const p = { nome: ed.nome, email: ed.email || null, telefone: ed.telefone || null, dojo_id: ed.dojo_id || null, ativo: ed.ativo }
      if (ed.id) checar(await supabase.from('professores').update(p).eq('id', ed.id))
      else checar(await supabase.from('professores').insert({ ...p, academy_id: academia!.id }))
      aviso.ok('Professor salvo'); setEd(null); recarregar()
    } catch (e) { aviso.erro(e as Error) }
  }

  if (carregando && !dados) return <Carregando />
  if (erro) return <Erro msg={erro} />
  const anoAtual = new Date().getFullYear()
  const inativos = dados!.todos.filter((p) => !p.ativo)

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-stone-500">Soma dos pontos de todos os alunos vinculados a cada professor.</p>
        <div className="flex gap-2">
          <Selecao className="w-44" value={ano} onChange={(e) => setAno(e.target.value)} vazio="Todas as temporadas"
            opcoes={[0, 1, 2, 3].map((n) => ({ valor: String(anoAtual - n), rotulo: String(anoAtual - n) }))} />
          {pode.gerir && <Botao icone={<Plus className="size-4" />} onClick={() => setEd({ nome: '', email: '', telefone: '', dojo_id: '', ativo: true })}>Novo professor</Botao>}
        </div>
      </div>

      {dados!.ranking.length === 0 ? (
        <Cartao className="p-10 text-center">
          <Users className="mx-auto size-9 text-stone-300" />
          <p className="mt-3 font-medium">Nenhum professor cadastrado</p>
          <p className="mt-1 text-sm text-stone-500">Cadastre os professores e vincule os alunos para ver o ranking de professores.</p>
        </Cartao>
      ) : (
        <div className="flex flex-col gap-2">
          {dados!.ranking.map((r) => {
            const pos = Number(r.posicao)
            const prof = dados!.todos.find((p) => p.id === r.professor_id)
            return (
              <div key={r.professor_id} className={`flex items-center gap-4 rounded-xl border p-4 shadow-sm ${pos === 1 ? 'border-amber-300 bg-amber-50' : 'border-stone-200 bg-white'}`}>
                <span className={`w-8 text-center text-xl font-extrabold ${pos === 1 ? 'text-amber-600' : pos === 2 ? 'text-slate-500' : pos === 3 ? 'text-orange-700' : 'text-stone-400'}`}>
                  {pos <= 3 ? <Trophy className="mx-auto size-5" /> : pos}
                </span>
                <div className="flex size-10 items-center justify-center rounded-full border-2 border-brand-200 bg-brand-50 text-sm font-bold text-brand-700">{iniciais(r.nome)}</div>
                <div className="min-w-0 flex-1">
                  <div className="font-bold">{r.nome}</div>
                  <div className="text-xs text-stone-500">{r.dojo_nome ?? 'Todos os dojôs'} · {r.alunos} aluno(s){prof?.telefone ? ` · ${mascaraTelefone(prof.telefone)}` : ''}</div>
                </div>
                <div className="flex items-center gap-1">
                  {pode.ensinar && <Botao tamanho="sm" variante="secundario" icone={<Users className="size-3.5" />} onClick={() => setVinculando(prof)}>Alunos</Botao>}
                  {pode.gerir && <Botao tamanho="sm" variante="fantasma" onClick={() => setEd({ ...prof, dojo_id: prof.dojo_id ?? '' })}>Editar</Botao>}
                </div>
                <div className="w-16 text-right">
                  <div className="text-xl font-extrabold text-brand-700">{r.pontos}</div>
                  <div className="text-[10px] font-bold uppercase tracking-widest text-stone-400">pts</div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {inativos.length > 0 && pode.gerir && (
        <p className="mt-4 text-xs text-stone-500">Inativos: {inativos.map((p) => (
          <button key={p.id} className="mr-2 underline" onClick={() => setEd({ ...p, dojo_id: p.dojo_id ?? '' })}>{p.nome}</button>
        ))}</p>
      )}

      <Modal aberto={!!ed} onFechar={() => setEd(null)} titulo={ed?.id ? 'Editar professor' : 'Novo professor'}
        rodape={<><Botao variante="secundario" onClick={() => setEd(null)}>Cancelar</Botao><Botao onClick={salvar}>Salvar</Botao></>}>
        {ed && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo rotulo="Nome" className="sm:col-span-2"><Entrada value={ed.nome} onChange={(e) => setEd({ ...ed, nome: e.target.value })} placeholder="Ex.: Sensei Carlos" /></Campo>
            <Campo rotulo="E-mail"><Entrada type="email" value={ed.email ?? ''} onChange={(e) => setEd({ ...ed, email: e.target.value })} /></Campo>
            <Campo rotulo="Telefone"><Entrada value={mascaraTelefone(ed.telefone ?? '')} onChange={(e) => setEd({ ...ed, telefone: e.target.value.replace(/\D/g, '') })} /></Campo>
            <Campo rotulo="Dojô principal" className="sm:col-span-2"><Selecao value={ed.dojo_id} vazio="Todos os dojôs" onChange={(e) => setEd({ ...ed, dojo_id: e.target.value })} opcoes={dojos.map((d) => ({ valor: d.id, rotulo: d.nome }))} /></Campo>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-600" checked={ed.ativo} onChange={(e) => setEd({ ...ed, ativo: e.target.checked })} /> Ativo</label>
          </div>
        )}
      </Modal>

      {vinculando && <VincularAlunos professor={vinculando} onFechar={() => { setVinculando(null); recarregar() }} />}
    </>
  )
}

/** Marca quais alunos são orientados por um professor. */
function VincularAlunos({ professor, onFechar }: { professor: any; onFechar: () => void }) {
  const { academia } = useAcademia()
  const aviso = useAviso()
  const [busca, setBusca] = useState('')
  const [marcados, setMarcados] = useState<Set<string> | null>(null)
  const [salvando, setSalvando] = useState(false)

  const { dados, carregando } = useCarregar(async () => {
    const alunos = checar(await supabase.from('v_alunos').select('id, nome, idade, dojo_nome, graduacao_nome').eq('academy_id', academia!.id).eq('status', 'ativo').order('nome')) as any[]
    const vinc = checar(await supabase.from('aluno_professores').select('aluno_id').eq('professor_id', professor.id)) as any[]
    setMarcados(new Set(vinc.map((v) => v.aluno_id)))
    return { alunos, originais: new Set(vinc.map((v) => v.aluno_id as string)) }
  }, [professor.id])

  const lista = useMemo(() => (dados?.alunos ?? []).filter((a) => a.nome.toLowerCase().includes(busca.toLowerCase())), [dados, busca])

  async function salvar() {
    if (!dados || !marcados) return
    setSalvando(true)
    try {
      const novos = [...marcados].filter((id) => !dados.originais.has(id))
      const removidos = [...dados.originais].filter((id) => !marcados.has(id))
      if (novos.length) checar(await supabase.from('aluno_professores').insert(novos.map((aluno_id) => ({ aluno_id, professor_id: professor.id, academy_id: academia!.id }))))
      if (removidos.length) checar(await supabase.from('aluno_professores').delete().eq('professor_id', professor.id).in('aluno_id', removidos))
      aviso.ok('Alunos vinculados'); onFechar()
    } catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }

  return (
    <Modal aberto onFechar={onFechar} titulo={`Alunos de ${professor.nome}`}
      rodape={<><span className="mr-auto text-sm text-stone-500">{marcados?.size ?? 0} selecionado(s)</span><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao><Botao carregando={salvando} onClick={salvar}>Salvar</Botao></>}>
      <div className="relative mb-3">
        <Search className="absolute left-3 top-2.5 size-4 text-stone-400" />
        <Entrada className="pl-9" placeholder="Buscar aluno" value={busca} onChange={(e) => setBusca(e.target.value)} />
      </div>
      {carregando || !marcados ? <Carregando /> : (
        <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200">
          {lista.map((a) => (
            <li key={a.id}>
              <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-stone-50">
                <input type="checkbox" className="size-4 accent-brand-600" checked={marcados.has(a.id)} onChange={(e) => {
                  const n = new Set(marcados); if (e.target.checked) n.add(a.id); else n.delete(a.id); setMarcados(n)
                }} />
                <span className="flex-1 font-medium">{a.nome}</span>
                <span className="text-xs text-stone-500">{a.idade} anos · {a.dojo_nome}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}
