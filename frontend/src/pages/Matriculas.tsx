import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, Copy, FileSignature, FileText, Printer, Send, Upload, X } from 'lucide-react'
import { checar, supabase } from '../lib/supabase'
import { useCarregar } from '../lib/useCarregar'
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
    const ids = mats.filter((m) => m.status === 'aguardando_assinatura').map((m) => m.id)
    const contratos = ids.length
      ? (checar(await supabase.from('contratos').select('*').in('matricula_id', ids).neq('status', 'cancelado').order('created_at', { ascending: false })) as any[])
      : []
    const [planos, grads] = await Promise.all([
      supabase.from('planos').select('*').eq('academy_id', academia!.id).eq('ativo', true).order('nome'),
      supabase.from('graduacoes').select('*').eq('academy_id', academia!.id).eq('ativo', true).order('ordem'),
    ])
    return { mats, contratos, planos: planos.data ?? [], grads: grads.data ?? [] }
  }, [academia?.id, dojoId])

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

  function imprimir(c: any) {
    const w = window.open('', '_blank')
    if (!w) return
    const html = c.conteudo_renderizado
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/^# (.*)$/gm, '<h1>$1</h1>').replace(/^## (.*)$/gm, '<h2>$1</h2>')
      .replace(/\*\*(.*?)\*\*/g, '<b>$1</b>').replace(/\*(.*?)\*/g, '<i>$1</i>')
      .split(/\n{2,}/).map((p: string) => (p.startsWith('<h') ? p : `<p>${p}</p>`)).join('')
    w.document.write(`<html><head><title>Contrato</title><style>body{font-family:Georgia,serif;max-width:720px;margin:40px auto;line-height:1.55;font-size:13pt;color:#111}h1{font-size:18pt;text-align:center}h2{font-size:13pt;margin-top:24px}.ass{margin-top:80px;display:flex;justify-content:space-between;gap:40px}.ass div{flex:1;border-top:1px solid #000;padding-top:6px;text-align:center;font-size:11pt}</style></head><body>${html}<div class="ass"><div>${c.signatario_nome}<br>Responsável</div><div>${academia!.nome}</div></div><script>window.print()</script></body></html>`)
    w.document.close()
  }

  return (
    <>
      <Cabecalho titulo="Matrículas" subtitulo="Fichas recebidas pelo link, aprovação, contrato e assinatura." />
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
                  ) : <StatusMatricula s={m.status} />}
                </Td>
                <Td className="text-right">
                  <div className="flex flex-wrap justify-end gap-1.5">
                    {m.status === 'aguardando_aprovacao' && <>
                      <Botao tamanho="sm" icone={<Check className="size-3.5" />} onClick={() => setAprovando({
                        m, plano_id: planos[0]?.id ?? '', valor: planos[0]?.valor_mensal ?? '', dia: '10', forma: 'boleto',
                        graduacao: grads[0]?.id ?? '', provedor: 'zapsign',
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
          setAprovando(null)
          await recarregar()
          setAba('aguardando_assinatura')
          if (provedor === 'zapsign' && confirmar('Matrícula aprovada e contrato gerado. Enviar agora para assinatura pelo ZapSign?')) enviarZapSign(contratoId)
        }} />

      <Modal aberto={!!vendoContrato} onFechar={() => setVendoContrato(null)} titulo="Contrato gerado" largura="max-w-3xl"
        rodape={<><Botao variante="secundario" icone={<Printer className="size-4" />} onClick={() => imprimir(vendoContrato)}>Imprimir / PDF</Botao><Botao onClick={() => setVendoContrato(null)}>Fechar</Botao></>}>
        <pre className="whitespace-pre-wrap font-serif text-sm leading-relaxed">{vendoContrato?.conteudo_renderizado}</pre>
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
      aviso.ok('Matrícula aprovada e contrato gerado')
      onAprovado(contratoId, estado.provedor)
    } catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }

  const item = (r: string, v: any) => <div><dt className="text-xs text-stone-500">{r}</dt><dd className="font-medium">{v || '—'}</dd></div>
  const a = ficha.aluno ?? {}
  const r = ficha.responsavel ?? m.responsaveis ?? {}

  return (
    <Modal aberto onFechar={() => setEstado(null)} titulo={`Aprovar matrícula — ${m.alunos.nome}`} largura="max-w-3xl"
      rodape={<><Botao variante="secundario" onClick={() => setEstado(null)}>Cancelar</Botao><Botao carregando={salvando} icone={<FileSignature className="size-4" />} onClick={aprovar}>Aprovar e gerar contrato</Botao></>}>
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
          <Campo rotulo="Assinatura do contrato">
            <Selecao value={estado.provedor} onChange={(e) => set('provedor', e.target.value)} opcoes={[
              { valor: 'zapsign', rotulo: 'ZapSign — selfie + foto do documento (automático)' },
              { valor: 'govbr_manual', rotulo: 'gov.br — responsável assina e devolve o PDF' },
              { valor: 'presencial', rotulo: 'Presencial — assinado no papel e digitalizado' },
            ]} />
          </Campo>
          {planos.length === 0 && <p className="text-xs text-amber-700">Dica: cadastre planos em Configurações → Planos para preencher o valor automaticamente.</p>}
        </div>
      </div>
    </Modal>
  )
}
