// Uma competição: atletas, categorias, súmulas, equipe e dados (como no Shiai Manager).
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Lock, MonitorPlay, Play, Plus, Trash2 } from 'lucide-react'
import { checar, supabase } from '../../lib/supabase'
import { Avatar, Botao, Carregando, Erro, Etiqueta, Modal, Selecao, useAviso } from '../../components/ui'
import { AvisoCaixa, usePergunta } from '../../exames/componentes'
import { Chave } from '../../shiai/chave'
import { fmtDatas } from '../../shiai/comum'
import { ChipFase, FormCompeticao, lerComp, Logo, PAPEL, useCampeonato, valoresComp, type DadosCamp, type Fase } from './comum'
import CampAtletas from './CampAtletas'
import CampCategorias from './CampCategorias'
import CampSumulas, { estadoChave, salvarChaves } from './CampSumulas'

export type CtxCamp = { D: DadosCamp; recarregar: () => Promise<void>; mexer: (f: (d: DadosCamp) => DadosCamp) => void }
const urlMesa = (id: string) => `./mesa.html?id=${id}`

export default function CampeonatoPagina() {
  const { id = '', aba } = useParams()
  const nav = useNavigate()
  const aviso = useAviso()
  const { D, erro, naoExiste, recarregar, mexer } = useCampeonato(id)
  useEffect(() => { if (naoExiste) { aviso.erro('Competição não encontrada. Ela pode ter sido excluída, ou você não tem acesso a ela.'); nav('/campeonatos', { replace: true }) } }, [naoExiste]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (D) document.title = `${D.comp.nome} — Campeonatos` }, [D?.comp.nome]) // eslint-disable-line react-hooks/exhaustive-deps
  if (erro && !D) return <Erro msg={erro} />
  if (!D) return <Carregando texto="Carregando a competição…" />

  const c: CtxCamp = { D, recarregar, mexer }
  const ABAS = D.papel === 'dono'
    ? [['atletas', 'Atletas'], ['categorias', 'Categorias'], ['sumulas', 'Súmulas'], ['equipe', 'Equipe'], ['dados', 'Dados da competição']]
    : D.papel === 'professor' ? [['atletas', 'Meus atletas']] : []
  const atual = ABAS.find(([k]) => k === aba)?.[0] ?? ABAS[0]?.[0]

  return (
    <div className="space-y-5">
      <Hero c={c} />
      <FaixaFase D={D} />
      {ABAS.length > 0 ? (
        <>
          <nav className="flex gap-1 overflow-x-auto border-b border-stone-200" aria-label="Seções da competição">
            {ABAS.map(([k, t]) => (
              <Link key={k} to={`/campeonatos/${id}/${k}`} className={`-mb-px whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium ${k === atual ? 'border-brand-600 text-brand-700' : 'border-transparent text-stone-500 hover:text-stone-800'}`}>{t}</Link>
            ))}
          </nav>
          {atual === 'atletas' && <CampAtletas c={c} />}
          {atual === 'categorias' && <CampCategorias c={c} />}
          {atual === 'sumulas' && <CampSumulas c={c} />}
          {atual === 'equipe' && <Equipe c={c} />}
          {atual === 'dados' && <Dados c={c} />}
        </>
      ) : <Mesario D={D} />}
    </div>
  )
}

// ---------------------------------------------------------------- topo e fase
function Hero({ c }: { c: CtxCamp }) {
  const { D } = c
  const aviso = useAviso()
  const nav = useNavigate()
  const [janela, perguntar] = usePergunta()
  const f = D.comp.status
  const dono = D.papel === 'dono'
  const [iniciar, setIniciar] = useState(false)
  const meuPapel = dono ? 'Você é o organizador' : D.papel === 'mesario' ? 'Você é mesário' : 'Você é professor'

  async function mudar(st: Fase, ok: string) {
    const { error } = await supabase.rpc('camp_mudar_fase', { p_competicao: D.comp.id, p_status: st })
    if (error) return aviso.erro(error.message)
    aviso.ok(ok); await c.recarregar()
  }
  async function finalizar() {
    const abertas = D.cats.filter((x) => D.chaves[x.id] && !(D.mesas[x.id]?.status === 'concluida') && (D.chaves[x.id].dados.slots || []).filter(Boolean).length > 1)
    if (!(await perguntar({ titulo: 'Finalizar competição', ok: 'Finalizar',
      texto: abertas.length ? <>Ainda há <b>{abertas.length} categoria(s)</b> sem conclusão na mesa. Finalizar mesmo assim? Os resultados registrados até agora ficam salvos.</> : 'Todas as categorias foram concluídas. Finalizar a competição?' }))) return
    mudar('finalizada', 'Competição finalizada.')
  }
  async function reabrir() {
    if (await perguntar({ titulo: 'Reabrir competição', ok: 'Reabrir', texto: 'Reabrir a competição? Ela volta para “em andamento” e a mesa fica liberada de novo para corrigir resultados.' })) mudar('andamento', 'Competição reaberta.')
  }
  async function sair() {
    if (!(await perguntar({ titulo: 'Sair da competição', ok: 'Sair', perigo: true, texto: 'Sair desta competição? Você deixa de ver os seus atletas aqui, mas eles continuam inscritos.' }))) return
    const { error } = await supabase.from('camp_membros').delete().eq('competicao_id', D.comp.id).eq('user_id', D.me)
    if (error) return aviso.erro(error.message)
    nav('/campeonatos')
  }
  return (
    <>
      {janela}
      <Link to="/campeonatos" className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline"><ArrowLeft className="size-4" /> Campeonatos</Link>
      <section className="flex flex-wrap items-center gap-4 rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
        <Logo comp={D.comp} />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">{D.comp.nome}</h1>
          <p className="text-sm text-stone-500">{[fmtDatas(D.comp.datas), D.comp.local, D.comp.federacao].filter(Boolean).join(' · ')}</p>
          <div className="mt-2 flex flex-wrap gap-2"><Etiqueta cor={dono ? 'amarelo' : 'cinza'}>{meuPapel}</Etiqueta><ChipFase f={f} /></div>
        </div>
        <div className="flex flex-wrap gap-2">
          {dono && f === 'inscricoes' && <Botao icone={<Play className="size-4" />} onClick={() => setIniciar(true)}>Iniciar competição</Botao>}
          {f === 'andamento' && <a href={urlMesa(D.comp.id)} className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-700"><MonitorPlay className="size-4" /> Abrir mesa da competição</a>}
          {dono && f === 'andamento' && <Botao variante="secundario" onClick={finalizar}>Finalizar competição</Botao>}
          {dono && f === 'finalizada' && <Botao variante="secundario" onClick={reabrir}>Reabrir competição</Botao>}
          {!dono && <Botao variante="fantasma" tamanho="sm" onClick={sair}>Sair da competição</Botao>}
        </div>
      </section>
      {iniciar && <ModalIniciar c={c} onFechar={() => setIniciar(false)} />}
    </>
  )
}

function ModalIniciar({ c, onFechar }: { c: CtxCamp; onFechar: () => void }) {
  const { D } = c
  const aviso = useAviso()
  const [ocupado, setOcupado] = useState('')
  const comAtl = D.cats.filter((x) => D.atletas.some((a) => a.categorias.includes(x.id)))
  const faltam = comAtl.filter((x) => !D.chaves[x.id])
  const mudaram = D.cats.filter((x) => D.chaves[x.id] && estadoChave(D, x).cls === 'mudou')
  async function iniciar(sortearAntes: boolean) {
    setOcupado(sortearAntes ? 'sortear' : 'iniciar')
    try {
      if (sortearAntes) await salvarChaves(D, faltam)
      checar(await supabase.rpc('camp_mudar_fase', { p_competicao: D.comp.id, p_status: 'andamento' }))
      aviso.ok('Competição iniciada. A mesa da competição está liberada.')
      await c.recarregar(); onFechar()
    } catch (e) { aviso.erro(e as Error) } finally { setOcupado('') }
  }
  return (
    <Modal aberto onFechar={onFechar} titulo="Iniciar competição" largura="max-w-xl"
      rodape={<>
        <Botao variante="secundario" onClick={onFechar}>Cancelar</Botao>
        {faltam.length ? <>
          <Botao variante="secundario" carregando={ocupado === 'iniciar'} onClick={() => iniciar(false)}>Iniciar sem sortear</Botao>
          <Botao carregando={ocupado === 'sortear'} onClick={() => iniciar(true)}>Sortear as {faltam.length} e iniciar</Botao>
        </> : <Botao carregando={ocupado === 'iniciar'} onClick={() => iniciar(false)}>Iniciar competição</Botao>}
      </>}>
      <div className="space-y-3 text-sm text-stone-700">
        <AvisoCaixa><Lock className="mr-1 inline size-4" /><b>Atenção:</b> ao iniciar, <b>as inscrições, as categorias e as súmulas ficam trancadas</b> até a competição ser finalizada. Ninguém consegue cadastrar, editar ou sortear de novo enquanto ela estiver em andamento.</AvisoCaixa>
        <p>A mesa da competição passa a ficar disponível para você, para os professores e para os mesários, e os resultados de cada luta são registrados nela.</p>
        {faltam.length || mudaram.length ? (
          <ul className="list-disc space-y-1 pl-5">
            {faltam.length > 0 && <li><b>{faltam.length} categoria(s)</b> com atletas ainda não foram sorteadas e ficariam fora da mesa.</li>}
            {mudaram.length > 0 && <li><b>{mudaram.length} categoria(s)</b> tiveram atletas alterados depois do sorteio.</li>}
          </ul>
        ) : <p className="text-stone-500">Todas as categorias com atletas já têm súmula.</p>}
      </div>
    </Modal>
  )
}

function FaixaFase({ D }: { D: DadosCamp }) {
  if (D.comp.status === 'andamento') return <AvisoCaixa cor="verde"><Lock className="mr-1 inline size-4" /><b>Competição em andamento.</b> Inscrições, categorias e súmulas estão trancadas enquanto a competição estiver em andamento. Os resultados são registrados pela mesa da competição.</AvisoCaixa>
  if (D.comp.status === 'finalizada') return <AvisoCaixa cor="azul"><Lock className="mr-1 inline size-4" /><b>Competição finalizada.</b> As súmulas e os resultados ficam disponíveis para consulta e download.{D.papel === 'dono' && ' Para corrigir um resultado, reabra a competição.'}</AvisoCaixa>
  return null
}

function Mesario({ D }: { D: DadosCamp }) {
  const f = D.comp.status
  return (
    <section className="mx-auto max-w-xl rounded-xl border border-stone-200 bg-white p-8 text-center shadow-sm">
      <MonitorPlay className="mx-auto size-10 text-brand-600" />
      <h2 className="mt-3 text-xl font-bold text-stone-900">Mesa da competição</h2>
      {f === 'andamento' ? (
        <>
          <p className="mt-2 text-sm text-stone-600">A competição está em andamento. Abra a mesa, escolha a categoria que chegou ao seu koto e registre as lutas na ordem da súmula.</p>
          <a href={urlMesa(D.comp.id)} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-brand-600 px-5 py-3 font-semibold text-white hover:bg-brand-700"><MonitorPlay className="size-5" /> Abrir mesa da competição</a>
        </>
      ) : f === 'finalizada' ? <p className="mt-2 text-sm text-stone-600">A competição foi finalizada. Obrigado pelo trabalho na mesa!</p> : (
        <>
          <p className="mt-2 text-sm text-stone-600">Você é mesário desta competição. A mesa é liberada quando o organizador iniciar a competição; volte aqui no dia do evento.</p>
          <Botao className="mt-4" disabled icone={<Lock className="size-4" />}>Mesa ainda bloqueada</Botao>
        </>
      )}
      <p className="mt-4 text-xs text-stone-500">A mesa funciona no navegador, com o placar da TV, e já puxa as súmulas e salva os resultados na competição.</p>
    </section>
  )
}

// ---------------------------------------------------------------- equipe (da academia)
type Pessoa = { user_id: string; nome: string; email: string; papel_academia: string }
const PAPEL_ACAD: Record<string, string> = { dono: 'Dono', admin: 'Administrador', professor: 'Professor', financeiro: 'Financeiro' }

function Equipe({ c }: { c: CtxCamp }) {
  const { D } = c
  const aviso = useAviso()
  const [janela, perguntar] = usePergunta()
  const [equipe, setEquipe] = useState<Pessoa[]>([])
  const [cargos, setCargos] = useState<Record<string, string>>({})
  const [ocupado, setOcupado] = useState('')
  useEffect(() => { supabase.rpc('camp_equipe_disponivel', { p_competicao: D.comp.id }).then((r) => setEquipe((r.data ?? []) as Pessoa[])) }, [D.comp.id, D.membros.length])
  const fora = equipe.filter((p) => p.user_id !== D.comp.owner_id && !D.membros.some((m) => m.user_id === p.user_id))
  const nAtl = (uid: string) => D.atletas.filter((a) => a.created_by === uid).length

  async function chamar(p: Pessoa) {
    const papel = cargos[p.user_id] || (p.papel_academia === 'financeiro' ? 'mesario' : 'professor')
    setOcupado(p.user_id)
    try {
      const nome = checar(await supabase.rpc('camp_adicionar_membro', { p_competicao: D.comp.id, p_user: p.user_id, p_papel: papel })) as string
      aviso.ok(`${nome} entrou na equipe como ${papel === 'mesario' ? 'mesário' : 'professor'}.`)
      await c.recarregar()
    } catch (e) { aviso.erro(e as Error) } finally { setOcupado('') }
  }
  async function mudarCargo(uid: string, papel: string) {
    const { error } = await supabase.from('camp_membros').update({ papel }).eq('competicao_id', D.comp.id).eq('user_id', uid)
    if (error) return aviso.erro(error.message)
    aviso.ok(`Cargo alterado para ${papel === 'mesario' ? 'mesário' : 'professor'}.`); await c.recarregar()
  }
  async function remover(uid: string) {
    const m = D.membros.find((x) => x.user_id === uid)
    if (!m || !(await perguntar({ titulo: 'Remover da equipe', ok: 'Remover', perigo: true, texto: <>Remover <b>{m.nome || m.email}</b>? Ele deixa de ver esta competição. Os atletas que ele cadastrou continuam inscritos.</> }))) return
    const { error } = await supabase.from('camp_membros').delete().eq('competicao_id', D.comp.id).eq('user_id', uid)
    if (error) return aviso.erro(error.message)
    aviso.ok('Removido da equipe.'); await c.recarregar()
  }
  return (
    <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
      {janela}
      <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
        <h2 className="font-semibold text-stone-800">Chamar pessoas da academia</h2>
        <p className="mb-3 text-xs text-stone-500">Escolha o cargo e clique em <b>Chamar</b>. Aparecem aqui as pessoas da equipe da academia (Configurações → Equipe).</p>
        <div className="mb-3 space-y-1 rounded-lg bg-stone-50 p-3 text-xs text-stone-600">
          <p><b>Professor:</b> cadastra e vê só os próprios atletas. Depois do início, também pode abrir a mesa da competição.</p>
          <p><b>Mesário:</b> não vê atletas nem categorias. Só abre a mesa da competição, que é liberada quando você iniciar a competição.</p>
        </div>
        {!fora.length ? <p className="text-sm text-stone-400">Todas as pessoas da academia já estão na equipe.</p> : (
          <ul className="divide-y divide-stone-100">
            {fora.map((p) => (
              <li key={p.user_id} className="flex flex-wrap items-center gap-3 py-2">
                <Avatar nome={p.nome} tamanho="sm" />
                <div className="min-w-0 flex-1"><b className="text-sm">{p.nome}</b><div className="text-xs text-stone-500">{p.email} · {PAPEL_ACAD[p.papel_academia] ?? p.papel_academia}</div></div>
                <Selecao className="w-32" value={cargos[p.user_id] || (p.papel_academia === 'financeiro' ? 'mesario' : 'professor')} aria-label={`Cargo de ${p.nome}`}
                  onChange={(e) => setCargos((x) => ({ ...x, [p.user_id]: e.target.value }))} opcoes={[{ valor: 'professor', rotulo: 'Professor' }, { valor: 'mesario', rotulo: 'Mesário' }]} />
                <Botao variante="secundario" tamanho="sm" icone={<Plus className="size-3.5" />} carregando={ocupado === p.user_id} onClick={() => chamar(p)}>Chamar</Botao>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
        <h2 className="mb-2 font-semibold text-stone-800">Equipe ({D.membros.length})</h2>
        {!D.membros.length ? <p className="text-sm text-stone-500">Ninguém na equipe ainda.</p> : (
          <ul className="divide-y divide-stone-100">
            {D.membros.map((m) => (
              <li key={m.user_id} className="flex flex-wrap items-center gap-3 py-2.5">
                <Avatar nome={m.nome || m.email || '?'} tamanho="sm" />
                <div className="min-w-0 flex-1"><b className="text-sm">{m.nome || 'Sem nome'}</b><div className="text-xs text-stone-500">{m.email}{m.papel === 'mesario' ? '' : ` — ${nAtl(m.user_id)} atleta(s)`}</div></div>
                <Selecao className="w-32" value={m.papel} aria-label={`Cargo de ${m.nome || m.email}`} onChange={(e) => mudarCargo(m.user_id, e.target.value)}
                  opcoes={[{ valor: 'professor', rotulo: 'Professor' }, { valor: 'mesario', rotulo: 'Mesário' }]} />
                <button className="text-xs font-medium text-red-600 hover:underline" onClick={() => remover(m.user_id)}>Remover</button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

// ---------------------------------------------------------------- dados, fase e excluir
function Dados({ c }: { c: CtxCamp }) {
  const { D } = c
  const aviso = useAviso()
  const nav = useNavigate()
  const [janela, perguntar] = usePergunta()
  const [v, setV] = useState(valoresComp(D.comp))
  const [salvando, setSalvando] = useState(false)
  const f = D.comp.status
  async function salvar() {
    let dados
    try { dados = lerComp(v) } catch (e) { return aviso.erro(e as Error) }
    setSalvando(true)
    try { checar(await supabase.from('camp_competicoes').update(dados).eq('id', D.comp.id)); aviso.ok('Alterações salvas.'); await c.recarregar() }
    catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }
  async function fase(st: Fase, ok: string, pergunta: { titulo: string; texto: string; ok: string }) {
    if (!(await perguntar(pergunta))) return
    const { error } = await supabase.rpc('camp_mudar_fase', { p_competicao: D.comp.id, p_status: st })
    if (error) return aviso.erro(error.message)
    aviso.ok(ok); await c.recarregar()
  }
  async function excluir() {
    if (!(await perguntar({ titulo: 'Excluir competição', ok: 'Excluir para sempre', perigo: true, senha: true, texto: <>Excluir <b>{D.comp.nome}</b> e tudo o que há nela? Não dá para desfazer.</> }))) return
    const { error } = await supabase.from('camp_competicoes').delete().eq('id', D.comp.id)
    if (error) return aviso.erro(error.message)
    nav('/campeonatos')
  }
  const textos: Record<Fase, string> = {
    inscricoes: 'As inscrições estão abertas. Quando você iniciar a competição, inscrições, categorias e súmulas ficam trancadas e a mesa da competição é liberada para professores e mesários.',
    andamento: 'A competição está em andamento. A mesa registra os resultados de cada luta. Ao finalizar, os resultados ficam disponíveis para consulta.',
    finalizada: 'A competição foi finalizada. Você pode reabrir para corrigir algum resultado.',
  }
  return (
    <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
      {janela}
      <section className="space-y-4 rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
        <h2 className="font-semibold text-stone-800">Dados da competição</h2>
        <FormCompeticao v={v} onChange={setV} onErro={(e) => aviso.erro(e)} />
        <Botao carregando={salvando} onClick={salvar}>Salvar alterações</Botao>
      </section>
      <div className="space-y-5">
        <section className="space-y-3 rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold text-stone-800">Fase da competição</h2>
          <ChipFase f={f} />
          <p className="text-sm text-stone-600">{textos[f]}</p>
          <div className="flex flex-wrap gap-2">
            {f === 'andamento' && <>
              <Botao variante="secundario" onClick={() => fase('finalizada', 'Competição finalizada.', { titulo: 'Finalizar competição', ok: 'Finalizar', texto: 'Finalizar a competição? Os resultados registrados ficam salvos.' })}>Finalizar competição</Botao>
              <Botao variante="fantasma" onClick={() => fase('inscricoes', 'A competição voltou para a fase de inscrições.', { titulo: 'Voltar para inscrições', ok: 'Voltar para inscrições', texto: 'Voltar a competição para a fase de inscrições? As inscrições, categorias e súmulas são destrancadas e a mesa deixa de ficar disponível.' })}>Voltar para inscrições</Botao>
            </>}
            {f === 'finalizada' && <Botao variante="secundario" onClick={() => fase('andamento', 'Competição reaberta.', { titulo: 'Reabrir competição', ok: 'Reabrir', texto: 'Reabrir a competição? Ela volta para “em andamento” e a mesa fica liberada de novo para corrigir resultados.' })}>Reabrir competição</Botao>}
          </div>
          {f === 'inscricoes' && <p className="text-xs text-stone-500">Para iniciar, use o botão <b>Iniciar competição</b> no topo da página.</p>}
          {f === 'andamento' && <p className="text-xs text-stone-500">“Voltar para inscrições” só funciona enquanto nenhuma luta tiver sido registrada.</p>}
        </section>
        <section className="rounded-xl border border-red-200 bg-white p-5">
          <h2 className="font-semibold text-red-800">Excluir competição</h2>
          <p className="mb-3 text-sm text-stone-600">Apaga a competição com as categorias, os atletas, as chaves e os resultados. Não dá para desfazer.</p>
          <Botao variante="perigo" icone={<Trash2 className="size-4" />} onClick={excluir}>Excluir competição</Botao>
        </section>
      </div>
    </div>
  )
}

void Chave; void PAPEL
