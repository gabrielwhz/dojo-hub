import AjudaPagina from '../components/Ajuda'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, Copy, FileSignature, FileText, Printer, Send, Upload, X } from 'lucide-react'
import { checar, supabase } from '../lib/supabase'
import { useCarregar } from '../lib/useCarregar'
import { useAoVivo } from '../lib/aoVivo'
import { contratoParaHtml, imprimirContrato } from '../lib/contrato'
import { useAcademia } from '../contexts/Sessao'
import { FORMAS, data, idade, mascaraCpf, mascaraTelefone, reais } from '../lib/formato'
import {
  Abas, Botao, Cabecalho, Campo, Carregando, Cartao, confirmar, Entrada, Erro, Etiqueta, Modal, Selecao,
  StatusMatricula, Tabela, Td, useAviso,
} from '../components/ui'

export default function Matriculas() {
  const { academia, dojoId } = useAcademia()
  const aviso = useAviso()
  const [aba, setAba] = useState('aguardando_aprovacao')
  const [aprovando, setAprovando] = useState<any | null>(null)
  const [vendoContrato, setVendoContrato] = useState<any | null>(null)
  const [enviandoId, setEnviandoId] = useState<string | null>(null)
  const pdfRef = useRef<HTMLInputElement>(null)
  const [contratoManual, setContratoManual] = useState<any | null>(null)

  const { dados, carregando, erro, recarregar } = useCarregar(async () => {
    let q = supabase.from('matriculas')
      .select('*, alunos(id, nome, data_nascimento, cpf), responsaveis(nome, cpf, telefone, email), dojos(nome)')
      .eq('academy_id', academia!.id).order('created_at', { ascending: false }).limit(300)
    if (dojoId) q = q.eq('dojo_id', dojoId)
    const mats = checar(await q) as any[]
    const ids = mats.filter((m) => m.status === 'aguardando_assinatura' || m.status === 'aguardando_aprovacao').map((m) => m.id)
    const contratos = ids.length
      ? (checar(await supabase.from('contratos').select('*').in('matricula_id', ids).neq('status', 'cancelado').order('created_at', { ascending: false })) as any[])
      : []
    const [planos, grads] = await Promise.all([
      supabase.from('planos').select('*').eq('academy_id', academia!.id).eq('ativo', true).order('nome'),
      supabase.from('graduacoes').select('*').eq('academy_id', academia!.id).eq('ativo', true).order('ordem'),
    ])
    return { mats, contratos, planos: planos.data ?? [], grads: grads.data ?? [] }
  }, [academia?.id, dojoId])
  // Ficha nova enviada pelos pais aparece sozinha na lista
  useAoVivo(['matriculas', 'contratos'], recarregar, academia?.id)

  if (carregando && !dados) return <Carregando />
  if (erro) return <Erro msg={erro} />
  const { mats, contratos, planos, grads } = dados!
  const contratoDe = (mid: string) => contratos.find((c) => c.matricula_id === mid)
  const filtradas = aba === 'todas' ? mats : mats.filter((m) => m.status === aba)
  const qtd = (s: string) => mats.filter((m) => m.status === s).length

  async function enviarZapSign(contratoId: string) {
    setEnviandoId(contratoId)
    try {
      const { data: r, error } = await supabase.functions.invoke('enviar-contrato', { body: { contrato_id: contratoId } })
      if (error) {
        const detalhe = await (error as any).context?.json?.().catch(() => null)
        throw new Error(detalhe?.erro ?? error.message)
      }
      aviso.ok('Contrato enviado! O responsável receberá o link no WhatsApp.')
      if (r?.sign_url) navigator.clipboard?.writeText(r.sign_url).catch(() => {})
      recarregar()
    } catch (e) { aviso.erro(e as Error) } finally { setEnviandoId(null) }
  }

  async function recusar(m: any) {
    if (!confirmar(`Recusar a ficha de ${m.alunos.nome}? A matrícula será cancelada.`)) return
    try { checar(await supabase.from('matriculas').update({ status: 'cancelada', observacoes: 'Ficha recusada' }).eq('id', m.id)); aviso.ok('Ficha recusada'); recarregar() }
    catch (e) { aviso.erro(e as Error) }
  }

  async function subirAssinado(arq: File) {
    const c = contratoManual
    try {
      const caminho = `${c.academy_id}/${c.matricula_id}/${c.id}.pdf`
      const { error } = await supabase.storage.from('contratos').upload(caminho, arq, { upsert: true, contentType: 'application/pdf' })
      if (error) throw error
      checar(await supabase.rpc('confirmar_assinatura_manual', { p_contrato: c.id, p_arquivo_path: caminho }))
      aviso.ok('Assinatura confirmada. Matrícula ativa! 🥋')
      setContratoManual(null); recarregar()
    } catch (e) { aviso.erro(e as Error) }
  }

  const imprimir = (c: any) => imprimirContrato(c, academia!.nome)

  return (
    <>
      <Cabecalho titulo="Matrículas" subtitulo="Fichas recebidas pelo link, aprovação, contrato e assinatura." />
      <AjudaPagina id="matriculas" passos={[
          <>As fichas enviadas pelo link aparecem aqui sozinhas, na aba <b>Para aprovar</b>.</>,
          <>Fichas com <b>✍️ Contrato assinado na ficha</b>: clique em <b>Revisar e aprovar</b>, confira e a matrícula já fica <b>ativa</b>.</>,
          <>Fichas sem assinatura: ao aprovar, o contrato é gerado. Depois envie pelo ZapSign ou imprima, colha a assinatura e clique em <b>Subir assinado</b>.</>,
        ]} />
      <Abas ativa={aba} onChange={setAba} abas={[
        { id: 'aguardando_aprovacao', rotulo: `Para aprovar (${qtd('aguardando_aprovacao')})` },
        { id: 'aguardando_assinatura', rotulo: `Aguardando assinatura (${qtd('aguardando_assinatura')})` },
        { id: 'ativa', rotulo: 'Ativas' },
        { id: 'todas', rotulo: 'Todas' },
      ]} />

      <Cartao>
        <Tabela colunas={['Aluno', 'Responsável', 'Dojô', 'Recebida em', aba === 'aguardando_assinatura' ? 'Contrato' : 'Situação', '']}
          vazio={aba === 'aguardando_aprovacao' ? 'Nenhuma ficha nova. Compartilhe o link de matrícula do dojô com os pais!' : 'Nada aqui.'}>
          {filtradas.map((m) => {
            const c = contratoDe(m.id)
            return (
              <tr key={m.id} className="hover:bg-stone-50">
                <Td>
                  <Link to={`/alunos/${m.aluno_id}`} className="font-medium hover:text-brand-600">{m.alunos.nome}</Link>
                  <div className="text-xs text-stone-500">{idade(m.alunos.data_nascimento)} anos · {m.origem === 'online' ? 'ficha online' : 'secretaria'}</div>
                </Td>
                <Td>
                  <div>{m.responsaveis?.nome}</div>
                  <div className="text-xs text-stone-500">{m.responsaveis && mascaraTelefone(m.responsaveis.telefone)}</div>
                </Td>
                <Td className="text-stone-600">{m.dojos?.nome}</Td>
                <Td className="text-stone-600">{data(m.created_at)}</Td>
                <Td>
                  {m.status === 'aguardando_assinatura' && c ? (
                    <div className="flex flex-col items-start gap-1">
                      <Etiqueta cor={c.status === 'enviado' ? 'roxo' : 'amarelo'}>{c.status === 'enviado' ? 'Enviado p/ assinatura' : 'Não enviado'}</Etiqueta>
                      <span className="text-xs text-stone-500">{c.provedor === 'zapsign' ? 'ZapSign' : c.provedor === 'govbr_manual' ? 'gov.br (manual)' : 'Presencial'}{c.enviado_em ? ` · ${data(c.enviado_em)}` : ''}</span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-start gap-1">
                      <StatusMatricula s={m.status} />
                      {m.status === 'aguardando_aprovacao' && c?.status === 'assinado' && <Etiqueta cor="verde">✍️ Contrato assinado na ficha</Etiqueta>}
                    </div>
                  )}
                </Td>
                <Td className="text-right">
                  <div className="flex flex-wrap justify-end gap-1.5">
                    {m.status === 'aguardando_aprovacao' && <>
                      <Botao tamanho="sm" icone={<Check className="size-3.5" />} onClick={() => setAprovando({
                        m, contrato: c?.status === 'assinado' ? c : null,
                        plano_id: m.plano_id ?? planos[0]?.id ?? '', valor: m.valor_mensal ?? planos[0]?.valor_mensal ?? '',
                        dia: String(m.dia_vencimento ?? 10), forma: 'boleto', graduacao: grads[0]?.id ?? '', provedor: 'zapsign',
                      })}>Revisar e aprovar</Botao>
                      <Botao tamanho="sm" variante="fantasma" onClick={() => recusar(m)}><X className="size-4" /></Botao>
                    </>}
                    {m.status === 'aguardando_assinatura' && c && <>
                      <Botao tamanho="sm" variante="fantasma" icone={<FileText className="size-3.5" />} onClick={() => setVendoContrato(c)}>Ver</Botao>
                      {c.provedor === 'zapsign' ? (
                        <>
                          {c.sign_url && <Botao tamanho="sm" variante="fantasma" icone={<Copy className="size-3.5" />} onClick={() => { navigator.clipboard.writeText(c.sign_url); aviso.ok('Link de assinatura copiado') }}>Link</Botao>}
                          <Botao tamanho="sm" variante={c.status === 'enviado' ? 'secundario' : 'primario'} icone={<Send className="size-3.5" />}
                            carregando={enviandoId === c.id} onClick={() => enviarZapSign(c.id)}>{c.status === 'enviado' ? 'Reenviar' : 'Enviar p/ assinatura'}</Botao>
                        </>
                      ) : (
                        <>
                          <Botao tamanho="sm" variante="secundario" icone={<Printer className="size-3.5" />} onClick={() => imprimir(c)}>PDF</Botao>
                          <Botao tamanho="sm" icone={<Upload className="size-3.5" />} onClick={() => { setContratoManual(c); setTimeout(() => pdfRef.current?.click(), 0) }}>Subir assinado</Botao>
                        </>
                      )}
                    </>}
                  </div>
                </Td>
              </tr>
            )
          })}
        </Tabela>
      </Cartao>
      <input ref={pdfRef} type="file" accept="application/pdf" className="hidden" onChange={(e) => { if (e.target.files?.[0]) subirAssinado(e.target.files[0]); e.target.value = '' }} />

      <ModalAprovar estado={aprovando} setEstado={setAprovando} planos={planos} grads={grads}
        onAprovado={async (contratoId, provedor) => {
          const jaAssinado = !!aprovando?.contrato
          setAprovando(null)
          await recarregar()
          if (jaAssinado) { aviso.ok('Matrícula ativada! 🥋 O aluno já aparece como ativo.'); return }
          setAba('aguardando_assinatura')
          if (provedor === 'zapsign' && confirmar('Matrícula aprovada e contrato gerado. Enviar agora para assinatura pelo ZapSign?')) enviarZapSign(contratoId)
        }} />

      <Modal aberto={!!vendoContrato} onFechar={() => setVendoContrato(null)} titulo="Contrato gerado" largura="max-w-3xl"
        rodape={<><Botao variante="secundario" icone={<Printer className="size-4" />} onClick={() => imprimir(vendoContrato)}>Imprimir / PDF</Botao><Botao onClick={() => setVendoContrato(null)}>Fechar</Botao></>}>
        <div className="font-serif text-[15px] leading-relaxed [&_h1]:mb-3 [&_h1]:text-center [&_h1]:text-lg [&_h1]:font-bold [&_h2]:mb-1 [&_h2]:mt-4 [&_h2]:font-bold [&_p]:mb-3"
          dangerouslySetInnerHTML={{ __html: contratoParaHtml(vendoContrato?.conteudo_renderizado ?? '') }} />
      </Modal>
    </>
  )
}

function ModalAprovar({ estado, setEstado, planos, grads, onAprovado }: {
  estado: any; setEstado: (e: any) => void; planos: any[]; grads: any[]; onAprovado: (contratoId: string, provedor: string) => void
}) {
  const aviso = useAviso()
  const [salvando, setSalvando] = useState(false)
  if (!estado) return null
  const { m } = estado
  const ficha = m.ficha_original ?? {}
  const set = (k: string, v: any) => setEstado({ ...estado, [k]: v })

  async function aprovar() {
    setSalvando(true)
    try {
      const contratoId = checar(await supabase.rpc('aprovar_matricula', {
        p_matricula: m.id, p_plano: estado.plano_id || null, p_valor_mensal: estado.valor ? Number(String(estado.valor).replace(',', '.')) : null,
        p_dia_vencimento: Number(estado.dia), p_forma_cobranca: estado.forma, p_graduacao: estado.graduacao || null,
        p_provedor_assinatura: estado.provedor,
      })) as string
      if (!estado.contrato) aviso.ok('Matrícula aprovada e contrato gerado')
      onAprovado(contratoId, estado.provedor)
    } catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }

  const item = (r: string, v: any) => <div><dt className="text-xs text-stone-500">{r}</dt><dd className="font-medium">{v || '—'}</dd></div>
  const a = ficha.aluno ?? {}
  const r = ficha.responsavel ?? m.responsaveis ?? {}

  return (
    <Modal aberto onFechar={() => setEstado(null)} titulo={`Aprovar matrícula — ${m.alunos.nome}`} largura="max-w-3xl"
      rodape={<><Botao variante="secundario" onClick={() => setEstado(null)}>Cancelar</Botao><Botao carregando={salvando} icone={<FileSignature className="size-4" />} onClick={aprovar}>{estado.contrato ? 'Aprovar e ativar matrícula' : 'Aprovar e gerar contrato'}</Botao></>}>
      <div className="grid gap-6 md:grid-cols-2">
        <div>
          <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-stone-500">Dados da ficha</h3>
          <dl className="grid grid-cols-2 gap-3 rounded-lg bg-stone-50 p-4 text-sm">
            {item('Aluno', m.alunos.nome)}
            {item('Nascimento', `${data(m.alunos.data_nascimento)} (${idade(m.alunos.data_nascimento)} anos)`)}
            {item('CPF do aluno', m.alunos.cpf && mascaraCpf(m.alunos.cpf))}
            {item('Cidade', a.cidade && `${a.cidade}/${a.uf ?? ''}`)}
            <div className="col-span-2 border-t border-stone-200" />
            {item('Responsável', r.nome)}
            {item('Parentesco', r.parentesco)}
            {item('CPF', r.cpf && mascaraCpf(r.cpf))}
            {item('WhatsApp', r.telefone && mascaraTelefone(r.telefone))}
            <div className="col-span-2">{item('E-mail', r.email)}</div>
            {a.observacoes_saude && <div className="col-span-2 rounded-md bg-amber-50 p-2 text-amber-900">{item('Saúde', a.observacoes_saude)}</div>}
            {m.aceite_termos_em && <div className="col-span-2 text-xs text-stone-500">Termos aceitos em {new Date(m.aceite_termos_em).toLocaleString('pt-BR')}{m.aceite_ip ? ` · IP ${m.aceite_ip}` : ''}</div>}
          </dl>
        </div>
        <div className="space-y-4">
          {estado.contrato && <ContratoAssinado c={estado.contrato} />}
          <h3 className="text-sm font-semibold uppercase tracking-wide text-stone-500">Definido pela academia</h3>
          <Campo rotulo="Plano">
            <Selecao value={estado.plano_id} vazio="Personalizado" onChange={(e) => {
              const p = planos.find((x) => x.id === e.target.value)
              setEstado({ ...estado, plano_id: e.target.value, valor: p ? p.valor_mensal : estado.valor })
            }} opcoes={planos.map((p) => ({ valor: p.id, rotulo: `${p.nome} — ${reais(p.valor_mensal)}` }))} />
          </Campo>
          <div className="grid grid-cols-2 gap-3">
            <Campo rotulo="Mensalidade (R$)"><Entrada inputMode="decimal" value={estado.valor} onChange={(e) => set('valor', e.target.value)} /></Campo>
            <Campo rotulo="Dia do vencimento"><Entrada type="number" min={1} max={28} value={estado.dia} onChange={(e) => set('dia', e.target.value)} /></Campo>
          </div>
          <Campo rotulo="Cobrar via">
            <Selecao value={estado.forma} onChange={(e) => set('forma', e.target.value)} opcoes={Object.entries(FORMAS).map(([valor, rotulo]) => ({ valor, rotulo }))} />
          </Campo>
          <Campo rotulo="Graduação inicial">
            <Selecao value={estado.graduacao} vazio="Sem graduação" onChange={(e) => set('graduacao', e.target.value)} opcoes={grads.map((g) => ({ valor: g.id, rotulo: g.nome }))} />
          </Campo>
          {!estado.contrato && <Campo rotulo="Assinatura do contrato">
            <Selecao value={estado.provedor} onChange={(e) => set('provedor', e.target.value)} opcoes={[
              { valor: 'zapsign', rotulo: 'ZapSign — selfie + foto do documento (automático)' },
              { valor: 'govbr_manual', rotulo: 'gov.br — responsável assina e devolve o PDF' },
              { valor: 'presencial', rotulo: 'Presencial — assinado no papel e digitalizado' },
            ]} />
          </Campo>}
          {estado.contrato && <p className="text-xs text-amber-700">O contrato foi assinado com o plano escolhido na ficha. Se mudar o valor aqui, combine com o responsável.</p>}
          {planos.length === 0 && <p className="text-xs text-amber-700">Dica: cadastre planos em Configurações → Planos para preencher o valor automaticamente.</p>}
        </div>
      </div>
    </Modal>
  )
}

/** Mostra a assinatura feita na ficha, com a selfie e as evidências. */
function ContratoAssinado({ c }: { c: any }) {
  const { academia } = useAcademia()
  return (
    <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-sm">
      <p className="mb-2 font-semibold text-emerald-800">✍️ Contrato assinado na ficha</p>
      <div className="flex items-center gap-3">
        {c.assinatura_imagem && <img src={c.assinatura_imagem} alt="Assinatura" className="h-14 rounded border border-stone-200 bg-white px-2" />}
        {c.selfie_imagem && <img src={c.selfie_imagem} alt="Selfie" className="size-14 rounded-lg object-cover ring-1 ring-stone-200" />}
      </div>
      <p className="mt-2 text-xs text-stone-600">
        {c.signatario_nome} · {c.assinado_em ? new Date(c.assinado_em).toLocaleString('pt-BR') : ''}{c.evidencias?.ip ? ` · IP ${c.evidencias.ip}` : ''}
      </p>
      <button className="mt-1 text-xs font-medium text-brand-700 hover:underline" onClick={() => imprimirContrato(c, academia!.nome)}>Ver / imprimir contrato assinado</button>
    </div>
  )
}
