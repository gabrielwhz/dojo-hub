import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Banknote, Copy, ExternalLink, FlaskConical, MoreHorizontal, Undo2, XCircle } from 'lucide-react'
import { checar, supabase } from '../lib/supabase'
import { FORMAS, data, hojeISO, mesAno, reais } from '../lib/formato'
import { Botao, Campo, confirmar, Entrada, Modal, Selecao, SituacaoCobranca, Tabela, Td, useAviso, AreaTexto } from './ui'
import { useAcademia } from '../contexts/Sessao'
import { integracao } from '../lib/integracoes'
import { useCarregar } from '../lib/useCarregar'

export type Cobranca = Record<string, any>

/** Tabela de cobranças com as ações de baixa em espécie, cancelamento e estorno. */
export function TabelaCobrancas({ cobrancas, onMudou, mostrarAluno = true }: { cobrancas: Cobranca[]; onMudou: () => void; mostrarAluno?: boolean }) {
  const { pode, academia } = useAcademia()
  const aviso = useAviso()
  const [pagando, setPagando] = useState<Cobranca | null>(null)
  // Ambiente de testes do Asaas: libera o botão "Simular pagamento"
  const { dados: sandbox } = useCarregar(async () => {
    const r = await supabase.rpc('status_integracoes', { p_academy: academia!.id })
    const pg = (r.data as any)?.pagamento
    return !!(pg?.gerenciado && pg?.sandbox)
  }, [academia?.id])

  async function simularPagamento(c: Cobranca) {
    try {
      await integracao('sandbox_pagar', { academia: academia!.id, cobranca: c.id })
      aviso.ok('Pagamento de teste enviado. A baixa automática aparece em alguns segundos.')
      setTimeout(onMudou, 4000)
    } catch (e) { aviso.erro(e as Error) }
  }
  const [menu, setMenu] = useState<string | null>(null)

  async function cancelar(c: Cobranca) {
    const motivo = window.prompt('Motivo do cancelamento:')
    if (!motivo) return
    try { checar(await supabase.rpc('cancelar_cobranca', { p_cobranca: c.id, p_motivo: motivo })); aviso.ok('Cobrança cancelada'); onMudou() }
    catch (e) { aviso.erro(e as Error) }
  }
  async function estornar(c: Cobranca) {
    const motivo = window.prompt('Motivo do estorno (a cobrança volta a ficar em aberto):')
    if (!motivo) return
    try { checar(await supabase.rpc('estornar_pagamento', { p_cobranca: c.id, p_motivo: motivo })); aviso.ok('Pagamento estornado'); onMudou() }
    catch (e) { aviso.erro(e as Error) }
  }

  const colunas = [...(mostrarAluno ? ['Aluno / responsável'] : []), 'Referência', 'Vencimento', 'Valor', 'Situação', 'Pagamento', '']
  return (
    <>
      <Tabela colunas={colunas} vazio="Nenhuma cobrança encontrada.">
        {cobrancas.map((c) => (
          <tr key={c.id} className="hover:bg-stone-50">
            {mostrarAluno && (
              <Td>
                <Link to={`/alunos/${c.aluno_id}`} className="font-medium hover:text-brand-600">{c.aluno_nome}</Link>
                <div className="text-xs text-stone-500">{c.responsavel_nome}</div>
              </Td>
            )}
            <Td>
              <div>{c.tipo === 'mensalidade' ? `Mensalidade ${mesAno(c.competencia)}` : c.descricao}</div>
              <div className="text-xs text-stone-500">{FORMAS[c.forma_cobranca]}{c.dojo_nome && mostrarAluno ? ` · ${c.dojo_nome}` : ''}</div>
            </Td>
            <Td>
              {data(c.vencimento)}
              {c.dias_atraso > 0 && <div className="text-xs text-red-600">{c.dias_atraso} dia(s) de atraso</div>}
            </Td>
            <Td className="tabular-nums">
              {reais(c.valor - c.desconto)}
              {c.situacao === 'pendente' && c.valor_atualizado_hoje && <div className="text-xs text-stone-500">hoje: {reais(c.valor_atualizado_hoje)}</div>}
            </Td>
            <Td><SituacaoCobranca s={c.situacao} /></Td>
            <Td className="text-xs text-stone-600">
              {c.status === 'paga' ? <>{data(c.pago_em)} · {FORMAS[c.forma_pagamento]}<br />{reais(c.valor_pago)}{c.baixa_origem === 'gateway' && ' · automático'}</> : '—'}
            </Td>
            <Td className="text-right">
              <div className="relative inline-flex items-center gap-1">
                {c.status === 'aberta' && pode.financeiro && (
                  <Botao tamanho="sm" variante="secundario" icone={<Banknote className="size-3.5" />} onClick={() => setPagando(c)}>Receber</Botao>
                )}
                <Botao tamanho="sm" variante="fantasma" onClick={() => setMenu(menu === c.id ? null : c.id)}><MoreHorizontal className="size-4" /></Botao>
                {menu === c.id && (
                  <div className="absolute right-0 top-8 z-20 w-52 rounded-lg border border-stone-200 bg-white py-1 text-left text-sm shadow-lg" onMouseLeave={() => setMenu(null)}>
                    {(c.fatura_url || c.boleto_url) && (
                      <>
                        <a href={c.fatura_url || c.boleto_url} target="_blank" rel="noreferrer" className="flex items-center gap-2 px-3 py-2 hover:bg-stone-50"><ExternalLink className="size-4" /> Abrir boleto/PIX</a>
                        <button className="flex w-full items-center gap-2 px-3 py-2 hover:bg-stone-50" onClick={() => { navigator.clipboard.writeText(c.fatura_url || c.boleto_url); aviso.ok('Link copiado'); setMenu(null) }}><Copy className="size-4" /> Copiar link</button>
                      </>
                    )}
                    {c.linha_digitavel && <button className="flex w-full items-center gap-2 px-3 py-2 hover:bg-stone-50" onClick={() => { navigator.clipboard.writeText(c.linha_digitavel); aviso.ok('Linha digitável copiada'); setMenu(null) }}><Copy className="size-4" /> Copiar linha digitável</button>}
                    {c.pix_copia_cola && <button className="flex w-full items-center gap-2 px-3 py-2 hover:bg-stone-50" onClick={() => { navigator.clipboard.writeText(c.pix_copia_cola); aviso.ok('PIX copia e cola copiado'); setMenu(null) }}><Copy className="size-4" /> Copiar PIX</button>}
                    {sandbox && c.status === 'aberta' && c.gateway_id && pode.gerir && <button className="flex w-full items-center gap-2 px-3 py-2 text-amber-800 hover:bg-amber-50" onClick={() => { setMenu(null); simularPagamento(c) }}><FlaskConical className="size-4" /> Simular pagamento (teste)</button>}
                    {c.status === 'aberta' && <button className="flex w-full items-center gap-2 px-3 py-2 text-red-700 hover:bg-red-50" onClick={() => { setMenu(null); cancelar(c) }}><XCircle className="size-4" /> Cancelar cobrança</button>}
                    {c.status === 'paga' && c.baixa_origem === 'manual' && pode.gerir && <button className="flex w-full items-center gap-2 px-3 py-2 hover:bg-stone-50" onClick={() => { setMenu(null); estornar(c) }}><Undo2 className="size-4" /> Estornar pagamento</button>}
                    {c.observacao && <div className="border-t border-stone-100 px-3 py-2 text-xs text-stone-500">{c.observacao}</div>}
                  </div>
                )}
              </div>
            </Td>
          </tr>
        ))}
      </Tabela>
      <ModalPagamento cobranca={pagando} onFechar={() => setPagando(null)} onPago={() => { setPagando(null); onMudou() }} />
    </>
  )
}

function ModalPagamento({ cobranca, onFechar, onPago }: { cobranca: Cobranca | null; onFechar: () => void; onPago: () => void }) {
  const aviso = useAviso()
  const [forma, setForma] = useState('dinheiro')
  const [valor, setValor] = useState('')
  const [dataPg, setDataPg] = useState(hojeISO())
  const [obs, setObs] = useState('')
  const [salvando, setSalvando] = useState(false)
  const sugerido = cobranca ? Number(cobranca.valor_atualizado_hoje ?? cobranca.valor - cobranca.desconto) : 0

  async function confirmarPg() {
    setSalvando(true)
    try {
      checar(await supabase.rpc('registrar_pagamento', {
        p_cobranca: cobranca!.id, p_forma: forma, p_valor: valor ? Number(valor.replace(',', '.')) : sugerido,
        p_data: dataPg, p_observacao: obs || null,
      }))
      aviso.ok('Pagamento registrado ✅ O responsável será avisado no WhatsApp.')
      setValor(''); setObs('')
      onPago()
    } catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }

  return (
    <Modal aberto={!!cobranca} onFechar={onFechar} titulo="Registrar pagamento"
      rodape={<><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao><Botao carregando={salvando} onClick={confirmarPg}>Confirmar recebimento</Botao></>}>
      {cobranca && (
        <div className="space-y-4">
          <div className="rounded-lg bg-stone-50 p-3 text-sm">
            <div className="font-medium">{cobranca.aluno_nome}</div>
            <div className="text-stone-500">{cobranca.tipo === 'mensalidade' ? `Mensalidade ${mesAno(cobranca.competencia)}` : cobranca.descricao} · vence {data(cobranca.vencimento)}</div>
            {cobranca.situacao === 'pendente' && <div className="mt-1 text-xs text-red-600">Vencida: valor com multa e juros até hoje = {reais(sugerido)}</div>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Campo rotulo="Forma">
              <Selecao value={forma} onChange={(e) => setForma(e.target.value)} opcoes={Object.entries(FORMAS).map(([valor, rotulo]) => ({ valor, rotulo }))} />
            </Campo>
            <Campo rotulo="Data"><Entrada type="date" value={dataPg} onChange={(e) => setDataPg(e.target.value)} /></Campo>
          </div>
          <Campo rotulo="Valor recebido" ajuda={`Deixe em branco para ${reais(sugerido)}`}>
            <Entrada inputMode="decimal" placeholder={sugerido.toFixed(2).replace('.', ',')} value={valor} onChange={(e) => setValor(e.target.value)} />
          </Campo>
          <Campo rotulo="Observação"><AreaTexto rows={2} value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Ex.: pago na secretaria, troco R$ 5" /></Campo>
          {cobranca.gateway_id && <p className="text-xs text-amber-700">O boleto emitido será cancelado automaticamente no banco.</p>}
        </div>
      )}
    </Modal>
  )
}

/** Modal para criar cobrança avulsa (exame de faixa, evento, taxa de matrícula...). */
export function ModalCobrancaAvulsa({ aberto, onFechar, onCriada, alunoFixo }: { aberto: boolean; onFechar: () => void; onCriada: () => void; alunoFixo?: string }) {
  const { academia } = useAcademia()
  const aviso = useAviso()
  const [alunos, setAlunos] = useState<any[]>([])
  const [f, setF] = useState({ aluno: alunoFixo ?? '', tipo: 'exame_faixa', descricao: '', valor: '', vencimento: hojeISO(), forma: 'pix' })
  const [salvando, setSalvando] = useState(false)

  async function abrir() {
    if (alunos.length) return
    const r = checar(await supabase.from('v_alunos').select('id, nome, dojo_id, responsavel_id, matricula_id').eq('academy_id', academia!.id).neq('status', 'inativo').order('nome')) as any[]
    setAlunos(r)
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (aberto) abrir().catch((e) => aviso.erro(e)) }, [aberto])

  async function salvar() {
    const a = alunos.find((x) => x.id === (alunoFixo ?? f.aluno))
    if (!a) return aviso.erro('Escolha o aluno')
    if (!a.responsavel_id) return aviso.erro('Este aluno ainda não tem responsável financeiro')
    setSalvando(true)
    try {
      checar(await supabase.from('cobrancas').insert({
        academy_id: academia!.id, dojo_id: a.dojo_id, aluno_id: a.id, responsavel_id: a.responsavel_id, matricula_id: a.matricula_id,
        tipo: f.tipo, descricao: f.descricao || { matricula: 'Taxa de matrícula', exame_faixa: 'Exame de faixa', evento: 'Evento', outro: 'Cobrança', mensalidade: 'Mensalidade' }[f.tipo],
        valor: Number(f.valor.replace(',', '.')), vencimento: f.vencimento, forma_cobranca: f.forma,
      }))
      aviso.ok(f.forma === 'dinheiro' ? 'Cobrança criada' : 'Cobrança criada. O boleto/PIX será emitido na próxima rotina.')
      onCriada()
    } catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }))

  return (
    <Modal aberto={aberto} onFechar={onFechar} titulo="Nova cobrança avulsa"
      rodape={<><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao><Botao carregando={salvando} onClick={salvar}>Criar cobrança</Botao></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        {!alunoFixo && (
          <Campo rotulo="Aluno" className="sm:col-span-2">
            <Selecao value={f.aluno} onChange={(e) => set('aluno', e.target.value)} vazio="Selecione…" opcoes={alunos.map((a) => ({ valor: a.id, rotulo: a.nome }))} />
          </Campo>
        )}
        <Campo rotulo="Tipo">
          <Selecao value={f.tipo} onChange={(e) => set('tipo', e.target.value)} opcoes={[
            { valor: 'exame_faixa', rotulo: 'Exame de faixa' }, { valor: 'matricula', rotulo: 'Taxa de matrícula' },
            { valor: 'evento', rotulo: 'Evento / campeonato' }, { valor: 'outro', rotulo: 'Outro' }]} />
        </Campo>
        <Campo rotulo="Descrição"><Entrada value={f.descricao} onChange={(e) => set('descricao', e.target.value)} placeholder="Opcional" /></Campo>
        <Campo rotulo="Valor (R$)"><Entrada inputMode="decimal" value={f.valor} onChange={(e) => set('valor', e.target.value)} /></Campo>
        <Campo rotulo="Vencimento"><Entrada type="date" value={f.vencimento} onChange={(e) => set('vencimento', e.target.value)} /></Campo>
        <Campo rotulo="Cobrar via" className="sm:col-span-2">
          <Selecao value={f.forma} onChange={(e) => set('forma', e.target.value)} opcoes={[
            { valor: 'pix', rotulo: 'PIX (gerado no gateway)' }, { valor: 'boleto', rotulo: 'Boleto (gerado no gateway)' }, { valor: 'dinheiro', rotulo: 'Dinheiro / sem gateway' }]} />
        </Campo>
      </div>
    </Modal>
  )
}

export function confirmarAcao(msg: string) { return confirmar(msg) }
