import AjudaPagina from '../components/Ajuda'
// =============================================================================
// MATRÍCULAS
// As fichas chegam pelo link de matrícula já com o contrato ASSINADO e a SELFIE.
// Aqui a academia (dono, admin ou professor do dojô) só confere e decide:
//   ✓ Aceitar → matrícula ativa, aluno ativo
//   ✕ Recusar → matrícula cancelada (fica registrado o motivo)
// =============================================================================
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, FileText, Inbox, X } from 'lucide-react'
import { checar, supabase } from '../lib/supabase'
import { useCarregar } from '../lib/useCarregar'
import { useAoVivo } from '../lib/aoVivo'
import { imprimirContrato } from '../lib/contrato'
import { useAcademia } from '../contexts/Sessao'
import { data, idade, mascaraCpf, mascaraTelefone, reais } from '../lib/formato'
import {
  Abas, AreaTexto, Botao, Cabecalho, Campo, Carregando, Cartao, Erro, Modal, StatusMatricula, Tabela, Td, useAviso,
} from '../components/ui'

export default function Matriculas() {
  const { academia, dojoId } = useAcademia()
  const aviso = useAviso()
  const [aba, setAba] = useState('aguardando_aprovacao')
  const [detalhe, setDetalhe] = useState<any | null>(null)
  const [recusando, setRecusando] = useState<any | null>(null)
  const [aceitandoId, setAceitandoId] = useState<string | null>(null)

  const { dados, carregando, erro, recarregar } = useCarregar(async () => {
    let q = supabase.from('matriculas')
      .select('*, alunos(id, nome, data_nascimento, cpf, observacoes_saude), responsaveis(nome, cpf, telefone, email), dojos(nome), planos(nome)')
      .eq('academy_id', academia!.id).order('created_at', { ascending: false }).limit(300)
    if (dojoId) q = q.eq('dojo_id', dojoId)
    const mats = checar(await q) as any[]
    const pendentes = mats.filter((m) => m.status === 'aguardando_aprovacao').map((m) => m.id)
    const contratos = pendentes.length
      ? (checar(await supabase.from('contratos')
          .select('id, matricula_id, status, conteudo_renderizado, signatario_nome, signatario_cpf, assinado_em, assinatura_imagem, selfie_imagem, hash_conteudo, evidencias')
          .in('matricula_id', pendentes).eq('status', 'assinado')) as any[])
      : []
    return { mats, contratos }
  }, [academia?.id, dojoId])
  // Ficha nova enviada pelos pais aparece sozinha
  useAoVivo(['matriculas', 'contratos'], recarregar, academia?.id)

  if (carregando && !dados) return <Carregando />
  if (erro) return <Erro msg={erro} />
  const { mats, contratos } = dados!
  const contratoDe = (mid: string) => contratos.find((c) => c.matricula_id === mid)
  const pendentes = mats.filter((m) => m.status === 'aguardando_aprovacao')
  const recusada = (m: any) => m.status === 'cancelada' && String(m.observacoes ?? '').includes('Recusada')
  const lista = aba === 'ativa' ? mats.filter((m) => m.status === 'ativa')
    : aba === 'recusadas' ? mats.filter(recusada)
    : mats

  async function aceitar(m: any) {
    setAceitandoId(m.id)
    try {
      checar(await supabase.rpc('aprovar_matricula', { p_matricula: m.id }))
      aviso.ok(`Matrícula de ${m.alunos.nome} aceita! 🥋 O aluno já está ativo.`)
      setDetalhe(null)
      recarregar()
    } catch (e) { aviso.erro(e as Error) } finally { setAceitandoId(null) }
  }

  return (
    <>
      <Cabecalho titulo="Matrículas" subtitulo="Fichas enviadas pelo link de matrícula, já assinadas pelo responsável." />
      <AjudaPagina id="matriculas" passos={[
        <>Os pais preenchem a ficha pelo link do dojô, escolhem o plano, <b>assinam o contrato e tiram uma selfie</b>.</>,
        <>A ficha aparece aqui sozinha. Confira a <b>assinatura</b>, a <b>selfie</b> e os dados.</>,
        <>Clique em <b>Aceitar</b> (a matrícula e o aluno ficam ativos) ou em <b>Recusar</b> (informe o motivo).</>,
      ]} />

      <Abas ativa={aba} onChange={setAba} abas={[
        { id: 'aguardando_aprovacao', rotulo: `Para aprovar (${pendentes.length})` },
        { id: 'ativa', rotulo: 'Aceitas' },
        { id: 'recusadas', rotulo: 'Recusadas' },
        { id: 'todas', rotulo: 'Todas' },
      ]} />

      {aba === 'aguardando_aprovacao' ? (
        pendentes.length === 0 ? (
          <Cartao className="p-12 text-center">
            <Inbox className="mx-auto size-10 text-stone-300" />
            <p className="mt-3 font-medium">Nenhuma ficha para aprovar</p>
            <p className="mt-1 text-sm text-stone-500">Envie o link de matrícula (menu <b>Dojôs</b>) para os pais. As fichas aparecem aqui assim que forem assinadas.</p>
          </Cartao>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {pendentes.map((m) => (
              <CartaoFicha key={m.id} m={m} c={contratoDe(m.id)} aceitando={aceitandoId === m.id}
                onAceitar={() => aceitar(m)} onRecusar={() => setRecusando(m)} onDetalhes={() => setDetalhe(m)} />
            ))}
          </div>
        )
      ) : (
        <Cartao>
          <Tabela colunas={['Aluno', 'Responsável', 'Dojô', 'Plano', 'Enviada em', 'Situação']} vazio="Nada aqui.">
            {lista.map((m) => (
              <tr key={m.id} className="hover:bg-stone-50">
                <Td>
                  <Link to={`/alunos/${m.aluno_id}`} className="font-medium hover:text-brand-600">{m.alunos.nome}</Link>
                  <div className="text-xs text-stone-500">{idade(m.alunos.data_nascimento)} anos</div>
                </Td>
                <Td>{m.responsaveis?.nome}</Td>
                <Td className="text-stone-600">{m.dojos?.nome}</Td>
                <Td className="text-stone-600">{m.planos?.nome ?? '—'}{m.valor_mensal != null && <div className="text-xs">{reais(m.valor_mensal)}/mês</div>}</Td>
                <Td className="text-stone-600">{data(m.created_at)}</Td>
                <Td>
                  {recusada(m) ? <span className="text-sm text-red-700">Recusada</span> : <StatusMatricula s={m.status} />}
                  {recusada(m) && <div className="max-w-56 truncate text-xs text-stone-500">{String(m.observacoes).split('Recusada').pop()?.replace(/^:\s*/, '')}</div>}
                </Td>
              </tr>
            ))}
          </Tabela>
        </Cartao>
      )}

      {detalhe && (
        <ModalDetalhe m={detalhe} c={contratoDe(detalhe.id)} aceitando={aceitandoId === detalhe.id}
          onFechar={() => setDetalhe(null)} onAceitar={() => aceitar(detalhe)} onRecusar={() => { setRecusando(detalhe); setDetalhe(null) }} />
      )}
      {recusando && <ModalRecusar m={recusando} onFechar={() => setRecusando(null)} onRecusada={() => { setRecusando(null); recarregar() }} />}
    </>
  )
}

/** Cartão de uma ficha esperando decisão: dados principais + assinatura + selfie + botões. */
function CartaoFicha({ m, c, aceitando, onAceitar, onRecusar, onDetalhes }: {
  m: any; c: any; aceitando: boolean; onAceitar: () => void; onRecusar: () => void; onDetalhes: () => void
}) {
  return (
    <Cartao className="flex flex-col">
      <div className="flex gap-4 p-5">
        {/* Selfie */}
        <div className="shrink-0">
          {c?.selfie_imagem
            ? <img src={c.selfie_imagem} alt="Selfie do responsável" className="h-28 w-24 rounded-xl object-cover ring-1 ring-stone-200" />
            : <div className="flex h-28 w-24 items-center justify-center rounded-xl bg-stone-100 text-center text-xs text-stone-400">sem selfie</div>}
          <p className="mt-1 text-center text-[11px] text-stone-500">Selfie</p>
        </div>
        {/* Dados */}
        <div className="min-w-0 flex-1">
          <p className="text-lg font-semibold leading-tight">{m.alunos.nome}</p>
          <p className="text-sm text-stone-500">{idade(m.alunos.data_nascimento)} anos · {m.dojos?.nome}</p>
          <dl className="mt-3 space-y-1 text-sm">
            <div><dt className="inline text-stone-500">Responsável: </dt><dd className="inline font-medium">{m.responsaveis?.nome}</dd></div>
            <div><dt className="inline text-stone-500">Plano: </dt><dd className="inline font-medium">{m.planos?.nome ?? '—'}{m.valor_mensal != null && ` · ${reais(m.valor_mensal)}/mês`}</dd></div>
            <div><dt className="inline text-stone-500">Enviada em: </dt><dd className="inline">{c?.assinado_em ? new Date(c.assinado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : data(m.created_at)}</dd></div>
          </dl>
          {m.alunos.observacoes_saude && <p className="mt-2 rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-900">Saúde: {m.alunos.observacoes_saude}</p>}
        </div>
      </div>
      {/* Assinatura */}
      <div className="mx-5 rounded-lg border border-stone-200 bg-white px-3 py-2">
        <p className="text-[11px] uppercase tracking-wide text-stone-400">Assinatura</p>
        {c?.assinatura_imagem
          ? <img src={c.assinatura_imagem} alt="Assinatura" className="h-16 w-full object-contain" />
          : <p className="py-4 text-center text-sm text-red-600">Ficha sem contrato assinado: recuse e peça para preencher de novo pelo link.</p>}
      </div>
      {/* Ações */}
      <div className="mt-auto flex items-center gap-2 p-5 pt-4">
        <Botao variante="fantasma" tamanho="sm" icone={<FileText className="size-3.5" />} onClick={onDetalhes}>Ver tudo</Botao>
        <div className="ml-auto flex gap-2">
          <Botao variante="perigo" icone={<X className="size-4" />} onClick={onRecusar}>Recusar</Botao>
          <Botao icone={<Check className="size-4" />} carregando={aceitando} disabled={!c} onClick={onAceitar}>Aceitar</Botao>
        </div>
      </div>
    </Cartao>
  )
}

/** Todos os dados da ficha, a assinatura e a selfie em tamanho maior, e o contrato. */
function ModalDetalhe({ m, c, aceitando, onFechar, onAceitar, onRecusar }: {
  m: any; c: any; aceitando: boolean; onFechar: () => void; onAceitar: () => void; onRecusar: () => void
}) {
  const { academia } = useAcademia()
  const ficha = m.ficha_original ?? {}
  const a = ficha.aluno ?? {}
  const r = ficha.responsavel ?? m.responsaveis ?? {}
  const item = (rot: string, val: any) => <div><dt className="text-xs text-stone-500">{rot}</dt><dd className="font-medium">{val || '—'}</dd></div>

  return (
    <Modal aberto onFechar={onFechar} titulo={`Ficha de ${m.alunos.nome}`} largura="max-w-4xl"
      rodape={<>
        {c && <Botao variante="fantasma" className="mr-auto" icone={<FileText className="size-4" />} onClick={() => imprimirContrato(c, academia!.nome)}>Ver contrato assinado</Botao>}
        <Botao variante="perigo" icone={<X className="size-4" />} onClick={onRecusar}>Recusar</Botao>
        <Botao icone={<Check className="size-4" />} carregando={aceitando} disabled={!c} onClick={onAceitar}>Aceitar matrícula</Botao>
      </>}>
      <div className="grid gap-6 md:grid-cols-[1fr_280px]">
        <div className="space-y-5">
          <dl className="grid grid-cols-2 gap-3 rounded-lg bg-stone-50 p-4 text-sm">
            {item('Aluno', m.alunos.nome)}
            {item('Nascimento', `${data(m.alunos.data_nascimento)} (${idade(m.alunos.data_nascimento)} anos)`)}
            {item('CPF do aluno', m.alunos.cpf && mascaraCpf(m.alunos.cpf))}
            {item('Endereço', [a.logradouro, a.numero, a.bairro, a.cidade && `${a.cidade}/${a.uf ?? ''}`].filter(Boolean).join(', '))}
            <div className="col-span-2 border-t border-stone-200" />
            {item('Responsável', r.nome)}
            {item('Parentesco', r.parentesco)}
            {item('CPF', r.cpf && mascaraCpf(r.cpf))}
            {item('WhatsApp', r.telefone && mascaraTelefone(r.telefone))}
            {item('E-mail', r.email)}
            {item('Plano', `${m.planos?.nome ?? '—'}${m.valor_mensal != null ? ` · ${reais(m.valor_mensal)}/mês` : ''}`)}
            {m.alunos.observacoes_saude && <div className="col-span-2 rounded-md bg-amber-50 p-2 text-amber-900">{item('Saúde', m.alunos.observacoes_saude)}</div>}
          </dl>
          <div className="rounded-lg border border-stone-200 p-4">
            <p className="mb-2 text-xs uppercase tracking-wide text-stone-400">Assinatura de {c?.signatario_nome ?? r.nome}</p>
            {c?.assinatura_imagem ? <img src={c.assinatura_imagem} alt="Assinatura" className="h-28 w-full object-contain" /> : <p className="text-sm text-red-600">Sem contrato assinado.</p>}
          </div>
          {c && (
            <p className="text-xs text-stone-500">
              Assinado em {new Date(c.assinado_em).toLocaleString('pt-BR')}{c.evidencias?.ip ? ` · IP ${c.evidencias.ip}` : ''} ·
              código do documento (SHA-256) <span className="font-mono">{String(c.hash_conteudo).slice(0, 16)}…</span>
            </p>
          )}
        </div>
        <div>
          <p className="mb-2 text-xs uppercase tracking-wide text-stone-400">Selfie do responsável</p>
          {c?.selfie_imagem
            ? <img src={c.selfie_imagem} alt="Selfie" className="w-full rounded-xl object-cover ring-1 ring-stone-200" />
            : <div className="flex aspect-[3/4] items-center justify-center rounded-xl bg-stone-100 text-sm text-stone-400">sem selfie</div>}
        </div>
      </div>
    </Modal>
  )
}

/** Recusa com motivo (fica registrado na matrícula). */
function ModalRecusar({ m, onFechar, onRecusada }: { m: any; onFechar: () => void; onRecusada: () => void }) {
  const aviso = useAviso()
  const [motivo, setMotivo] = useState('')
  const [salvando, setSalvando] = useState(false)
  async function recusar() {
    setSalvando(true)
    try {
      checar(await supabase.rpc('recusar_matricula', { p_matricula: m.id, p_motivo: motivo || null }))
      aviso.ok('Matrícula recusada')
      onRecusada()
    } catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }
  return (
    <Modal aberto onFechar={onFechar} titulo={`Recusar a matrícula de ${m.alunos.nome}?`}
      rodape={<><Botao variante="secundario" onClick={onFechar}>Voltar</Botao><Botao variante="perigo" carregando={salvando} onClick={recusar}>Recusar matrícula</Botao></>}>
      <Campo rotulo="Motivo (opcional)" ajuda="Ex.: selfie não confere, dados incorretos, turma lotada.">
        <AreaTexto rows={3} value={motivo} onChange={(e) => setMotivo(e.target.value)} autoFocus />
      </Campo>
      <p className="mt-3 text-sm text-stone-500">A matrícula fica como <b>recusada</b> e o aluno, inativo. Se for engano, os pais podem preencher a ficha de novo pelo link.</p>
    </Modal>
  )
}
