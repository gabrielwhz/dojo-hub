import AjudaPagina from '../components/Ajuda'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Trash2 } from 'lucide-react'
import { checar, supabase } from '../lib/supabase'
import { useCarregar } from '../lib/useCarregar'
import { useAoVivo } from '../lib/aoVivo'
import { useAcademia } from '../contexts/Sessao'
import { mascaraTelefone } from '../lib/formato'
import { Abas, AreaTexto, Botao, Cabecalho, Campo, Carregando, Cartao, confirmar, Entrada, Erro, Etiqueta, Modal, Selecao, Tabela, Td, useAviso } from '../components/ui'

const GATILHOS: Record<string, { nome: string; quando: (d: number) => string; temDias?: boolean }> = {
  matricula_recebida: { nome: 'Ficha recebida', quando: () => 'Quando os pais enviam a ficha online' },
  contrato_para_assinar: { nome: 'Contrato para assinar (não usado)', quando: () => 'Não é mais usado: o contrato é assinado na ficha' },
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
      <AjudaPagina id="whatsapp" passos={[
          <>Estas são as mensagens que o sistema manda sozinho: ficha recebida, boleto do mês, lembretes, atraso e pagamento confirmado.</>,
          <>Ligue ou desligue cada uma e ajuste os dias dos lembretes.</>,
          <>Usando a <b>API oficial da Meta</b>? Clique em <b>Criar templates na Meta</b> e espere a aprovação.</>,
          <>Em <b>Histórico de envios</b> você vê o que saiu e o motivo de qualquer erro.</>,
        ]} />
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
    const integ = checar(await supabase.from('integracoes').select('provedor, ativo, config').eq('academy_id', academia!.id).eq('tipo', 'whatsapp').maybeSingle()) as any
    return { modelos, integ }
  }, [academia?.id])

  if (carregando) return <Carregando />
  if (erro) return <Erro msg={erro} />
  const ehMeta = dados!.integ?.provedor === 'meta'
  const ordem = Object.keys(GATILHOS)
  const modelos = [...dados!.modelos].filter((m) => m.gatilho !== 'contrato_para_assinar').sort((a, b) => ordem.indexOf(a.gatilho) - ordem.indexOf(b.gatilho) || a.dias - b.dias)

  async function salvar() {
    try {
      const { id, gatilho, dias, texto, ativo, meta_template, meta_variaveis } = editando
      const vars = (Array.isArray(meta_variaveis) ? meta_variaveis : String(meta_variaveis ?? '').split(',')).map((v: string) => v.trim()).filter(Boolean)
      const meta = meta_template ? { meta_template: meta_template.trim(), meta_variaveis: vars } : {}
      if (id) checar(await supabase.from('modelos_mensagem').update({ texto, ativo, dias: Number(dias), ...meta }).eq('id', id))
      else checar(await supabase.from('modelos_mensagem').insert({ academy_id: academia!.id, gatilho, dias: Number(dias), texto, ativo: true, ...meta }))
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
      {ehMeta && pode.gerir && <PainelTemplatesMeta />}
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
            {ehMeta ? (
              <div className="mt-3 rounded-lg bg-brand-50 px-3 py-2 text-xs text-stone-600">
                Template na Meta: <b className="font-mono">{m.meta_template ?? '—'}</b>
                <div className="mt-1">Variáveis: {(m.meta_variaveis ?? []).map((v: string, i: number) => <span key={v} className="mr-1 font-mono">{`{{${i + 1}}}`}={v}</span>)}</div>
              </div>
            ) : (
              <div className="mt-3 rounded-lg rounded-tl-none bg-[#dcf8c6] px-3 py-2 text-sm text-stone-800 shadow-sm whitespace-pre-wrap">{preencher(m.texto)}</div>
            )}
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
                  opcoes={Object.entries(GATILHOS).filter(([v]) => v !== 'contrato_para_assinar').map(([valor, g]) => ({ valor, rotulo: g.nome }))} />
              </Campo>
              {GATILHOS[editando.gatilho].temDias && (
                <Campo rotulo={editando.gatilho === 'atraso' ? 'Dias após o vencimento' : 'Dias antes do vencimento'}>
                  <Entrada type="number" min={1} max={60} value={editando.dias} onChange={(e) => setEditando({ ...editando, dias: e.target.value })} />
                </Campo>
              )}
            </div>
            {ehMeta && (
              <div className="grid gap-3 rounded-lg bg-brand-50 p-3 sm:grid-cols-2">
                <Campo rotulo="Nome do template na Meta" ajuda="Precisa estar aprovado na Meta">
                  <Entrada className="font-mono" value={editando.meta_template ?? ''} onChange={(e) => setEditando({ ...editando, meta_template: e.target.value })} />
                </Campo>
                <Campo rotulo="Variáveis {{1}}, {{2}}… (em ordem, separadas por vírgula)">
                  <Entrada className="font-mono text-xs" value={Array.isArray(editando.meta_variaveis) ? editando.meta_variaveis.join(', ') : (editando.meta_variaveis ?? '')}
                    onChange={(e) => setEditando({ ...editando, meta_variaveis: e.target.value })} />
                </Campo>
              </div>
            )}
            <Campo rotulo={ehMeta ? 'Texto (usado só com Z-API/Evolution; na Meta vale o template aprovado)' : 'Texto'}>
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
  const { dados, carregando, erro, recarregar } = useCarregar(async () => {
    let q = supabase.from('mensagens_whatsapp').select('*, responsaveis(nome)').eq('academy_id', academia!.id).order('created_at', { ascending: false }).limit(200)
    if (status) q = q.eq('status', status)
    return checar(await q) as any[]
  }, [academia?.id, status])
  useAoVivo(['mensagens_whatsapp'], recarregar, academia?.id)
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

const COR_STATUS: Record<string, any> = { APPROVED: 'verde', PENDING: 'amarelo', IN_APPEAL: 'amarelo', REJECTED: 'vermelho', PAUSED: 'vermelho', DISABLED: 'vermelho', NAO_CRIADO: 'cinza' }
const NOME_STATUS: Record<string, string> = { APPROVED: 'Aprovado', PENDING: 'Em análise', IN_APPEAL: 'Em recurso', REJECTED: 'Rejeitado', PAUSED: 'Pausado', DISABLED: 'Desativado', NAO_CRIADO: 'Não criado' }

/** Templates exigidos pela API oficial da Meta: status, criação automática e teste. */
function PainelTemplatesMeta() {
  const { academia } = useAcademia()
  const aviso = useAviso()
  const [lista, setLista] = useState<any[] | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [fone, setFone] = useState('')

  async function chamar(acao: string, extra: Record<string, unknown> = {}) {
    const { data, error } = await supabase.functions.invoke('meta-templates', { body: { academy_id: academia!.id, acao, ...extra } })
    if (error) {
      const d = await (error as any).context?.json?.().catch(() => null)
      throw new Error(d?.erro ? `${d.erro}${d.detalhe ? ` — ${d.detalhe}` : ''}` : error.message)
    }
    return data
  }
  async function status() {
    setOcupado('status')
    try { setLista((await chamar('status')).templates) } catch (e) { aviso.erro(e as Error) } finally { setOcupado(null) }
  }
  async function criar() {
    setOcupado('criar')
    try { await chamar('criar'); aviso.ok('Templates enviados para aprovação da Meta (costuma levar de minutos a algumas horas).'); await status() }
    catch (e) { aviso.erro(e as Error) } finally { setOcupado(null) }
  }
  async function teste() {
    setOcupado('teste')
    try { await chamar('teste', { telefone: fone }); aviso.ok('Mensagem de teste (hello_world) enviada! Confira o WhatsApp.') }
    catch (e) { aviso.erro(e as Error) } finally { setOcupado(null) }
  }

  return (
    <Cartao className="mb-5" titulo="Templates da Meta (API oficial)" acao={
      <div className="flex gap-2">
        <Botao tamanho="sm" variante="secundario" carregando={ocupado === 'status'} onClick={status}>Verificar status</Botao>
        <Botao tamanho="sm" carregando={ocupado === 'criar'} onClick={criar}>Criar templates na Meta</Botao>
      </div>
    }>
      <div className="space-y-4 p-5">
        <p className="text-sm text-stone-600">
          Pela API oficial, o WhatsApp só entrega mensagens iniciadas pela academia usando <b>templates aprovados</b>.
          Clique em <b>Criar templates na Meta</b> uma vez; depois de aprovados, as mensagens automáticas passam a usar esses templates.
        </p>
        {lista && (
          <Tabela colunas={['Template', 'Quando', 'Status']}>
            {lista.map((t) => (
              <tr key={t.nome} className="align-top">
                <Td><div className="font-mono text-xs">{t.nome}</div><div className="mt-1 max-w-md text-xs text-stone-500">{t.texto}</div></Td>
                <Td className="whitespace-nowrap text-stone-600">{GATILHOS[t.gatilho]?.nome}</Td>
                <Td><Etiqueta cor={COR_STATUS[t.status] ?? 'cinza'}>{NOME_STATUS[t.status] ?? t.status}</Etiqueta>
                  {t.motivo && t.motivo !== 'NONE' && <div className="mt-1 text-xs text-red-600">{t.motivo}</div>}</Td>
              </tr>
            ))}
          </Tabela>
        )}
        <div className="flex flex-wrap items-end gap-2 border-t border-stone-100 pt-4">
          <Campo rotulo="Testar a conexão (envia o template hello_world)">
            <Entrada className="w-56" placeholder="5519999990000" value={fone} onChange={(e) => setFone(e.target.value)} />
          </Campo>
          <Botao variante="secundario" carregando={ocupado === 'teste'} onClick={teste}>Enviar teste</Botao>
        </div>
      </div>
    </Cartao>
  )
}
