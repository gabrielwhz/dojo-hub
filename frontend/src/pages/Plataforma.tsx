// =============================================================================
// PLATAFORMA — só para os administradores do sistema (tabela admins_plataforma).
// Confere se o servidor de WhatsApp e a conta Asaas estão configurados, define
// a sua taxa por cobrança e mostra a situação de todas as academias.
// =============================================================================
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, Copy, RefreshCw, ShieldAlert, XCircle } from 'lucide-react'
import { checar, supabase } from '../lib/supabase'
import { useCarregar } from '../lib/useCarregar'
import { useNotificacoes } from '../lib/notificacoes'
import { integracao, ROTULO_STATUS_PAGAMENTO } from '../lib/integracoes'
import { data, reais } from '../lib/formato'
import { Botao, Campo, Carregando, Cartao, Entrada, Erro, Etiqueta, Selecao, Tabela, Td, useAviso } from '../components/ui'

type Diag = { itens: { item: string; ok: boolean; detalhe: string }[]; urls: Record<string, string> }

export default function Plataforma() {
  const nav = useNavigate()
  const { ehAdmin, carregando: carregandoAdmin } = useNotificacoes()
  if (carregandoAdmin) return <Carregando />
  if (!ehAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6 text-center">
        <div><ShieldAlert className="mx-auto size-10 text-stone-300" /><p className="mt-3 font-semibold">Área só para administradores da plataforma.</p>
          <Botao className="mt-4" variante="secundario" onClick={() => nav('/inicio')}>Voltar</Botao></div>
      </div>
    )
  }
  return (
    <div className="min-h-screen bg-stone-50">
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-5 py-3">
          <Botao variante="fantasma" tamanho="sm" icone={<ArrowLeft className="size-4" />} onClick={() => nav(-1)}>Voltar</Botao>
          <span className="text-lg font-semibold">Plataforma</span>
          <span className="text-sm text-stone-500">Administração do sistema</span>
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-6 px-5 py-8">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Diagnostico />
          <Configuracao />
        </div>
        <Academias />
      </main>
    </div>
  )
}

function Diagnostico() {
  const aviso = useAviso()
  const { dados, carregando, erro, recarregar } = useCarregar(() => integracao<Diag>('diagnostico'), [])
  const copiar = (t: string) => { navigator.clipboard.writeText(t); aviso.ok('Copiado') }
  return (
    <Cartao titulo="Configuração do servidor" acao={<Botao variante="fantasma" tamanho="sm" icone={<RefreshCw className="size-3.5" />} onClick={recarregar}>Verificar de novo</Botao>}>
      {carregando ? <Carregando texto="Verificando…" /> : erro ? <div className="p-5"><Erro msg={erro} /></div> : (
        <div className="space-y-4 p-5">
          <ul className="space-y-2">
            {dados!.itens.map((i) => (
              <li key={i.item} className="flex items-start gap-2 text-sm">
                {i.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-red-600" />}
                <span><b className="font-medium">{i.item}</b> <span className="text-stone-500">— {i.detalhe}</span></span>
              </li>
            ))}
          </ul>
          <div className="space-y-2 rounded-lg bg-stone-50 p-3 text-xs">
            <p className="font-medium text-stone-700">URL do "Mecanismo de validação de saque" (Asaas → Integrações → Mecanismos de segurança):</p>
            <button onClick={() => copiar(dados!.urls.webhook_saque)} className="flex w-full items-center gap-2 rounded border border-stone-200 bg-white px-2 py-1 text-left font-mono hover:border-brand-500">
              <span className="truncate">{dados!.urls.webhook_saque}</span><Copy className="ml-auto size-3 shrink-0" />
            </button>
          </div>
        </div>
      )}
    </Cartao>
  )
}

function Configuracao() {
  const aviso = useAviso()
  const [f, setF] = useState<any>(null)
  const [salvando, setSalvando] = useState(false)
  const { carregando } = useCarregar(async () => {
    const r = checar(await supabase.from('plataforma_config').select('*').maybeSingle())
    const x: any = r ?? {}
    setF({ ...x, modo: !x.repasse_automatico && x.id ? 'desligado' : x.repasse_modo ?? 'a_cada_pagamento' }); return r
  }, [])
  async function salvar() {
    setSalvando(true)
    try {
      checar(await supabase.from('plataforma_config').update({
        split_valor: Number(String(f.split_valor ?? 0).replace(',', '.')) || 0,
        split_wallet_id: (f.split_wallet_id ?? '').trim() || null,
        repasse_automatico: f.modo !== 'desligado',
        repasse_modo: f.modo === 'diario' ? 'diario' : 'a_cada_pagamento',
        repasse_minimo: Number(String(f.repasse_minimo ?? 10).replace(',', '.')) || 0,
        updated_at: new Date().toISOString(),
      }).eq('id', true))
      aviso.ok('Configuração salva')
    } catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }
  if (carregando || !f) return <Cartao titulo="Sua taxa e repasses"><Carregando /></Cartao>
  return (
    <Cartao titulo="Sua taxa e repasses">
      <div className="space-y-4 p-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo rotulo="Sua taxa por cobrança paga (R$)" ajuda="0 = não cobrar nada. Sai do valor que a academia recebe.">
            <Entrada inputMode="decimal" value={f.split_valor ?? ''} onChange={(e) => setF({ ...f, split_valor: e.target.value })} />
          </Campo>
          <Campo rotulo="Seu walletId no Asaas" ajuda="Asaas → Integrações → Chave de API → walletId.">
            <Entrada value={f.split_wallet_id ?? ''} onChange={(e) => setF({ ...f, split_wallet_id: e.target.value })} />
          </Campo>
          <Campo rotulo="Repasse mínimo (R$)" ajuda="Saldo menor que isso espera juntar mais.">
            <Entrada inputMode="decimal" value={f.repasse_minimo ?? ''} onChange={(e) => setF({ ...f, repasse_minimo: e.target.value })} />
          </Campo>
          <Campo rotulo="Quando mandar o dinheiro para as academias">
            <Selecao value={f.modo} onChange={(e) => setF({ ...f, modo: e.target.value })} opcoes={[
              { valor: 'a_cada_pagamento', rotulo: 'Na hora, a cada pagamento' },
              { valor: 'diario', rotulo: 'Uma vez por dia (10h)' },
              { valor: 'desligado', rotulo: 'Desligado (só manual)' },
            ]} />
          </Campo>
        </div>
        <Botao className="w-full" carregando={salvando} onClick={salvar}>Salvar</Botao>
      </div>
    </Cartao>
  )
}

function Academias() {
  const { dados, carregando, erro } = useCarregar(async () => checar(await supabase.rpc('plataforma_visao_geral')) as any[], [])
  const corWa = (s: string) => s === 'conectado' ? 'verde' : s === 'conectando' ? 'amarelo' : 'cinza'
  const corPg = (s: string) => ({ aprovada: 'verde', em_analise: 'azul', documentos_pendentes: 'amarelo', rejeitada: 'vermelho' } as any)[s] ?? 'cinza'
  return (
    <Cartao titulo={`Academias${dados ? ` (${dados.length})` : ''}`}>
      {carregando ? <Carregando /> : erro ? <div className="p-5"><Erro msg={erro} /></div> : (
        <Tabela colunas={['Academia', 'Dono', 'Alunos ativos', 'WhatsApp', 'Recebimentos', 'Recebido no mês', 'Repassado no mês']}>
          {dados!.map((a) => (
            <tr key={a.academy_id}>
              <Td><div className="font-medium">{a.nome}</div><div className="text-xs text-stone-500">desde {data(a.criada_em)}</div></Td>
              <Td className="text-stone-600">{a.dono_email}</Td>
              <Td>{a.alunos}</Td>
              <Td><Etiqueta cor={corWa(a.whatsapp_status)}>{a.whatsapp_status}</Etiqueta>{a.whatsapp_numero && <div className="mt-0.5 text-xs text-stone-500">{a.whatsapp_numero}</div>}</Td>
              <Td><Etiqueta cor={corPg(a.pagamento_status)}>{(ROTULO_STATUS_PAGAMENTO as any)[a.pagamento_status] ?? a.pagamento_status}</Etiqueta>{!a.pagamento_gerenciado && a.pagamento_status === 'aprovada' && <div className="mt-0.5 text-xs text-stone-500">conta própria</div>}</Td>
              <Td>{reais(a.recebido_mes)}</Td>
              <Td>{reais(a.repassado_mes)}{a.ultimo_repasse_status === 'falhou' && <div className="text-xs text-red-600">último falhou</div>}</Td>
            </tr>
          ))}
        </Tabela>
      )}
    </Cartao>
  )
}
