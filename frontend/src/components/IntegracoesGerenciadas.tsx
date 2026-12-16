// =============================================================================
// Integrações "sem complicação":
//  • WhatsApp: a academia lê um QR code e as mensagens saem do número dela.
//  • Receber pagamentos: a academia preenche os dados, envia os documentos pelo
//    link do Asaas e informa para onde o dinheiro vai. O resto é automático.
// As chaves ficam no servidor (edge function "integracoes-academia").
// =============================================================================
import { useEffect, useRef, useState } from 'react'
import { ArrowRightLeft, CheckCircle2, ExternalLink, Landmark, MessageCircle, QrCode, RefreshCw, Send, Smartphone, Unplug, Wallet } from 'lucide-react'
import { supabase, checar } from '../lib/supabase'
import { useCarregar } from '../lib/useCarregar'
import { useAcademia } from '../contexts/Sessao'
import { buscarCep, data, reais as moeda } from '../lib/formato'
import { ModalExcluirDeVez } from './ExcluirDeVez'
import {
  descreverDestino, Destino, Documento, integracao, ROTULO_STATUS_PAGAMENTO, StatusIntegracoes, StatusPagamento,
} from '../lib/integracoes'
import { Botao, Campo, Carregando, Cartao, confirmar, Entrada, Etiqueta, Modal, Selecao, useAviso } from './ui'

export function useStatusIntegracoes() {
  const { academia } = useAcademia()
  return useCarregar(async () =>
    (checar(await supabase.rpc('status_integracoes', { p_academy: academia!.id })) ?? { whatsapp: null, pagamento: null }) as StatusIntegracoes,
  [academia?.id])
}

// ============================================================================= WhatsApp
export function CartaoWhatsApp({ st, onMudou }: { st: StatusIntegracoes['whatsapp']; onMudou: () => void }) {
  const { academia } = useAcademia()
  const aviso = useAviso()
  const [qrAberto, setQrAberto] = useState(false)
  const [testeTel, setTesteTel] = useState('')
  const [ocupado, setOcupado] = useState('')
  const gerenciado = st?.gerenciado
  const conectado = gerenciado && st?.status === 'conectado'
  const usaContaPropria = st && !st.gerenciado

  async function desconectar() {
    if (!confirmar('Desconectar o WhatsApp? As mensagens automáticas param até você conectar de novo.')) return
    setOcupado('desc')
    try { await integracao('wa_desconectar', { academia: academia!.id }); aviso.ok('WhatsApp desconectado'); onMudou() }
    catch (e) { aviso.erro(e as Error) } finally { setOcupado('') }
  }
  async function testar() {
    setOcupado('teste')
    try { await integracao('wa_testar', { academia: academia!.id, telefone: testeTel }); aviso.ok('Mensagem de teste enviada! Confira no celular.') }
    catch (e) { aviso.erro(e as Error) } finally { setOcupado('') }
  }
  async function atualizar() {
    setOcupado('st')
    try { await integracao('wa_status', { academia: academia!.id }); onMudou() } catch (e) { aviso.erro(e as Error) } finally { setOcupado('') }
  }

  return (
    <Cartao titulo={<span className="flex items-center gap-2"><MessageCircle className="size-4 text-emerald-600" /> WhatsApp</span>}
      acao={conectado ? <Etiqueta cor="verde">Conectado</Etiqueta> : usaContaPropria ? <Etiqueta cor="azul">Conta própria</Etiqueta> : st?.status === 'conectando' ? <Etiqueta cor="amarelo">Aguardando leitura</Etiqueta> : <Etiqueta>Desconectado</Etiqueta>}>
      <div className="space-y-4 p-5">
        {conectado ? (
          <>
            <div className="flex items-center gap-3 rounded-xl bg-emerald-50 p-4">
              <CheckCircle2 className="size-8 shrink-0 text-emerald-600" />
              <div>
                <p className="font-semibold text-emerald-900">Mensagens saindo do número {st?.numero ?? 'conectado'}</p>
                <p className="text-sm text-emerald-800">Lembretes de mensalidade, boletos e avisos de matrícula vão por este WhatsApp.</p>
              </div>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <Campo rotulo="Enviar uma mensagem de teste para" className="min-w-48 flex-1">
                <Entrada placeholder="(19) 99999-9999" value={testeTel} onChange={(e) => setTesteTel(e.target.value)} />
              </Campo>
              <Botao variante="secundario" icone={<Send className="size-4" />} carregando={ocupado === 'teste'} onClick={testar}>Testar</Botao>
            </div>
            <div className="flex flex-wrap gap-2 border-t border-stone-100 pt-4">
              <Botao variante="fantasma" tamanho="sm" icone={<RefreshCw className="size-3.5" />} carregando={ocupado === 'st'} onClick={atualizar}>Verificar conexão</Botao>
              <Botao variante="fantasma" tamanho="sm" icone={<QrCode className="size-3.5" />} onClick={() => setQrAberto(true)}>Trocar de número</Botao>
              <Botao variante="fantasma" tamanho="sm" icone={<Unplug className="size-3.5" />} carregando={ocupado === 'desc'} onClick={desconectar}>Desconectar</Botao>
            </div>
          </>
        ) : (
          <>
            <p className="text-sm text-stone-600">
              Conecte o WhatsApp da academia lendo um QR code, igual ao WhatsApp Web. Não precisa criar conta nem copiar chave nenhuma.
            </p>
            {usaContaPropria && (
              <p className="rounded-lg bg-sky-50 p-3 text-xs text-sky-900">
                Hoje a academia usa uma conta própria ({st?.provedor}) configurada em "Opções avançadas". Ao conectar por QR code, ela passa a ser usada no lugar.
              </p>
            )}
            <Botao className="w-full" icone={<QrCode className="size-4" />} onClick={() => setQrAberto(true)}>Conectar WhatsApp</Botao>
            <ul className="space-y-1 text-xs text-stone-500">
              <li>• Use de preferência um número <b>comercial</b> da academia, não o pessoal.</li>
              <li>• O celular pode ficar desligado depois: a conexão fica no nosso servidor.</li>
              <li>• O sistema manda só lembretes para os próprios alunos, com intervalo entre as mensagens. Mensagens em massa para desconhecidos podem bloquear o número.</li>
            </ul>
          </>
        )}
      </div>
      {qrAberto && <ModalQr onFechar={() => setQrAberto(false)} onConectado={() => { setQrAberto(false); onMudou(); aviso.ok('WhatsApp conectado!') }} />}
    </Cartao>
  )
}

/** QR code que se renova sozinho; fecha quando o celular conecta. */
function ModalQr({ onFechar, onConectado }: { onFechar: () => void; onConectado: () => void }) {
  const { academia } = useAcademia()
  const [qr, setQr] = useState<string | null>(null)
  const [erro, setErro] = useState('')
  const [segundos, setSegundos] = useState(40)
  const vivo = useRef(true)

  async function novoQr() {
    setErro('')
    try {
      const r = await integracao<{ status: string; qr?: string | null }>('wa_conectar', { academia: academia!.id })
      if (r.status === 'conectado') return onConectado()
      setQr(r.qr ?? null); setSegundos(40)
    } catch (e) { setErro((e as Error).message) }
  }

  useEffect(() => {
    vivo.current = true
    novoQr()
    const conferir = setInterval(async () => {
      try {
        const r = await integracao<{ status: string }>('wa_status', { academia: academia!.id })
        if (vivo.current && r.status === 'conectado') onConectado()
      } catch { /* tenta de novo no próximo ciclo */ }
    }, 3000)
    return () => { vivo.current = false; clearInterval(conferir) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // O QR do WhatsApp vence em ~1 minuto: troca a cada 40 s
  useEffect(() => {
    const t = setInterval(() => setSegundos((s) => {
      if (s <= 1) { novoQr(); return 40 }
      return s - 1
    }), 1000)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const imagem = qr ? (qr.startsWith('data:') ? qr : `data:image/png;base64,${qr}`) : null
  return (
    <Modal aberto onFechar={onFechar} titulo="Conectar o WhatsApp da academia" largura="max-w-2xl">
      <div className="grid gap-6 md:grid-cols-[1fr_auto]">
        <ol className="space-y-3 text-sm text-stone-700">
          {[
            <>Abra o <b>WhatsApp</b> no celular da academia.</>,
            <>Toque em <b>⋮ Mais opções</b> (Android) ou <b>Configurações</b> (iPhone).</>,
            <>Toque em <b>Aparelhos conectados</b> e depois em <b>Conectar aparelho</b>.</>,
            <>Aponte a câmera para o QR code ao lado.</>,
          ].map((p, i) => (
            <li key={i} className="flex gap-3">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">{i + 1}</span>
              <span className="pt-0.5">{p}</span>
            </li>
          ))}
          <li className="rounded-lg bg-stone-50 p-3 text-xs text-stone-500">Esta janela fecha sozinha quando o celular conectar.</li>
        </ol>
        <div className="flex flex-col items-center">
          <div className="flex size-64 items-center justify-center rounded-xl border border-stone-200 bg-white p-2">
            {erro ? <p className="p-4 text-center text-sm text-red-700">{erro}</p>
              : imagem ? <img src={imagem} alt="QR code para conectar o WhatsApp" className="size-full" />
              : <Carregando texto="Gerando QR code…" />}
          </div>
          <p className="mt-2 flex items-center gap-1 text-xs text-stone-500"><Smartphone className="size-3.5" /> Novo código em {segundos}s</p>
          {erro && <Botao className="mt-2" tamanho="sm" variante="secundario" onClick={novoQr}>Tentar de novo</Botao>}
        </div>
      </div>
    </Modal>
  )
}

// ============================================================================= Receber pagamentos
export function CartaoPagamentos({ st, onMudou }: { st: StatusIntegracoes['pagamento']; onMudou: () => void }) {
  const { academia } = useAcademia()
  const papel = academia?.papel
  const aviso = useAviso()
  const [cadastro, setCadastro] = useState(false)
  const [destinoAberto, setDestinoAberto] = useState(false)
  const [removerAberto, setRemoverAberto] = useState(false)
  const [ocupado, setOcupado] = useState('')
  const status: StatusPagamento = st?.gerenciado ? st.status : 'nao_iniciado'
  const usaContaPropria = st && !st.gerenciado
  const ehDono = papel === 'dono'

  const { dados: extra, recarregar: recarregarExtra } = useCarregar(async () => {
    if (status !== 'aprovada') return null
    const [s, reps] = await Promise.all([
      integracao<{ saldo: number | null }>('pg_saldo', { academia: academia!.id }).catch(() => ({ saldo: null })),
      supabase.from('repasses').select('*').eq('academy_id', academia!.id).order('created_at', { ascending: false }).limit(5),
    ])
    return { saldo: s.saldo, repasses: (reps.data ?? []) as any[] }
  }, [academia?.id, status])

  async function atualizar() {
    setOcupado('st')
    try { await integracao('pg_status', { academia: academia!.id }); onMudou() } catch (e) { aviso.erro(e as Error) } finally { setOcupado('') }
  }
  async function repassar() {
    if (!confirmar('Transferir agora todo o saldo disponível para a conta da academia?')) return
    setOcupado('rep')
    try {
      const r = await integracao<{ repassado?: number; pulado?: string; erro?: string }>('pg_repassar', { academia: academia!.id })
      if (r.repassado) aviso.ok(`Transferência de ${moeda(r.repassado)} solicitada. Cai na conta em instantes (Pix) ou no próximo dia útil (TED).`)
      else aviso.erro(r.pulado ?? r.erro ?? 'Não foi possível transferir agora')
      recarregarExtra()
    } catch (e) { aviso.erro(e as Error) } finally { setOcupado('') }
  }

  async function remover(nome: string, senha: string): Promise<string | null> {
    const { data: r, error } = await supabase.rpc('remover_integracao_pagamento', { p_academy: academia!.id, p_nome: nome, p_senha: senha })
    if (error) return error.message
    if (!r?.ok) return r?.erro ?? 'Não foi possível remover.'
    aviso.ok(r.cobrancas_para_gerar
      ? `Integração removida. ${r.cobrancas_para_gerar} cobrança(s) em aberto vão ganhar boleto/Pix novo quando você ativar de novo.`
      : 'Integração removida. Você já pode ativar os recebimentos de novo.')
    onMudou()
    return null
  }
  // Com dinheiro de verdade parado na conta, não deixa remover (o sistema perderia o acesso ao saldo)
  const saldoReal = !st?.sandbox && (extra?.saldo ?? 0) > 0
  const podeRemover = ehDono && !!st?.gerenciado && status !== 'nao_iniciado'

  const cor = { nao_iniciado: 'cinza', documentos_pendentes: 'azul', em_analise: 'azul', aprovada: 'verde', rejeitada: 'vermelho' } as const
  return (
    <Cartao titulo={<span className="flex items-center gap-2"><Wallet className="size-4 text-brand-600" /> Receber pagamentos (boleto e Pix)</span>}
      acao={usaContaPropria ? <Etiqueta cor="azul">Conta própria</Etiqueta> : <Etiqueta cor={cor[status]}>{ROTULO_STATUS_PAGAMENTO[status]}</Etiqueta>}>
      <div className="space-y-4 p-5">
        {status === 'nao_iniciado' && (
          <>
            <p className="text-sm text-stone-600">
              Ative para o sistema gerar <b>boletos e Pix</b> das mensalidades, dar <b>baixa sozinho</b> quando o aluno paga e
              <b> transferir o dinheiro</b> para a conta da academia. Leva uns 5 minutos.
            </p>
            <ol className="space-y-1.5 text-xs text-stone-600">
              <li><b>1.</b> Preencha os dados de quem recebe (CPF ou CNPJ da academia).</li>
              <li><b>2.</b> Confirme a identidade do responsável (foto do documento e selfie, pelo celular), se o Asaas pedir.</li>
              <li><b>3.</b> Informe a chave Pix ou conta bancária que vai receber o dinheiro.</li>
            </ol>
            {usaContaPropria && <p className="rounded-lg bg-sky-50 p-3 text-xs text-sky-900">Hoje a academia usa a própria conta Asaas configurada em "Opções avançadas". Ela continua funcionando até você ativar aqui.</p>}
            <Botao className="w-full" icone={<Landmark className="size-4" />} onClick={() => setCadastro(true)} disabled={!ehDono}>Ativar recebimentos</Botao>
            {!ehDono && <p className="text-center text-xs text-stone-500">Só o dono da academia pode ativar.</p>}
            <p className="text-center text-[11px] text-stone-400">Pagamentos processados por Asaas (instituição de pagamento autorizada pelo Banco Central).</p>
          </>
        )}

        {(status === 'documentos_pendentes' || status === 'em_analise' || status === 'rejeitada') && (
          <EmAnalise st={st!} onAprovada={() => { aviso.ok('Conta aprovada! A academia já pode receber por boleto e Pix.'); onMudou() }} />
        )}

        {status === 'aprovada' && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl bg-emerald-50 p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-emerald-800">Saldo a transferir</p>
                <p className="mt-1 text-2xl font-bold text-emerald-900">{extra?.saldo == null ? '—' : moeda(extra.saldo)}</p>
                <p className="text-xs text-emerald-800">Vai sozinho para a conta da academia assim que o pagamento cai.</p>
              </div>
              <div className="rounded-xl border border-stone-200 p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-stone-500">Recebe em</p>
                <p className="mt-1 text-sm font-medium text-stone-800">{descreverDestino(st?.destino) ?? <span className="text-amber-700">Não informado</span>}</p>
                {ehDono && <button className="mt-1 text-xs font-medium text-brand-700 hover:underline" onClick={() => setDestinoAberto(true)}>{st?.destino ? 'Alterar' : 'Informar agora'}</button>}
              </div>
            </div>
            {!st?.destino && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Informe a chave Pix ou conta bancária para o dinheiro ser transferido.</p>}
            <div className="flex flex-wrap gap-2">
              <Botao variante="secundario" tamanho="sm" icone={<ArrowRightLeft className="size-3.5" />} carregando={ocupado === 'rep'} onClick={repassar} disabled={!st?.destino || !extra?.saldo}>Transferir agora</Botao>
              <Botao variante="fantasma" tamanho="sm" icone={<RefreshCw className="size-3.5" />} onClick={recarregarExtra}>Atualizar saldo</Botao>
            </div>
            {st?.sandbox && (
              <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
                <b>Ambiente de testes:</b> nenhum dinheiro é real. Crie uma cobrança com boleto ou Pix no Financeiro (ela é gerada sozinha) e, no menu (⋯) dela, use <b>Simular pagamento (teste)</b>.
              </p>
            )}
            {!!extra?.repasses.length && (
              <div>
                <p className="mb-1.5 text-xs font-medium text-stone-500">Últimas transferências</p>
                <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200 text-sm">
                  {extra.repasses.map((r) => (
                    <li key={r.id} className="flex items-center gap-3 px-3 py-2">
                      <span className="text-stone-500">{data(r.created_at)}</span>
                      <span className="font-medium">{moeda(r.valor)}</span>
                      <span className="ml-auto"><Etiqueta cor={r.status === 'concluido' ? 'verde' : r.status === 'falhou' || r.status === 'cancelado' ? 'vermelho' : 'amarelo'}>
                        {{ solicitado: 'Processando', aprovado: 'Processando', concluido: 'Concluída', falhou: 'Falhou', cancelado: 'Cancelada' }[r.status as string]}</Etiqueta></span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className="text-[11px] text-stone-400">Conta em nome de {st?.titular} ({st?.cpf_cnpj}){st?.sandbox ? ' · ambiente de testes' : ''}. Pagamentos processados por Asaas.</p>
          </>
        )}
        {podeRemover && (
          <div className="border-t border-stone-100 pt-3 text-right">
            <button className="text-xs font-medium text-red-600 hover:underline" onClick={() => setRemoverAberto(true)}>Remover integração</button>
          </div>
        )}
      </div>
      {removerAberto && (
        <ModalExcluirDeVez aberto onFechar={() => setRemoverAberto(false)} titulo="Remover integração de boleto e Pix"
          nome={academia?.nome} rotuloNome="o nome da academia" textoBotao="Remover integração"
          avisos={[
            'A conta de recebimento deixa de ser usada pelo sistema.',
            'Boletos e Pix em aberto são cancelados. As cobranças continuam no Financeiro e ganham boleto/Pix novo quando você ativar de novo.',
            'O histórico de pagamentos recebidos é mantido.',
            st?.sandbox ? 'Ambiente de testes: o saldo de teste da conta antiga é descartado.' : 'Depois disso, para ativar de novo, é preciso preencher os dados de quem recebe outra vez.',
          ]}
          bloqueio={saldoReal ? <>Ainda há <b>{moeda(extra!.saldo!)}</b> na conta de recebimento. Transfira o saldo para a conta da academia antes de remover a integração.</> : undefined}
          onConfirmar={remover} />
      )}
      {cadastro && <ModalCadastro onFechar={() => setCadastro(false)} onCriado={() => { setCadastro(false); onMudou() }} />}
      {destinoAberto && <ModalDestino atual={st?.destino ?? null} onFechar={() => setDestinoAberto(false)} onSalvo={() => { setDestinoAberto(false); onMudou() }} />}
    </Cartao>
  )
}

/**
 * Conta de recebimento esperando aprovação. A tela se atualiza sozinha.
 * Só pede algo à academia quando o Asaas exige a confirmação de identidade
 * (foto do documento + selfie), que é obrigatória na conta de verdade.
 */
function EmAnalise({ st, onAprovada }: { st: NonNullable<StatusIntegracoes['pagamento']>; onAprovada: () => void }) {
  const { academia } = useAcademia()
  const [docs, setDocs] = useState<Documento[]>(st.documentos ?? [])
  const [status, setStatus] = useState<StatusPagamento>(st.status)
  const [ultima, setUltima] = useState(Date.now())
  const [agora, setAgora] = useState(Date.now())

  useEffect(() => {
    let vivo = true
    async function verificar() {
      if (document.hidden) return
      try {
        const r = await integracao<{ status: StatusPagamento; documentos?: Documento[] }>('pg_status', { academia: academia!.id })
        if (!vivo) return
        setUltima(Date.now()); setStatus(r.status); setDocs(r.documentos ?? [])
        if (r.status === 'aprovada') onAprovada()
      } catch { /* tenta de novo na próxima rodada */ }
    }
    verificar()
    const t = setInterval(verificar, 20000)
    const relogio = setInterval(() => setAgora(Date.now()), 5000)
    return () => { vivo = false; clearInterval(t); clearInterval(relogio) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [academia?.id])

  // Identidade pendente: o Asaas pede foto do documento e selfie (só na conta de verdade)
  const pendente = docs.find((d) => (d.status === 'NOT_SENT' || d.status === 'PENDING' || d.status === 'REJECTED') && d.link)
  const segundos = Math.max(0, Math.round((agora - ultima) / 1000))

  if (status === 'rejeitada' && !pendente) {
    return <p className="rounded-xl bg-red-50 p-4 text-sm text-red-900">O cadastro foi recusado na análise do Asaas. Fale com o suporte do sistema para entender o motivo.</p>
  }
  if (pendente && !st.sandbox) {
    return (
      <div className="space-y-3">
        <div className="rounded-xl bg-amber-50 p-4">
          <p className="font-semibold text-amber-900">{status === 'rejeitada' ? 'Precisamos de uma nova foto' : 'Falta só 1 passo: confirmar a identidade'}</p>
          <p className="mt-1 text-sm text-amber-900">
            {status === 'rejeitada' ? 'A foto enviada não foi aceita. Envie de novo, com boa luz e o documento inteiro aparecendo.'
              : 'O Banco Central exige uma foto do documento e uma selfie do responsável. Leva uns 2 minutos, pelo celular.'}
          </p>
        </div>
        <a href={pendente.link!} target="_blank" rel="noreferrer"
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-brand-700">
          Confirmar identidade <ExternalLink className="size-4" />
        </a>
        <p className="text-center text-xs text-stone-500">Depois de enviar, volte aqui: esta tela se atualiza sozinha.</p>
      </div>
    )
  }
  return (
    <div className="flex items-start gap-3 rounded-xl bg-sky-50 p-4">
      <RefreshCw className="mt-0.5 size-5 shrink-0 animate-spin text-sky-700 [animation-duration:3s]" />
      <div>
        <p className="font-semibold text-sky-900">Conta em análise</p>
        <p className="mt-0.5 text-sm text-sky-900">
          {st.sandbox ? 'Aguarde de 5 a 10 minutos.' : 'O Asaas está conferindo os dados. Costuma levar de algumas horas a 2 dias úteis.'}
          {' '}Você não precisa fazer nada: esta tela se atualiza sozinha.
        </p>
        <p className="mt-1 text-xs text-sky-700">Última verificação: {segundos < 10 ? 'agora' : `há ${segundos} s`}</p>
      </div>
    </div>
  )
}

/** Formulário único com os dados que o Asaas pede para abrir a conta de recebimento. */
function ModalCadastro({ onFechar, onCriado }: { onFechar: () => void; onCriado: () => void }) {
  const { academia } = useAcademia()
  const aviso = useAviso()
  const [pj, setPj] = useState(true)
  const [f, setF] = useState<Record<string, string>>({ name: academia?.nome ?? '', companyType: 'MEI' })
  const [enviando, setEnviando] = useState(false)
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }))

  async function cep(v: string) {
    set('postalCode', v)
    const r = await buscarCep(v)
    if (r) setF((x) => ({ ...x, address: r.logradouro || x.address, province: r.bairro || x.province }))
  }
  async function enviar() {
    setEnviando(true)
    try {
      await integracao('pg_criar', { academia: academia!.id, dados: { ...f, incomeValue: Number(String(f.incomeValue ?? '').replace(/\./g, '').replace(',', '.')) } })
      aviso.ok('Conta de recebimento criada! Agora é só aguardar a análise.')
      onCriado()
    } catch (e) { aviso.erro(e as Error) } finally { setEnviando(false) }
  }

  return (
    <Modal aberto onFechar={onFechar} titulo="Ativar recebimentos" largura="max-w-2xl"
      rodape={<><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao><Botao carregando={enviando} onClick={enviar}>{enviando ? 'Criando conta… (até 20 s)' : 'Criar conta de recebimento'}</Botao></>}>
      <div className="space-y-5">
        <div className="inline-flex rounded-lg bg-stone-100 p-1 text-sm">
          {[[true, 'Empresa (CNPJ)'], [false, 'Pessoa física (CPF)']].map(([v, r]) => (
            <button key={String(v)} onClick={() => setPj(v as boolean)} className={`rounded-md px-3 py-1.5 ${pj === v ? 'bg-white font-medium shadow-sm' : 'text-stone-600'}`}>{r as string}</button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo rotulo={pj ? 'Razão social' : 'Nome completo'} className="sm:col-span-2"><Entrada value={f.name ?? ''} onChange={(e) => set('name', e.target.value)} /></Campo>
          <Campo rotulo={pj ? 'CNPJ' : 'CPF'}><Entrada inputMode="numeric" value={f.cpfCnpj ?? ''} onChange={(e) => set('cpfCnpj', e.target.value)} /></Campo>
          {pj ? (
            <Campo rotulo="Tipo de empresa">
              <Selecao value={f.companyType} onChange={(e) => set('companyType', e.target.value)}
                opcoes={[{ valor: 'MEI', rotulo: 'MEI' }, { valor: 'LIMITED', rotulo: 'Limitada (LTDA)' }, { valor: 'INDIVIDUAL', rotulo: 'Individual (EI / SLU)' }, { valor: 'ASSOCIATION', rotulo: 'Associação' }]} />
            </Campo>
          ) : (
            <Campo rotulo="Data de nascimento"><Entrada type="date" value={f.birthDate ?? ''} onChange={(e) => set('birthDate', e.target.value)} /></Campo>
          )}
          <Campo rotulo="E-mail" ajuda="Não pode ser um e-mail que já tenha conta no Asaas."><Entrada type="email" value={f.email ?? ''} onChange={(e) => set('email', e.target.value)} /></Campo>
          <Campo rotulo="Celular"><Entrada inputMode="tel" value={f.mobilePhone ?? ''} onChange={(e) => set('mobilePhone', e.target.value)} /></Campo>
          <Campo rotulo={pj ? 'Faturamento mensal aproximado (R$)' : 'Renda mensal aproximada (R$)'}><Entrada inputMode="decimal" value={f.incomeValue ?? ''} onChange={(e) => set('incomeValue', e.target.value)} /></Campo>
          <Campo rotulo="CEP"><Entrada inputMode="numeric" value={f.postalCode ?? ''} onChange={(e) => cep(e.target.value)} /></Campo>
          <Campo rotulo="Endereço" className="sm:col-span-2"><Entrada value={f.address ?? ''} onChange={(e) => set('address', e.target.value)} /></Campo>
          <Campo rotulo="Número"><Entrada value={f.addressNumber ?? ''} onChange={(e) => set('addressNumber', e.target.value)} /></Campo>
          <Campo rotulo="Complemento"><Entrada value={f.complement ?? ''} onChange={(e) => set('complement', e.target.value)} /></Campo>
          <Campo rotulo="Bairro" className="sm:col-span-2"><Entrada value={f.province ?? ''} onChange={(e) => set('province', e.target.value)} /></Campo>
        </div>
        <p className="rounded-lg bg-stone-50 p-3 text-xs text-stone-600">
          Com estes dados abrimos a conta de recebimento da academia no Asaas, instituição de pagamento autorizada pelo Banco Central.
          Depois disso, o Asaas confere os dados; se pedir, você confirma a identidade com uma foto do documento e uma selfie. O dinheiro das mensalidades é transferido para a conta da academia.
        </p>
      </div>
    </Modal>
  )
}

function ModalDestino({ atual, onFechar, onSalvo }: { atual: Destino | null; onFechar: () => void; onSalvo: () => void }) {
  const { academia } = useAcademia()
  const aviso = useAviso()
  const [tipo, setTipo] = useState<'pix' | 'banco'>(atual?.tipo ?? 'pix')
  const [f, setF] = useState<Record<string, string>>(atual ? (atual as any) : { chave_tipo: 'CNPJ', tipo_conta: 'CONTA_CORRENTE' })
  const [salvando, setSalvando] = useState(false)
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }))

  async function salvar() {
    setSalvando(true)
    try { await integracao('pg_destino', { academia: academia!.id, destino: { ...f, tipo } }); aviso.ok('Conta de destino salva'); onSalvo() }
    catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }
  return (
    <Modal aberto onFechar={onFechar} titulo="Para onde vai o dinheiro"
      rodape={<><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao><Botao carregando={salvando} onClick={salvar}>Salvar</Botao></>}>
      <div className="space-y-4">
        <div className="inline-flex rounded-lg bg-stone-100 p-1 text-sm">
          {(['pix', 'banco'] as const).map((t) => (
            <button key={t} onClick={() => setTipo(t)} className={`rounded-md px-3 py-1.5 ${tipo === t ? 'bg-white font-medium shadow-sm' : 'text-stone-600'}`}>{t === 'pix' ? 'Chave Pix' : 'Conta bancária'}</button>
          ))}
        </div>
        {tipo === 'pix' ? (
          <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
            <Campo rotulo="Tipo da chave">
              <Selecao value={f.chave_tipo} onChange={(e) => set('chave_tipo', e.target.value)}
                opcoes={[{ valor: 'CNPJ', rotulo: 'CNPJ' }, { valor: 'CPF', rotulo: 'CPF' }, { valor: 'EMAIL', rotulo: 'E-mail' }, { valor: 'PHONE', rotulo: 'Celular' }, { valor: 'EVP', rotulo: 'Aleatória' }]} />
            </Campo>
            <Campo rotulo="Chave Pix"><Entrada value={f.chave ?? ''} onChange={(e) => set('chave', e.target.value)} /></Campo>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-3">
            <Campo rotulo="Código do banco" ajuda="Ex.: 001, 237, 341, 260"><Entrada inputMode="numeric" value={f.banco_codigo ?? ''} onChange={(e) => set('banco_codigo', e.target.value)} /></Campo>
            <Campo rotulo="Agência"><Entrada inputMode="numeric" value={f.agencia ?? ''} onChange={(e) => set('agencia', e.target.value)} /></Campo>
            <Campo rotulo="Conta e dígito">
              <div className="flex gap-1"><Entrada inputMode="numeric" value={f.conta ?? ''} onChange={(e) => set('conta', e.target.value)} /><Entrada className="w-14" value={f.digito ?? ''} onChange={(e) => set('digito', e.target.value)} /></div>
            </Campo>
            <Campo rotulo="Titular" className="sm:col-span-2"><Entrada value={f.titular ?? ''} onChange={(e) => set('titular', e.target.value)} /></Campo>
            <Campo rotulo="CPF/CNPJ do titular"><Entrada inputMode="numeric" value={f.cpf_cnpj ?? ''} onChange={(e) => set('cpf_cnpj', e.target.value)} /></Campo>
            <Campo rotulo="Tipo de conta" className="sm:col-span-3">
              <Selecao value={f.tipo_conta} onChange={(e) => set('tipo_conta', e.target.value)} opcoes={[{ valor: 'CONTA_CORRENTE', rotulo: 'Conta corrente' }, { valor: 'CONTA_POUPANCA', rotulo: 'Poupança' }]} />
            </Campo>
          </div>
        )}
        <p className="rounded-lg bg-stone-50 p-3 text-xs text-stone-600">
          Por segurança, a conta precisa ser do <b>mesmo titular</b> (mesmo CPF/CNPJ) da conta de recebimento. Só o dono da academia pode alterar este dado.
        </p>
      </div>
    </Modal>
  )
}
