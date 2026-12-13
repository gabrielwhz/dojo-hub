import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Trash2 } from 'lucide-react'
import { checar, supabase } from '../lib/supabase'
import { useCarregar } from '../lib/useCarregar'
import { useAcademia } from '../contexts/Sessao'
import { mascaraTelefone } from '../lib/formato'
import { Abas, AreaTexto, Botao, Cabecalho, Campo, Carregando, Cartao, confirmar, Entrada, Erro, Etiqueta, Modal, Selecao, Tabela, Td, useAviso } from '../components/ui'

const GATILHOS: Record<string, { nome: string; quando: (d: number) => string; temDias?: boolean }> = {
  matricula_recebida: { nome: 'Ficha recebida', quando: () => 'Quando os pais enviam a ficha online' },
  contrato_para_assinar: { nome: 'Contrato para assinar', quando: () => 'Quando o contrato é enviado ao ZapSign' },
  cobranca_gerada: { nome: 'Boleto do mês', quando: () => 'Quando o boleto/PIX é emitido' },
  lembrete_antes: { nome: 'Lembrete antes do vencimento', quando: (d) => `${d} dia(s) antes do vencimento, às 9h`, temDias: true },
  vence_hoje: { nome: 'Vence hoje', quando: () => 'No dia do vencimento, às 9h' },
  atraso: { nome: 'Cobrança em atraso', quando: (d) => `${d} dia(s) após o vencimento, às 9h`, temDias: true },
  pagamento_confirmado: { nome: 'Pagamento confirmado', quando: () => 'Quando o pagamento é baixado (boleto, PIX ou espécie)' },
}
const VARIAVEIS = ['responsavel_nome', 'aluno_nome', 'academia_nome', 'dojo_nome', 'valor', 'vencimento', 'competencia', 'link_boleto', 'linha_digitavel', 'pix', 'dias_atraso', 'link_assinatura']
const EXEMPLO: Record<string, string> = {
  responsavel_nome: 'Maria', aluno_nome: 'João', academia_nome: 'Academia Bushido', dojo_nome: 'Dojô Centro', valor: 'R$ 150,00',
  vencimento: '10/01/2027', competencia: '01/2027', link_boleto: 'https://www.asaas.com/i/abc123', linha_digitavel: '34191.79001 01043.510047…',
  pix: '00020126…', dias_atraso: '3', link_assinatura: 'https://app.zapsign.co/verificar/xyz',
}
const preencher = (t: string) => t.replace(/\{\{(\w+)\}\}/g, (_, k) => EXEMPLO[k] ?? '')

export default function WhatsApp() {
  const [aba, setAba] = useState('modelos')
  return (
    <>
      <Cabecalho titulo="WhatsApp" subtitulo="Mensagens automáticas de matrícula e da régua de cobrança." />
      <Abas ativa={aba} onChange={setAba} abas={[{ id: 'modelos', rotulo: 'Mensagens automáticas' }, { id: 'historico', rotulo: 'Histórico de envios' }]} />
      {aba === 'modelos' ? <Modelos /> : <Historico />}
    </>
  )
}

function Modelos() {
  const { academia, pode } = useAcademia()
  const aviso = useAviso()
  const [editando, setEditando] = useState<any | null>(null)
  const { dados, carregando, erro, recarregar } = useCarregar(async () => {
    const modelos = checar(await supabase.from('modelos_mensagem').select('*').eq('academy_id', academia!.id)) as any[]
    const integ = checar(await supabase.from('integracoes').select('provedor, ativo').eq('academy_id', academia!.id).eq('tipo', 'whatsapp').maybeSingle()) as any
    return { modelos, integ }
  }, [academia?.id])

  if (carregando) return <Carregando />
  if (erro) return <Erro msg={erro} />
  const ordem = Object.keys(GATILHOS)
  const modelos = [...dados!.modelos].sort((a, b) => ordem.indexOf(a.gatilho) - ordem.indexOf(b.gatilho) || a.dias - b.dias)

  async function salvar() {
    try {
      const { id, gatilho, dias, texto, ativo } = editando
      if (id) checar(await supabase.from('modelos_mensagem').update({ texto, ativo, dias: Number(dias) }).eq('id', id))
      else checar(await supabase.from('modelos_mensagem').insert({ academy_id: academia!.id, gatilho, dias: Number(dias), texto, ativo: true }))
      aviso.ok('Mensagem salva'); setEditando(null); recarregar()
    } catch (e) { aviso.erro(e as Error) }
  }
  async function alternar(m: any) {
    try { checar(await supabase.from('modelos_mensagem').update({ ativo: !m.ativo }).eq('id', m.id)); recarregar() } catch (e) { aviso.erro(e as Error) }
  }
  async function excluir(m: any) {
    if (!confirmar('Excluir esta mensagem?')) return
    try { checar(await supabase.from('modelos_mensagem').delete().eq('id', m.id)); setEditando(null); recarregar() } catch (e) { aviso.erro(e as Error) }
  }

  return (
    <>
      {pode.gerir && !dados!.integ && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          O WhatsApp ainda não está conectado — as mensagens ficam na fila até você configurar.{' '}
          {pode.gerir && <Link to="/configuracoes?aba=integracoes" className="font-medium underline">Configurar agora</Link>}
        </div>
      )}
      <div className="mb-4 flex justify-end">
        {pode.gerir && <Botao variante="secundario" icone={<Plus className="size-4" />} onClick={() => setEditando({ gatilho: 'atraso', dias: 10, texto: '', ativo: true })}>Novo lembrete</Botao>}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {modelos.map((m) => (
          <Cartao key={m.id} className={`p-5 ${m.ativo ? '' : 'opacity-60'}`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-semibold">{GATILHOS[m.gatilho].nome}</h3>
                <p className="text-xs text-stone-500">{GATILHOS[m.gatilho].quando(m.dias)}</p>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-stone-500">
                {m.ativo ? 'Ligada' : 'Desligada'}
                <input type="checkbox" disabled={!pode.gerir} checked={m.ativo} onChange={() => alternar(m)} className="size-4 accent-brand-600" />
              </label>
            </div>
            <div className="mt-3 rounded-lg rounded-tl-none bg-[#dcf8c6] px-3 py-2 text-sm text-stone-800 shadow-sm whitespace-pre-wrap">{preencher(m.texto)}</div>
            {pode.gerir && <div className="mt-3 text-right"><Botao tamanho="sm" variante="secundario" onClick={() => setEditando({ ...m })}>Editar</Botao></div>}
          </Cartao>
        ))}
      </div>

      <Modal aberto={!!editando} onFechar={() => setEditando(null)} titulo={editando?.id ? 'Editar mensagem' : 'Nova mensagem'} largura="max-w-2xl"
        rodape={<>
          {editando?.id && <Botao variante="perigo" className="mr-auto" icone={<Trash2 className="size-4" />} onClick={() => excluir(editando)}>Excluir</Botao>}
          <Botao variante="secundario" onClick={() => setEditando(null)}>Cancelar</Botao><Botao onClick={salvar}>Salvar</Botao>
        </>}>
        {editando && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Campo rotulo="Quando enviar">
                <Selecao disabled={!!editando.id} value={editando.gatilho} onChange={(e) => setEditando({ ...editando, gatilho: e.target.value })}
                  opcoes={Object.entries(GATILHOS).map(([valor, g]) => ({ valor, rotulo: g.nome }))} />
              </Campo>
              {GATILHOS[editando.gatilho].temDias && (
                <Campo rotulo={editando.gatilho === 'atraso' ? 'Dias após o vencimento' : 'Dias antes do vencimento'}>
                  <Entrada type="number" min={1} max={60} value={editando.dias} onChange={(e) => setEditando({ ...editando, dias: e.target.value })} />
                </Campo>
              )}
            </div>
            <Campo rotulo="Texto">
              <AreaTexto rows={5} value={editando.texto} onChange={(e) => setEditando({ ...editando, texto: e.target.value })} />
            </Campo>
            <div>
              <p className="mb-1.5 text-xs text-stone-500">Clique para inserir uma variável:</p>
              <div className="flex flex-wrap gap-1.5">
                {VARIAVEIS.map((v) => (
                  <button key={v} type="button" onClick={() => setEditando({ ...editando, texto: `${editando.texto}{{${v}}}` })}
                    className="rounded-md bg-stone-100 px-2 py-1 font-mono text-xs text-stone-700 hover:bg-brand-50 hover:text-brand-700">{`{{${v}}}`}</button>
                ))}
              </div>
            </div>
            <div>
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500">Pré-visualização</p>
              <div className="rounded-xl bg-[#ece5dd] p-4">
                <div className="max-w-md rounded-lg rounded-tl-none bg-white px-3 py-2 text-sm shadow-sm whitespace-pre-wrap">{preencher(editando.texto) || '…'}</div>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </>
  )
}

function Historico() {
  const { academia } = useAcademia()
  const [status, setStatus] = useState('')
  const { dados, carregando, erro } = useCarregar(async () => {
    let q = supabase.from('mensagens_whatsapp').select('*, responsaveis(nome)').eq('academy_id', academia!.id).order('created_at', { ascending: false }).limit(200)
    if (status) q = q.eq('status', status)
    return checar(await q) as any[]
  }, [academia?.id, status])
  const cor: Record<string, any> = { enviada: 'verde', pendente: 'amarelo', enviando: 'azul', erro: 'vermelho', cancelada: 'cinza' }

  return (
    <Cartao>
      <div className="border-b border-stone-100 p-4">
        <Selecao className="w-48" value={status} onChange={(e) => setStatus(e.target.value)} vazio="Todos os status"
          opcoes={['pendente', 'enviada', 'erro', 'cancelada'].map((s) => ({ valor: s, rotulo: s[0].toUpperCase() + s.slice(1) }))} />
      </div>
      {carregando ? <Carregando /> : erro ? <div className="p-4"><Erro msg={erro} /></div> : (
        <Tabela colunas={['Data', 'Para', 'Tipo', 'Mensagem', 'Status']} vazio="Nenhuma mensagem ainda.">
          {dados!.map((m) => (
            <tr key={m.id} className="align-top">
              <Td className="whitespace-nowrap text-stone-600">{new Date(m.enviada_em ?? m.created_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</Td>
              <Td><div>{m.responsaveis?.nome}</div><div className="text-xs text-stone-500">{mascaraTelefone(m.telefone.replace(/^55/, ''))}</div></Td>
              <Td className="whitespace-nowrap text-stone-600">{GATILHOS[m.gatilho]?.nome}</Td>
              <Td className="max-w-md"><p className="line-clamp-2 text-stone-700">{m.texto}</p>{m.ultimo_erro && <p className="mt-1 text-xs text-red-600">{m.ultimo_erro}</p>}</Td>
              <Td><Etiqueta cor={cor[m.status]}>{m.status}</Etiqueta>{m.tentativas > 1 && <div className="mt-1 text-xs text-stone-400">{m.tentativas} tentativas</div>}</Td>
            </tr>
          ))}
        </Tabela>
      )}
    </Cartao>
  )
}
