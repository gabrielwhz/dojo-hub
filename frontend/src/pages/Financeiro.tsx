import AjudaPagina from '../components/Ajuda'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Plus, RefreshCw, Search, Trash2 } from 'lucide-react'
import { checar, supabase } from '../lib/supabase'
import { useCarregar } from '../lib/useCarregar'
import { useAoVivo } from '../lib/aoVivo'
import { useAcademia } from '../contexts/Sessao'
import { FORMAS, data, hojeISO, mesAno, primeiroDiaMes, reais, somaMes } from '../lib/formato'
import { ModalCobrancaAvulsa, TabelaCobrancas } from '../components/Cobrancas'
import RecebimentosOnline from '../components/RecebimentosOnline'
import {
  Abas, Botao, Cabecalho, Campo, Carregando, Cartao, confirmar, Entrada, Erro, Etiqueta, Indicador, Modal, Selecao, Tabela, Td, useAviso,
} from '../components/ui'

const nomeMes = (iso: string) => {
  const t = new Date(iso + 'T12:00').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
  return t[0].toUpperCase() + t.slice(1)
}

export default function Financeiro() {
  const [params] = useSearchParams()
  const { academia } = useAcademia()
  const verRecebimentos = ['dono', 'admin', 'financeiro'].includes(academia?.papel ?? '')
  const [aba, setAba] = useState(params.get('aba') === 'recebimentos' ? 'recebimentos' : 'cobrancas')
  const [mes, setMes] = useState(primeiroDiaMes())
  return (
    <>
      <Cabecalho titulo="Financeiro" subtitulo="Mensalidades, pagamentos em espécie e caixa da academia." acoes={
        <div className="flex items-center gap-1 rounded-lg border border-stone-200 bg-white p-1 shadow-sm">
          <Botao variante="fantasma" tamanho="sm" onClick={() => setMes(somaMes(mes, -1))}><ChevronLeft className="size-4" /></Botao>
          <span className="w-40 text-center text-sm font-medium">{nomeMes(mes)}</span>
          <Botao variante="fantasma" tamanho="sm" onClick={() => setMes(somaMes(mes, 1))}><ChevronRight className="size-4" /></Botao>
        </div>
      } />
      <AjudaPagina id="financeiro" passos={[
          <>Todo dia 1º as mensalidades do mês são criadas sozinhas (ou clique em <b>Gerar mensalidades</b>).</>,
          <>A situação é automática: <b>No prazo</b> (ainda não venceu), <b>Pendente</b> (venceu e não foi paga) e <b>Pago</b>.</>,
          <>Pagou em dinheiro? Clique em <b>Receber</b>. O valor entra no caixa e o boleto é cancelado no banco.</>,
          <>Na aba <b>Caixa</b>, lance também as despesas (aluguel, material…) para ver o saldo do mês.</>,
        ]} />
      <Abas ativa={aba} onChange={setAba} abas={[
        { id: 'cobrancas', rotulo: 'Cobranças' },
        ...(verRecebimentos ? [{ id: 'recebimentos', rotulo: 'Boleto e Pix' }] : []),
        { id: 'caixa', rotulo: 'Caixa' }, { id: 'resumo', rotulo: 'Resumo anual' },
      ]} />
      {aba === 'cobrancas' && <AbaCobrancas mes={mes} situacaoInicial={params.get('situacao') ?? ''} />}
      {aba === 'recebimentos' && verRecebimentos && <RecebimentosOnline mes={mes} />}
      {aba === 'caixa' && <AbaCaixa mes={mes} />}
      {aba === 'resumo' && <AbaResumo />}
    </>
  )
}

function AbaCobrancas({ mes, situacaoInicial }: { mes: string; situacaoInicial: string }) {
  const { academia, dojoId, pode } = useAcademia()
  const aviso = useAviso()
  const [situacao, setSituacao] = useState(situacaoInicial)
  const [forma, setForma] = useState('')
  const [busca, setBusca] = useState('')
  const [avulsa, setAvulsa] = useState(false)
  const [gerando, setGerando] = useState(false)
  const todasVencidas = situacao === 'pendente'

  const { dados, carregando, erro, recarregar } = useCarregar(async () => {
    let q = supabase.from('v_cobrancas').select('*').eq('academy_id', academia!.id).order('vencimento').order('aluno_nome')
    // "Pendente" mostra todas as vencidas, de qualquer mês
    if (!todasVencidas) q = q.gte('vencimento', mes).lt('vencimento', somaMes(mes, 1))
    if (dojoId) q = q.eq('dojo_id', dojoId)
    return checar(await q) as any[]
  }, [academia?.id, dojoId, mes, todasVencidas])
  // Pagamento confirmado pelo banco (webhook) aparece sem precisar recarregar
  useAoVivo(['cobrancas'], recarregar, academia?.id)

  const lista = useMemo(() => (dados ?? []).filter((c) =>
    (!situacao || c.situacao === situacao) && (!forma || c.forma_cobranca === forma) &&
    (!busca || `${c.aluno_nome} ${c.responsavel_nome}`.toLowerCase().includes(busca.toLowerCase()))), [dados, situacao, forma, busca])

  // Boletos/Pix que ainda não saíram (gerando ou com erro)
  const { dados: temGateway } = useCarregar(async () => checar(await supabase.rpc('academia_tem_gateway', { p_academy: academia!.id })) as boolean, [academia?.id])
  const semBoleto = (dados ?? []).filter((c) => c.status === 'aberta' && (c.forma_cobranca === 'boleto' || c.forma_cobranca === 'pix') && !c.gateway_id)
  const comErro = semBoleto.filter((c) => c.gateway_erro).length
  const [emitindo, setEmitindo] = useState(false)
  async function emitirAgora() {
    setEmitindo(true)
    try {
      checar(await supabase.rpc('emitir_cobrancas_agora', { p_academy: academia!.id }))
      aviso.ok('Gerando os boletos e Pix… eles aparecem aqui em alguns segundos e são enviados pelo WhatsApp.')
      setTimeout(recarregar, 4000); setTimeout(recarregar, 10000)
    } catch (e) { aviso.erro(e as Error) } finally { setEmitindo(false) }
  }

  const soma = (s: string) => (dados ?? []).filter((c) => c.situacao === s).reduce((t, c) => t + Number(s === 'pago' ? c.valor_pago : c.valor - c.desconto), 0)

  async function gerar() {
    if (!confirmar(`Gerar as mensalidades de ${mesAno(mes)} para todas as matrículas ativas? (cobranças que já existem não são duplicadas)`)) return
    setGerando(true)
    try {
      const n = checar(await supabase.rpc('gerar_mensalidades', { p_academy: academia!.id, p_competencia: mes })) as number
      aviso.ok(n ? `${n} mensalidade(s) gerada(s).${temGateway ? ' Os boletos e Pix estão sendo gerados e enviados aos responsáveis.' : ''}` : 'Nenhuma mensalidade nova — todas já existiam.')
      recarregar()
    } catch (e) { aviso.erro(e as Error) } finally { setGerando(false) }
  }

  return (
    <>
      {!todasVencidas && (
        <div className="mb-4 grid gap-4 sm:grid-cols-3">
          <Indicador rotulo="Pago" valor={reais(soma('pago'))} cor="verde" />
          <Indicador rotulo="No prazo" valor={reais(soma('no_prazo'))} cor="azul" />
          <Indicador rotulo="Pendente (vencido)" valor={reais(soma('pendente'))} cor="vermelho" />
        </div>
      )}
      {temGateway && semBoleto.length > 0 && (
        <div className={`mb-4 flex flex-wrap items-center gap-3 rounded-xl border p-4 text-sm ${comErro ? 'border-red-200 bg-red-50 text-red-900' : 'border-sky-200 bg-sky-50 text-sky-900'}`}>
          <span className="flex-1">
            {comErro
              ? <><b>{comErro} cobrança(s)</b> não conseguiram gerar boleto/Pix. O motivo aparece na coluna Pagamento.</>
              : <><b>{semBoleto.length} cobrança(s)</b> aguardando o boleto/Pix. Isso costuma levar poucos segundos.</>}
          </span>
          {pode.financeiro && <Botao tamanho="sm" variante="secundario" icone={<RefreshCw className="size-3.5" />} carregando={emitindo} onClick={emitirAgora}>{comErro ? 'Tentar de novo' : 'Gerar agora'}</Botao>}
        </div>
      )}
      <Cartao>
        <div className="flex flex-wrap items-center gap-3 border-b border-stone-100 p-4">
          <div className="relative min-w-52 flex-1">
            <Search className="absolute left-3 top-2.5 size-4 text-stone-400" />
            <Entrada className="pl-9" placeholder="Buscar aluno ou responsável" value={busca} onChange={(e) => setBusca(e.target.value)} />
          </div>
          <Selecao className="w-52" value={situacao} onChange={(e) => setSituacao(e.target.value)} vazio="Todas as situações" opcoes={[
            { valor: 'no_prazo', rotulo: 'No prazo' }, { valor: 'pendente', rotulo: 'Pendente (todas as vencidas)' },
            { valor: 'pago', rotulo: 'Pago' }, { valor: 'cancelado', rotulo: 'Cancelado' }]} />
          <Selecao className="w-36" value={forma} onChange={(e) => setForma(e.target.value)} vazio="Toda forma" opcoes={Object.entries(FORMAS).map(([valor, rotulo]) => ({ valor, rotulo }))} />
          <Botao variante="secundario" icone={<Plus className="size-4" />} onClick={() => setAvulsa(true)}>Avulsa</Botao>
          {pode.financeiroTotal && <Botao icone={<RefreshCw className="size-4" />} carregando={gerando} onClick={gerar}>Gerar mensalidades</Botao>}
        </div>
        {carregando ? <Carregando /> : erro ? <div className="p-4"><Erro msg={erro} /></div> : <TabelaCobrancas cobrancas={lista} onMudou={recarregar} />}
      </Cartao>
      <ModalCobrancaAvulsa aberto={avulsa} onFechar={() => setAvulsa(false)} onCriada={() => { setAvulsa(false); recarregar() }} />
    </>
  )
}

function AbaCaixa({ mes }: { mes: string }) {
  const { academia, dojoId, dojos, pode } = useAcademia()
  const aviso = useAviso()
  // Quem só tem acesso a alguns dojôs não lança despesas "da academia inteira"
  const vazio = { tipo: 'saida', categoria: 'aluguel', descricao: '', valor: '', data: hojeISO(), forma: 'pix', dojo_id: dojoId ?? (pode.financeiroTotal ? '' : dojos[0]?.id ?? '') }
  const [novo, setNovo] = useState<any | null>(null)

  const { dados, carregando, erro, recarregar } = useCarregar(async () => {
    let q = supabase.from('lancamentos').select('*, dojos(nome)').eq('academy_id', academia!.id)
      .gte('data', mes).lt('data', somaMes(mes, 1)).order('data', { ascending: false }).order('created_at', { ascending: false })
    if (dojoId) q = q.eq('dojo_id', dojoId)
    return checar(await q) as any[]
  }, [academia?.id, dojoId, mes])

  const ent = (dados ?? []).filter((l) => l.tipo === 'entrada').reduce((t, l) => t + Number(l.valor), 0)
  const sai = (dados ?? []).filter((l) => l.tipo === 'saida').reduce((t, l) => t + Number(l.valor), 0)
  const especie = (dados ?? []).filter((l) => l.tipo === 'entrada' && l.forma === 'dinheiro').reduce((t, l) => t + Number(l.valor), 0)

  async function salvar() {
    try {
      checar(await supabase.from('lancamentos').insert({
        academy_id: academia!.id, dojo_id: novo.dojo_id || null, tipo: novo.tipo, categoria: novo.categoria,
        descricao: novo.descricao || null, valor: Number(String(novo.valor).replace(',', '.')), data: novo.data, forma: novo.forma,
      }))
      aviso.ok('Lançamento registrado'); setNovo(null); recarregar()
    } catch (e) { aviso.erro(e as Error) }
  }
  async function excluir(l: any) {
    if (!confirmar('Excluir este lançamento?')) return
    try { checar(await supabase.from('lancamentos').delete().eq('id', l.id)); recarregar() } catch (e) { aviso.erro(e as Error) }
  }

  return (
    <>
      <div className="mb-4 grid gap-4 sm:grid-cols-4">
        <Indicador rotulo="Entradas" valor={reais(ent)} cor="verde" />
        <Indicador rotulo="Recebido em espécie" valor={reais(especie)} detalhe="Conferir com o dinheiro em caixa" />
        <Indicador rotulo="Saídas" valor={reais(sai)} cor="vermelho" />
        <Indicador rotulo="Saldo do mês" valor={reais(ent - sai)} cor={ent - sai >= 0 ? 'verde' : 'vermelho'} />
      </div>
      <Cartao titulo="Lançamentos" acao={<Botao tamanho="sm" icone={<Plus className="size-3.5" />} onClick={() => setNovo(vazio)}>Novo lançamento</Botao>}>
        {carregando ? <Carregando /> : erro ? <div className="p-4"><Erro msg={erro} /></div> : (
          <Tabela colunas={['Data', 'Descrição', 'Categoria', 'Dojô', 'Forma', 'Valor', '']} vazio="Nenhum lançamento neste mês.">
            {dados!.map((l) => (
              <tr key={l.id} className="hover:bg-stone-50">
                <Td>{data(l.data)}</Td>
                <Td>{l.descricao ?? '—'}{l.cobranca_id && <span className="ml-2 text-xs text-stone-400">(automático)</span>}</Td>
                <Td><Etiqueta>{l.categoria.replace('_', ' ')}</Etiqueta></Td>
                <Td className="text-stone-600">{l.dojos?.nome ?? 'Academia'}</Td>
                <Td className="text-stone-600">{l.forma ? FORMAS[l.forma] : '—'}</Td>
                <Td className={`font-medium tabular-nums ${l.tipo === 'entrada' ? 'text-emerald-700' : 'text-red-700'}`}>{l.tipo === 'entrada' ? '+' : '−'} {reais(l.valor)}</Td>
                <Td>{!l.cobranca_id && <Botao tamanho="sm" variante="fantasma" onClick={() => excluir(l)}><Trash2 className="size-4" /></Botao>}</Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>
      <Modal aberto={!!novo} onFechar={() => setNovo(null)} titulo="Novo lançamento"
        rodape={<><Botao variante="secundario" onClick={() => setNovo(null)}>Cancelar</Botao><Botao onClick={salvar}>Salvar</Botao></>}>
        {novo && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo rotulo="Tipo"><Selecao value={novo.tipo} onChange={(e) => setNovo({ ...novo, tipo: e.target.value })} opcoes={[{ valor: 'saida', rotulo: 'Saída (despesa)' }, { valor: 'entrada', rotulo: 'Entrada' }]} /></Campo>
            <Campo rotulo="Categoria"><Selecao value={novo.categoria} onChange={(e) => setNovo({ ...novo, categoria: e.target.value })} opcoes={
              ['aluguel', 'salario', 'material', 'kimonos', 'evento', 'federacao', 'energia_agua', 'marketing', 'venda', 'outro'].map((c) => ({ valor: c, rotulo: c.replace('_', ' / ') }))} /></Campo>
            <Campo rotulo="Descrição" className="sm:col-span-2"><Entrada value={novo.descricao} onChange={(e) => setNovo({ ...novo, descricao: e.target.value })} /></Campo>
            <Campo rotulo="Valor (R$)"><Entrada inputMode="decimal" value={novo.valor} onChange={(e) => setNovo({ ...novo, valor: e.target.value })} /></Campo>
            <Campo rotulo="Data"><Entrada type="date" value={novo.data} onChange={(e) => setNovo({ ...novo, data: e.target.value })} /></Campo>
            <Campo rotulo="Forma"><Selecao value={novo.forma} onChange={(e) => setNovo({ ...novo, forma: e.target.value })} opcoes={Object.entries(FORMAS).map(([valor, rotulo]) => ({ valor, rotulo }))} /></Campo>
            <Campo rotulo="Dojô"><Selecao value={novo.dojo_id} vazio={pode.financeiroTotal ? 'Academia (geral)' : undefined} onChange={(e) => setNovo({ ...novo, dojo_id: e.target.value })} opcoes={dojos.map((d) => ({ valor: d.id, rotulo: d.nome }))} /></Campo>
          </div>
        )}
      </Modal>
    </>
  )
}

function AbaResumo() {
  const { academia, dojoId } = useAcademia()
  const inicio = somaMes(primeiroDiaMes(), -11)
  const { dados, carregando, erro } = useCarregar(async () => {
    let q = supabase.from('v_resumo_financeiro').select('*').eq('academy_id', academia!.id).gte('mes', inicio).order('mes')
    if (dojoId) q = q.eq('dojo_id', dojoId)
    const linhas = checar(await q) as any[]
    // soma os dojôs por mês
    const porMes = new Map<string, any>()
    for (const l of linhas) {
      const m = porMes.get(l.mes) ?? { mes: l.mes, previsto: 0, recebido: 0, recebido_especie: 0, a_receber_no_prazo: 0, inadimplente: 0, qtd: 0 }
      m.previsto += Number(l.previsto); m.recebido += Number(l.recebido); m.recebido_especie += Number(l.recebido_especie)
      m.a_receber_no_prazo += Number(l.a_receber_no_prazo); m.inadimplente += Number(l.inadimplente); m.qtd += Number(l.qtd_cobrancas)
      porMes.set(l.mes, m)
    }
    return [...porMes.values()]
  }, [academia?.id, dojoId])

  if (carregando) return <Carregando />
  if (erro) return <Erro msg={erro} />
  const max = Math.max(1, ...dados!.map((m) => Math.max(m.previsto, m.recebido)))

  return (
    <div className="space-y-6">
      <Cartao titulo="Previsto × recebido (12 meses)">
        <div className="flex h-56 items-end gap-3 px-5 pb-2 pt-6">
          {dados!.length === 0 && <p className="m-auto text-sm text-stone-500">Sem dados ainda.</p>}
          {dados!.map((m) => (
            <div key={m.mes} className="flex flex-1 flex-col items-center gap-1" title={`Previsto ${reais(m.previsto)} · Recebido ${reais(m.recebido)}`}>
              <div className="flex h-44 w-full items-end justify-center gap-1">
                <div className="w-1/3 rounded-t bg-stone-300" style={{ height: `${(m.previsto / max) * 100}%` }} />
                <div className="w-1/3 rounded-t bg-brand-600" style={{ height: `${(m.recebido / max) * 100}%` }} />
              </div>
              <span className="text-[11px] text-stone-500">{mesAno(m.mes)}</span>
            </div>
          ))}
        </div>
        <div className="flex gap-4 px-5 pb-4 text-xs text-stone-500">
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-stone-300" /> Previsto</span>
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-brand-600" /> Recebido</span>
        </div>
      </Cartao>
      <Cartao>
        <Tabela colunas={['Mês', 'Cobranças', 'Previsto', 'Recebido', 'Em espécie', 'A receber', 'Inadimplente']}>
          {[...dados!].reverse().map((m) => (
            <tr key={m.mes}>
              <Td className="font-medium">{mesAno(m.mes)}</Td>
              <Td className="tabular-nums">{m.qtd}</Td>
              <Td className="tabular-nums">{reais(m.previsto)}</Td>
              <Td className="tabular-nums text-emerald-700">{reais(m.recebido)}</Td>
              <Td className="tabular-nums">{reais(m.recebido_especie)}</Td>
              <Td className="tabular-nums text-sky-700">{reais(m.a_receber_no_prazo)}</Td>
              <Td className="tabular-nums text-red-700">{reais(m.inadimplente)}</Td>
            </tr>
          ))}
        </Tabela>
      </Cartao>
    </div>
  )
}
