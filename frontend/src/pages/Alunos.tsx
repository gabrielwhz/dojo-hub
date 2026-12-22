import AjudaPagina from '../components/Ajuda'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Award, Copy, ExternalLink, Plus, Search, UserPlus } from 'lucide-react'
import ModalExameFaixa from '../components/ExameFaixa'
import { checar, supabase } from '../lib/supabase'
import { useCarregar } from '../lib/useCarregar'
import { useAoVivo } from '../lib/aoVivo'
import { useAcademia } from '../contexts/Sessao'
import { mascaraTelefone } from '../lib/formato'
import { urlApp } from '../lib/urls'
import { Obi, Avatar, Botao, Cabecalho, Campo, Carregando, Cartao, Entrada, Erro, Etiqueta, Modal, Selecao, SituacaoCobranca, StatusMatricula, Tabela, Td, useAviso } from '../components/ui'

export default function Alunos() {
  const { academia, dojoId, dojos, pode } = useAcademia()
  const aviso = useAviso()
  const nav = useNavigate()
  const [busca, setBusca] = useState('')
  const [status, setStatus] = useState('ativo')
  const [grad, setGrad] = useState('')
  const [novo, setNovo] = useState(false)
  const [exame, setExame] = useState(false)
  const [dojoNovo, setDojoNovo] = useState('')

  const { dados, carregando, erro, recarregar } = useCarregar(async () => {
    let q = supabase.from('v_alunos').select('*').eq('academy_id', academia!.id).order('nome')
    if (dojoId) q = q.eq('dojo_id', dojoId)
    const alunos = checar(await q) as any[]
    const graduacoes = checar(await supabase.from('graduacoes').select('id, nome, cor_hex, ordem, kyu_dan, ativo').eq('academy_id', academia!.id).order('ordem')) as any[]
    let fin: Record<string, string> = {}
    if (pode.financeiro) {
      const f = checar(await supabase.from('v_alunos_financeiro').select('aluno_id, situacao_geral').eq('academy_id', academia!.id)) as any[]
      fin = Object.fromEntries(f.map((x) => [x.aluno_id, x.situacao_geral]))
    }
    const caminhos = alunos.map((a) => a.foto_path).filter(Boolean)
    let fotos: Record<string, string> = {}
    if (caminhos.length) {
      const { data } = await supabase.storage.from('fotos-alunos').createSignedUrls(caminhos, 3600)
      fotos = Object.fromEntries((data ?? []).filter((d) => d.signedUrl).map((d) => [d.path!, d.signedUrl as string]))
    }
    return { alunos, graduacoes, fin, fotos }
  }, [academia?.id, dojoId, pode.financeiro])
  useAoVivo(['alunos', 'matriculas'], recarregar, academia?.id)

  const lista = useMemo(() => {
    if (!dados) return []
    const b = busca.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    return dados.alunos.filter((a) =>
      (!status || a.status === status) &&
      (!grad || a.graduacao_id === grad) &&
      (!b || `${a.nome} ${a.cpf ?? ''} ${a.responsavel_nome ?? ''}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(b)))
  }, [dados, busca, status, grad])

  return (
    <>
      <Cabecalho titulo="Alunos" subtitulo={dados ? `${lista.length} de ${dados.alunos.length} aluno(s)` : undefined}
        acoes={<>
          {pode.ensinar && <Botao variante="secundario" icone={<Award className="size-4" />} onClick={() => setExame(true)}>Exame de faixa</Botao>}
          {pode.gerir && <Botao icone={<Plus className="size-4" />} onClick={() => { setDojoNovo(dojoId ?? dojos[0]?.id ?? ''); setNovo(true) }}>Nova matrícula</Botao>}
        </>} />
      <AjudaPagina passos={[
          <>Lista de alunos com idade, faixa, responsável e situação financeira. Clique em um aluno para abrir a ficha completa.</>,
          <>Na ficha do aluno: foto e graduações (só ADM e professor), pontos no ranking, matrícula, cobranças e documentos. Em <b>Exame de faixa</b>, registre a graduação de vários alunos de uma vez.</>,
          <><b>Nova matrícula</b>: cadastre o aluno você mesmo na secretaria (com bolsa e anexos da ficha em papel) ou use a ficha online do dojô.</>,
        ]} />

      <Cartao>
        <div className="flex flex-wrap gap-3 border-b border-stone-100 p-4">
          <div className="relative w-full sm:w-auto sm:min-w-60 sm:flex-1">
            <Search className="absolute left-3 top-2.5 size-4 text-stone-400" />
            <Entrada className="pl-9" placeholder="Buscar por nome, CPF ou responsável" value={busca} onChange={(e) => setBusca(e.target.value)} />
          </div>
          <Selecao className="min-w-0 flex-1 sm:w-44 sm:flex-none" value={status} onChange={(e) => setStatus(e.target.value)} vazio="Todos os status"
            opcoes={[{ valor: 'ativo', rotulo: 'Ativos' }, { valor: 'pendente', rotulo: 'Pendentes' }, { valor: 'inativo', rotulo: 'Inativos' }]} />
          <Selecao className="min-w-0 flex-1 sm:w-48 sm:flex-none" value={grad} onChange={(e) => setGrad(e.target.value)} vazio="Todas as faixas"
            opcoes={(dados?.graduacoes ?? []).map((g) => ({ valor: g.id, rotulo: g.nome }))} />
        </div>
        {carregando ? <Carregando /> : erro ? <div className="p-4"><Erro msg={erro} /></div> : (
          <>
          <ul className="divide-y divide-stone-100 md:hidden">
            {lista.length === 0 && <li className="px-4 py-12 text-center text-sm text-stone-500">Nenhum aluno encontrado com esses filtros.</li>}
            {lista.map((a) => (
              <li key={a.id}>
                <Link to={`/alunos/${a.id}`} className="flex items-center gap-3 px-4 py-3 active:bg-stone-50">
                  <Avatar nome={a.nome} url={dados!.fotos[a.foto_path]} tamanho="sm" />
                  <span className="min-w-0 flex-1">
                    <b className="block truncate font-medium">{a.nome}</b>
                    <span className="flex items-center gap-1.5 text-xs text-stone-500"><Obi cor={a.graduacao_cor} className="w-4" />{a.graduacao_nome ?? 'Sem faixa'}, {a.idade} anos{Number(a.bolsa_percentual) > 0 && <Etiqueta cor="azul">Bolsista</Etiqueta>}</span>
                  </span>
                  {pode.financeiro && dados!.fin[a.id] ? <SituacaoCobranca s={dados!.fin[a.id]} /> : <StatusMatricula s={a.status} />}
                </Link>
              </li>
            ))}
          </ul>
          <div className="hidden md:block">
          <Tabela colunas={['Aluno', 'Idade', 'Graduação', 'Dojô', 'Responsável', 'Status', pode.financeiro ? 'Financeiro' : '']}
            vazio="Nenhum aluno encontrado com esses filtros.">
            {lista.map((a) => (
              <tr key={a.id} className="cursor-pointer hover:bg-stone-50/70" onClick={() => nav(`/alunos/${a.id}`)}>
                <Td>
                  <div className="flex items-center gap-3">
                    <Avatar nome={a.nome} url={dados!.fotos[a.foto_path]} tamanho="sm" />
                    <Link to={`/alunos/${a.id}`} className="font-medium hover:text-brand-600">{a.nome}</Link>
                  </div>
                </Td>
                <Td className="tabular-nums">{a.idade} anos</Td>
                <Td>
                  {a.graduacao_nome ? (
                    <span className="inline-flex items-center gap-2">
                      <Obi cor={a.graduacao_cor} />
                      {a.graduacao_nome}
                    </span>
                  ) : <span className="text-stone-400">—</span>}
                </Td>
                <Td className="text-stone-600">{a.dojo_nome}</Td>
                <Td>
                  <div className="text-stone-700">{a.responsavel_nome === a.nome ? 'Próprio aluno' : a.responsavel_nome ?? '—'}</div>
                  {a.responsavel_telefone && <div className="text-xs text-stone-500">{mascaraTelefone(a.responsavel_telefone)}</div>}
                </Td>
                <Td><span className="inline-flex flex-wrap gap-1.5"><StatusMatricula s={a.status} />{Number(a.bolsa_percentual) > 0 && <Etiqueta cor="azul">Bolsa {Number(a.bolsa_percentual)}%</Etiqueta>}</span></Td>
                <Td>{pode.financeiro && dados!.fin[a.id] && <SituacaoCobranca s={dados!.fin[a.id]} />}</Td>
              </tr>
            ))}
          </Tabela>
          </div>
          </>
        )}
      </Cartao>

      {exame && dados && (
        <ModalExameFaixa faixas={dados.graduacoes} alunos={dados.alunos.filter((a) => a.status === 'ativo')}
          onFechar={() => setExame(false)} onSalvo={() => { setExame(false); recarregar() }} />
      )}

      <Modal aberto={novo} onFechar={() => setNovo(false)} titulo="Nova matrícula"
        rodape={<Botao variante="secundario" onClick={() => setNovo(false)}>Fechar</Botao>}>
        <p className="mb-4 text-sm text-stone-600">
          Escolha como fazer a matrícula: pela <b>ficha online</b> (o aluno ou responsável preenche, assina o contrato e tira a selfie)
          ou pelo <b>cadastro na secretaria</b> (você preenche os dados, ideal para quem chegou agora ou para fichas em papel).
        </p>
        <Campo rotulo="Dojô" className="mb-4">
          <Selecao value={dojoNovo} onChange={(e) => setDojoNovo(e.target.value)} opcoes={dojos.map((d) => ({ valor: d.id, rotulo: d.nome }))} />
        </Campo>
        {(() => {
          const d = dojos.find((x) => x.id === dojoNovo)
          if (!d) return <p className="text-sm text-amber-700">Cadastre um dojô primeiro (menu Dojôs).</p>
          const link = urlApp(`/matricula/${d.token_matricula}`)
          return (
            <div className="space-y-5">
              <div>
                <h3 className="mb-2 text-sm font-semibold text-stone-900">Cadastro na secretaria</h3>
                <Botao icone={<UserPlus className="size-4" />} onClick={() => nav(`/alunos/novo?dojo=${d.id}`)}>Cadastrar aluno agora</Botao>
              </div>
              <div className="border-t border-stone-100 pt-5">
                <h3 className="mb-2 text-sm font-semibold text-stone-900">Ficha online</h3>
                <div className="flex flex-wrap gap-2">
                  <a href={link} target="_blank" rel="noreferrer"><Botao variante="secundario" icone={<ExternalLink className="size-4" />}>Abrir a ficha em nova aba</Botao></a>
                  <Botao variante="secundario" icone={<Copy className="size-4" />} onClick={() => { navigator.clipboard.writeText(link); aviso.ok('Link copiado! Envie para o responsável.') }}>Copiar link</Botao>
                </div>
              </div>
            </div>
          )
        })()}
      </Modal>
    </>
  )
}
