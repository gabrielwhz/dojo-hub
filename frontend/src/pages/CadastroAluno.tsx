import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Paperclip, Plus, X } from 'lucide-react'
import { useAcademia } from '../contexts/Sessao'
import { checar, supabase } from '../lib/supabase'
import { useCarregar } from '../lib/useCarregar'
import { FORMAS, MOTIVOS_BOLSA, OPCOES_PERIODO, PERIODOS, TIPOS_DOC, hojeISO, nomeArquivoSeguro, reais, valorPorPeriodo } from '../lib/formato'
import FormularioFicha, { DadosFicha } from '../components/FormularioFicha'
import { Botao, Cabecalho, Campo, Carregando, Chave, Entrada, Erro, Selecao, AreaTexto, useAviso } from '../components/ui'

type Anexo = { arquivo: File; tipo: string }

const numero = (v: string) => Number(String(v).replace(',', '.')) || 0

export default function CadastroAluno() {
  const { academia, dojos, dojoId, pode } = useAcademia()
  const [params] = useSearchParams()
  const navegar = useNavigate()
  const aviso = useAviso()
  const arquivoRef = useRef<HTMLInputElement>(null)
  const [dojo, setDojo] = useState(params.get('dojo') ?? dojoId ?? dojos[0]?.id ?? '')
  const [m, setM] = useState({
    plano_id: '', valor: '', periodicidade_meses: '1', dia_vencimento: '',
    forma_cobranca: 'boleto', data_inicio: hojeISO(), graduacao_id: '', observacoes: '', contrato_papel: true,
  })
  const [bolsista, setBolsista] = useState(false)
  const [bolsa, setBolsa] = useState({ percentual: '100', motivo: MOTIVOS_BOLSA[0], detalhe: '', ate: '' })
  const [anexos, setAnexos] = useState<Anexo[]>([])
  const [erroMat, setErroMat] = useState<string | null>(null)

  const { dados, carregando, erro } = useCarregar(async () => {
    const [planos, faixas, acad] = await Promise.all([
      supabase.from('planos').select('id, nome, valor_mensal, periodicidade_meses, dojo_id').eq('academy_id', academia!.id).eq('ativo', true).order('valor_mensal'),
      supabase.from('graduacoes').select('id, nome').eq('academy_id', academia!.id).eq('ativo', true).order('ordem'),
      supabase.from('academies').select('dia_vencimento_padrao').eq('id', academia!.id).single(),
    ])
    return { planos: checar(planos) as any[], faixas: checar(faixas) as any[], dia: (checar(acad) as { dia_vencimento_padrao: number }).dia_vencimento_padrao }
  }, [academia?.id])

  const planos = useMemo(() => (dados?.planos ?? []).filter((p) => !p.dojo_id || p.dojo_id === dojo), [dados, dojo])
  const plano = planos.find((p) => p.id === m.plano_id)
  const periodo = Number(plano?.periodicidade_meses ?? m.periodicidade_meses)
  const percentual = bolsista ? Math.min(100, Math.max(0, numero(bolsa.percentual))) : 0
  const liquido = numero(m.valor) * (1 - percentual / 100)

  useEffect(() => {
    if (dados) setM((x) => ({ ...x, graduacao_id: x.graduacao_id || dados.faixas[0]?.id || '', dia_vencimento: x.dia_vencimento || String(dados.dia ?? 10) }))
  }, [dados])

  if (!pode.gerir) return <Navigate to="/alunos" replace />
  if (carregando) return <Carregando />
  if (erro) return <Erro msg={erro} />

  const set = (k: keyof typeof m, v: string | boolean) => setM((x) => ({ ...x, [k]: v }))

  function escolherPlano(id: string) {
    const p = planos.find((x) => x.id === id)
    setM((x) => ({ ...x, plano_id: id, valor: p ? String(p.valor_mensal) : x.valor, periodicidade_meses: p ? String(p.periodicidade_meses) : x.periodicidade_meses }))
  }

  function adicionarArquivos(lista: FileList | null) {
    if (!lista) return
    const grandes = Array.from(lista).filter((f) => f.size > 15 * 1024 * 1024)
    if (grandes.length) aviso.erro(`Arquivo acima de 15 MB: ${grandes.map((f) => f.name).join(', ')}`)
    setAnexos((x) => [...x, ...Array.from(lista).filter((f) => f.size <= 15 * 1024 * 1024).map((arquivo) => ({ arquivo, tipo: 'ficha_assinada' }))])
    if (arquivoRef.current) arquivoRef.current.value = ''
  }

  async function enviarAnexos(alunoId: string) {
    const matricula = checar(await supabase.from('matriculas').select('id').eq('aluno_id', alunoId).limit(1).single()) as { id: string }
    const falhas: string[] = []
    for (const { arquivo, tipo } of anexos) {
      const caminho = `${academia!.id}/${alunoId}/${Date.now()}-${nomeArquivoSeguro(arquivo.name)}`
      const { error } = await supabase.storage.from('documentos').upload(caminho, arquivo, { contentType: arquivo.type })
      const r = error ? { error } : await supabase.from('documentos').insert({ academy_id: academia!.id, aluno_id: alunoId, matricula_id: matricula.id, tipo, nome_arquivo: arquivo.name, storage_path: caminho })
      if (r.error) falhas.push(arquivo.name)
    }
    return falhas
  }

  async function cadastrar(ficha: DadosFicha) {
    setErroMat(null)
    if (!dojo) throw new Error('Escolha o dojô')
    if (percentual < 100 && numero(m.valor) <= 0) { setErroMat('Escolha um plano ou informe o valor'); throw new Error('Confira os dados da matrícula') }
    const dia = Number(m.dia_vencimento)
    if (!(dia >= 1 && dia <= 28)) { setErroMat('O dia do vencimento vai de 1 a 28'); throw new Error('Confira os dados da matrícula') }
    const motivo = bolsa.motivo === 'Outro' ? bolsa.detalhe.trim() : [bolsa.motivo, bolsa.detalhe.trim()].filter(Boolean).join(': ')
    if (bolsista && !motivo) { setErroMat('Descreva o motivo da bolsa'); throw new Error('Confira os dados da matrícula') }

    const alunoId = checar(await supabase.rpc('cadastrar_aluno', {
      p_dojo: dojo, p_aluno: ficha.aluno, p_responsavel: ficha.responsavel,
      p_matricula: {
        ...m, valor: numero(m.valor), periodicidade_meses: periodo, dia_vencimento: dia, plano_id: m.plano_id || null,
        bolsa_percentual: percentual, bolsa_motivo: bolsista ? motivo : null, bolsa_ate: bolsista && bolsa.ate ? bolsa.ate : null,
      },
    })) as string

    const falhas = anexos.length ? await enviarAnexos(alunoId) : []
    if (falhas.length) aviso.erro(`Aluno cadastrado, mas não foi possível anexar: ${falhas.join(', ')}. Anexe de novo na página do aluno.`)
    else aviso.ok('Aluno cadastrado e matrícula ativa')
    navegar(`/alunos/${alunoId}`)
  }

  const secao = 'rounded-lg border border-stone-200 bg-white p-5 sm:p-6'
  return (
    <div className="mx-auto max-w-3xl">
      <Link to="/alunos" className="mb-3 inline-flex items-center gap-1 text-sm text-stone-500 hover:text-stone-800"><ArrowLeft className="size-4" /> Alunos</Link>
      <Cabecalho titulo="Cadastrar aluno" subtitulo="Para matrículas feitas na secretaria ou fichas em papel. A matrícula já fica ativa." />

      {dojos.length > 1 && (
        <div className={`${secao} mb-5`}>
          <Campo rotulo="Dojô"><Selecao value={dojo} onChange={(e) => { setDojo(e.target.value); setM((x) => ({ ...x, plano_id: '' })) }} opcoes={dojos.map((d) => ({ valor: d.id, rotulo: d.nome }))} /></Campo>
        </div>
      )}

      <FormularioFicha comTermos={false} limparAoEnviar={false} textoBotao="Cadastrar aluno" onEnviar={cadastrar}>
        <section className={secao}>
          <h2 className="mb-4 text-lg font-semibold">Matrícula</h2>
          <div className="grid gap-4 sm:grid-cols-6">
            <Campo rotulo="Plano" className="sm:col-span-4">
              <Selecao value={m.plano_id} onChange={(e) => escolherPlano(e.target.value)} vazio="Personalizado"
                opcoes={planos.map((p) => ({ valor: p.id, rotulo: `${p.nome} · ${valorPorPeriodo(p.valor_mensal, p.periodicidade_meses)}` }))} />
            </Campo>
            <Campo rotulo="Cobrança" className="sm:col-span-2" ajuda={plano ? 'Definida pelo plano' : undefined}>
              <Selecao value={String(periodo)} disabled={!!plano} onChange={(e) => set('periodicidade_meses', e.target.value)} opcoes={OPCOES_PERIODO} />
            </Campo>
            <Campo rotulo={`Valor por ${PERIODOS[periodo]?.unidade} (R$)`} className="sm:col-span-2">
              <Entrada inputMode="decimal" value={m.valor} onChange={(e) => set('valor', e.target.value)} placeholder="0,00" />
            </Campo>
            <Campo rotulo="Dia do vencimento" className="sm:col-span-2">
              <Entrada type="number" min={1} max={28} value={m.dia_vencimento} onChange={(e) => set('dia_vencimento', e.target.value)} />
            </Campo>
            <Campo rotulo="Cobrar via" className="sm:col-span-2">
              <Selecao value={m.forma_cobranca} onChange={(e) => set('forma_cobranca', e.target.value)} opcoes={Object.entries(FORMAS).map(([valor, rotulo]) => ({ valor, rotulo }))} />
            </Campo>
            <Campo rotulo="Início" className="sm:col-span-3" ajuda="A primeira cobrança sai no mês de início">
              <Entrada type="date" value={m.data_inicio} onChange={(e) => set('data_inicio', e.target.value)} />
            </Campo>
            <Campo rotulo="Faixa atual" className="sm:col-span-3">
              <Selecao value={m.graduacao_id} onChange={(e) => set('graduacao_id', e.target.value)} opcoes={(dados?.faixas ?? []).map((f) => ({ valor: f.id, rotulo: f.nome }))} />
            </Campo>
            <Campo rotulo="Observações" className="sm:col-span-6">
              <AreaTexto rows={2} value={m.observacoes} onChange={(e) => set('observacoes', e.target.value)} />
            </Campo>
          </div>

          <div className="mt-6 border-t border-stone-100 pt-5">
            <Chave marcado={bolsista} onMudar={setBolsista}>Matrícula de bolsista</Chave>
            {bolsista && (
              <div className="mt-4 grid gap-4 sm:grid-cols-6">
                <Campo rotulo="Bolsa (%)" className="sm:col-span-2">
                  <Entrada type="number" min={1} max={100} value={bolsa.percentual} onChange={(e) => setBolsa({ ...bolsa, percentual: e.target.value })} />
                </Campo>
                <div className="flex flex-wrap items-end gap-2 sm:col-span-4">
                  {[25, 50, 75, 100].map((v) => (
                    <button key={v} type="button" onClick={() => setBolsa({ ...bolsa, percentual: String(v) })}
                      className={`h-9 rounded-md border px-3 text-sm font-medium tabular-nums ${percentual === v ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-stone-300 text-stone-600 hover:border-stone-400'}`}>
                      {v === 100 ? 'Integral' : `${v}%`}
                    </button>
                  ))}
                </div>
                <Campo rotulo="Motivo" className="sm:col-span-3">
                  <Selecao value={bolsa.motivo} onChange={(e) => setBolsa({ ...bolsa, motivo: e.target.value })} opcoes={MOTIVOS_BOLSA.map((v) => ({ valor: v, rotulo: v }))} />
                </Campo>
                <Campo rotulo="Válida até" className="sm:col-span-3" ajuda="Vazio: sem prazo. Depois do prazo, cobra o valor cheio">
                  <Entrada type="date" value={bolsa.ate} min={m.data_inicio} onChange={(e) => setBolsa({ ...bolsa, ate: e.target.value })} />
                </Campo>
                <Campo rotulo={bolsa.motivo === 'Outro' ? 'Descreva o motivo *' : 'Detalhes'} className="sm:col-span-6">
                  <Entrada value={bolsa.detalhe} onChange={(e) => setBolsa({ ...bolsa, detalhe: e.target.value })} placeholder="Ex.: campeão estadual 2026, convênio com a escola…" />
                </Campo>
              </div>
            )}
          </div>

          <p className="mt-5 rounded-md bg-stone-50 px-4 py-3 text-sm text-stone-700">
            {percentual >= 100 ? 'Bolsa integral: nenhuma cobrança será gerada.' : (
              <>O aluno paga <b className="tabular-nums">{valorPorPeriodo(liquido, periodo)}</b>
                {percentual > 0 && <> (de {reais(m.valor)}, com {percentual}% de bolsa)</>}, todo dia {m.dia_vencimento || '—'}.</>
            )}
          </p>
        </section>

        <section className={secao}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">Contrato e documentos</h2>
              <p className="text-sm text-stone-500">Anexe a ficha em papel, o contrato assinado ou outros documentos (PDF ou foto, até 15 MB).</p>
            </div>
            <Botao variante="secundario" tamanho="sm" icone={<Plus className="size-3.5" />} onClick={() => arquivoRef.current?.click()}>Anexar</Botao>
            <input ref={arquivoRef} type="file" multiple accept="application/pdf,image/jpeg,image/png" className="hidden" onChange={(e) => adicionarArquivos(e.target.files)} />
          </div>
          <label className="mb-4 flex items-start gap-3 text-sm text-stone-700">
            <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-brand-600" checked={m.contrato_papel} onChange={(e) => set('contrato_papel', e.target.checked)} />
            <span>O contrato foi assinado em papel. <span className="text-stone-500">Ele fica registrado como assinado na secretaria.</span></span>
          </label>
          {anexos.length > 0 && (
            <ul className="divide-y divide-stone-100 rounded-md border border-stone-200">
              {anexos.map((a, i) => (
                <li key={i} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                  <Paperclip className="size-4 shrink-0 text-stone-400" />
                  <span className="min-w-0 flex-1 truncate">{a.arquivo.name}</span>
                  <Selecao className="w-52 py-1.5 text-xs" aria-label="Tipo do documento" value={a.tipo}
                    onChange={(e) => setAnexos((x) => x.map((y, j) => (j === i ? { ...y, tipo: e.target.value } : y)))}
                    opcoes={Object.entries(TIPOS_DOC).map(([valor, rotulo]) => ({ valor, rotulo }))} />
                  <button type="button" aria-label={`Remover ${a.arquivo.name}`} onClick={() => setAnexos((x) => x.filter((_, j) => j !== i))}
                    className="rounded p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"><X className="size-4" /></button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {erroMat && <Erro msg={erroMat} />}
      </FormularioFicha>
    </div>
  )
}
