// =============================================================================
// GRADUAÇÕES (faixas) DO ALUNO
// O histórico manda: a faixa atual é sempre a da graduação com a data mais
// recente. Registrar, editar (faixa, data, examinador, observação) ou remover
// uma graduação atualiza a faixa atual sozinho (feito pelo banco).
// =============================================================================
import { useMemo, useState } from 'react'
import { Award, Pencil, Plus, Trash2 } from 'lucide-react'
import { checar, supabase } from '../lib/supabase'
import { data, hojeISO } from '../lib/formato'
import { AreaTexto, Botao, Campo, Cartao, confirmar, Entrada, Modal, Selecao, useAviso } from './ui'

export type Faixa = { id: string; nome: string; cor_hex: string | null; kyu_dan: string | null; ordem: number; ativo?: boolean }
export type Graduacao = {
  id: string; graduacao_id: string; data_exame: string; examinador: string | null; observacao: string | null; created_at: string
  graduacoes?: { nome: string; cor_hex: string | null; kyu_dan: string | null; ordem: number }
}

/** "1 ano e 3 meses", "5 meses", "12 dias" */
export function tempoDesde(iso: string) {
  const ini = new Date(iso + 'T00:00:00'), hoje = new Date()
  let meses = (hoje.getFullYear() - ini.getFullYear()) * 12 + (hoje.getMonth() - ini.getMonth())
  if (hoje.getDate() < ini.getDate()) meses--
  if (meses < 1) {
    const dias = Math.max(0, Math.floor((hoje.getTime() - ini.getTime()) / 86400000))
    return `${dias} dia${dias === 1 ? '' : 's'}`
  }
  const anos = Math.floor(meses / 12), resto = meses % 12
  const a = anos ? `${anos} ano${anos > 1 ? 's' : ''}` : ''
  const m = resto ? `${resto} ${resto > 1 ? 'meses' : 'mês'}` : ''
  return [a, m].filter(Boolean).join(' e ')
}

export const Faixinha = ({ cor, grande }: { cor?: string | null; grande?: boolean }) => (
  <span className={`inline-block shrink-0 rounded-sm ring-1 ring-black/15 ${grande ? 'h-5 w-10' : 'h-2.5 w-6'}`} style={{ background: cor ?? '#ddd' }} />
)

/** Próxima faixa na ordem (para sugerir no exame). */
export const proximaFaixa = (faixas: Faixa[], atualId?: string | null) => {
  const ativas = faixas.filter((f) => f.ativo !== false).sort((a, b) => a.ordem - b.ordem)
  const atual = ativas.find((f) => f.id === atualId)
  if (!atual) return ativas[0]
  return ativas.find((f) => f.ordem > atual.ordem) ?? atual
}

export default function GraduacoesAluno({ aluno, faixas, historico, podeEditar, onMudou }: {
  aluno: { id: string; academy_id: string; nome: string; graduacao_id: string | null }
  faixas: Faixa[]; historico: Graduacao[]; podeEditar: boolean; onMudou: () => void
}) {
  const aviso = useAviso()
  const [editando, setEditando] = useState<Partial<Graduacao> | null>(null)
  const ordenado = useMemo(() => [...historico].sort((a, b) => b.data_exame.localeCompare(a.data_exame) || b.created_at.localeCompare(a.created_at)), [historico])
  const atual = ordenado[0]
  const faixaAtual = faixas.find((f) => f.id === aluno.graduacao_id)

  async function remover(g: Graduacao) {
    if (!confirmar(`Remover a graduação "${g.graduacoes?.nome}" de ${data(g.data_exame)}? A faixa atual será ajustada pelo histórico.`)) return
    try { checar(await supabase.from('historico_graduacoes').delete().eq('id', g.id)); aviso.ok('Graduação removida'); onMudou() }
    catch (e) { aviso.erro(e as Error) }
  }

  return (
    <Cartao titulo="Graduação" acao={podeEditar && (
      <Botao tamanho="sm" icone={<Plus className="size-3.5" />}
        onClick={() => setEditando({ graduacao_id: proximaFaixa(faixas, aluno.graduacao_id)?.id, data_exame: hojeISO() })}>Registrar</Botao>
    )}>
      <div className="p-5">
        {/* Faixa atual */}
        {faixaAtual ? (
          <div className="flex items-center gap-3 rounded-xl bg-brand-50 p-3">
            <Faixinha cor={faixaAtual.cor_hex} grande />
            <div className="min-w-0">
              <p className="font-semibold leading-tight">{faixaAtual.nome}{faixaAtual.kyu_dan && <span className="font-normal text-stone-500"> · {faixaAtual.kyu_dan}</span>}</p>
              {atual && <p className="text-xs text-stone-500">desde {data(atual.data_exame)} · há {tempoDesde(atual.data_exame)}</p>}
            </div>
          </div>
        ) : (
          <p className="rounded-xl bg-stone-50 p-3 text-sm text-stone-500">Sem graduação registrada.</p>
        )}

        {/* Linha do tempo */}
        <h4 className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wide text-stone-500">Histórico</h4>
        {ordenado.length === 0 ? <p className="text-sm text-stone-500">Nenhum registro.</p> : (
          <ol className="relative space-y-3 border-l-2 border-stone-200 pl-4">
            {ordenado.map((g, i) => (
              <li key={g.id} className="group relative">
                <span className="absolute -left-[22px] top-1 size-3 rounded-full ring-2 ring-white" style={{ background: g.graduacoes?.cor_hex ?? '#ccc', outline: '1px solid rgba(0,0,0,.15)' }} />
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">
                      {g.graduacoes?.nome}{g.graduacoes?.kyu_dan && <span className="font-normal text-stone-500"> · {g.graduacoes.kyu_dan}</span>}
                      {i === 0 && <span className="ml-1.5 rounded bg-brand-100 px-1.5 py-0.5 text-[10px] font-semibold text-brand-800">ATUAL</span>}
                    </p>
                    <p className="text-xs text-stone-500">{data(g.data_exame)}{g.examinador && ` · examinador: ${g.examinador}`}</p>
                    {g.observacao && <p className="mt-0.5 text-xs text-stone-600">{g.observacao}</p>}
                  </div>
                  {podeEditar && (
                    <div className="flex shrink-0 gap-0.5 opacity-60 group-hover:opacity-100">
                      <button title="Editar" onClick={() => setEditando(g)} className="rounded p-1 text-stone-500 hover:bg-stone-100 hover:text-stone-800"><Pencil className="size-3.5" /></button>
                      <button title="Remover" onClick={() => remover(g)} className="rounded p-1 text-stone-500 hover:bg-red-50 hover:text-red-700"><Trash2 className="size-3.5" /></button>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>

      {editando && <ModalGraduacao aluno={aluno} faixas={faixas} inicial={editando} onFechar={() => setEditando(null)} onSalvo={() => { setEditando(null); onMudou() }} />}
    </Cartao>
  )
}

/** Registrar ou editar uma graduação (faixa, data do exame, examinador, observação). */
function ModalGraduacao({ aluno, faixas, inicial, onFechar, onSalvo }: {
  aluno: { id: string; academy_id: string; nome: string }; faixas: Faixa[]; inicial: Partial<Graduacao>; onFechar: () => void; onSalvo: () => void
}) {
  const aviso = useAviso()
  const [f, setF] = useState({
    graduacao_id: inicial.graduacao_id ?? '', data_exame: inicial.data_exame ?? hojeISO(),
    examinador: inicial.examinador ?? '', observacao: inicial.observacao ?? '',
  })
  const [salvando, setSalvando] = useState(false)
  const editar = Boolean(inicial.id)

  async function salvar() {
    if (!f.graduacao_id) return aviso.erro('Escolha a faixa')
    if (!f.data_exame || f.data_exame > hojeISO()) return aviso.erro('A data não pode ser no futuro')
    setSalvando(true)
    try {
      const dados = { graduacao_id: f.graduacao_id, data_exame: f.data_exame, examinador: f.examinador.trim() || null, observacao: f.observacao.trim() || null }
      if (editar) checar(await supabase.from('historico_graduacoes').update(dados).eq('id', inicial.id!))
      else checar(await supabase.from('historico_graduacoes').insert({ ...dados, academy_id: aluno.academy_id, aluno_id: aluno.id }))
      aviso.ok(editar ? 'Graduação atualizada' : 'Graduação registrada 🥋')
      onSalvo()
    } catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }

  return (
    <Modal aberto onFechar={onFechar} titulo={`${editar ? 'Editar' : 'Registrar'} graduação — ${aluno.nome}`}
      rodape={<><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao><Botao icone={<Award className="size-4" />} carregando={salvando} onClick={salvar}>Salvar</Botao></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo rotulo="Faixa" className="sm:col-span-2">
          <Selecao value={f.graduacao_id} vazio="Escolha…" onChange={(e) => setF({ ...f, graduacao_id: e.target.value })}
            opcoes={[...faixas].sort((a, b) => a.ordem - b.ordem).map((x) => ({ valor: x.id, rotulo: `${x.nome}${x.kyu_dan ? ` (${x.kyu_dan})` : ''}${x.ativo === false ? ' — inativa' : ''}` }))} />
        </Campo>
        <Campo rotulo="Data do exame / graduação"><Entrada type="date" max={hojeISO()} value={f.data_exame} onChange={(e) => setF({ ...f, data_exame: e.target.value })} /></Campo>
        <Campo rotulo="Examinador (opcional)"><Entrada value={f.examinador} onChange={(e) => setF({ ...f, examinador: e.target.value })} placeholder="Ex.: Sensei Carlos" /></Campo>
        <Campo rotulo="Observação (opcional)" className="sm:col-span-2"><AreaTexto rows={2} value={f.observacao} onChange={(e) => setF({ ...f, observacao: e.target.value })} placeholder="Ex.: exame de dezembro, aprovado com destaque" /></Campo>
      </div>
      <p className="mt-3 text-xs text-stone-500">A faixa atual do aluno é sempre a da graduação com a data mais recente.</p>
    </Modal>
  )
}
