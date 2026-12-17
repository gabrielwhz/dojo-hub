import { ModalExcluirDeVez, ZonaDePerigo } from '../components/ExcluirDeVez'
import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Camera, FileText, Paperclip, Plus, Upload } from 'lucide-react'
import { checar, supabase, urlAssinada } from '../lib/supabase'
import { useCarregar } from '../lib/useCarregar'
import { useAcademia } from '../contexts/Sessao'
import { FORMAS, data, mascaraCpf, mascaraTelefone, reais } from '../lib/formato'
import { TabelaCobrancas, ModalCobrancaAvulsa } from '../components/Cobrancas'
import { imprimirContrato } from '../lib/contrato'
import GraduacoesAluno, { Faixinha } from '../components/Graduacoes'
import { AreaTexto, Avatar, Botao, Campo, Carregando, Cartao, confirmar, Entrada, Erro, Etiqueta, Modal, Selecao, StatusMatricula, useAviso, Medalhas } from '../components/ui'

const TIPOS_DOC: Record<string, string> = {
  contrato_pagamento: 'Contrato de pagamento', ficha_assinada: 'Ficha assinada', atestado: 'Atestado médico',
  documento_identidade: 'Documento de identidade', outro: 'Outro',
}

export default function AlunoDetalhe() {
  const { id } = useParams()
  const { academia, pode, dojos } = useAcademia()
  const aviso = useAviso()
  const fotoRef = useRef<HTMLInputElement>(null)
  const docRef = useRef<HTMLInputElement>(null)
  const [editando, setEditando] = useState<any | null>(null)
  const [editResp, setEditResp] = useState<any | null>(null)
  const [editMat, setEditMat] = useState<any | null>(null)
  const [tipoDoc, setTipoDoc] = useState('contrato_pagamento')
  const [excluindo, setExcluindo] = useState(false)
  const navegar = useNavigate()
  const [avulsa, setAvulsa] = useState(false)
  const [enviando, setEnviando] = useState(false)

  const { dados, carregando, erro, recarregar } = useCarregar(async () => {
    const aluno = checar(await supabase.from('alunos').select('*').eq('id', id).single()) as any
    const [grads, hist, resps, mats, planos] = await Promise.all([
      supabase.from('graduacoes').select('*').eq('academy_id', aluno.academy_id).order('ordem'),
      supabase.from('historico_graduacoes').select('*, graduacoes(nome, cor_hex, kyu_dan, ordem)').eq('aluno_id', id).order('data_exame', { ascending: false }),
      supabase.from('aluno_responsaveis').select('*, responsaveis(*)').eq('aluno_id', id),
      supabase.from('matriculas').select('*, planos(nome)').eq('aluno_id', id).order('created_at', { ascending: false }),
      supabase.from('planos').select('id, nome, valor_mensal').eq('academy_id', aluno.academy_id).eq('ativo', true),
    ])
    let cobrancas: any[] = [], docs: any[] = [], contratos: any[] = []
    if (pode.financeiro) {
      cobrancas = checar(await supabase.from('v_cobrancas').select('*').eq('aluno_id', id).order('vencimento', { ascending: false })) as any[]
      docs = checar(await supabase.from('documentos').select('*').eq('aluno_id', id).order('created_at', { ascending: false })) as any[]
      const matIds = (mats.data ?? []).map((m: any) => m.id)
      if (matIds.length) contratos = checar(await supabase.from('contratos').select('id, status, provedor, assinado_em, arquivo_assinado_path, created_at, matricula_id, conteudo_renderizado, signatario_nome, signatario_cpf, assinatura_imagem, selfie_imagem, hash_conteudo, evidencias').in('matricula_id', matIds).order('created_at', { ascending: false })) as any[]
    }
    const foto = await urlAssinada('fotos-alunos', aluno.foto_path)
    const pts = await supabase.from('ranking_v_pontos').select('pontos, colocacao, competicao_id').eq('aluno_id', id)
    const linhasRk = (pts.data ?? []) as any[]
    const ranking = {
      pontos: linhasRk.reduce((t, r) => t + Number(r.pontos), 0),
      competicoes: new Set(linhasRk.map((r) => r.competicao_id)).size,
      ouros: linhasRk.filter((r) => r.colocacao === 'ouro').length,
      pratas: linhasRk.filter((r) => r.colocacao === 'prata').length,
      bronzes: linhasRk.filter((r) => r.colocacao === 'bronze').length,
    }
    return { aluno, grads: grads.data ?? [], hist: hist.data ?? [], resps: resps.data ?? [], mats: mats.data ?? [], planos: planos.data ?? [], cobrancas, docs, contratos, foto, ranking }
  }, [id, pode.financeiro])

  if (carregando && !dados) return <Carregando />
  if (erro) return <Erro msg={erro} />
  const { aluno, grads, hist, resps, mats, planos, cobrancas, docs, contratos, foto, ranking } = dados!

  const mat = mats.find((m: any) => m.status !== 'cancelada') ?? mats[0]
  const anos = Math.floor((Date.now() - new Date(aluno.data_nascimento + 'T00:00').getTime()) / 31557600000)
  const dojo = dojos.find((d) => d.id === aluno.dojo_id)

  async function enviarFoto(arq: File) {
    setEnviando(true)
    try {
      const ext = arq.name.split('.').pop()?.toLowerCase() || 'jpg'
      const caminho = `${aluno.academy_id}/${aluno.id}.${ext}`
      const { error } = await supabase.storage.from('fotos-alunos').upload(caminho, arq, { upsert: true, contentType: arq.type })
      if (error) throw error
      checar(await supabase.from('alunos').update({ foto_path: caminho }).eq('id', aluno.id))
      aviso.ok('Foto atualizada'); recarregar()
    } catch (e) { aviso.erro(e as Error) } finally { setEnviando(false) }
  }

  async function salvarAluno() {
    try {
      const { id: _i, academy_id, created_at, updated_at, graduacao_id, foto_path, ...campos } = editando
      checar(await supabase.from('alunos').update(campos).eq('id', aluno.id))
      aviso.ok('Dados salvos'); setEditando(null); recarregar()
    } catch (e) { aviso.erro(e as Error) }
  }

  async function salvarResp() {
    try {
      const { id: rid, nome, telefone, email, whatsapp_autorizado } = editResp
      checar(await supabase.from('responsaveis').update({ nome, telefone, email, whatsapp_autorizado }).eq('id', rid))
      aviso.ok('Responsável atualizado'); setEditResp(null); recarregar()
    } catch (e) { aviso.erro(e as Error) }
  }

  async function salvarMat() {
    try {
      const { valor_mensal, dia_vencimento, forma_cobranca, plano_id, observacoes } = editMat
      checar(await supabase.from('matriculas').update({
        valor_mensal: Number(String(valor_mensal).replace(',', '.')), dia_vencimento: Number(dia_vencimento), forma_cobranca, plano_id: plano_id || null, observacoes,
      }).eq('id', mat.id))
      aviso.ok('Matrícula atualizada (vale a partir da próxima mensalidade)'); setEditMat(null); recarregar()
    } catch (e) { aviso.erro(e as Error) }
  }

  async function statusMatricula(novo: string, msg: string) {
    if (!await confirmar(msg)) return
    try { checar(await supabase.from('matriculas').update({ status: novo }).eq('id', mat.id)); aviso.ok('Matrícula atualizada'); recarregar() }
    catch (e) { aviso.erro(e as Error) }
  }

  async function enviarDoc(arq: File) {
    setEnviando(true)
    try {
      const caminho = `${aluno.academy_id}/${aluno.id}/${Date.now()}-${arq.name.replace(/[^\w.\-]+/g, '_')}`
      const { error } = await supabase.storage.from('documentos').upload(caminho, arq, { contentType: arq.type })
      if (error) throw error
      checar(await supabase.from('documentos').insert({ academy_id: aluno.academy_id, aluno_id: aluno.id, matricula_id: mat?.id ?? null, tipo: tipoDoc, nome_arquivo: arq.name, storage_path: caminho }))
      aviso.ok('Documento anexado'); recarregar()
    } catch (e) { aviso.erro(e as Error) } finally { setEnviando(false) }
  }

  async function abrir(bucket: string, caminho: string) {
    const url = await urlAssinada(bucket, caminho)
    if (url) window.open(url, '_blank'); else aviso.erro('Arquivo indisponível')
  }

  const linha = (rot: string, val: any) => (
    <div className="flex justify-between gap-4 py-2 text-sm"><span className="text-stone-500">{rot}</span><span className="text-right font-medium">{val || '—'}</span></div>
  )
  const gradAtual = grads.find((g: any) => g.id === aluno.graduacao_id)

  return (
    <>
      <Link to="/alunos" className="mb-4 inline-flex items-center gap-1 text-sm text-stone-500 hover:text-stone-800"><ArrowLeft className="size-4" /> Alunos</Link>

      {/* Cabeçalho */}
      <Cartao className="mb-6 p-5 sm:p-6">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:gap-6">
          <div className="relative self-start max-sm:[&>:first-child]:size-16 max-sm:[&>:first-child]:text-lg">
            <Avatar nome={aluno.nome} url={foto} tamanho="lg" />
            {pode.ensinar && (
              <>
                <button onClick={() => fotoRef.current?.click()} disabled={enviando}
                  className="absolute -bottom-1 -right-1 rounded-full bg-brand-600 p-2 text-white shadow-md hover:bg-brand-700" title="Trocar foto">
                  <Camera className="size-4" />
                </button>
                <input ref={fotoRef} type="file" accept="image/*" capture="user" className="hidden" onChange={(e) => e.target.files?.[0] && enviarFoto(e.target.files[0])} />
              </>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold">{aluno.nome}</h1>
              <StatusMatricula s={aluno.status} />
            </div>
            <p className="mt-1 text-stone-500">{anos} anos, nascido(a) em {data(aluno.data_nascimento)}, {dojo?.nome}</p>
            {gradAtual && (
              <div className="mt-3 inline-flex items-center gap-2 rounded-md border border-stone-200 py-1 pl-2 pr-3 text-sm">
                <Faixinha cor={gradAtual.cor_hex} />
                <span>{gradAtual.nome}{gradAtual.kyu_dan && <span className="text-stone-500">, {gradAtual.kyu_dan}</span>}</span>
              </div>
            )}
          </div>
          {pode.gerir && <Botao variante="secundario" className="self-start sm:self-center" onClick={() => setEditando({ ...aluno })}>Editar dados</Botao>}
        </div>
      </Cartao>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-6 lg:col-span-2">
          {/* Matrícula */}
          <Cartao titulo="Matrícula" acao={mat && pode.gerir && mat.status !== 'cancelada' && (
            <div className="flex gap-2">
              <Botao tamanho="sm" variante="secundario" onClick={() => setEditMat({ ...mat })}>Editar</Botao>
              {mat.status === 'ativa' && <Botao tamanho="sm" variante="fantasma" onClick={() => statusMatricula('trancada', 'Trancar a matrícula? Novas mensalidades não serão geradas.')}>Trancar</Botao>}
              {mat.status === 'trancada' && <Botao tamanho="sm" variante="fantasma" onClick={() => statusMatricula('ativa', 'Reativar a matrícula?')}>Reativar</Botao>}
              <Botao tamanho="sm" variante="perigo" onClick={() => statusMatricula('cancelada', 'Cancelar a matrícula? O aluno ficará inativo.')}>Cancelar</Botao>
            </div>
          )}>
            {!mat ? <p className="p-5 text-sm text-stone-500">Sem matrícula.</p> : (
              <div className="grid gap-x-8 px-5 py-2 sm:grid-cols-2">
                {linha('Situação', <StatusMatricula s={mat.status} />)}
                {linha('Plano', mat.planos?.nome ?? 'Personalizado')}
                {linha('Mensalidade', mat.valor_mensal != null ? reais(mat.valor_mensal) : null)}
                {linha('Vencimento', mat.dia_vencimento ? `todo dia ${mat.dia_vencimento}` : null)}
                {linha('Cobrança via', FORMAS[mat.forma_cobranca])}
                {linha('Origem', mat.origem === 'online' ? 'Ficha online' : 'Secretaria')}
                {linha('Início', data(mat.data_inicio))}
                {linha('Aceite dos termos', mat.aceite_termos_em ? new Date(mat.aceite_termos_em).toLocaleString('pt-BR') : null)}
                {mat.status === 'aguardando_aprovacao' && (
                  <div className="py-3 sm:col-span-2"><Link to="/matriculas" className="text-sm font-medium text-brand-600 hover:underline">Conferir e aceitar ou recusar a ficha →</Link></div>
                )}
              </div>
            )}
          </Cartao>

          {/* Cobranças */}
          {pode.financeiro && (
            <Cartao titulo="Cobranças" acao={<Botao tamanho="sm" variante="secundario" icone={<Plus className="size-3.5" />} onClick={() => setAvulsa(true)}>Avulsa</Botao>}>
              <TabelaCobrancas cobrancas={cobrancas} onMudou={recarregar} mostrarAluno={false} />
            </Cartao>
          )}

          {/* Documentos e contratos */}
          {pode.financeiro && (
            <Cartao titulo="Contratos e documentos" acao={
              <div className="flex items-center gap-2">
                <Selecao className="w-48 py-1.5 text-xs" value={tipoDoc} onChange={(e) => setTipoDoc(e.target.value)} opcoes={Object.entries(TIPOS_DOC).map(([valor, rotulo]) => ({ valor, rotulo }))} />
                <Botao tamanho="sm" variante="secundario" icone={<Upload className="size-3.5" />} carregando={enviando} onClick={() => docRef.current?.click()}>Anexar</Botao>
                <input ref={docRef} type="file" accept="application/pdf,image/*" className="hidden" onChange={(e) => e.target.files?.[0] && enviarDoc(e.target.files[0])} />
              </div>
            }>
              <ul className="divide-y divide-stone-100">
                {contratos.length + docs.length === 0 && <li className="px-5 py-8 text-center text-sm text-stone-500">Nenhum documento.</li>}
                {contratos.map((c: any) => (
                  <li key={c.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                    <span className="flex items-center gap-2"><FileText className="size-4 text-brand-600" /> Contrato de matrícula{c.provedor === 'na_ficha' ? ' · assinado na ficha' : ''}</span>
                    <span className="flex items-center gap-2">
                      <Etiqueta cor={c.status === 'assinado' ? 'verde' : c.status === 'enviado' ? 'roxo' : 'cinza'}>{c.status}</Etiqueta>
                      {c.arquivo_assinado_path
                        ? <Botao tamanho="sm" variante="fantasma" onClick={() => abrir('contratos', c.arquivo_assinado_path)}>Abrir PDF</Botao>
                        : <Botao tamanho="sm" variante="fantasma" onClick={() => imprimirContrato(c, academia!.nome)}>Ver contrato</Botao>}
                    </span>
                  </li>
                ))}
                {docs.map((d: any) => (
                  <li key={d.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                    <span className="flex min-w-0 items-center gap-2"><Paperclip className="size-4 shrink-0 text-stone-400" /><span className="truncate">{d.nome_arquivo}</span></span>
                    <span className="flex shrink-0 items-center gap-2">
                      <Etiqueta>{TIPOS_DOC[d.tipo]}</Etiqueta>
                      <Botao tamanho="sm" variante="fantasma" onClick={() => abrir('documentos', d.storage_path)}>Abrir</Botao>
                    </span>
                  </li>
                ))}
              </ul>
            </Cartao>
          )}
        </div>

        <div className="space-y-6">
          {/* Graduação: histórico editável (faixa atual = graduação mais recente) */}
          <GraduacoesAluno aluno={aluno} faixas={grads} historico={hist} podeEditar={pode.ensinar} onMudou={recarregar} />

          {/* Ranking */}
          <Cartao titulo="Ranking" acao={<Link to="/ranking" className="text-xs font-medium text-brand-700 hover:underline">Ver ranking</Link>}>
            <div className="grid grid-cols-2 gap-3 p-5 text-center">
              <div className="rounded-lg bg-brand-50 p-3"><div className="text-2xl font-semibold tabular-nums text-stone-900">{ranking.pontos}</div><div className="text-xs text-stone-500">pontos</div></div>
              <div className="rounded-lg bg-stone-50 p-3"><div className="text-2xl font-semibold">{ranking.competicoes}</div><div className="text-xs text-stone-500">competições</div></div>
              <div className="col-span-2 flex justify-center gap-4 text-sm">
                <Medalhas ouros={ranking.ouros} pratas={ranking.pratas} bronzes={ranking.bronzes} sempre />
              </div>
            </div>
          </Cartao>

          {/* Responsáveis */}
          <Cartao titulo="Responsável">
            {resps.map((r: any) => (
              <div key={r.responsavel_id} className="px-5 py-3">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="font-medium">{r.responsaveis.nome}</div>
                    <div className="text-xs text-stone-500">{r.parentesco ?? 'responsável'}{r.responsavel_financeiro && ' · financeiro'}</div>
                  </div>
                  {pode.financeiro && <Botao tamanho="sm" variante="fantasma" onClick={() => setEditResp({ ...r.responsaveis })}>Editar</Botao>}
                </div>
                <div className="mt-2 divide-y divide-stone-100">
                  {linha('CPF', mascaraCpf(r.responsaveis.cpf))}
                  {linha('WhatsApp', <a className="text-brand-600 hover:underline" href={`https://wa.me/55${r.responsaveis.telefone}`} target="_blank" rel="noreferrer">{mascaraTelefone(r.responsaveis.telefone)}</a>)}
                  {linha('E-mail', r.responsaveis.email)}
                  {linha('Avisos no WhatsApp', r.responsaveis.whatsapp_autorizado ? 'Autorizado' : 'Desativado')}
                </div>
              </div>
            ))}
          </Cartao>

          {/* Dados pessoais */}
          <Cartao titulo="Dados pessoais">
            <div className="divide-y divide-stone-100 px-5 py-1">
              {linha('CPF', aluno.cpf && mascaraCpf(aluno.cpf))}
              {linha('Sexo', aluno.sexo === 'F' ? 'Feminino' : aluno.sexo === 'M' ? 'Masculino' : null)}
              {linha('Telefone', aluno.telefone && mascaraTelefone(aluno.telefone))}
              {linha('Endereço', [aluno.logradouro, aluno.numero, aluno.complemento].filter(Boolean).join(', '))}
              {linha('Bairro / cidade', [aluno.bairro, aluno.cidade && `${aluno.cidade}/${aluno.uf ?? ''}`].filter(Boolean).join(', '))}
              {aluno.observacoes_saude && <div className="py-2 text-sm"><span className="text-stone-500">Saúde:</span> <span className="font-medium text-amber-800">{aluno.observacoes_saude}</span></div>}
            </div>
          </Cartao>
        </div>
      </div>

      {/* Modais */}
      <Modal aberto={!!editando} onFechar={() => setEditando(null)} titulo="Editar aluno" largura="max-w-2xl"
        rodape={<><Botao variante="secundario" onClick={() => setEditando(null)}>Cancelar</Botao><Botao onClick={salvarAluno}>Salvar</Botao></>}>
        {editando && (
          <div className="grid gap-4 sm:grid-cols-6">
            <Campo rotulo="Nome" className="sm:col-span-6"><Entrada value={editando.nome} onChange={(e) => setEditando({ ...editando, nome: e.target.value })} /></Campo>
            <Campo rotulo="Nascimento" className="sm:col-span-2"><Entrada type="date" value={editando.data_nascimento} onChange={(e) => setEditando({ ...editando, data_nascimento: e.target.value })} /></Campo>
            <Campo rotulo="CPF" className="sm:col-span-2"><Entrada value={mascaraCpf(editando.cpf ?? '')} onChange={(e) => setEditando({ ...editando, cpf: e.target.value || null })} /></Campo>
            <Campo rotulo="Sexo" className="sm:col-span-2"><Selecao value={editando.sexo ?? ''} vazio="—" onChange={(e) => setEditando({ ...editando, sexo: e.target.value || null })} opcoes={[{ valor: 'F', rotulo: 'Feminino' }, { valor: 'M', rotulo: 'Masculino' }]} /></Campo>
            <Campo rotulo="Telefone" className="sm:col-span-3"><Entrada value={mascaraTelefone(editando.telefone ?? '')} onChange={(e) => setEditando({ ...editando, telefone: e.target.value })} /></Campo>
            <Campo rotulo="E-mail" className="sm:col-span-3"><Entrada value={editando.email ?? ''} onChange={(e) => setEditando({ ...editando, email: e.target.value })} /></Campo>
            <Campo rotulo="Rua" className="sm:col-span-4"><Entrada value={editando.logradouro ?? ''} onChange={(e) => setEditando({ ...editando, logradouro: e.target.value })} /></Campo>
            <Campo rotulo="Número" className="sm:col-span-2"><Entrada value={editando.numero ?? ''} onChange={(e) => setEditando({ ...editando, numero: e.target.value })} /></Campo>
            <Campo rotulo="Bairro" className="sm:col-span-3"><Entrada value={editando.bairro ?? ''} onChange={(e) => setEditando({ ...editando, bairro: e.target.value })} /></Campo>
            <Campo rotulo="Cidade" className="sm:col-span-2"><Entrada value={editando.cidade ?? ''} onChange={(e) => setEditando({ ...editando, cidade: e.target.value })} /></Campo>
            <Campo rotulo="UF" className="sm:col-span-1"><Entrada maxLength={2} value={editando.uf ?? ''} onChange={(e) => setEditando({ ...editando, uf: e.target.value.toUpperCase() })} /></Campo>
            <Campo rotulo="Dojô" className="sm:col-span-6" ajuda="Transferir o aluno para outro local de treino">
              <Selecao value={editando.dojo_id} onChange={(e) => setEditando({ ...editando, dojo_id: e.target.value })} opcoes={dojos.map((d) => ({ valor: d.id, rotulo: d.nome }))} />
            </Campo>
            <Campo rotulo="Observações de saúde" className="sm:col-span-6"><AreaTexto rows={2} value={editando.observacoes_saude ?? ''} onChange={(e) => setEditando({ ...editando, observacoes_saude: e.target.value })} /></Campo>
          </div>
        )}
      </Modal>

      {pode.gerir && (
        <ZonaDePerigo titulo="Excluir aluno de vez"
          texto="Apaga o aluno, a matrícula, o contrato, as cobranças, as graduações, os pontos do ranking, a foto e os documentos."
          botao="Excluir aluno" onClick={() => setExcluindo(true)} />
      )}
      <ModalExcluirDeVez aberto={excluindo} onFechar={() => setExcluindo(false)} titulo="Excluir aluno de vez"
        nome={aluno.nome} rotuloNome="o nome do aluno"
        avisos={[
          <>Some do sistema: matrícula, contrato assinado, cobranças, histórico de graduações, pontos no ranking, foto e documentos.</>,
          <>Boletos e Pix <b>em aberto</b> são cancelados no banco, para ninguém pagar por engano.</>,
          <>O dinheiro que <b>já entrou no caixa continua lá</b>, marcado como "aluno excluído", para o seu financeiro não mudar.</>,
          <>Se a ideia é só parar de cobrar, prefira <b>cancelar a matrícula</b>: o histórico fica guardado.</>,
        ]}
        onConfirmar={async (nome, senha) => {
          const { data, error } = await supabase.rpc('excluir_aluno', { p_aluno: aluno.id, p_nome: nome, p_senha: senha })
          if (error) return error.message
          if (!(data as any)?.ok) return (data as any)?.erro ?? 'Não foi possível excluir.'
          aviso.ok(`${aluno.nome} foi excluído(a).`)
          navegar('/alunos')
          return null
        }} />

      <Modal aberto={!!editResp} onFechar={() => setEditResp(null)} titulo="Editar responsável"
        rodape={<><Botao variante="secundario" onClick={() => setEditResp(null)}>Cancelar</Botao><Botao onClick={salvarResp}>Salvar</Botao></>}>
        {editResp && (
          <div className="space-y-4">
            <Campo rotulo="Nome"><Entrada value={editResp.nome} onChange={(e) => setEditResp({ ...editResp, nome: e.target.value })} /></Campo>
            <Campo rotulo="WhatsApp"><Entrada value={mascaraTelefone(editResp.telefone ?? '')} onChange={(e) => setEditResp({ ...editResp, telefone: e.target.value })} /></Campo>
            <Campo rotulo="E-mail"><Entrada value={editResp.email ?? ''} onChange={(e) => setEditResp({ ...editResp, email: e.target.value })} /></Campo>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-600" checked={editResp.whatsapp_autorizado} onChange={(e) => setEditResp({ ...editResp, whatsapp_autorizado: e.target.checked })} /> Enviar avisos e cobranças por WhatsApp</label>
          </div>
        )}
      </Modal>

      <Modal aberto={!!editMat} onFechar={() => setEditMat(null)} titulo="Editar matrícula"
        rodape={<><Botao variante="secundario" onClick={() => setEditMat(null)}>Cancelar</Botao><Botao onClick={salvarMat}>Salvar</Botao></>}>
        {editMat && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo rotulo="Plano" className="sm:col-span-2">
              <Selecao value={editMat.plano_id ?? ''} vazio="Personalizado" onChange={(e) => {
                const p = planos.find((x: any) => x.id === e.target.value)
                setEditMat({ ...editMat, plano_id: e.target.value, valor_mensal: p ? p.valor_mensal : editMat.valor_mensal })
              }} opcoes={planos.map((p: any) => ({ valor: p.id, rotulo: `${p.nome} — ${reais(p.valor_mensal)}` }))} />
            </Campo>
            <Campo rotulo="Mensalidade (R$)"><Entrada value={editMat.valor_mensal ?? ''} onChange={(e) => setEditMat({ ...editMat, valor_mensal: e.target.value })} /></Campo>
            <Campo rotulo="Dia do vencimento"><Entrada type="number" min={1} max={28} value={editMat.dia_vencimento ?? ''} onChange={(e) => setEditMat({ ...editMat, dia_vencimento: e.target.value })} /></Campo>
            <Campo rotulo="Cobrar via" className="sm:col-span-2"><Selecao value={editMat.forma_cobranca} onChange={(e) => setEditMat({ ...editMat, forma_cobranca: e.target.value })} opcoes={Object.entries(FORMAS).map(([valor, rotulo]) => ({ valor, rotulo }))} /></Campo>
            <Campo rotulo="Observações" className="sm:col-span-2"><AreaTexto rows={2} value={editMat.observacoes ?? ''} onChange={(e) => setEditMat({ ...editMat, observacoes: e.target.value })} /></Campo>
          </div>
        )}
      </Modal>

      <ModalCobrancaAvulsa aberto={avulsa} alunoFixo={aluno.id} onFechar={() => setAvulsa(false)} onCriada={() => { setAvulsa(false); recarregar() }} />
    </>
  )
}
