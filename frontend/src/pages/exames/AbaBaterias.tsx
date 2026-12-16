// Baterias: gerar, iniciar, girar os grupos entre os avaliadores e finalizar.
import { useMemo, useState } from 'react'
import { ArrowLeft, Check, Download, LayoutGrid, Pause, Pencil, Play, Plus, RefreshCw, Repeat, Search, Trash2, Users } from 'lucide-react'
import { checar, supabase } from '../../lib/supabase'
import { Botao, Campo, Entrada, Etiqueta, Modal, Selecao, useAviso } from '../../components/ui'
import { useAgora } from '../../exames/useExame'
import {
  AvisoCaixa, Caixa, CampoNota, ChipPcd, Chips, ChipStatus, Cron, CronFases, FaixaTag, MetaAtleta, Progresso, Rodadas, usePergunta, Vazio,
} from '../../exames/componentes'
import { pdfBaterias } from '../../exames/pdf/pdf-baterias'
import {
  atletasDaBateria, atletasDoGrupo, atletasNaMesaAgora, avaliadoresPadrao, bateriaDe, baseFaixa, cmpAtletaCom, cmpNome, COMP, confirmado, fatiar,
  FASES, fazFase, fmtMedia, fmtNota, grupoNaMesa, lerNota, mesaDe, mesaNaFase, mesasAtivas, mesasDaBateria, nomeMembro, norm, ordemFaixa,
  pendentes, planoBateria, proximaOrdem, semKumite,
  type Atleta, type Bateria, type DadosExame, type Fase, type Mesa, type PlanoBateria, type StatusBateria,
} from '../../exames/util'
import type { CtxExame } from './Exame'
import Relatorio from './Relatorio'
import GraficoTempos from './GraficoTempos'

export default function AbaBaterias({ c }: { c: CtxExame }) {
  const { X } = c
  const [vista, setVista] = useState<'baterias' | 'relatorio'>('baterias')
  if (!X.mestre) {
    return (
      <div className="space-y-4">
        <div><h2 className="text-xl font-bold text-stone-900">Baterias</h2><p className="text-sm text-stone-500">Lista dos atletas por bateria. Marque quem está presente e quem faltou.</p></div>
        <Relatorio c={c} />
      </div>
    )
  }
  const b = c.sub ? bateriaDe(X, c.sub) : null
  if (b) return <BateriaDetalhe c={c} b={b} />
  return <Lista c={c} vista={vista} setVista={setVista} />
}

// ---------------------------------------------------------------- lista
function Lista({ c, vista, setVista }: { c: CtxExame; vista: 'baterias' | 'relatorio'; setVista: (v: 'baterias' | 'relatorio') => void }) {
  const { X } = c
  const aviso = useAviso()
  const agora = useAgora()
  const [janela, perguntar] = usePergunta()
  const [gerar, setGerar] = useState(false)
  const [modal, setModal] = useState<'' | 'avaliadores' | 'especial'>('')
  const [editar, setEditar] = useState<string | null>(null)
  const sem = X.atletas.filter((a) => !a.bateria_id).sort(cmpAtletaCom(X.faixas))
  const rel = vista === 'relatorio'

  async function apagarPreparando() {
    const prep = X.baterias.filter((b) => b.status === 'preparando')
    if (!(await perguntar({ titulo: 'Apagar baterias', texto: <>Apagar {prep.length} bateria(s) que ainda não começaram? Os atletas delas voltam para “Sem bateria”.</>, ok: 'Apagar', perigo: true, senha: true }))) return
    const { error } = await supabase.from('exame_baterias').delete().in('id', prep.map((b) => b.id))
    if (error) return aviso.erro(error.message)
    await c.atualizar()
  }

  return (
    <div className="space-y-5">
      {janela}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="text-xl font-bold text-stone-900">Baterias</h2>
          <p className="text-sm text-stone-500">{rel ? 'Lista dos atletas por bateria, com presença.' : 'Divida os atletas em grupos, inicie e gire os grupos entre os avaliadores.'}</p></div>
        {!rel && (
          <div className="flex flex-wrap gap-2">
            {X.baterias.length > 0 && <Botao variante="secundario" icone={<Download className="size-4" />} onClick={() => pdfBaterias(X, X.baterias).catch((e: Error) => aviso.erro(e))}>Baixar PDF</Botao>}
            <Botao variante="secundario" icone={<Users className="size-4" />} onClick={() => setModal('avaliadores')}>Definir avaliadores</Botao>
            <Botao variante="secundario" icone={<Plus className="size-4" />} onClick={() => setModal('especial')}>Criar bateria especial</Botao>
            <Botao icone={<LayoutGrid className="size-4" />} onClick={() => setGerar(!gerar)}>{gerar ? 'Fechar' : 'Gerar baterias'}</Botao>
          </div>
        )}
      </div>
      <div className="inline-flex rounded-lg border border-stone-200 bg-white p-0.5 text-sm">
        {(['baterias', 'relatorio'] as const).map((v) => (
          <button key={v} className={`rounded-md px-4 py-1.5 font-medium ${vista === v ? 'bg-brand-600 text-white' : 'text-stone-600'}`} onClick={() => setVista(v)}>{v === 'baterias' ? 'Baterias' : 'Relatório'}</button>
        ))}
      </div>
      {rel ? <Relatorio c={c} /> : (
        <>
          {gerar && <Gerador c={c} sem={sem} onCriou={() => setGerar(false)} />}
          {X.baterias.length ? (
            <div className="grid gap-4 lg:grid-cols-2">{X.baterias.map((b) => <CartaoBateria key={b.id} c={c} b={b} agora={agora} />)}</div>
          ) : (
            <Vazio titulo="Nenhuma bateria ainda">Cadastre os atletas e toque em <b>Gerar baterias</b> para dividir por graduação, avaliadores e atletas por grupo.</Vazio>
          )}
          <GraficoTempos X={X} />
          {sem.length > 0 && (
            <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
              <h3 className="font-semibold text-stone-800">Sem bateria ({sem.length})</h3>
              <p className="mb-2 text-xs text-stone-500">Toque num atleta para colocá-lo num grupo.</p>
              <ul className="divide-y divide-stone-100">{sem.map((a) => <LinhaAtleta key={a.id} X={X} a={a} b={null} onClick={() => setEditar(a.id)} />)}</ul>
            </section>
          )}
          {X.baterias.some((b) => b.status === 'preparando') && (
            <div className="text-right"><button className="text-sm font-medium text-red-600 hover:underline" onClick={apagarPreparando}>Apagar todas as baterias que não começaram</button></div>
          )}
        </>
      )}
      {modal === 'avaliadores' && <ModalAvaliadores c={c} onFechar={() => setModal('')} />}
      {modal === 'especial' && <ModalEspecial c={c} onFechar={() => setModal('')} />}
      {editar && <ModalEditarAtleta c={c} id={editar} onFechar={() => setEditar(null)} />}
    </div>
  )
}

function CartaoBateria({ c, b, agora }: { c: CtxExame; b: Bateria; agora: number }) {
  const { X } = c
  const atl = atletasDaBateria(X, b.id)
  const mesas = mesasAtivas(X, b.id)
  const grads = [...new Set(atl.map((a) => a.graduacao || ''))].sort((a, d) => ordemFaixa(X.faixas, d) - ordemFaixa(X.faixas, a))
  const faltas = atl.filter((a) => a.faltou).length
  const fase = b.status === 'preparando' ? `Notas: ${b.notas.map((n) => COMP[n]).join(', ')}` : b.status === 'finalizada' ? 'Concluída' : `Rodada ${b.notas.indexOf(b.fase) + 1} de ${b.notas.length} · ${COMP[b.fase]}`
  return (
    <button onClick={() => c.irPara('baterias', b.id)}
      className={`rounded-xl border bg-white p-5 text-left shadow-sm transition hover:shadow ${b.status === 'em_andamento' ? 'border-emerald-300' : b.status === 'pausada' ? 'border-amber-300' : 'border-stone-200 hover:border-brand-300'}`}>
      <div className="flex flex-wrap items-center gap-2"><b className="flex-1 text-stone-900">{b.nome}</b><Cron b={b} agora={agora} /><ChipStatus s={b.status} /></div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-stone-500">
        <span>{atl.length} atleta(s)</span><span>{mesas.length} avaliador(es)</span>{faltas > 0 && <span>{faltas} ausente(s)</span>}<b className="text-stone-700">{fase}</b>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">{grads.map((g) => <FaixaTag key={g} X={X} g={g} />)}</div>
      <p className="mt-2 text-xs text-stone-500">Avaliadores: {mesas.map((m) => nomeMembro(X, m.examinador_id)).join(', ') || '—'}</p>
      {b.status !== 'preparando' && <div className="mt-3"><Progresso X={X} atletas={atl} b={b} atual={b.status === 'finalizada' ? null : b.fase} /></div>}
    </button>
  )
}

// ---------------------------------------------------------------- gerador
function ChipsAvaliadores({ X, marcados, onChange }: { X: DadosExame; marcados: string[]; onChange: (v: string[]) => void }) {
  const pad = avaliadoresPadrao(X)
  const ordem = pad.length ? [...pad, ...X.membros.map((m) => m.user_id).filter((id) => !pad.includes(id))] : X.membros.map((m) => m.user_id)
  return (
    <>
      <Chips todos marcados={marcados} onChange={(v) => onChange(ordem.filter((id) => v.includes(id)))}
        itens={ordem.map((id) => {
          const pos = pad.indexOf(id)
          return { id, rotulo: <>{pos >= 0 && <b className="grid size-5 place-items-center rounded-full bg-brand-600 text-[10px] text-white">{pos + 1}</b>}{nomeMembro(X, id)}</> }
        })} />
      {pad.length > 0 && <p className="text-xs text-stone-500">Já marcados conforme os <b>avaliadores padrão</b>: o número é a posição de cada um (Avaliador 1, 2, 3…).</p>}
    </>
  )
}
const marcadosIniciais = (X: DadosExame) => (avaliadoresPadrao(X).length ? avaliadoresPadrao(X) : X.membros.map((m) => m.user_id))

function Gerador({ c, sem, onCriou }: { c: CtxExame; sem: Atleta[]; onCriou: () => void }) {
  const { X } = c
  const aviso = useAviso()
  const grads = useMemo(() => {
    const mapa = new Map<string, { k: string; nome: string; qtd: number }>()
    sem.forEach((a) => {
      const k = norm(a.graduacao)
      if (!mapa.has(k)) mapa.set(k, { k, nome: a.graduacao || 'Sem graduação', qtd: 0 })
      mapa.get(k)!.qtd += 1
    })
    return [...mapa.values()].sort((a, b) => ordemFaixa(X.faixas, b.nome) - ordemFaixa(X.faixas, a.nome) || cmpNome(a.nome, b.nome))
  }, [sem, X.faixas])
  const [gSel, setGSel] = useState<string[]>([])
  const [notas, setNotas] = useState<Fase[]>([...FASES])
  const [total, setTotal] = useState('')
  const [ex, setEx] = useState<string[]>(marcadosIniciais(X))
  const [plano, setPlano] = useState<PlanoBateria[] | null>(null)
  const [ocupado, setOcupado] = useState('')

  function escolherGrads(v: string[]) {
    setGSel(v)
    if (v.length) setNotas((n) => (v.every((k) => semKumite(k)) ? n.filter((x) => x !== 'kumite') : n.includes('kumite') ? n : FASES.filter((f) => f === 'kumite' || n.includes(f))))
  }
  const qtd = grads.filter((g) => gSel.includes(g.k)).reduce((s, g) => s + g.qtd, 0)
  const tot = parseInt(total, 10)
  const nb = tot > 0 ? Math.ceil(qtd / tot) : 1
  const porB = Math.ceil(qtd / nb)

  function ler(exigirGrads = true) {
    if (!notas.length) throw new Error('Marque pelo menos uma nota para a bateria.')
    if (!ex.length) throw new Error('Marque pelo menos um avaliador.')
    if (exigirGrads && !gSel.length) throw new Error('Marque pelo menos uma graduação para a bateria.')
    if (exigirGrads && (!tot || tot < 1)) throw new Error('Informe quantos atletas cabem na bateria.')
  }
  function previa() {
    try { ler() } catch (e) { return aviso.erro(e as Error) }
    const lista = sem.filter((a) => gSel.includes(norm(a.graduacao))).sort(cmpAtletaCom(X.faixas))
    const nomeGrads = [...new Set(lista.map((a) => a.graduacao || 'Sem graduação'))].join(', ')
    const n = Math.ceil(lista.length / tot)
    const o = proximaOrdem(X)
    setPlano(fatiar(lista, n).map((parte, j) => planoBateria(`Bateria ${o + j} — ${nomeGrads}${n > 1 ? ` (${j + 1}/${n})` : ''}`, notas, parte, ex)))
  }
  async function vazia() {
    try { ler(false) } catch (e) { return aviso.erro(e as Error) }
    setOcupado('vazia')
    try {
      checar(await supabase.rpc('exame_criar_baterias', { p_exame: X.ex.id, p_plano: [{ nome: `Bateria ${proximaOrdem(X)}`, notas, mesas: ex.map((id) => ({ examinador_id: id, atletas: [] })) }] }))
      aviso.ok('Bateria vazia criada. Coloque atletas nos grupos pela lista “Sem bateria”.')
      await c.atualizar()
    } catch (e) { aviso.erro(e as Error) } finally { setOcupado('') }
  }
  async function criar() {
    setOcupado('criar')
    try {
      const livres = new Set(X.atletas.filter((a) => !a.bateria_id).map((a) => a.id))
      const p = plano!.map((b) => ({ ...b, mesas: b.mesas.map((m) => ({ ...m, atletas: m.atletas.filter((id) => livres.has(id)) })) }))
      const n = checar(await supabase.rpc('exame_criar_baterias', { p_exame: X.ex.id, p_plano: p })) as number
      aviso.ok(`${n} bateria(s) criada(s).`)
      setPlano(null); onCriou()
      await c.atualizar()
    } catch (e) { aviso.erro(e as Error) } finally { setOcupado('') }
  }
  const nome = (id: string) => X.atletas.find((a) => a.id === id)?.nome || '?'
  const poucas = (plano ?? []).filter((b) => b.mesas.length < 3).length

  return (
    <section className="space-y-4 rounded-xl border border-brand-200 bg-white p-5 shadow-sm">
      <h3 className="font-semibold text-stone-800">Gerar baterias</h3>
      <p className="text-sm text-stone-600">{sem.length ? <><b>{sem.length}</b> atleta(s) ainda sem bateria. Escolha as graduações desta bateria; depois repita para as outras graduações.</> : 'Todos os atletas já estão em baterias. Cadastre mais atletas ou crie uma bateria vazia.'}</p>
      {grads.length > 0 && (
        <Caixa titulo="Graduações que entram na bateria">
          <Chips marcados={gSel} onChange={escolherGrads}
            itens={grads.map((g) => ({ id: g.k, rotulo: <><FaixaTag X={X} g={g.nome === 'Sem graduação' ? '' : g.nome} /><span className="text-stone-400">({g.qtd})</span></> }))} />
        </Caixa>
      )}
      <Caixa titulo="Notas avaliadas nesta bateria">
        <Chips marcados={notas} onChange={(v) => setNotas(FASES.filter((f) => v.includes(f)))} itens={FASES.map((f) => ({ id: f, rotulo: COMP[f] }))} />
        <p className="text-xs text-stone-500">Desmarque a nota que a bateria não faz. Ela não é lançada e não entra na média. A faixa branca nunca faz Kumitê: numa bateria só de faixa branca o Kumitê já sai desmarcado.</p>
      </Caixa>
      <Campo rotulo="Atletas por bateria (no máximo)" className="max-w-xs">
        <Entrada type="number" min={1} max={999} inputMode="numeric" placeholder="ex.: 50" value={total} onChange={(e) => setTotal(e.target.value)} />
      </Campo>
      <p className="text-sm text-stone-600">
        {!qtd ? 'Marque as graduações para ver quantos atletas entram.'
          : <><b>{qtd}</b> atleta(s) nas graduações marcadas{tot > 0 && <> → <b>{nb}</b> bateria(s) de até {porB} atletas</>}{ex.length ? <> · cerca de <b>{Math.ceil(porB / ex.length)}</b> atleta(s) por grupo com {ex.length} avaliador(es).</> : '.'}</>}
      </p>
      <Caixa titulo="Avaliadores">
        <ChipsAvaliadores X={X} marcados={ex} onChange={setEx} />
        <p className="text-xs text-stone-500">Os atletas da bateria são divididos igualmente entre os avaliadores (ex.: 50 atletas ÷ 10 avaliadores = grupos de 5). Os grupos giram entre os avaliadores: Kihon, Katá e Kumitê com avaliadores diferentes. Atletas da mesma graduação ficam juntos no mesmo grupo sempre que possível.</p>
      </Caixa>
      <div className="flex flex-wrap gap-2">
        <Botao disabled={!sem.length} onClick={previa}>Ver prévia</Botao>
        <Botao variante="secundario" carregando={ocupado === 'vazia'} onClick={vazia}>Criar bateria vazia</Botao>
      </div>
      {plano && (
        <div className="space-y-3 rounded-xl bg-stone-50 p-4">
          <h4 className="font-semibold text-stone-800">Prévia: {plano.length} bateria(s)</h4>
          {plano.length > 1 && <p className="text-xs text-stone-500">Os atletas escolhidos passam do limite por bateria, então foram divididos em {plano.length} baterias equilibradas.</p>}
          {poucas > 0 && <AvisoCaixa>{poucas} bateria(s) ficaram com menos de 3 avaliadores: nelas o atleta repete avaliador em alguma fase.</AvisoCaixa>}
          {plano.map((b, i) => {
            const q = b.mesas.reduce((s, m) => s + m.atletas.length, 0)
            const tam = [...new Set(b.mesas.map((m) => m.atletas.length))].sort((x, y) => x - y)
            return (
              <div key={i} className="rounded-lg border border-stone-200 bg-white p-3 text-sm">
                <b>{b.nome}</b>
                <p className="text-xs text-stone-500">{q} atletas ÷ {b.mesas.length} avaliadores = grupos de {tam.join(' ou ')} · Notas: {b.notas.map((n) => COMP[n]).join(' → ')}</p>
                <ul className="mt-2 space-y-1 text-xs text-stone-700">
                  {b.mesas.map((m, k) => <li key={k}><b>Grupo {k + 1}</b> (começa com o Avaliador {k + 1} — {nomeMembro(X, m.examinador_id)}): {m.atletas.map(nome).join(', ')}</li>)}
                </ul>
              </div>
            )
          })}
          <div className="flex gap-2"><Botao carregando={ocupado === 'criar'} onClick={criar}>Criar {plano.length} bateria(s)</Botao><Botao variante="secundario" onClick={() => setPlano(null)}>Descartar prévia</Botao></div>
        </div>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- uma bateria
function BateriaDetalhe({ c, b }: { c: CtxExame; b: Bateria }) {
  const { X } = c
  const aviso = useAviso()
  const agora = useAgora()
  const [janela, perguntar] = usePergunta()
  const [ocupado, setOcupado] = useState('')
  const [editar, setEditar] = useState<string | null>(null)
  const [modal, setModal] = useState<'' | 'adicionar' | 'renomear'>('')
  const mesas = mesasDaBateria(X, b.id)
  const ativas = mesasAtivas(X, b.id)
  const atl = atletasDaBateria(X, b.id).sort(cmpAtletaCom(X.faixas))
  const semGrupo = atl.filter((a) => !a.mesa_id)
  const faltas = atl.filter((a) => a.faltou).length
  const fin = b.status === 'finalizada', prep = b.status === 'preparando', ativa = !prep && !fin
  const i = b.notas.indexOf(b.fase)
  const prox = b.notas[i + 1], ant = b.notas[i - 1]
  const pend = ativa ? pendentes(X, b) : []

  async function setar(tabela: string, id: string, dados: Record<string, unknown>, chave = 'x') {
    setOcupado(chave)
    try { checar(await supabase.from(tabela).update(dados).eq('id', id)); await c.atualizar(); return true }
    catch (e) { aviso.erro(e as Error); return false } finally { setOcupado('') }
  }
  async function rpc(nome: string, args: Record<string, unknown>, chave: string) {
    setOcupado(chave)
    try { const r = checar(await supabase.rpc(nome, args)); await c.atualizar(); return r ?? true }
    catch (e) { aviso.erro(e as Error); return false } finally { setOcupado('') }
  }

  async function mudarStatus(st: StatusBateria | 'apagar' | 'reiniciar') {
    if (st === 'apagar') {
      const extra = fin ? ' As notas continuam salvas, mas os resultados desta bateria somem.' : ''
      if (!(await perguntar({ titulo: 'Apagar bateria', texto: <>Apagar <b>{b.nome}</b>? Os atletas dela voltam para “Sem bateria”.{extra}</>, ok: 'Apagar', perigo: true, senha: true }))) return
      const { error } = await supabase.from('exame_baterias').delete().eq('id', b.id)
      if (error) return aviso.erro(error.message)
      c.irPara('baterias'); await c.atualizar(); return
    }
    if (st === 'reiniciar') {
      if (!(await perguntar({ titulo: 'Reiniciar bateria', perigo: true, senha: true, ok: 'Reiniciar',
        texto: <>Reiniciar <b>{b.nome}</b> do zero? Isso apaga as notas de {b.notas.map((n) => COMP[n]).join(', ')}, as confirmações, as faltas, os resultados e o cronômetro, e volta a bateria para “aguardando início”.<br /><br />Os atletas continuam nos mesmos grupos e a nota teórica não muda.</> }))) return
      if (await rpc('exame_reiniciar_bateria', { p_bateria: b.id }, 'reiniciar')) aviso.ok(`${b.nome} reiniciada. Toque em Iniciar quando estiver pronto.`)
      return
    }
    if (st === 'em_andamento' && prep) {
      if (!atl.length) return aviso.erro('Esta bateria não tem atletas.')
      const semEx = mesas.filter((m) => !m.examinador_id).length
      if (semEx && !(await perguntar({ titulo: 'Iniciar bateria', texto: `${semEx} avaliador(es) estão sem professor escolhido. Iniciar mesmo assim?`, ok: 'Iniciar' }))) return
    }
    if (st === 'finalizada') {
      const comps = X.ex.componentes.filter((x) => x === 'teorica' || b.notas.includes(x as Fase))
      const incompletos = atl.filter((a) => !a.faltou && comps.some((x) => (x === 'teorica' ? a.nota_teorica : fazFase(a, x as Fase) ? X.notas[a.id]?.[x as Fase] : 0) == null))
      const msg = incompletos.length
        ? <><b>{incompletos.length}</b> atleta(s) estão com notas faltando ({incompletos.slice(0, 5).map((a) => a.nome).join(', ')}{incompletos.length > 5 ? '…' : ''}). Eles ficam como <b>incompletos</b> até você lançar a nota que falta.<br /><br />Finalizar e calcular as médias agora?</>
        : 'Finalizar a bateria e calcular as médias? Os avaliadores não poderão mais lançar notas.'
      if (!(await perguntar({ titulo: 'Finalizar bateria', texto: msg, ok: 'Finalizar' }))) return
    }
    if (st === 'em_andamento' && fin && !(await perguntar({ titulo: 'Reabrir bateria', texto: 'Reabrir a bateria? Os resultados dela somem até você finalizar de novo.', ok: 'Reabrir' }))) return
    if (await setar('exame_baterias', b.id, { status: st }, st)) {
      aviso.ok(({ em_andamento: 'Bateria em andamento.', pausada: 'Bateria pausada.', finalizada: 'Bateria finalizada. Médias calculadas.', preparando: '' } as Record<string, string>)[st])
    }
  }

  async function desativar(m: Mesa) {
    const n = atletasDoGrupo(X, m.id).length
    if (!(await perguntar({ titulo: 'Desativar avaliador', ok: 'Desativar', perigo: true,
      texto: <>Desativar o <b>Avaliador {m.numero}</b> ({nomeMembro(X, m.examinador_id)})? Ele sai do rodízio{n ? ` e os ${n} atleta(s) do Grupo ${m.numero} são divididos entre os outros avaliadores` : ''}.{!prep && <><br /><br />Com a bateria em andamento, os grupos podem trocar de avaliador e algum atleta pode repetir avaliador.</>}</> }))) return
    if (await rpc('exame_desativar_mesa', { p_mesa: m.id }, `des-${m.id}`)) aviso.ok(`Avaliador ${m.numero} desativado.`)
  }
  async function confirmarPor(m: Mesa) {
    if (!(await perguntar({ titulo: 'Confirmar pelo avaliador', ok: 'Confirmar',
      texto: <>Confirmar as notas de {COMP[b.fase]} pelo <b>Avaliador {m.numero}</b> ({nomeMembro(X, m.examinador_id)})? Use só se o avaliador não conseguir confirmar pelo celular.</> }))) return
    await rpc('exame_confirmar_mesa', { p_mesa: m.id, p_fase: b.fase }, `conf-${m.id}`)
  }
  async function voltar() {
    if (!(await perguntar({ titulo: 'Voltar rodada', ok: 'Voltar', texto: <>Voltar todos os grupos para os avaliadores de <b>{COMP[ant]}</b>? As notas e confirmações já feitas continuam valendo.</> }))) return
    await setar('exame_baterias', b.id, { fase: ant }, 'voltar')
  }
  async function trocarNotas(v: Fase[]) {
    if (!v.length) return aviso.erro('Deixe pelo menos uma nota na bateria.')
    await setar('exame_baterias', b.id, { notas: v, fase: v[0] }, 'notas')
  }
  async function adicionarAvaliador() {
    setOcupado('mesa')
    try {
      const numero = mesas.reduce((m, x) => Math.max(m, x.numero), 0) + 1
      checar(await supabase.from('exame_mesas').insert({ bateria_id: b.id, exame_id: X.ex.id, numero, examinador_id: null }))
      await c.atualizar()
    } catch (e) { aviso.erro(e as Error) } finally { setOcupado('') }
  }

  const BotaoSt = ({ st, children, icone, variante = 'secundario' }: { st: StatusBateria | 'apagar' | 'reiniciar'; children: React.ReactNode; icone?: React.ReactNode; variante?: 'primario' | 'secundario' | 'perigo' }) =>
    <Botao variante={variante} icone={icone} carregando={ocupado === st} onClick={() => mudarStatus(st)}>{children}</Botao>

  return (
    <div className="space-y-5">
      {janela}
      <button className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline" onClick={() => c.irPara('baterias')}><ArrowLeft className="size-4" /> Todas as baterias</button>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold text-stone-900">{b.nome}
            <button className="rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Renomear bateria" onClick={() => setModal('renomear')}><Pencil className="size-4" /></button></h2>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-500"><ChipStatus s={b.status} /><span>{atl.length} atleta(s)</span><span>{ativas.length} avaliador(es) ativo(s)</span>{faltas > 0 && <span>{faltas} ausente(s)</span>}</div>
        </div>
        <div className="flex flex-wrap items-center gap-2"><Cron b={b} agora={agora} /><CronFases b={b} agora={agora} />
          <Botao variante="secundario" tamanho="sm" icone={<Download className="size-3.5" />} onClick={() => pdfBaterias(X, [b]).catch((e: Error) => aviso.erro(e))}>Baixar PDF</Botao></div>
      </div>

      <section className="space-y-4 rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap gap-2">
          {b.status === 'preparando' && <><BotaoSt st="em_andamento" variante="primario" icone={<Play className="size-4" />}>Iniciar bateria</BotaoSt><BotaoSt st="apagar" icone={<Trash2 className="size-4" />}>Apagar bateria</BotaoSt></>}
          {b.status === 'em_andamento' && <><BotaoSt st="pausada" icone={<Pause className="size-4" />}>Pausar</BotaoSt><BotaoSt st="reiniciar" icone={<RefreshCw className="size-4" />}>Reiniciar bateria</BotaoSt></>}
          {b.status === 'pausada' && <><BotaoSt st="em_andamento" variante="primario" icone={<Play className="size-4" />}>Retomar</BotaoSt><BotaoSt st="reiniciar" icone={<RefreshCw className="size-4" />}>Reiniciar bateria</BotaoSt></>}
          {fin && <><BotaoSt st="em_andamento">Reabrir bateria</BotaoSt><BotaoSt st="reiniciar" icone={<RefreshCw className="size-4" />}>Reiniciar bateria</BotaoSt><BotaoSt st="apagar" icone={<Trash2 className="size-4" />}>Apagar bateria</BotaoSt></>}
        </div>
        {prep && (
          <div>
            <b className="text-sm text-stone-800">Notas desta bateria</b>
            <div className="mt-2"><Chips marcados={b.notas} onChange={(v) => trocarNotas(FASES.filter((f) => v.includes(f)))} itens={FASES.map((f) => ({ id: f, rotulo: COMP[f] }))} /></div>
            <p className="mt-1 text-xs text-stone-500">Só as notas marcadas são lançadas e entram na média desta bateria. A faixa branca nunca faz Kumitê, mesmo que ele esteja marcado.</p>
          </div>
        )}
        <Rodadas b={b} />
        {fin ? <p className="text-sm text-stone-600">Bateria finalizada. As médias estão na aba <button className="font-medium text-brand-700 hover:underline" onClick={() => c.irPara('resultados')}>Resultados</button>. Para corrigir uma nota, toque no atleta (o resultado é recalculado na hora).</p>
          : prep ? <p className="text-xs text-stone-500">Ao iniciar, cada grupo faz <b>{COMP[b.notas[0]]}</b> com o seu avaliador.</p>
            : (
              <>
                <p className="text-xs text-stone-500">Agora: cada avaliador lança só a nota de <b>{COMP[b.fase]}</b> do grupo que está com ele e depois <b>confirma</b>.</p>
                <AvisoCaixa cor={pend.length ? 'amarelo' : 'verde'}>{pend.length
                  ? `Aguardando confirmação de ${COMP[b.fase]}: ${pend.map((m) => `Avaliador ${m.numero} (${nomeMembro(X, m.examinador_id)})`).join(', ')}.`
                  : <><Check className="mr-1 inline size-4" />Todos os avaliadores confirmaram {COMP[b.fase]}.</>}</AvisoCaixa>
                <div className="flex flex-wrap items-center gap-3">
                  {prox && <Botao className="!py-3" icone={<Repeat className="size-4" />} disabled={pend.length > 0} carregando={ocupado === 'girar'}
                    onClick={async () => { if (await setar('exame_baterias', b.id, { fase: prox }, 'girar')) aviso.ok(`Grupos giraram. Agora: ${COMP[prox]}.`) }}>Girar grupos → {COMP[prox]}</Botao>}
                  {!prox && <Botao className="!py-3" icone={<Check className="size-4" />} disabled={pend.length > 0} carregando={ocupado === 'finalizada'} onClick={() => mudarStatus('finalizada')}>Finalizar bateria</Botao>}
                  {ant && <button className="text-sm font-medium text-stone-600 hover:underline" onClick={voltar}>← Voltar para {COMP[ant]}</button>}
                </div>
              </>
            )}
        {!prep && <Progresso X={X} atletas={atl} b={b} atual={fin ? null : b.fase} />}
      </section>

      {ativas.length > 0 && (
        <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
          <h3 className="font-semibold text-stone-800">Rodízio</h3>
          <p className="mb-3 text-xs text-stone-500">Os grupos andam sempre para o próximo avaliador: {ativas.map((m) => m.numero).join(' → ')} → {ativas[0].numero}.</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500"><th className="px-3 py-2">Grupo</th>
                {b.notas.map((n) => <th key={n} className={`px-3 py-2 ${ativa && n === b.fase ? 'bg-brand-50 text-brand-800' : ''}`}>{COMP[n]}</th>)}</tr></thead>
              <tbody className="divide-y divide-stone-100">
                {ativas.map((g) => (
                  <tr key={g.id}><td className="px-3 py-2"><b>Grupo {g.numero}</b><div className="text-xs text-stone-500">{atletasDoGrupo(X, g.id).length} atleta(s)</div></td>
                    {b.notas.map((n) => { const m = mesaNaFase(X, g.id, n)!; return <td key={n} className={`px-3 py-2 ${ativa && n === b.fase ? 'bg-brand-50/60' : ''}`}>Avaliador {m.numero}<div className="text-xs text-stone-500">{nomeMembro(X, m.examinador_id)}</div></td> })}</tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex-1 font-semibold text-stone-800">{ativa ? `Avaliadores agora — ${COMP[b.fase]}` : 'Avaliadores'}</h3>
        {!fin && ativas.length > 0 && <Botao variante="secundario" tamanho="sm" icone={<Plus className="size-3.5" />} onClick={() => setModal('adicionar')}>Adicionar ou mover atletas</Botao>}
      </div>
      {!fin && <p className="-mt-3 text-xs text-stone-500">Para tirar um atleta desta bateria ou levá-lo para outra, toque no nome dele e escolha a bateria e o grupo.</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        {mesas.map((m) => {
          if (m.ativa === false) {
            return (
              <section key={m.id} className="rounded-xl border border-dashed border-stone-300 bg-stone-50 p-4">
                <div className="flex items-center gap-2"><span className="rounded-md bg-stone-200 px-2 py-0.5 text-xs font-semibold text-stone-600">Avaliador {m.numero}</span><b className="flex-1 text-sm text-stone-600">{nomeMembro(X, m.examinador_id)}</b><Etiqueta>Desativado</Etiqueta></div>
                <p className="mt-2 text-xs text-stone-500">Fora do rodízio. Os atletas do grupo dele foram para os outros avaliadores.</p>
                {!fin && <button className="mt-2 text-xs font-medium text-brand-700 hover:underline" onClick={async () => { if (await rpc('exame_reativar_mesa', { p_mesa: m.id }, `rea-${m.id}`)) aviso.ok('Avaliador reativado. Ele volta ao rodízio com o grupo vazio; mova atletas para ele se quiser.') }}>Reativar avaliador</button>}
              </section>
            )
          }
          const g = grupoNaMesa(X, m.id, b.fase)
          const lista = ativa ? atletasNaMesaAgora(X, m.id) : atletasDoGrupo(X, m.id)
          const eu = m.examinador_id === X.me
          const precisa = ativa && lista.some((a) => fazFase(a, b.fase))
          const conf = confirmado(X, m.id, b.fase)
          return (
            <section key={m.id} className={`rounded-xl border bg-white p-4 shadow-sm ${eu ? 'border-brand-300' : 'border-stone-200'}`}>
              <div className="flex items-center gap-2">
                <span className="rounded-md bg-brand-600 px-2 py-0.5 text-xs font-semibold text-white">Avaliador {m.numero}</span>
                {!fin ? (
                  <Selecao className="flex-1" value={m.examinador_id ?? ''} vazio="Sem avaliador" aria-label={`Professor do avaliador ${m.numero}`}
                    opcoes={X.membros.map((p) => ({ valor: p.user_id, rotulo: p.nome || p.email || '—' }))}
                    onChange={(e) => setar('exame_mesas', m.id, { examinador_id: e.target.value || null }, `ex-${m.id}`)} />
                ) : <b className="flex-1 text-sm">{nomeMembro(X, m.examinador_id)}{eu && ' (você)'}</b>}
                {prep && !atletasDoGrupo(X, m.id).length && (
                  <button className="rounded-md p-1.5 text-stone-400 hover:bg-red-50 hover:text-red-600" aria-label={`Remover avaliador ${m.numero}`}
                    onClick={async () => { const { error } = await supabase.from('exame_mesas').delete().eq('id', m.id); if (error) aviso.erro(error.message); else await c.atualizar() }}><Trash2 className="size-4" /></button>
                )}
              </div>
              {ativa ? (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                  <span className="flex-1 text-stone-500">Agora: <b>Grupo {g?.numero ?? ''}</b> fazendo <b>{COMP[b.fase]}</b></span>
                  {precisa && (conf ? <Etiqueta cor="verde"><Check className="mr-0.5 size-3" />Confirmado</Etiqueta> : <Etiqueta cor="amarelo">Aguardando confirmação</Etiqueta>)}
                  {precisa && !conf && <button className="font-medium text-brand-700 hover:underline" onClick={() => confirmarPor(m)}>Confirmar pelo avaliador</button>}
                </div>
              ) : <p className="mt-2 text-xs text-stone-500">Grupo {m.numero}{fin ? ' (começou aqui)' : ''}</p>}
              {lista.length ? <ul className="mt-2 divide-y divide-stone-100">{lista.map((a) => <LinhaAtleta key={a.id} X={X} a={a} b={b} onClick={() => setEditar(a.id)} />)}</ul>
                : <p className="mt-2 text-sm text-stone-400">Nenhum atleta neste grupo.</p>}
              {!fin && ativas.length > 1 && <button className="mt-2 text-xs font-medium text-red-600 hover:underline" onClick={() => desativar(m)}>Desativar avaliador</button>}
            </section>
          )
        })}
        {!mesas.length && <p className="text-sm text-stone-500">Nenhum avaliador nesta bateria.</p>}
      </div>
      {semGrupo.length > 0 && (
        <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
          <h3 className="font-semibold text-stone-800">Sem grupo ({semGrupo.length})</h3>
          <ul className="divide-y divide-stone-100">{semGrupo.map((a) => <LinhaAtleta key={a.id} X={X} a={a} b={b} onClick={() => setEditar(a.id)} />)}</ul>
        </section>
      )}
      {prep && <Botao variante="secundario" icone={<Plus className="size-4" />} carregando={ocupado === 'mesa'} onClick={adicionarAvaliador}>Adicionar avaliador</Botao>}
      {editar && <ModalEditarAtleta c={c} id={editar} onFechar={() => setEditar(null)} />}
      {modal === 'adicionar' && <ModalAdicionar c={c} b={b} onFechar={() => setModal('')} />}
      {modal === 'renomear' && <ModalRenomear c={c} b={b} onFechar={() => setModal('')} />}
    </div>
  )
}

function LinhaAtleta({ X, a, b, onClick }: { X: DadosExame; a: Atleta; b: Bateria | null; onClick: () => void }) {
  const n = X.notas[a.id]
  const r = X.resultados[a.id]
  const fin = b?.status === 'finalizada'
  return (
    <li>
      <button className="flex w-full flex-wrap items-center gap-3 py-2 text-left hover:bg-stone-50" onClick={onClick}>
        <div className="min-w-0 flex-1">
          <b className="text-sm text-stone-900">{a.nome}</b> {a.pcd && <ChipPcd obs={a.pcd_obs} />} {a.faltou && <Etiqueta cor="vermelho">Ausente</Etiqueta>}
          <MetaAtleta X={X} a={a} />
        </div>
        {b && (
          <div className="flex gap-1">
            {b.notas.map((f) => (
              <span key={f} title={COMP[f]} className={`min-w-10 rounded-md border px-1.5 py-0.5 text-center text-xs tabular-nums ${!fin && b.fase === f ? 'border-brand-300 bg-brand-50' : 'border-stone-200'}`}>
                <small className="block text-[9px] uppercase text-stone-400">{COMP[f].slice(0, 2)}</small>
                {f === 'kumite' && semKumite(a.graduacao) ? '×' : n?.[f] != null ? fmtNota(n[f]) : '—'}
              </span>
            ))}
            {fin && r && (
              <span className={`min-w-12 rounded-md px-1.5 py-0.5 text-center text-xs font-semibold tabular-nums ${r.situacao === 'aprovado' ? 'bg-emerald-50 text-emerald-800' : r.situacao === 'reprovado' ? 'bg-red-50 text-red-700' : 'bg-stone-100 text-stone-600'}`} title="Média">
                <small className="block text-[9px] uppercase opacity-70">Méd</small>{r.media != null ? fmtMedia(r.media, X.ex) : '—'}
              </span>
            )}
          </div>
        )}
      </button>
    </li>
  )
}

// ---------------------------------------------------------------- modais
function ModalEditarAtleta({ c, id, onFechar }: { c: CtxExame; id: string; onFechar: () => void }) {
  const { X } = c
  const aviso = useAviso()
  const a = X.atletas.find((x) => x.id === id)
  const n = a ? X.notas[a.id] : undefined
  const b = a ? bateriaDe(X, a.bateria_id) : undefined
  const notasDo = (b ? b.notas : FASES).filter((f) => !(f === 'kumite' && semKumite(a?.graduacao)))
  const [grupo, setGrupo] = useState(a?.mesa_id ?? '')
  const [falta, setFalta] = useState(!!a?.faltou)
  const [valores, setValores] = useState<Record<string, string>>(Object.fromEntries(notasDo.map((f) => [f, fmtNota(n?.[f])])))
  const [salvando, setSalvando] = useState(false)
  if (!a) return null
  const destinos = X.baterias.filter((d) => d.status !== 'finalizada' || d.id === a.bateria_id)

  async function salvar() {
    const novas: Record<string, number | null> = {}
    for (const f of notasDo) {
      const v = lerNota(valores[f])
      if (Number.isNaN(v)) return aviso.erro(`${COMP[f]}: use uma nota de 0 a 10.`)
      if (v !== (n?.[f] == null ? null : Number(n[f]))) novas[f] = v
    }
    const upd: Record<string, unknown> = {}
    const g = grupo || null
    if (g !== (a!.mesa_id || null)) {
      upd.mesa_id = g
      if (g) upd.ordem = atletasDoGrupo(X, g).reduce((m, x) => Math.max(m, x.ordem), 0) + 1
      else { upd.bateria_id = null; upd.ordem = 0 }
    }
    if (falta !== a!.faltou) upd.faltou = falta
    setSalvando(true)
    try {
      if (Object.keys(upd).length) checar(await supabase.from('exame_atletas').update(upd).eq('id', a!.id))
      for (const [f, v] of Object.entries(novas)) checar(await supabase.rpc('exame_lancar_nota', { p_atleta: a!.id, p_campo: f, p_valor: v }))
      if (upd.mesa_id !== undefined) aviso.ok(g ? `${a!.nome} foi para o Grupo ${mesaDe(X, g)?.numero ?? ''}.` : `${a!.nome} saiu da bateria.`)
      else if (Object.keys(upd).length || Object.keys(novas).length) aviso.ok('Atleta atualizado.')
      await c.atualizar(); onFechar()
    } catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }

  return (
    <Modal aberto onFechar={onFechar} titulo={a.nome}
      rodape={<><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao><Botao carregando={salvando} onClick={salvar}>Salvar</Botao></>}>
      <div className="space-y-4">
        <div className="flex flex-wrap gap-x-3 text-xs text-stone-500"><FaixaTag X={X} g={a.graduacao} />{a.idade != null && <span>{a.idade} anos</span>}<span>Prof. {a.professor_nome || '—'}</span><span>Teórica: {a.nota_teorica != null ? fmtNota(a.nota_teorica) : '—'}</span></div>
        <Campo rotulo="Bateria e grupo">
          <select value={grupo} onChange={(e) => setGrupo(e.target.value)} className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20">
            <option value="">Sem bateria</option>
            {destinos.map((d) => (
              <optgroup key={d.id} label={d.nome}>
                {mesasAtivas(X, d.id).map((g) => {
                  const agora = d.status === 'preparando' ? g : mesaNaFase(X, g.id, d.fase)!
                  return <option key={g.id} value={g.id}>Grupo {g.numero} — {d.status === 'preparando' ? 'começa com o' : 'agora com o'} Avaliador {agora.numero} ({nomeMembro(X, agora.examinador_id)})</option>
                })}
              </optgroup>
            ))}
          </select>
        </Campo>
        {b && b.status !== 'preparando' && b.status !== 'finalizada' && <p className="-mt-2 text-xs text-stone-500">Ao trocar de grupo, o atleta passa a girar junto com o novo grupo.</p>}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-brand-600" checked={falta} onChange={(e) => setFalta(e.target.checked)} /> Ausente</label>
        <Caixa titulo="Notas (como mestre você pode corrigir a qualquer momento)">
          <div className="grid gap-3 sm:grid-cols-3">
            {notasDo.map((f) => (
              <label key={f} className="block text-sm">
                <span className="mb-1 block font-medium text-stone-700">{COMP[f]}</span>
                <CampoNota valor={valores[f] ?? ''} placeholder="—" onChange={(t) => setValores((v) => ({ ...v, [f]: t }))} />
                <small className="mt-0.5 block text-xs text-stone-400">{n?.[`${f}_por` as 'kihon_por'] ? `por ${nomeMembro(X, n[`${f}_por` as 'kihon_por'])}` : ' '}</small>
              </label>
            ))}
          </div>
        </Caixa>
      </div>
    </Modal>
  )
}

function ListaMarcar({ X, grupos, marcados, setMarcados }: { X: DadosExame; grupos: { titulo: string; atletas: Atleta[] }[]; marcados: string[]; setMarcados: (v: string[]) => void }) {
  const [busca, setBusca] = useState('')
  const t = norm(busca)
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1"><Search className="absolute left-3 top-2.5 size-4 text-stone-400" />
          <Entrada className="pl-9" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por nome, faixa ou professor" /></div>
        <b className="text-sm text-stone-500">{marcados.length} selecionado(s)</b>
      </div>
      <div className="max-h-72 overflow-y-auto rounded-lg border border-stone-200">
        {grupos.map((g) => (
          <div key={g.titulo}>
            {g.titulo && <h4 className="sticky top-0 bg-stone-50 px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500">{g.titulo}</h4>}
            <ul className="divide-y divide-stone-100">
              {g.atletas.filter((a) => !t || norm([a.nome, a.graduacao, a.professor_nome, a.pcd ? 'pcd' : ''].join(' ')).includes(t)).map((a) => (
                <li key={a.id}><label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-stone-50">
                  <input type="checkbox" className="accent-brand-600" checked={marcados.includes(a.id)} onChange={(e) => setMarcados(e.target.checked ? [...marcados, a.id] : marcados.filter((x) => x !== a.id))} />
                  <span className="min-w-0 flex-1"><b className="text-sm">{a.nome}</b> {a.pcd && <ChipPcd obs={a.pcd_obs} />}<MetaAtleta X={X} a={a} /></span>
                </label></li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  )
}

function ModalAdicionar({ c, b, onFechar }: { c: CtxExame; b: Bateria; onFechar: () => void }) {
  const { X } = c
  const aviso = useAviso()
  const cmp = cmpAtletaCom(X.faixas)
  const grupos = mesasAtivas(X, b.id)
  const fora = X.atletas.filter((a) => a.bateria_id !== b.id && (!a.bateria_id || bateriaDe(X, a.bateria_id)?.status !== 'finalizada'))
  const sem = fora.filter((a) => !a.bateria_id).sort(cmp)
  const outras = X.baterias.filter((o) => o.id !== b.id && o.status !== 'finalizada').map((o) => ({ titulo: `Em ${o.nome}`, atletas: fora.filter((a) => a.bateria_id === o.id).sort(cmp) })).filter((x) => x.atletas.length)
  const [marcados, setMarcados] = useState<string[]>([])
  const [alvo, setAlvo] = useState('')
  const [salvando, setSalvando] = useState(false)
  if (!fora.length) {
    return <Modal aberto onFechar={onFechar} titulo={`Adicionar atletas — ${b.nome}`}><p className="text-sm text-stone-600">Não há atletas para adicionar: todos já estão nesta bateria ou em baterias finalizadas.</p></Modal>
  }
  async function adicionar() {
    const sel = fora.filter((a) => marcados.includes(a.id)).sort(cmp)
    if (!sel.length) return aviso.erro('Selecione pelo menos um atleta.')
    setSalvando(true)
    try {
      const qtd = new Map(grupos.map((g) => [g.id, atletasDoGrupo(X, g.id).length]))
      const ordem = new Map(grupos.map((g) => [g.id, atletasDoGrupo(X, g.id).reduce((m, x) => Math.max(m, x.ordem || 0), 0)]))
      for (const a of sel) {
        const g = alvo || [...qtd.entries()].sort((x, y) => x[1] - y[1])[0][0]
        qtd.set(g, qtd.get(g)! + 1); ordem.set(g, ordem.get(g)! + 1)
        checar(await supabase.from('exame_atletas').update({ mesa_id: g, ordem: ordem.get(g) }).eq('id', a.id))
      }
      aviso.ok(`${sel.length} atleta(s) adicionado(s) à ${b.nome}.`)
      await c.atualizar(); onFechar()
    } catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }
  return (
    <Modal aberto onFechar={onFechar} titulo={`Adicionar atletas — ${b.nome}`} largura="max-w-3xl"
      rodape={<><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao><Botao carregando={salvando} onClick={adicionar}>Adicionar</Botao></>}>
      <div className="space-y-3">
        <p className="text-xs text-stone-500">Marque os atletas que vão entrar nesta bateria. Quem já está em outra bateria sai de lá e vem para cá, levando as notas que já tiver.</p>
        <ListaMarcar X={X} grupos={[...(sem.length ? [{ titulo: 'Sem bateria', atletas: sem }] : []), ...outras]} marcados={marcados} setMarcados={setMarcados} />
        <Campo rotulo="Colocar no grupo">
          <Selecao value={alvo} onChange={(e) => setAlvo(e.target.value)} vazio="Distribuir nos grupos com menos atletas"
            opcoes={grupos.map((g) => ({ valor: g.id, rotulo: `Grupo ${g.numero} — Avaliador ${g.numero} (${nomeMembro(X, g.examinador_id)}) · ${atletasDoGrupo(X, g.id).length} atleta(s)` }))} />
        </Campo>
        {b.status !== 'preparando' && <p className="text-xs text-stone-500">A bateria já começou: o atleta passa a girar junto com o grupo escolhido.</p>}
      </div>
    </Modal>
  )
}

function ModalAvaliadores({ c, onFechar }: { c: CtxExame; onFechar: () => void }) {
  const { X } = c
  const aviso = useAviso()
  const pad = avaliadoresPadrao(X)
  const [pos, setPos] = useState<Record<string, string>>(Object.fromEntries(X.membros.map((m) => [m.user_id, pad.includes(m.user_id) ? String(pad.indexOf(m.user_id) + 1) : ''])))
  const [salvando, setSalvando] = useState(false)
  async function salvar() {
    const escolhas = Object.entries(pos).filter(([, v]) => v).map(([id, v]) => ({ id, pos: Number(v) }))
    const rep = escolhas.find((e, i) => escolhas.findIndex((o) => o.pos === e.pos) !== i)
    if (rep) return aviso.erro(`Dois professores estão como Avaliador ${rep.pos}. Cada posição só pode ter um.`)
    const lista = escolhas.sort((a, b) => a.pos - b.pos).map((e) => e.id)
    setSalvando(true)
    try {
      checar(await supabase.from('exames').update({ avaliadores: lista }).eq('id', X.ex.id))
      aviso.ok(lista.length ? `Avaliadores padrão salvos (${lista.length}).` : 'Avaliadores padrão removidos: as baterias voltam a vir com todos os professores.')
      await c.atualizar(); onFechar()
    } catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }
  return (
    <Modal aberto onFechar={onFechar} titulo="Definir avaliadores"
      rodape={<><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao><Botao carregando={salvando} onClick={salvar}>Salvar</Botao></>}>
      <p className="mb-3 text-xs text-stone-500">Escolha quem avalia neste exame e em qual posição cada um fica. Toda bateria nova já vem com esses avaliadores, nessa ordem: o Avaliador 1 recebe o Grupo 1, o Avaliador 2 recebe o Grupo 2 e assim por diante. Ainda dá para mudar em cada bateria.</p>
      <ul className="divide-y divide-stone-100">
        {X.membros.map((m) => (
          <li key={m.user_id} className="flex items-center gap-3 py-2">
            <b className="flex-1 text-sm">{m.nome || m.email}</b>
            <Selecao className="w-44" value={pos[m.user_id]} vazio="Não avalia" onChange={(e) => setPos((p) => ({ ...p, [m.user_id]: e.target.value }))}
              opcoes={X.membros.map((_, i) => ({ valor: String(i + 1), rotulo: `Avaliador ${i + 1}` }))} />
          </li>
        ))}
      </ul>
    </Modal>
  )
}

function ModalEspecial({ c, onFechar }: { c: CtxExame; onFechar: () => void }) {
  const { X } = c
  const aviso = useAviso()
  const livres = X.atletas.filter((a) => !a.bateria_id).sort(cmpAtletaCom(X.faixas))
  const n = proximaOrdem(X)
  const [nome, setNome] = useState(`Bateria ${n} — Especial`)
  const [marcados, setMarcados] = useState<string[]>([])
  const [notas, setNotas] = useState<Fase[]>([...FASES])
  const [ex, setEx] = useState<string[]>(marcadosIniciais(X))
  const [salvando, setSalvando] = useState(false)
  if (!livres.length) {
    return <Modal aberto onFechar={onFechar} titulo="Criar bateria especial"><p className="text-sm text-stone-600">Todos os atletas já estão em baterias. Para montar uma bateria especial, tire os atletas da bateria em que estão.</p></Modal>
  }
  async function criar() {
    const sel = livres.filter((a) => marcados.includes(a.id))
    if (!sel.length) return aviso.erro('Selecione pelo menos um atleta.')
    if (!notas.length) return aviso.erro('Marque pelo menos uma nota.')
    if (!ex.length) return aviso.erro('Marque pelo menos um avaliador.')
    const nm = nome.trim() || `Bateria ${n} — Especial`
    setSalvando(true)
    try {
      checar(await supabase.rpc('exame_criar_baterias', { p_exame: X.ex.id, p_plano: [planoBateria(nm, notas, sel, ex)] }))
      aviso.ok(`${nm} criada com ${sel.length} atleta(s).`)
      await c.atualizar(); onFechar()
    } catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }
  return (
    <Modal aberto onFechar={onFechar} titulo="Criar bateria especial" largura="max-w-3xl"
      rodape={<><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao><Botao carregando={salvando} onClick={criar}>Criar bateria</Botao></>}>
      <div className="space-y-4">
        <p className="text-xs text-stone-500">Escolha os atletas que vão formar uma bateria só deles, de qualquer graduação. Aparecem aqui os atletas que ainda não estão em nenhuma bateria.</p>
        <Campo rotulo="Nome da bateria"><Entrada value={nome} maxLength={120} onChange={(e) => setNome(e.target.value)} /></Campo>
        <ListaMarcar X={X} grupos={[{ titulo: '', atletas: livres }]} marcados={marcados} setMarcados={setMarcados} />
        <Caixa titulo="Notas avaliadas">
          <Chips marcados={notas} onChange={(v) => setNotas(FASES.filter((f) => v.includes(f)))} itens={FASES.map((f) => ({ id: f, rotulo: COMP[f] }))} />
          <p className="text-xs text-stone-500">A faixa branca nunca faz Kumitê, mesmo que ele esteja marcado.</p>
        </Caixa>
        <Caixa titulo="Avaliadores">
          <ChipsAvaliadores X={X} marcados={ex} onChange={setEx} />
          <p className="text-xs text-stone-500">Os atletas escolhidos são divididos igualmente entre os avaliadores marcados.</p>
        </Caixa>
      </div>
    </Modal>
  )
}

function ModalRenomear({ c, b, onFechar }: { c: CtxExame; b: Bateria; onFechar: () => void }) {
  const aviso = useAviso()
  const [nome, setNome] = useState(b.nome)
  const [salvando, setSalvando] = useState(false)
  async function salvar() {
    if (!nome.trim()) return aviso.erro('Digite um nome.')
    setSalvando(true)
    try { checar(await supabase.from('exame_baterias').update({ nome: nome.trim() }).eq('id', b.id)); await c.atualizar(); onFechar() }
    catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }
  return (
    <Modal aberto onFechar={onFechar} titulo="Renomear bateria"
      rodape={<><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao><Botao carregando={salvando} onClick={salvar}>Salvar</Botao></>}>
      <Campo rotulo="Nome"><Entrada value={nome} maxLength={80} autoFocus onChange={(e) => setNome(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && salvar()} /></Campo>
    </Modal>
  )
}

// evita aviso de import não usado em algumas versões do TS
void baseFaixa
