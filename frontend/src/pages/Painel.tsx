import { Link } from 'react-router-dom'
import { checar, supabase } from '../lib/supabase'
import { useCarregar } from '../lib/useCarregar'
import { useAoVivo } from '../lib/aoVivo'
import { useAcademia } from '../contexts/Sessao'
import { reais, data } from '../lib/formato'
import { Carregando, Cartao, Erro, Tabela, Td } from '../components/ui'

type Graduado = { id: string; data_exame: string; aluno_id: string; nome: string; faixa: string; cor: string | null }
type Evento = { id: string; dia: Date; titulo: string; detalhe: string; para: string }

const hojeLocal = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d }
const dataISO = (s: string) => { const [a, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(a, m - 1, d) }

export default function Painel() {
  const { academia, dojoId, pode, dojos } = useAcademia()
  const { dados, carregando, erro, recarregar } = useCarregar(async () => {
    const id = academia!.id
    const resumo = checar(await supabase.rpc('painel_resumo', { p_academy: id, p_dojo: dojoId })) as any
    let atrasadas: any[] = []
    if (pode.financeiro) {
      let q = supabase.from('v_cobrancas').select('id, aluno_id, aluno_nome, responsavel_nome, vencimento, valor, desconto, dias_atraso')
        .eq('academy_id', id).eq('situacao', 'pendente').order('vencimento').limit(6)
      if (dojoId) q = q.eq('dojo_id', dojoId)
      atrasadas = checar(await q) as any[]
    }
    // Quem trocou de faixa por último (ignora a faixa inicial, registrada na matrícula)
    const [hist, grads, exames, camps] = await Promise.all([
      supabase.from('historico_graduacoes').select('id, data_exame, aluno_id, alunos(nome, dojo_id), graduacoes(nome, cor_hex, ordem)')
        .eq('academy_id', id).order('data_exame', { ascending: false }).order('created_at', { ascending: false }).limit(30),
      supabase.from('graduacoes').select('ordem').eq('academy_id', id).order('ordem').limit(1),
      pode.ensinar ? supabase.from('exames').select('id, nome, data, local').eq('academy_id', id).gte('data', new Date().toISOString().slice(0, 10)).order('data').limit(3) : Promise.resolve({ data: [] as any[] }),
      supabase.from('camp_competicoes').select('id, nome, datas, local, status').eq('academy_id', id).neq('status', 'finalizada').limit(10),
    ])
    const menor = (grads.data?.[0] as any)?.ordem
    const graduados: Graduado[] = ((hist.data ?? []) as any[])
      .filter((h) => h.graduacoes && h.alunos && h.graduacoes.ordem !== menor && (!dojoId || h.alunos.dojo_id === dojoId))
      .slice(0, 7)
      .map((h) => ({ id: h.id, data_exame: h.data_exame, aluno_id: h.aluno_id, nome: h.alunos.nome, faixa: h.graduacoes.nome, cor: h.graduacoes.cor_hex }))

    const hoje = hojeLocal()
    const eventos: Evento[] = []
    for (const e of (exames.data ?? []) as any[]) eventos.push({ id: 'e' + e.id, dia: dataISO(e.data), titulo: e.nome, detalhe: e.local || 'Exame de faixa', para: `/exames/${e.id}` })
    for (const c of (camps.data ?? []) as any[]) {
      const prox = (c.datas ?? []).map(dataISO).filter((d: Date) => d >= hoje).sort((a: Date, b: Date) => +a - +b)[0]
      if (prox) eventos.push({ id: 'c' + c.id, dia: prox, titulo: c.nome, detalhe: c.status === 'andamento' ? 'Em andamento' : 'Inscrições abertas', para: `/campeonatos/${c.id}` })
    }
    for (const a of resumo.aniversariantes as any[]) {
      const d = new Date(hoje.getFullYear(), hoje.getMonth(), a.dia)
      if (d >= hoje) eventos.push({ id: 'a' + a.id, dia: d, titulo: `Aniversário de ${a.nome}`, detalhe: 'Aniversariante do mês', para: `/alunos/${a.id}` })
    }
    eventos.sort((a, b) => +a.dia - +b.dia)
    return { resumo, atrasadas, graduados, eventos: eventos.slice(0, 5) }
  }, [academia?.id, dojoId, pode.financeiro, pode.ensinar])
  useAoVivo(['matriculas', 'cobrancas', 'alunos'], recarregar, academia?.id)

  if (carregando) return <Carregando />
  if (erro) return <Erro msg={erro} />
  const { resumo: r, atrasadas, graduados, eventos } = dados!
  const f = r.financeiro
  const mes = new Date().toLocaleDateString('pt-BR', { month: 'long' })
  const hojeTxt = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })
  const nomeDojo = dojoId ? dojos.find((d) => d.id === dojoId)?.nome : null
  const pendencias = r.aguardando_aprovacao + r.aguardando_assinatura
  const pct = (v: number) => (f && f.previsto_mes > 0 ? Math.round((v / f.previsto_mes) * 100) : 0)

  return (
    <>
      <div className="mb-6 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h1 className="text-2xl font-semibold tracking-[-0.01em]">Painel</h1>
        <p className="text-sm text-stone-500 first-letter:uppercase">{hojeTxt}{nomeDojo ? `, ${nomeDojo}` : ''}</p>
      </div>

      {pendencias > 0 && pode.ensinar && (
        <div className="mb-6 flex flex-col gap-3 rounded-lg bg-brand-50 px-4 py-3 text-sm text-brand-900 sm:flex-row sm:items-center">
          <p className="flex-1">
            {r.aguardando_aprovacao > 0 && <><b className="font-semibold">{r.aguardando_aprovacao} {r.aguardando_aprovacao === 1 ? 'ficha de matrícula espera' : 'fichas de matrícula esperam'}</b> a sua aprovação. </>}
            {r.aguardando_assinatura > 0 && <>{r.aguardando_assinatura} {r.aguardando_assinatura === 1 ? 'contrato aguarda' : 'contratos aguardam'} a assinatura do responsável.</>}
          </p>
          <Link to="/matriculas" className="self-start rounded-md border border-brand-200 bg-white px-3 py-1.5 font-medium text-brand-900 hover:border-brand-300 sm:self-auto">Revisar fichas</Link>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          {f ? (
            <section className="rounded-lg border border-stone-200 bg-white p-5">
              <h2 className="text-[15px] font-semibold first-letter:uppercase">{mes} em números</h2>
              <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-[1.35fr_1fr_1fr_1fr] sm:[&>div+div]:border-l sm:[&>div+div]:border-stone-100 sm:[&>div+div]:pl-5">
                <div className="col-span-2 sm:col-span-1"><p className="text-[13px] text-stone-500">Recebido</p><p className="mt-0.5 text-[28px] font-semibold leading-tight tracking-[-0.02em] tabular-nums">{reais(f.recebido_mes)}</p></div>
                <div><p className="text-[13px] text-stone-500">A receber no prazo</p><p className="mt-1 text-xl font-semibold tabular-nums">{reais(f.no_prazo)}</p></div>
                <div><p className="text-[13px] text-stone-500">Em atraso</p><p className={`mt-1 text-xl font-semibold tabular-nums ${f.pendente > 0 ? 'text-red-700' : ''}`}>{reais(f.pendente)}</p></div>
                <div><p className="text-[13px] text-stone-500">Alunos ativos</p><p className="mt-1 text-xl font-semibold tabular-nums">{r.alunos_ativos}</p></div>
              </div>
              {f.previsto_mes > 0 && <>
                <div className="mt-5 flex h-2 overflow-hidden rounded-full bg-stone-100" role="img" aria-label={`${pct(f.recebido_mes)}% recebido, ${pct(f.no_prazo)}% no prazo, ${pct(f.pendente)}% em atraso`}>
                  <span className="bg-brand-700" style={{ flex: f.recebido_mes }} />
                  <span className="bg-brand-300" style={{ flex: f.no_prazo }} />
                  <span className="bg-red-700" style={{ flex: f.pendente }} />
                </div>
                <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[12.5px] text-stone-600">
                  <span className="flex items-center gap-1.5"><i className="size-2 rounded-sm bg-brand-700" />{pct(f.recebido_mes)}% recebido</span>
                  <span className="flex items-center gap-1.5"><i className="size-2 rounded-sm bg-brand-300" />{pct(f.no_prazo)}% no prazo</span>
                  <span className="flex items-center gap-1.5"><i className="size-2 rounded-sm bg-red-700" />{pct(f.pendente)}% em atraso</span>
                  <span className="ml-auto text-stone-500">Previsto: {reais(f.previsto_mes)}</span>
                </div>
              </>}
            </section>
          ) : (
            <section className="rounded-lg border border-stone-200 bg-white p-5">
              <p className="text-[13px] text-stone-500">Alunos ativos</p>
              <p className="mt-0.5 text-[28px] font-semibold tabular-nums">{r.alunos_ativos}</p>
            </section>
          )}

          {pode.financeiro && (
            <Cartao titulo="Mensalidades em atraso" acao={<Link to="/financeiro?situacao=pendente" className="text-[13px] font-medium text-brand-600 hover:underline">Abrir financeiro</Link>}>
              <div className="hidden sm:block">
                <Tabela colunas={['Aluno', 'Responsável', 'Vencimento', '', <span className="block text-right">Valor</span>]} vazio="Nenhuma mensalidade em atraso.">
                  {atrasadas.map((c) => (
                    <tr key={c.id} className="hover:bg-stone-50/70">
                      <Td><Link className="font-medium hover:text-brand-700" to={`/alunos/${c.aluno_id}`}>{c.aluno_nome}</Link></Td>
                      <Td className="text-stone-600">{c.responsavel_nome || '—'}</Td>
                      <Td className="text-stone-600">{data(c.vencimento)}</Td>
                      <Td><span className="rounded bg-red-50 px-1.5 py-0.5 text-xs font-medium text-red-700">{c.dias_atraso} {c.dias_atraso === 1 ? 'dia' : 'dias'}</span></Td>
                      <Td className="text-right">{reais(c.valor - c.desconto)}</Td>
                    </tr>
                  ))}
                </Tabela>
              </div>
              <ul className="divide-y divide-stone-100 sm:hidden">
                {atrasadas.length === 0 && <li className="px-5 py-10 text-center text-sm text-stone-500">Nenhuma mensalidade em atraso.</li>}
                {atrasadas.map((c) => (
                  <li key={c.id}><Link to={`/alunos/${c.aluno_id}`} className="flex items-center gap-3 px-5 py-3">
                    <span className="min-w-0 flex-1"><b className="block truncate font-medium">{c.aluno_nome}</b><span className="text-xs text-red-700">{c.dias_atraso} dias de atraso</span></span>
                    <span className="tabular-nums">{reais(c.valor - c.desconto)}</span>
                  </Link></li>
                ))}
              </ul>
            </Cartao>
          )}
        </div>

        <div className="min-w-0 space-y-6">
          <Mural graduados={graduados} />
          <Cartao titulo="Agenda">
            {eventos.length === 0 ? <p className="px-5 py-8 text-center text-sm text-stone-500">Nenhum exame, campeonato ou aniversário pela frente.</p> : (
              <ul className="divide-y divide-stone-100">
                {eventos.map((e) => (
                  <li key={e.id}>
                    <Link to={e.para} className="grid grid-cols-[2.75rem_1fr] items-center gap-3 px-5 py-3 hover:bg-stone-50/70">
                      <span className="rounded-md border border-stone-200 py-0.5 text-center text-[11px] leading-tight text-stone-500">
                        {e.dia.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')}
                        <b className="block text-base font-semibold leading-tight text-stone-900">{e.dia.getDate()}</b>
                      </span>
                      <span className="min-w-0"><b className="block truncate font-semibold">{e.titulo}</b><span className="block truncate text-[13px] text-stone-500">{e.detalhe}</span></span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Cartao>
        </div>
      </div>
    </>
  )
}

/** Mural de plaquetas (nafudakake): os últimos alunos que trocaram de faixa. */
function Mural({ graduados }: { graduados: Graduado[] }) {
  return (
    <section className="rounded-lg border border-hinoki-300 bg-hinoki-200 p-5">
      <h2 className="text-[15px] font-semibold text-hinoki-900">Graduados recentemente</h2>
      {graduados.length === 0 ? (
        <p className="mt-1 text-[13px] text-hinoki-700">Quando alguém trocar de faixa, a plaqueta aparece aqui.</p>
      ) : (
        <>
          <p className="mt-0.5 text-[13px] text-hinoki-700">Último registro em {data(graduados[0].data_exame)}</p>
          <ul className="mt-4 flex justify-start gap-2 overflow-x-auto pb-1">
            {graduados.map((g) => (
              <li key={g.id} className="shrink-0">
                <Link to={`/alunos/${g.aluno_id}`} title={`${g.nome}, ${g.faixa}`}
                  className="flex h-44 w-11 flex-col items-center rounded-[2px] border border-hinoki-400 bg-hinoki-50 pt-0 shadow-[0_1px_0_var(--color-hinoki-400)] transition-transform hover:-translate-y-0.5">
                  <span className="mb-2 h-2 w-full shadow-[inset_0_-1px_0_rgba(0,0,0,.08)]" style={{ background: g.cor || '#E5E7EB' }} />
                  <span className="max-h-[8.5rem] overflow-hidden text-[13px] font-medium tracking-wide text-hinoki-900 [writing-mode:vertical-rl]">{g.nome.split(' ').slice(0, 2).join(' ')}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
