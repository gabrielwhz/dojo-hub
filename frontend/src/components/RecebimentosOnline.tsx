// Aba "Recebimentos online" do Financeiro: mostra (sem configurar nada) a
// conta de recebimento da academia — situação, saldo, para onde vai o dinheiro,
// pagamentos recebidos por boleto/Pix no mês e as transferências feitas.
// A configuração continua em Configurações → Integrações.
import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, ArrowRightLeft, Clock, Landmark, RefreshCw, Settings, Wallet } from 'lucide-react'
import { checar, supabase } from '../lib/supabase'
import { useCarregar } from '../lib/useCarregar'
import { useAoVivo } from '../lib/aoVivo'
import { useAcademia } from '../contexts/Sessao'
import { data, reais, somaMes } from '../lib/formato'
import { descreverDestino, integracao, ROTULO_STATUS_PAGAMENTO, type StatusPagamento } from '../lib/integracoes'
import { useStatusIntegracoes } from './IntegracoesGerenciadas'
import { Botao, Carregando, Cartao, Erro, Etiqueta, Indicador, Tabela, Td } from './ui'

const STATUS_REPASSE: Record<string, { txt: string; cor: 'verde' | 'vermelho' | 'amarelo' }> = {
  solicitado: { txt: 'Processando', cor: 'amarelo' },
  aprovado: { txt: 'Processando', cor: 'amarelo' },
  concluido: { txt: 'Concluída', cor: 'verde' },
  falhou: { txt: 'Falhou', cor: 'vermelho' },
  cancelado: { txt: 'Cancelada', cor: 'vermelho' },
}

const hora = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

export default function RecebimentosOnline({ mes }: { mes: string }) {
  const { academia } = useAcademia()
  const configura = academia?.papel === 'dono' || academia?.papel === 'admin'
  const { dados: st, carregando: carregandoSt, erro: erroSt, recarregar: recarregarSt } = useStatusIntegracoes()
  const pg = st?.pagamento ?? null
  const status: StatusPagamento = pg?.gerenciado ? pg.status : 'nao_iniciado'
  const ativa = status === 'aprovada'

  // Saldo que está na conta de recebimento esperando a transferência
  const { dados: saldo, carregando: carregandoSaldo, recarregar: recarregarSaldo } = useCarregar(async () => {
    if (!ativa) return null
    const r = await integracao<{ saldo: number | null }>('pg_saldo', { academia: academia!.id }).catch(() => ({ saldo: null }))
    return r.saldo
  }, [academia?.id, ativa])

  // Movimento do mês escolhido no topo da página
  const ate = somaMes(mes, 1)
  const { dados: mov, carregando: carregandoMov, recarregar: recarregarMov } = useCarregar(async () => {
    const id = academia!.id
    const [recebidos, repasses, abertas] = await Promise.all([
      supabase.from('v_cobrancas').select('id, aluno_nome, descricao, forma_pagamento, valor_pago, pago_em')
        .eq('academy_id', id).eq('baixa_origem', 'gateway').gte('pago_em', mes).lt('pago_em', ate)
        .order('pago_em', { ascending: false }),
      supabase.from('repasses').select('*').eq('academy_id', id)
        .gte('created_at', `${mes}T00:00:00-03:00`).lt('created_at', `${ate}T00:00:00-03:00`)
        .order('created_at', { ascending: false }),
      supabase.from('cobrancas').select('valor, desconto, gateway_id, gateway_erro')
        .eq('academy_id', id).eq('status', 'aberta').in('forma_cobranca', ['boleto', 'pix']),
    ])
    const ab = (checar(abertas) ?? []) as any[]
    return {
      recebidos: (checar(recebidos) ?? []) as any[],
      repasses: (checar(repasses) ?? []) as any[],
      prontas: ab.filter((c) => c.gateway_id),
      aguardando: ab.filter((c) => !c.gateway_id && !c.gateway_erro).length,
      comErro: ab.filter((c) => !c.gateway_id && c.gateway_erro).length,
    }
  }, [academia?.id, mes])

  useAoVivo(['cobrancas', 'repasses'], () => { recarregarMov(); recarregarSaldo() }, academia?.id)

  const totais = useMemo(() => {
    const recebido = (mov?.recebidos ?? []).reduce((t, c) => t + Number(c.valor_pago ?? 0), 0)
    const transferido = (mov?.repasses ?? []).filter((r) => r.status === 'concluido').reduce((t, r) => t + Number(r.valor), 0)
    const emAberto = (mov?.prontas ?? []).reduce((t, c) => t + Number(c.valor) - Number(c.desconto ?? 0), 0)
    return { recebido, transferido, emAberto }
  }, [mov])

  if (carregandoSt) return <Carregando />
  if (erroSt) return <Erro msg={erroSt} />

  const linkConfig = configura && (
    <Link to="/configuracoes?aba=integracoes" className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-700 hover:underline">
      <Settings className="size-3.5" /> Configurar em Integrações
    </Link>
  )

  // ---------- Ainda não ativou (ou usa conta Asaas própria)
  if (!ativa) {
    const contaPropria = pg && !pg.gerenciado
    return (
      <Cartao>
        <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
          <div className="rounded-full bg-brand-50 p-3"><Wallet className="size-6 text-brand-600" /></div>
          {contaPropria ? (
            <>
              <h3 className="font-semibold text-stone-800">A academia usa a própria conta Asaas</h3>
              <p className="max-w-md text-sm text-stone-600">Os boletos e Pix são gerados normalmente na aba <b>Cobranças</b>. O saldo e as transferências ficam no painel do próprio Asaas.</p>
            </>
          ) : status === 'nao_iniciado' ? (
            <>
              <h3 className="font-semibold text-stone-800">Recebimento por boleto e Pix ainda não ativado</h3>
              <p className="max-w-md text-sm text-stone-600">
                Quando ativar, o sistema gera os boletos e Pix sozinho, dá baixa quando o aluno paga e transfere o dinheiro para a conta da academia.
                Tudo isso vai aparecer aqui.
              </p>
              {!configura && <p className="text-xs text-stone-500">Peça ao dono da academia para ativar em Configurações → Integrações.</p>}
            </>
          ) : (
            <>
              <h3 className="font-semibold text-stone-800">Conta em análise</h3>
              <p className="max-w-md text-sm text-stone-600">A conta de recebimento está sendo aprovada. Assim que ficar pronta, o saldo e os pagamentos aparecem aqui.</p>
              <Etiqueta cor="azul">{ROTULO_STATUS_PAGAMENTO[status]}</Etiqueta>
            </>
          )}
          {linkConfig}
        </div>
      </Cartao>
    )
  }

  // ---------- Conta ativa
  const atualizar = () => { recarregarSt(); recarregarSaldo(); recarregarMov() }
  return (
    <div className="space-y-5">
      {/* Situação da conta */}
      <Cartao titulo={<span className="flex items-center gap-2"><Landmark className="size-4 text-brand-600" /> Conta de recebimento</span>}
        acao={<div className="flex items-center gap-2">
          {pg?.sandbox && <Etiqueta cor="amarelo">Ambiente de testes</Etiqueta>}
          <Etiqueta cor="verde">{ROTULO_STATUS_PAGAMENTO[status]}</Etiqueta>
        </div>}>
        <div className="grid gap-4 p-5 sm:grid-cols-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-stone-500">Titular</p>
            <p className="mt-1 text-sm font-medium text-stone-800">{pg?.titular ?? '—'}</p>
            <p className="text-xs text-stone-500">{pg?.cpf_cnpj ?? ''}</p>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-stone-500">O dinheiro vai para</p>
            <p className="mt-1 text-sm font-medium text-stone-800">{descreverDestino(pg?.destino) ?? <span className="text-amber-700">Não informado</span>}</p>
          </div>
          <div className="flex flex-col items-start gap-2 sm:items-end">
            <Botao variante="fantasma" tamanho="sm" icone={<RefreshCw className="size-3.5" />} onClick={atualizar}>Atualizar</Botao>
            {linkConfig}
          </div>
        </div>
        {!pg?.destino && (
          <p className="mx-5 mb-5 flex items-center gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            <AlertTriangle className="size-4 shrink-0" /> Falta informar a chave Pix ou conta bancária. Sem isso o dinheiro fica parado na conta de recebimento.
          </p>
        )}
      </Cartao>

      {/* Números */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Indicador rotulo="Saldo a transferir" cor="verde" icone={<Wallet className="size-4" />}
          valor={carregandoSaldo ? '…' : saldo == null ? '—' : reais(saldo)} detalhe="Ainda na conta de recebimento" />
        <Indicador rotulo="Recebido online no mês" cor="azul"
          valor={reais(totais.recebido)} detalhe={`${mov?.recebidos.length ?? 0} pagamento(s) por boleto/Pix`} />
        <Indicador rotulo="Transferido no mês" icone={<ArrowRightLeft className="size-4" />}
          valor={reais(totais.transferido)} detalhe="Já caiu na conta da academia" />
        <Indicador rotulo="Boletos/Pix em aberto" icone={<Clock className="size-4" />}
          valor={reais(totais.emAberto)} detalhe={`${mov?.prontas.length ?? 0} cobrança(s) aguardando pagamento`} />
      </div>

      {!!mov && (mov.aguardando > 0 || mov.comErro > 0) && (
        <p className="rounded-lg bg-sky-50 p-3 text-sm text-sky-900">
          {mov.aguardando > 0 && <>{mov.aguardando} cobrança(s) aguardando o boleto/Pix ser gerado. </>}
          {mov.comErro > 0 && <span className="text-red-700">{mov.comErro} com erro ao gerar. </span>}
          Veja na aba <b>Cobranças</b>.
        </p>
      )}

      {/* Transferências */}
      <Cartao titulo="Transferências para a conta da academia">
        {carregandoMov ? <Carregando /> : (
          <Tabela colunas={['Data', 'Valor', 'Destino', 'Tipo', 'Situação']} vazio="Nenhuma transferência neste mês.">
            {(mov?.repasses ?? []).map((r) => (
              <tr key={r.id} className="border-b border-stone-100 last:border-0">
                <Td>{data(r.created_at)} <span className="text-xs text-stone-400">{hora(r.created_at)}</span></Td>
                <Td className="font-medium tabular-nums">{reais(r.valor)}</Td>
                <Td className="text-stone-600">{descreverDestino(r.destino) ?? '—'}</Td>
                <Td className="text-stone-600">{r.origem === 'manual' ? 'Manual' : 'Automática'}</Td>
                <Td>
                  <Etiqueta cor={STATUS_REPASSE[r.status]?.cor ?? 'amarelo'}>{STATUS_REPASSE[r.status]?.txt ?? r.status}</Etiqueta>
                  {r.status === 'falhou' && r.erro && <p className="mt-1 max-w-xs text-xs text-red-700">{r.erro}</p>}
                </Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>

      {/* Pagamentos recebidos */}
      <Cartao titulo="Pagamentos recebidos por boleto e Pix">
        {carregandoMov ? <Carregando /> : (
          <Tabela colunas={['Pago em', 'Aluno', 'Referência', 'Forma', 'Valor']} vazio="Nenhum pagamento online neste mês.">
            {(mov?.recebidos ?? []).map((c) => (
              <tr key={c.id} className="border-b border-stone-100 last:border-0">
                <Td>{data(c.pago_em)}</Td>
                <Td className="font-medium">{c.aluno_nome}</Td>
                <Td className="text-stone-600">{c.descricao ?? 'Mensalidade'}</Td>
                <Td className="text-stone-600">{c.forma_pagamento === 'pix' ? 'Pix' : c.forma_pagamento === 'boleto' ? 'Boleto' : (c.forma_pagamento ?? '—')}</Td>
                <Td className="font-medium tabular-nums">{reais(c.valor_pago)}</Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>

      <p className="text-center text-[11px] text-stone-400">
        O valor transferido pode ser um pouco menor que o recebido por causa das tarifas do Asaas e da taxa da plataforma. Pagamentos processados por Asaas.
      </p>
    </div>
  )
}
