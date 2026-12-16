// Atletas: cadastro (com as categorias que combinam com idade e sexo) e lista.
import { useEffect, useMemo, useState } from 'react'
import { Download, Pencil, Search, Trash2, UserPlus, X } from 'lucide-react'
import { checar, supabase } from '../../lib/supabase'
import { useAcademia } from '../../contexts/Sessao'
import { Botao, Campo, Entrada, Etiqueta, Modal, Selecao, useAviso } from '../../components/ui'
import { AvisoCaixa, usePergunta } from '../../exames/componentes'
import { baixarPDF } from '../../exames/pdf/pdf'
import { catCompativel, faixaIdade, fmtDatas, norm } from '../../shiai/comum'
import { catById, ChipPcdC, MODC, nomeCat, SEXOC, type AtletaC, type Cat } from './comum'
import type { CtxCamp } from './Campeonato'

type Mod = 'kata' | 'kumite'
type Form = { nome: string; idade: string; sexo: 'M' | 'F'; graduacao: string; equipe: string; pcd: boolean; pcd_descricao: string; m_kata: boolean; m_kumite: boolean; cat_kata: string; cat_kumite: string; aluno_id: string | null }
const chaveEquipe = (uid: string) => `equipe:${uid}`
const lerEquipe = (uid: string) => { try { return localStorage.getItem(chaveEquipe(uid)) || '' } catch { return '' } }

export default function CampAtletas({ c }: { c: CtxCamp }) {
  const { D } = c
  const { academia } = useAcademia()
  const aviso = useAviso()
  const [janela, perguntar] = usePergunta()
  const dono = D.papel === 'dono'
  const trava = D.comp.status !== 'inscricoes'
  const semCats = !D.cats.length
  const vazio = (manter?: Partial<Form>): Form => ({ nome: '', idade: '', sexo: 'M', graduacao: '', equipe: lerEquipe(D.me) || academia?.nome || '', pcd: false, pcd_descricao: '', m_kata: false, m_kumite: false, cat_kata: '', cat_kumite: '', aluno_id: null, ...manter })
  const [f, setF] = useState<Form>(vazio())
  const [edit, setEdit] = useState<string | null>(null)
  const [busca, setBusca] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [alunos, setAlunos] = useState(false)
  const set = (p: Partial<Form>) => setF((x) => auto({ ...x, ...p }, x))

  /** Categorias que combinam com idade/sexo (como no original). */
  function opcoes(m: Mod, form: Form) {
    const idade = form.idade === '' ? null : parseInt(form.idade, 10)
    const cats = D.cats.filter((x) => x.modalidade === m && !!x.pcd === form.pcd)
    const ok = cats.filter((x) => catCompativel(x, idade, form.sexo))
    return { ok, outras: cats.filter((x) => !ok.includes(x)), total: cats.length }
  }
  /** Ao mudar idade, sexo ou PCD, escolhe sozinho a primeira categoria que combina. */
  function auto(n: Form, antes: Form): Form {
    const mudou = n.idade !== antes.idade || n.sexo !== antes.sexo || n.pcd !== antes.pcd || n.m_kata !== antes.m_kata || n.m_kumite !== antes.m_kumite
    if (!mudou) return n
    const r = { ...n }
    for (const m of ['kata', 'kumite'] as Mod[]) {
      if (!r[`m_${m}`]) continue
      const { ok, outras } = opcoes(m, r)
      const atual = r[`cat_${m}`]
      if (!ok.some((x) => x.id === atual) && !(outras.some((x) => x.id === atual) && edit)) r[`cat_${m}`] = ok[0]?.id ?? ''
    }
    return r
  }

  function editar(a: AtletaC) {
    const cat = (m: Mod) => a.categorias.map((id) => catById(D, id)).find((x) => x?.modalidade === m)
    setEdit(a.id)
    setF({ nome: a.nome, idade: a.idade != null ? String(a.idade) : '', sexo: a.sexo, graduacao: a.graduacao ?? '', equipe: a.equipe ?? '', pcd: a.pcd, pcd_descricao: a.pcd_descricao ?? '',
      m_kata: !!cat('kata'), m_kumite: !!cat('kumite'), cat_kata: cat('kata')?.id ?? '', cat_kumite: cat('kumite')?.id ?? '', aluno_id: a.aluno_id })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  function limpar() { setEdit(null); setF((x) => vazio({ equipe: x.equipe, sexo: x.sexo, m_kata: x.m_kata, m_kumite: x.m_kumite })) }

  async function salvar() {
    const nome = f.nome.trim().replace(/\s+/g, ' ')
    const idade = f.idade === '' ? null : parseInt(f.idade, 10)
    if (!nome) return aviso.erro('Escreva o nome do atleta.')
    if (idade == null || idade < 1 || idade > 120) return aviso.erro('Informe a idade do atleta.')
    if (f.pcd && !f.pcd_descricao.trim()) return aviso.erro('Descreva a deficiência ou condição do atleta PCD.')
    const categorias: string[] = []
    for (const m of ['kata', 'kumite'] as Mod[]) {
      if (!f[`m_${m}`]) continue
      if (!f[`cat_${m}`]) return aviso.erro(`Escolha a categoria de ${MODC[m]}.`)
      categorias.push(f[`cat_${m}`])
    }
    if (!categorias.length) return aviso.erro('Marque Kata, Kumitê ou os dois.')
    try { localStorage.setItem(chaveEquipe(D.me), f.equipe.trim()) } catch { /* sem armazenamento */ }
    const graduacao = f.graduacao.trim() || null
    if (!edit) {
      const ex = D.atletas.find((x) => norm(x.nome) === norm(nome) && x.sexo === f.sexo && x.idade === idade && norm(x.graduacao) === norm(graduacao))
      if (ex && !!ex.pcd !== f.pcd) return aviso.erro(`${ex.nome} já está cadastrado(a) ${ex.pcd ? 'como PCD' : 'sem a opção PCD'}. Use o botão de editar no cadastro existente.`)
      if (ex) {
        const tem = new Set(ex.categorias.map((id) => catById(D, id)?.modalidade).filter(Boolean))
        const novas = categorias.filter((id) => !tem.has(catById(D, id)!.modalidade))
        if (!novas.length) return aviso.erro(`${ex.nome} já está cadastrado(a) nessa modalidade.`)
        const nomes = novas.map((id) => MODC[catById(D, id)!.modalidade]).join(' e ')
        if (!(await perguntar({ titulo: 'Atleta já cadastrado', ok: `Adicionar ${nomes}`, texto: <><b>{ex.nome}</b> já está cadastrado(a). Adicionar {nomes} a esse mesmo cadastro?</> }))) return
        const { error } = await supabase.from('camp_atletas').update({ categorias: [...ex.categorias, ...novas] }).eq('id', ex.id)
        if (error) return aviso.erro(error.message)
        aviso.ok(`${nomes} adicionado ao cadastro de ${ex.nome}.`); limpar(); return c.recarregar()
      }
    }
    const row = { nome, idade, sexo: f.sexo, graduacao, equipe: f.equipe.trim() || null, categorias, pcd: f.pcd, pcd_descricao: f.pcd ? f.pcd_descricao.trim() : null, aluno_id: f.aluno_id }
    setSalvando(true)
    try {
      if (edit) checar(await supabase.from('camp_atletas').update(row).eq('id', edit))
      else checar(await supabase.from('camp_atletas').insert({ ...row, competicao_id: D.comp.id, created_by: D.me }))
      aviso.ok(edit ? 'Alterações salvas.' : `${nome} cadastrado(a).`)
      limpar(); await c.recarregar()
    } catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }
  async function remover(a: AtletaC) {
    if (!(await perguntar({ titulo: 'Remover atleta', ok: 'Remover', perigo: true, texto: <>Remover <b>{a.nome}</b> da competição?</> }))) return
    const { error } = await supabase.from('camp_atletas').delete().eq('id', a.id)
    if (error) return aviso.erro(error.message)
    if (edit === a.id) limpar()
    aviso.ok('Atleta removido.'); await c.recarregar()
  }
  const cs = (a: AtletaC) => a.categorias.map((id) => catById(D, id)).filter(Boolean) as Cat[]
  const q = norm(busca)
  const lista = D.atletas.filter((a) => !q || norm([a.nome, a.equipe, a.graduacao, a.pcd ? `pcd ${a.pcd_descricao || ''}` : '', ...cs(a).map(nomeCat)].join(' ')).includes(q))

  function pdf() {
    if (!D.atletas.length) return aviso.erro('Não há atletas para a tabela.')
    baixarPDF({
      titulo: D.comp.nome, subtitulo: [fmtDatas(D.comp.datas), D.comp.local].filter(Boolean).join(' - '),
      resumo: `Lista de atletas — ${D.atletas.length} atleta(s) — ${new Date().toLocaleDateString('pt-BR')}`, arquivo: `Atletas - ${D.comp.nome}`,
      secoes: [{
        colunas: ['Nº', 'Nome', 'Idade', 'Faixa', 'Equipe', 'Categorias'],
        linhas: D.atletas.map((a, i) => [i + 1, a.nome + (a.pcd ? ` (PCD${a.pcd_descricao ? ': ' + a.pcd_descricao : ''})` : ''), a.idade ?? '', a.graduacao || '', a.equipe || '',
          cs(a).map((x) => `${MODC[x.modalidade]}: ${x.codigo}. ${nomeCat(x)}`).join(' / ')]),
        estilos: { 0: { cellWidth: 9 }, 2: { halign: 'center' } },
      }],
    }).catch((e: Error) => aviso.erro(e))
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,26rem)_1fr] lg:items-start">
      {janela}
      <section className="space-y-4 rounded-xl border border-stone-200 bg-white p-5 shadow-sm lg:sticky lg:top-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold text-stone-800">{edit ? 'Editar atleta' : 'Cadastrar atleta'}</h2>
          {!edit && !trava && !semCats && <Botao variante="secundario" tamanho="sm" icone={<UserPlus className="size-3.5" />} onClick={() => setAlunos(true)}>Aluno da academia</Botao>}
        </div>
        {trava && <AvisoCaixa>As inscrições estão trancadas porque a competição já foi iniciada.</AvisoCaixa>}
        {semCats && !trava && <AvisoCaixa>{dono ? 'Esta competição ainda não tem categorias. Crie as categorias antes de cadastrar atletas.' : 'O organizador ainda não criou as categorias desta competição. Volte mais tarde.'}</AvisoCaixa>}
        {f.aluno_id && <div className="flex items-center justify-between rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800"><span>Dados puxados da ficha do aluno.</span><button aria-label="Desvincular aluno" onClick={() => set({ aluno_id: null })}><X className="size-3.5" /></button></div>}
        <fieldset disabled={trava || semCats} className="space-y-4">
          <Campo rotulo="Nome completo"><Entrada maxLength={120} autoComplete="off" value={f.nome} onChange={(e) => set({ nome: e.target.value })} /></Campo>
          <div className="grid grid-cols-2 gap-3">
            <Campo rotulo="Idade"><Entrada type="number" min={1} max={120} inputMode="numeric" value={f.idade} onChange={(e) => set({ idade: e.target.value })} /></Campo>
            <Campo rotulo="Sexo">
              <div className="inline-flex w-full rounded-lg border border-stone-300 p-0.5 text-sm">
                {(['M', 'F'] as const).map((s) => <button key={s} type="button" className={`flex-1 rounded-md px-2 py-1.5 font-medium ${f.sexo === s ? 'bg-brand-600 text-white' : 'text-stone-600'}`} onClick={() => set({ sexo: s })}>{SEXOC[s]}</button>)}
              </div>
            </Campo>
          </div>
          <Campo rotulo="Graduação (faixa)"><Entrada maxLength={40} placeholder="Ex.: Verde" value={f.graduacao} onChange={(e) => set({ graduacao: e.target.value })} /></Campo>
          <Campo rotulo="Equipe ou academia"><Entrada maxLength={80} value={f.equipe} onChange={(e) => set({ equipe: e.target.value })} /></Campo>
          <label className="flex items-center gap-3 rounded-lg bg-stone-50 p-3 text-sm"><input type="checkbox" className="size-4 accent-brand-600" checked={f.pcd} onChange={(e) => set({ pcd: e.target.checked })} /><b>Atleta PCD</b></label>
          {f.pcd && <Campo rotulo="Qual a deficiência ou condição?"><Entrada maxLength={120} placeholder="Ex.: deficiência visual" value={f.pcd_descricao} onChange={(e) => set({ pcd_descricao: e.target.value })} /></Campo>}
          <div className="space-y-3">
            <span className="block text-sm font-medium text-stone-700">Modalidades e categorias</span>
            {(['kata', 'kumite'] as Mod[]).map((m) => {
              const { ok, outras, total } = opcoes(m, f)
              const op = (x: Cat) => <option key={x.id} value={x.id}>{x.codigo}. {nomeCat(x)} — {SEXOC[x.sexo]}, {faixaIdade(x)}{x.faixas ? `, ${x.faixas}` : ''}</option>
              return (
                <div key={m} className="rounded-lg border border-stone-200 p-3">
                  <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" className="accent-brand-600" checked={f[`m_${m}`]} onChange={(e) => set({ [`m_${m}`]: e.target.checked } as Partial<Form>)} /> {MODC[m]}</label>
                  {f[`m_${m}`] && (
                    <div className="mt-2">
                      <select value={f[`cat_${m}`]} onChange={(e) => set({ [`cat_${m}`]: e.target.value } as Partial<Form>)} className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-brand-500">
                        <option value="">Escolha a categoria…</option>
                        {ok.length > 0 && <optgroup label="Combinam com a idade e o sexo">{ok.map(op)}</optgroup>}
                        {outras.length > 0 && <optgroup label={`Outras categorias de ${MODC[m]}`}>{outras.map(op)}</optgroup>}
                      </select>
                      <p className="mt-1 text-xs text-stone-500">{!total ? (f.pcd ? `Não há categorias PCD de ${MODC[m]}. Fale com o organizador.` : `Ainda não há categorias de ${MODC[m]}.`)
                        : ok.length > 1 ? `${ok.length} categorias combinam com este atleta. Confira a faixa.`
                          : ok.length ? '' : 'Nenhuma categoria combina com a idade e o sexo. Escolha em “Outras” ou fale com o organizador.'}</p>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          <div className="flex gap-2"><Botao carregando={salvando} onClick={salvar}>{edit ? 'Salvar alterações' : 'Cadastrar atleta'}</Botao>{edit && <Botao variante="secundario" onClick={limpar}>Cancelar edição</Botao>}</div>
        </fieldset>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="flex-1 text-lg font-semibold text-stone-800">{dono ? 'Atletas inscritos' : 'Atletas que você cadastrou'} <span className="text-stone-400">({D.atletas.length})</span></h2>
          {dono && <Botao variante="secundario" tamanho="sm" icone={<Download className="size-3.5" />} onClick={pdf}>Tabela de atletas (PDF)</Botao>}
        </div>
        <div className="relative"><Search className="absolute left-3 top-2.5 size-4 text-stone-400" /><Entrada className="pl-9" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por nome, equipe ou categoria" /></div>
        {!D.atletas.length ? <p className="rounded-xl border border-dashed border-stone-300 bg-white p-6 text-center text-sm text-stone-500">{dono ? 'Nenhum atleta inscrito ainda. Cadastre pelo formulário ou chame professores na aba Equipe.' : 'Você ainda não cadastrou atletas. Use o formulário para inscrever o primeiro.'}</p>
          : !lista.length ? <p className="text-sm text-stone-500">Nenhum atleta encontrado para “{busca}”.</p> : (
            <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white shadow-sm">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500"><th className="px-3 py-2">Nome</th><th className="px-3 py-2">Idade</th><th className="px-3 py-2">Faixa</th><th className="px-3 py-2">Equipe</th><th className="px-3 py-2">Categorias</th>{dono && <th className="px-3 py-2">Cadastrado por</th>}<th /></tr></thead>
                <tbody className="divide-y divide-stone-100">
                  {lista.map((a) => (
                    <tr key={a.id}>
                      <td className="px-3 py-2"><b>{a.nome}</b> {a.pcd && <ChipPcdC />} {a.aluno_id && <Etiqueta cor="verde">Aluno</Etiqueta>}{a.pcd && a.pcd_descricao && <div className="text-xs text-stone-500">{a.pcd_descricao}</div>}</td>
                      <td className="whitespace-nowrap px-3 py-2">{a.idade ?? ''} <span className="text-stone-400">{a.sexo === 'F' ? 'Fem.' : 'Masc.'}</span></td>
                      <td className="px-3 py-2">{a.graduacao || ''}</td><td className="px-3 py-2">{a.equipe || ''}</td>
                      <td className="px-3 py-2"><div className="flex flex-wrap gap-1">{cs(a).map((x) => <Etiqueta key={x.id} cor={x.modalidade === 'kata' ? 'azul' : 'vermelho'}>{MODC[x.modalidade]}: {x.codigo}. {nomeCat(x)}</Etiqueta>)}{!cs(a).length && <span className="text-stone-400">Nenhuma</span>}</div></td>
                      {dono && <td className="px-3 py-2 text-stone-500">{a.created_by === D.me ? 'Você' : a.cadastrado_por_nome || ''}</td>}
                      <td className="whitespace-nowrap px-3 py-2 text-right">{!trava && <>
                        <button className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label={`Editar ${a.nome}`} onClick={() => editar(a)}><Pencil className="size-4" /></button>
                        <button className="rounded-md p-1.5 text-stone-400 hover:bg-red-50 hover:text-red-600" aria-label={`Remover ${a.nome}`} onClick={() => remover(a)}><Trash2 className="size-4" /></button>
                      </>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </section>
      {alunos && <ModalAluno c={c} onEscolher={(p) => { setEdit(null); setF((x) => auto({ ...vazio({ equipe: x.equipe }), ...p }, vazio({ equipe: x.equipe }))); setAlunos(false) }} onFechar={() => setAlunos(false)} />}
    </div>
  )
}

type AlunoV = { id: string; nome: string; idade: number | null; sexo: 'M' | 'F' | null; graduacao_nome: string | null; dojo_nome: string; status: string }
function ModalAluno({ c, onEscolher, onFechar }: { c: CtxCamp; onEscolher: (p: Partial<Form>) => void; onFechar: () => void }) {
  const { academia } = useAcademia()
  const [alunos, setAlunos] = useState<AlunoV[] | null>(null)
  const [busca, setBusca] = useState('')
  useEffect(() => {
    supabase.from('v_alunos').select('id, nome, idade, sexo, graduacao_nome, dojo_nome, status').eq('academy_id', academia!.id).eq('status', 'ativo').order('nome')
      .then((r) => setAlunos((r.data ?? []) as AlunoV[]))
  }, [academia?.id])
  const ja = useMemo(() => new Set(c.D.atletas.map((a) => a.aluno_id).filter(Boolean)), [c.D.atletas])
  const q = norm(busca)
  const lista = (alunos ?? []).filter((a) => !ja.has(a.id) && (!q || norm(a.nome).includes(q)))
  return (
    <Modal aberto onFechar={onFechar} titulo="Inscrever aluno da academia" largura="max-w-xl">
      <div className="space-y-3">
        <p className="text-xs text-stone-500">Escolha o aluno: nome, idade, sexo e faixa vêm da ficha dele. Depois é só marcar as modalidades e as categorias.</p>
        <div className="relative"><Search className="absolute left-3 top-2.5 size-4 text-stone-400" /><Entrada className="pl-9" autoFocus value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar aluno" /></div>
        {alunos == null ? <p className="py-4 text-center text-sm text-stone-500">Carregando…</p> : !lista.length ? <p className="py-4 text-center text-sm text-stone-500">Nenhum aluno para inscrever.</p> : (
          <ul className="max-h-80 divide-y divide-stone-100 overflow-y-auto rounded-lg border border-stone-200">
            {lista.map((a) => (
              <li key={a.id}><button className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-stone-50"
                onClick={() => onEscolher({ aluno_id: a.id, nome: a.nome, idade: a.idade != null ? String(a.idade) : '', sexo: a.sexo === 'F' ? 'F' : 'M', graduacao: (a.graduacao_nome || '').replace(/^faixa\s+/i, '') })}>
                <span className="min-w-0 flex-1"><b className="text-sm">{a.nome}</b><span className="block text-xs text-stone-500">{[a.idade != null ? `${a.idade} anos` : '', a.graduacao_nome, a.dojo_nome].filter(Boolean).join(' · ')}</span></span>
              </button></li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  )
}

void Selecao
