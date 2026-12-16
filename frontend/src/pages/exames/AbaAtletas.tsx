// Atletas do exame: alunos da academia (importados com um clique) ou avulsos.
import { useEffect, useMemo, useState } from 'react'
import { ClipboardPaste, Download, Pencil, Plus, Search, Trash2, UserPlus } from 'lucide-react'
import { checar, supabase } from '../../lib/supabase'
import { useAcademia } from '../../contexts/Sessao'
import { AreaTexto, Botao, Campo, Entrada, Etiqueta, Modal, Selecao, useAviso } from '../../components/ui'
import { CampoNota, ChipPcd, FaixaTag, usePergunta } from '../../exames/componentes'
import { baixarPDF } from '../../exames/pdf/pdf'
import {
  bateriaDe, baseFaixa, cmpAtletaCom, faixaDe, fmtDataLonga, fmtNota, lerNota, mesaDe, norm, type Atleta, type DadosExame,
} from '../../exames/util'
import type { CtxExame } from './Exame'

const meuNome = (X: DadosExame) => X.membros.find((m) => m.user_id === X.me)?.nome ?? ''
const podeEditar = (X: DadosExame, a: Atleta) => X.mestre || a.created_by === X.me

type Form = { nome: string; idade: string; graduacao: string; teorica: string; professor: string; pcd: boolean; pcd_obs: string }

export default function AbaAtletas({ c }: { c: CtxExame }) {
  const { X } = c
  const aviso = useAviso()
  const [janela, perguntar] = usePergunta()
  const [busca, setBusca] = useState('')
  const [meus, setMeus] = useState(!X.mestre)
  const [edit, setEdit] = useState<string | null>(null)
  const [ult, setUlt] = useState({ professor: meuNome(X), graduacao: '' })
  const vazio = (): Form => ({ nome: '', idade: '', graduacao: ult.graduacao, teorica: '', professor: ult.professor, pcd: false, pcd_obs: '' })
  const [f, setF] = useState<Form>(vazio())
  const [salvando, setSalvando] = useState(false)
  const [importarAlunos, setImportarAlunos] = useState(false)
  const [importarLista, setImportarLista] = useState(false)
  const set = (p: Partial<Form>) => setF((x) => ({ ...x, ...p }))
  const faixas = X.faixas.filter((x) => x.ativo !== false)

  const base = meus ? X.atletas.filter((a) => a.created_by === X.me) : X.atletas
  const q = norm(busca)
  const lista = base.filter((a) => !q || norm(a.nome).includes(q) || norm(a.professor_nome).includes(q) || norm(a.graduacao).includes(q))

  function editar(a: Atleta) {
    setEdit(a.id)
    setF({ nome: a.nome, idade: a.idade != null ? String(a.idade) : '', graduacao: a.graduacao ?? '', teorica: fmtNota(a.nota_teorica), professor: a.professor_nome ?? '', pcd: a.pcd, pcd_obs: a.pcd_obs ?? '' })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  function cancelar() { setEdit(null); setF(vazio()) }

  async function salvar() {
    const nome = f.nome.trim().replace(/\s+/g, ' ')
    const idade = f.idade === '' ? null : parseInt(f.idade, 10)
    const teorica = lerNota(f.teorica)
    const professor = f.professor.trim()
    if (!nome) return aviso.erro('Escreva o nome completo do atleta.')
    if (idade == null || isNaN(idade) || idade < 0 || idade > 120) return aviso.erro('Informe a idade do atleta.')
    if (!f.graduacao) return aviso.erro('Selecione a graduação atual do atleta.')
    if (Number.isNaN(teorica)) return aviso.erro('A nota da prova teórica precisa ser de 0 a 10 (pode deixar em branco).')
    if (!professor) return aviso.erro('Informe o nome do professor.')
    const dados = { nome, idade, graduacao: f.graduacao, nota_teorica: teorica, professor_nome: professor, pcd: f.pcd, pcd_obs: f.pcd ? f.pcd_obs.trim() || null : null }
    setSalvando(true)
    try {
      if (edit) {
        checar(await supabase.from('exame_atletas').update(dados).eq('id', edit))
        aviso.ok('Atleta atualizado.')
      } else {
        checar(await supabase.from('exame_atletas').insert({ ...dados, exame_id: X.ex.id, created_by: X.me }))
        setUlt({ professor, graduacao: f.graduacao })
        aviso.ok(`${nome} cadastrado.`)
      }
      setEdit(null)
      setF({ nome: '', idade: '', graduacao: f.graduacao, teorica: '', professor, pcd: false, pcd_obs: '' })
      await c.atualizar()
    } catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }

  async function remover(a: Atleta) {
    const extra = a.bateria_id ? ' Ele sai da bateria e as notas dele são apagadas.' : ''
    if (!(await perguntar({ titulo: 'Remover atleta', texto: <>Remover <b>{a.nome}</b> do exame?{extra}</>, ok: 'Remover', perigo: true }))) return
    const { error } = await supabase.from('exame_atletas').delete().eq('id', a.id)
    if (error) return aviso.erro(error.message)
    if (edit === a.id) cancelar()
    aviso.ok('Atleta removido.')
    await c.atualizar()
  }

  const onde = (a: Atleta) => {
    const b = bateriaDe(X, a.bateria_id), m = mesaDe(X, a.mesa_id)
    return b ? `${b.nome}${m ? ` · Grupo ${m.numero}` : ''}` : 'Sem bateria'
  }
  function pdf() {
    if (!lista.length) return aviso.erro('Não há atletas na lista para gerar o PDF.')
    return baixarPDF({
      titulo: X.ex.nome,
      subtitulo: [X.ex.data ? fmtDataLonga(X.ex.data) : '', X.ex.local, meus ? `Atletas de ${meuNome(X)}` : 'Todos os atletas'].filter(Boolean).join(' - '),
      resumo: `${lista.length} atleta(s)`, arquivo: `Atletas - ${X.ex.nome}`,
      secoes: [{
        colunas: ['#', 'Nome', 'Idade', 'Faixa', 'Nota Teórica', 'Professor', 'Bateria'],
        linhas: lista.map((a, i) => [i + 1, a.nome, a.idade ?? '-', a.graduacao || '-', a.nota_teorica != null ? fmtNota(a.nota_teorica) : '-', a.professor_nome || '-', onde(a).replace(' · ', ' - ')]),
        estilos: { 0: { cellWidth: 9 }, 2: { halign: 'center' }, 4: { halign: 'center' } },
      }],
    }).catch((e: Error) => aviso.erro(e))
  }

  const opcoesFaixa = faixas.map((x) => ({ valor: x.nome, rotulo: x.nome }))
  if (f.graduacao && !faixaDe(faixas, f.graduacao)) opcoesFaixa.push({ valor: f.graduacao, rotulo: f.graduacao })

  return (
    <div className="space-y-5">
      {janela}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="text-xl font-bold text-stone-900">Atletas</h2>
          <p className="text-sm text-stone-500">{X.mestre ? 'Todos os atletas do exame.' : 'Cadastre seus alunos. Todos os professores veem a lista.'}</p></div>
        <Botao icone={<UserPlus className="size-4" />} onClick={() => setImportarAlunos(true)}>Adicionar alunos da academia</Botao>
      </div>

      <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
        <h3 className="mb-3 font-semibold text-stone-800">{edit ? 'Editar atleta' : 'Cadastrar atleta de fora'}</h3>
        {!edit && <p className="-mt-2 mb-3 text-xs text-stone-500">Para alunos da academia, use <b>Adicionar alunos da academia</b>: nome, idade e faixa já vêm preenchidos e, se ele for aprovado, a faixa nova vai para a ficha dele.</p>}
        <div className="space-y-4">
          <Campo rotulo="Nome completo"><Entrada value={f.nome} maxLength={120} onChange={(e) => set({ nome: e.target.value })} /></Campo>
          <div className="grid gap-4 sm:grid-cols-3">
            <Campo rotulo="Idade"><Entrada type="number" min={0} max={120} inputMode="numeric" value={f.idade} onChange={(e) => set({ idade: e.target.value })} /></Campo>
            <Campo rotulo="Graduação atual"><Selecao value={f.graduacao} vazio="Selecione…" opcoes={opcoesFaixa} onChange={(e) => set({ graduacao: e.target.value })} /></Campo>
            <Campo rotulo="Nota da prova teórica"><CampoNota valor={f.teorica} placeholder="0 a 10" className="!text-left !text-sm !font-normal" onChange={(t) => set({ teorica: t })} /></Campo>
          </div>
          <div className="rounded-lg bg-stone-50 p-3">
            <label className="flex cursor-pointer items-center gap-3">
              <input type="checkbox" className="size-4 accent-brand-600" checked={f.pcd} onChange={(e) => set({ pcd: e.target.checked })} />
              <span className="text-sm"><b>PCD</b> <small className="text-stone-500">Pessoa com deficiência</small></span>
            </label>
            {f.pcd && <Campo rotulo="Observação (opcional)" className="mt-3">
              <AreaTexto rows={3} maxLength={500} value={f.pcd_obs} placeholder="Ex.: adaptações ou cuidados durante o exame" onChange={(e) => set({ pcd_obs: e.target.value })} />
            </Campo>}
          </div>
          <Campo rotulo="Professor"><Entrada value={f.professor} maxLength={120} onChange={(e) => set({ professor: e.target.value })} /></Campo>
          <div className="flex gap-2">
            <Botao carregando={salvando} icone={edit ? undefined : <Plus className="size-4" />} onClick={salvar}>{edit ? 'Salvar alterações' : 'Cadastrar atleta'}</Botao>
            {edit && <Botao variante="secundario" onClick={cancelar}>Cancelar</Botao>}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h3 className="flex-1 font-semibold text-stone-800">{meus ? 'Meus atletas' : 'Atletas'} ({base.length})</h3>
          <div className="inline-flex rounded-lg border border-stone-200 p-0.5 text-xs">
            {[['Todos', false], ['Meus', true]].map(([t, v]) => (
              <button key={String(t)} className={`rounded-md px-3 py-1 font-medium ${meus === v ? 'bg-brand-600 text-white' : 'text-stone-600'}`} onClick={() => setMeus(v as boolean)}>{t}</button>
            ))}
          </div>
          <Botao variante="secundario" tamanho="sm" icone={<ClipboardPaste className="size-3.5" />} onClick={() => setImportarLista(true)}>Importar lista</Botao>
          <Botao variante="secundario" tamanho="sm" icone={<Download className="size-3.5" />} onClick={pdf}>Baixar PDF</Botao>
        </div>
        <div className="relative mb-3">
          <Search className="absolute left-3 top-2.5 size-4 text-stone-400" />
          <Entrada className="pl-9" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por nome, professor ou faixa" />
        </div>
        {!base.length ? <p className="py-6 text-center text-sm text-stone-500">{meus ? 'Você ainda não cadastrou atletas neste exame.' : 'Nenhum atleta cadastrado ainda.'}</p>
          : !lista.length ? <p className="py-6 text-center text-sm text-stone-500">Nenhum atleta encontrado.</p>
            : (
              <ul className="divide-y divide-stone-100">
                {lista.map((a) => (
                  <li key={a.id} className="flex items-start gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                        <b className="text-stone-900">{a.nome}</b>
                        <span className="text-stone-300">·</span><span className="text-stone-600">{a.idade != null ? `${a.idade} anos` : 'idade ?'}</span>
                        <span className="text-stone-300">·</span><FaixaTag X={X} g={a.graduacao} />
                        <span className="text-stone-300">·</span><span className="text-stone-600" title="Nota teórica">{a.nota_teorica != null ? fmtNota(a.nota_teorica) : 'sem nota'}</span>
                        {a.pcd && <ChipPcd obs={a.pcd_obs} />}
                        {a.faltou && <Etiqueta cor="vermelho">Ausente</Etiqueta>}
                        {a.aluno_id && <Etiqueta cor="verde">Aluno</Etiqueta>}
                      </div>
                      <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-stone-500"><span>Prof. {a.professor_nome || '—'}</span><span>{onde(a)}</span></div>
                      {a.pcd && a.pcd_obs && <p className="mt-1 rounded bg-sky-50 px-2 py-1 text-xs text-sky-900">{a.pcd_obs}</p>}
                    </div>
                    {podeEditar(X, a) && (
                      <div className="flex gap-1">
                        <button className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label={`Editar ${a.nome}`} onClick={() => editar(a)}><Pencil className="size-4" /></button>
                        <button className="rounded-md p-1.5 text-stone-400 hover:bg-red-50 hover:text-red-600" aria-label={`Remover ${a.nome}`} onClick={() => remover(a)}><Trash2 className="size-4" /></button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
      </div>
      {importarAlunos && <ModalAlunos c={c} onFechar={() => setImportarAlunos(false)} />}
      {importarLista && <ModalLista c={c} professorPadrao={ult.professor} onFechar={() => setImportarLista(false)} />}
    </div>
  )
}

// ---------------------------------------------------------------- alunos da academia
type AlunoV = { id: string; nome: string; idade: number | null; graduacao_nome: string | null; dojo_id: string; dojo_nome: string; status: string }

function ModalAlunos({ c, onFechar }: { c: CtxExame; onFechar: () => void }) {
  const { X } = c
  const { academia, dojos } = useAcademia()
  const aviso = useAviso()
  const [alunos, setAlunos] = useState<AlunoV[] | null>(null)
  const [busca, setBusca] = useState('')
  const [dojo, setDojo] = useState('')
  const [marcados, setMarcados] = useState<string[]>([])
  const [professor, setProfessor] = useState(meuNome(X))
  const [salvando, setSalvando] = useState(false)
  const ja = useMemo(() => new Set(X.atletas.map((a) => a.aluno_id).filter(Boolean)), [X.atletas])

  useEffect(() => {
    supabase.from('v_alunos').select('id, nome, idade, graduacao_nome, dojo_id, dojo_nome, status').eq('academy_id', academia!.id).eq('status', 'ativo')
      .then((r) => setAlunos((r.data ?? []) as AlunoV[]))
  }, [academia?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const cmp = cmpAtletaCom(X.faixas)
  const q = norm(busca)
  const lista = (alunos ?? []).filter((a) => !ja.has(a.id) && (!dojo || a.dojo_id === dojo) && (!q || norm(a.nome).includes(q) || norm(a.graduacao_nome).includes(q)))
    .sort((a, b) => cmp({ nome: a.nome, idade: a.idade, graduacao: a.graduacao_nome }, { nome: b.nome, idade: b.idade, graduacao: b.graduacao_nome }))
  const todosMarcados = lista.length > 0 && lista.every((a) => marcados.includes(a.id))

  async function adicionar() {
    const sel = (alunos ?? []).filter((a) => marcados.includes(a.id))
    if (!sel.length) return aviso.erro('Marque pelo menos um aluno.')
    if (!professor.trim()) return aviso.erro('Informe o nome do professor.')
    setSalvando(true)
    try {
      checar(await supabase.from('exame_atletas').insert(sel.map((a) => ({
        exame_id: X.ex.id, created_by: X.me, aluno_id: a.id, nome: a.nome, idade: a.idade, graduacao: a.graduacao_nome, professor_nome: professor.trim(),
      }))))
      aviso.ok(`${sel.length} aluno(s) adicionado(s) ao exame.`)
      await c.atualizar()
      onFechar()
    } catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }

  return (
    <Modal aberto onFechar={onFechar} titulo="Adicionar alunos da academia" largura="max-w-3xl"
      rodape={<>
        <span className="mr-auto self-center text-sm text-stone-500">{marcados.length} selecionado(s)</span>
        <Botao variante="secundario" onClick={onFechar}>Cancelar</Botao>
        <Botao carregando={salvando} onClick={adicionar}>Adicionar</Botao>
      </>}>
      <div className="space-y-3">
        <p className="text-xs text-stone-500">Nome, idade e faixa vêm da ficha do aluno. A nota teórica você lança depois, editando o atleta. Aparecem só alunos ativos que ainda não estão no exame.</p>
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-48 flex-1">
            <Search className="absolute left-3 top-2.5 size-4 text-stone-400" />
            <Entrada className="pl-9" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por nome ou faixa" />
          </div>
          {dojos.length > 1 && <Selecao className="w-auto" value={dojo} onChange={(e) => setDojo(e.target.value)} vazio="Todos os dojôs" opcoes={dojos.map((d) => ({ valor: d.id, rotulo: d.nome }))} />}
        </div>
        {alunos == null ? <p className="py-6 text-center text-sm text-stone-500">Carregando…</p> : !lista.length ? <p className="py-6 text-center text-sm text-stone-500">Nenhum aluno para adicionar.</p> : (
          <div className="rounded-lg border border-stone-200">
            <label className="flex items-center gap-3 border-b border-stone-100 bg-stone-50 px-3 py-2 text-xs font-medium text-stone-600">
              <input type="checkbox" className="accent-brand-600" checked={todosMarcados}
                onChange={(e) => setMarcados(e.target.checked ? [...new Set([...marcados, ...lista.map((a) => a.id)])] : marcados.filter((id) => !lista.some((a) => a.id === id)))} />
              Marcar todos da lista ({lista.length})
            </label>
            <ul className="max-h-80 divide-y divide-stone-100 overflow-y-auto">
              {lista.map((a) => (
                <li key={a.id}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-stone-50">
                    <input type="checkbox" className="accent-brand-600" checked={marcados.includes(a.id)}
                      onChange={(e) => setMarcados(e.target.checked ? [...marcados, a.id] : marcados.filter((x) => x !== a.id))} />
                    <span className="min-w-0 flex-1">
                      <b className="text-sm text-stone-900">{a.nome}</b>
                      <span className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-stone-500"><FaixaTag X={X} g={a.graduacao_nome} />{a.idade != null && <span>{a.idade} anos</span>}<span>{a.dojo_nome}</span></span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        )}
        <Campo rotulo="Professor desses alunos"><Entrada value={professor} maxLength={120} onChange={(e) => setProfessor(e.target.value)} /></Campo>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- colar lista (igual ao original)
type Linha = { nome: string; idade: number | null; graduacao: string; teorica: number | null; professor: string; erros: string[]; repetido?: boolean }

function acharFaixa(X: DadosExame, txt: string) {
  const t = norm(txt).replace(/^faixa\s+/, '').replace(/\s+lisa$/, '').replace(/[º°ª]/g, '')
    .replace(/\s*-?\s*(primeiro|segundo|terceiro)\s*/, (_, o) => ` ${({ primeiro: 1, segundo: 2, terceiro: 3 } as Record<string, number>)[o]} `)
    .replace(/\s*est[aá]gio\s*/, ' ').replace(/\s+/g, ' ').trim()
  if (!t) return ''
  const f = X.faixas.find((x) => baseFaixa(x.nome) === t) ?? X.faixas.find((x) => baseFaixa(x.nome).replace(/\s+(i{1,3})$/, (_, r) => ` ${r.length}`) === t)
  return f ? f.nome : ''
}
function analisarLinha(X: DadosExame, linha: string): Linha {
  const limpa = linha.replace(/^\s*\d+\s*[.)]\s+/, '').trim()
  let partes = limpa.split(/\t|;|\s+[-–—|]\s+|\s*\|\s*/).map((t) => t.trim()).filter(Boolean)
  if (partes.length >= 3 && /^\d+$/.test(partes[0])) partes = partes.slice(1)
  const r: Linha = { nome: '', idade: null, graduacao: '', teorica: null, professor: '', erros: [] }
  const sobras: string[] = []
  partes = partes.flatMap((p) => {
    const m = /^(.*\S)\s+(\d{1,2}(?:[.,]\d{1,2})?)$/.exec(p)
    return m && acharFaixa(X, m[1]) && !acharFaixa(X, p) ? [m[1], m[2]] : [p]
  })
  partes.forEach((p) => {
    const idade = /^(\d{1,3})\s*(anos?)?$/i.exec(p)
    const anos = /^(\d{1,3})\s*anos?$/i.test(p)
    const nota = /^\d{1,2}([.,]\d{1,2})?$/.test(p)
    const faixa = acharFaixa(X, p)
    if (faixa && !r.graduacao) r.graduacao = faixa
    else if (idade && (anos || r.idade == null) && !(r.idade != null && nota)) { if (r.idade == null) r.idade = Number(idade[1]); else sobras.push(p) }
    else if (nota && r.teorica == null && lerNota(p) != null && !Number.isNaN(lerNota(p))) r.teorica = lerNota(p)
    else sobras.push(p)
  })
  r.nome = (sobras.shift() || '').replace(/\s+/g, ' ')
  r.professor = sobras.join(' ').trim()
  if (!r.nome) r.erros.push('sem nome')
  if (r.idade == null || r.idade > 120) r.erros.push('sem idade')
  if (!r.graduacao) r.erros.push('graduação não reconhecida')
  return r
}

function ModalLista({ c, professorPadrao, onFechar }: { c: CtxExame; professorPadrao: string; onFechar: () => void }) {
  const { X } = c
  const aviso = useAviso()
  const [texto, setTexto] = useState('')
  const [prof, setProf] = useState(professorPadrao)
  const [linhas, setLinhas] = useState<Linha[] | null>(null)
  const [salvando, setSalvando] = useState(false)
  function analisar(t = texto) {
    const existentes = new Set(X.atletas.map((a) => norm(a.nome)))
    const vistos = new Set<string>()
    setLinhas(t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
      const r = analisarLinha(X, l)
      r.repetido = existentes.has(norm(r.nome)) || vistos.has(norm(r.nome))
      vistos.add(norm(r.nome))
      return r
    }))
  }
  const validos = (linhas ?? []).filter((l) => !l.erros.length && !l.repetido)
  async function importar() {
    if (!validos.length) return aviso.erro('Toque em “Conferir lista” e corrija as linhas em vermelho.')
    setSalvando(true)
    try {
      checar(await supabase.from('exame_atletas').insert(validos.map((l) => ({
        exame_id: X.ex.id, created_by: X.me, nome: l.nome, idade: l.idade, graduacao: l.graduacao, nota_teorica: l.teorica, professor_nome: l.professor || prof.trim() || meuNome(X),
      }))))
      aviso.ok(`${validos.length} atleta(s) importado(s).`)
      await c.atualizar(); onFechar()
    } catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }
  const cmp = cmpAtletaCom(X.faixas)
  return (
    <Modal aberto onFechar={onFechar} titulo="Importar lista de atletas" largura="max-w-3xl"
      rodape={<><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao><Botao carregando={salvando} onClick={importar}>Importar</Botao></>}>
      <div className="space-y-3">
        <p className="text-xs text-stone-500">Cole a lista, um atleta por linha, no formato <b>Nome - Idade - Faixa - Nota Teórica</b> (ex.: <i>João Davi Ferreira Macedo - 6 anos - Laranja - 8,5</i>). A nota teórica pode ficar de fora. Também funciona colando colunas do Excel.</p>
        <AreaTexto rows={6} value={texto} autoFocus placeholder={'João Davi Ferreira Macedo - 6 anos - Laranja - 8,5\nAyala Passos Lima - 11 anos - Branca - 9'}
          onChange={(e) => setTexto(e.target.value)} onPaste={() => setTimeout(() => analisar((document.activeElement as HTMLTextAreaElement)?.value ?? texto), 50)} />
        <Campo rotulo="Professor desses atletas"><Entrada value={prof} maxLength={120} onChange={(e) => setProf(e.target.value)} /></Campo>
        <Botao variante="secundario" onClick={() => analisar()}>Conferir lista</Botao>
        {linhas && (linhas.length ? (
          <div>
            <p className="mb-2 text-sm"><b>{validos.length}</b> de {linhas.length} linha(s) prontas para importar.</p>
            <div className="max-h-72 overflow-auto rounded-lg border border-stone-200">
              <table className="w-full text-sm">
                <thead className="bg-stone-50 text-left text-xs text-stone-500"><tr><th className="px-3 py-2">Nome</th><th className="px-3 py-2">Idade</th><th className="px-3 py-2">Graduação</th><th className="px-3 py-2">Teórica</th><th className="px-3 py-2"></th></tr></thead>
                <tbody className="divide-y divide-stone-100">
                  {[...linhas].sort((a, b) => cmp({ ...a, graduacao: a.graduacao }, { ...b, graduacao: b.graduacao })).map((l, i) => (
                    <tr key={i} className={l.erros.length ? 'bg-red-50' : ''}>
                      <td className="px-3 py-1.5">{l.nome || '—'}</td><td className="px-3 py-1.5">{l.idade ?? '—'}</td>
                      <td className="px-3 py-1.5">{l.graduacao ? <FaixaTag X={X} g={l.graduacao} /> : '—'}</td>
                      <td className="px-3 py-1.5">{l.teorica != null ? fmtNota(l.teorica) : '—'}</td>
                      <td className="px-3 py-1.5 text-xs">{l.erros.length ? <span className="text-red-700">{l.erros.join(', ')}</span> : l.repetido ? <span className="text-stone-500">já cadastrado, será ignorado</span> : <Etiqueta cor="verde">ok</Etiqueta>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : <p className="text-sm text-stone-500">Cole a lista acima.</p>)}
      </div>
    </Modal>
  )
}
