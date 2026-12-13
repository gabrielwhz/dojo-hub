import AjudaPagina from '../components/Ajuda'
import { Link } from 'react-router-dom'
import { Users, ClipboardList, PenLine, Cake, AlertTriangle } from 'lucide-react'
import { checar, supabase } from '../lib/supabase'
import { useCarregar } from '../lib/useCarregar'
import { useAoVivo } from '../lib/aoVivo'
import { useAcademia } from '../contexts/Sessao'
import { reais, data } from '../lib/formato'
import { Cabecalho, Carregando, Cartao, Erro, Indicador, SituacaoCobranca, Tabela, Td } from '../components/ui'

export default function Painel() {
  const { academia, dojoId, pode, dojos } = useAcademia()
  const { dados, carregando, erro, recarregar } = useCarregar(async () => {
    const resumo = checar(await supabase.rpc('painel_resumo', { p_academy: academia!.id, p_dojo: dojoId })) as any
    let atrasadas: any[] = []
    if (pode.financeiro) {
      let q = supabase.from('v_cobrancas').select('id, aluno_id, aluno_nome, responsavel_nome, vencimento, valor, desconto, dias_atraso, situacao')
        .eq('academy_id', academia!.id).eq('situacao', 'pendente').order('vencimento').limit(8)
      if (dojoId) q = q.eq('dojo_id', dojoId)
      atrasadas = checar(await q) as any[]
    }
    return { resumo, atrasadas }
  }, [academia?.id, dojoId, pode.financeiro])
  // Atualiza sozinho quando chega ficha nova, pagamento ou aluno novo
  useAoVivo(['matriculas', 'cobrancas', 'alunos'], recarregar, academia?.id)

  if (carregando) return <Carregando />
  if (erro) return <Erro msg={erro} />
  const r = dados!.resumo
  const f = r.financeiro
  const mes = new Date().toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
  const nomeDojo = dojoId ? dojos.find((d) => d.id === dojoId)?.nome : 'todos os dojôs'

  return (
    <>
      <Cabecalho titulo={`Olá! 🥋`} subtitulo={`${academia?.nome} · ${nomeDojo}`} />
      <AjudaPagina id="painel" passos={[
          <>Aqui fica o resumo da academia (ou do dojô escolhido no topo da tela).</>,
          <>Os números se atualizam sozinhos quando chega uma ficha nova ou um pagamento é confirmado.</>,
          <>Clique nos cartões de <b>Fichas para aprovar</b> ou <b>Aguardando assinatura</b> para ir direto às matrículas.</>,
        ]} />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Indicador rotulo="Alunos ativos" valor={r.alunos_ativos} icone={<Users className="size-4" />} />
        <Link to="/matriculas"><Indicador rotulo="Fichas para aprovar" valor={r.aguardando_aprovacao} cor={r.aguardando_aprovacao ? 'amarelo' : 'stone'} icone={<ClipboardList className="size-4" />} detalhe="Enviadas pelo link de matrícula" /></Link>
        <Link to="/matriculas"><Indicador rotulo="Aguardando assinatura" valor={r.aguardando_assinatura} icone={<PenLine className="size-4" />} detalhe="Contrato enviado ao responsável" /></Link>
        {f && <Indicador rotulo="Inadimplência" valor={reais(f.pendente)} cor={f.pendente > 0 ? 'vermelho' : 'verde'} icone={<AlertTriangle className="size-4" />} detalhe={`${f.qtd_pendentes} cobrança(s) vencida(s)`} />}
      </div>

      {f && (
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <Indicador rotulo={`Previsto em ${mes}`} valor={reais(f.previsto_mes)} />
          <Indicador rotulo={`Recebido em ${mes}`} valor={reais(f.recebido_mes)} cor="verde"
            detalhe={f.previsto_mes > 0 ? `${Math.round((f.recebido_mes / f.previsto_mes) * 100)}% do previsto` : undefined} />
          <Indicador rotulo="A receber (no prazo)" valor={reais(f.no_prazo)} cor="azul" />
        </div>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        {pode.financeiro && (
          <Cartao className="lg:col-span-2" titulo="Mensalidades em atraso" acao={<Link to="/financeiro?situacao=pendente" className="text-sm text-brand-600 hover:underline">Ver todas</Link>}>
            <Tabela colunas={['Aluno', 'Responsável', 'Vencimento', 'Valor', '']} vazio="Nenhuma cobrança em atraso. 🎉">
              {dados!.atrasadas.map((c) => (
                <tr key={c.id} className="hover:bg-stone-50">
                  <Td><Link className="font-medium hover:text-brand-600" to={`/alunos/${c.aluno_id}`}>{c.aluno_nome}</Link></Td>
                  <Td className="text-stone-600">{c.responsavel_nome}</Td>
                  <Td>{data(c.vencimento)} <span className="text-xs text-red-600">({c.dias_atraso}d)</span></Td>
                  <Td className="tabular-nums">{reais(c.valor - c.desconto)}</Td>
                  <Td><SituacaoCobranca s={c.situacao} /></Td>
                </tr>
              ))}
            </Tabela>
          </Cartao>
        )}
        <Cartao titulo={<span className="flex items-center gap-2"><Cake className="size-4 text-brand-600" /> Aniversariantes do mês</span>} className={pode.financeiro ? '' : 'lg:col-span-3'}>
          <ul className="divide-y divide-stone-100">
            {r.aniversariantes.length === 0 && <li className="px-5 py-8 text-center text-sm text-stone-500">Nenhum aniversariante este mês.</li>}
            {r.aniversariantes.map((a: any) => (
              <li key={a.id} className="flex items-center justify-between px-5 py-2.5 text-sm">
                <Link to={`/alunos/${a.id}`} className="hover:text-brand-600">{a.nome}</Link>
                <span className="rounded-md bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700">dia {a.dia}</span>
              </li>
            ))}
          </ul>
        </Cartao>
      </div>
    </>
  )
}
