// Resultados: médias por bateria, PDFs, fichas da FBKI e a faixa nova na ficha do aluno.
import { useState } from 'react'
import { Award, Download, FileText, Search } from 'lucide-react'
import { checar, supabase } from '../../lib/supabase'
import { hojeISO } from '../../lib/formato'
import { Botao, Campo, Entrada, Etiqueta, Modal, Selecao, useAviso } from '../../components/ui'
import { useAgora } from '../../exames/useExame'
import { Cron, CronFases, FaixaTag, Vazio } from '../../exames/componentes'
import { baixarPDF } from '../../exames/pdf/pdf'
import { baixarFichas } from '../../exames/pdf/fichas-pdf'
import {
  atletasDaBateria, cmpAtletaCom, cmpNome, COMP, faixaDe, fmtDataLonga, fmtMedia, fmtNota, mesaDe, nomeMembro, norm, regraTexto, semKumite,
  type Atleta, type Bateria, type Comp, type DadosExame,
} from '../../exames/util'
import type { CtxExame } from './Exame'
import GraficoTempos from './GraficoTempos'

const SIT: Record<string, { t: string; c: 'verde' | 'vermelho' | 'cinza' | 'amarelo' }> = {
  aprovado: { t: 'Aprovado', c: 'verde' }, reprovado: { t: 'Reprovado', c: 'vermelho' },
  faltou: { t: 'Ausente', c: 'cinza' }, incompleto: { t: 'Notas faltando', c: 'amarelo' },
}
const compsDa = (X: DadosExame, b: Bateria) => X.ex.componentes.filter((c) => c === 'teorica' || b.notas.includes(c as never))
const colunasDa = (b: Bateria): Comp[] => [...b.notas, 'teorica']
const naoFaz = (a: Atleta, c: Comp) => c === 'kumite' && semKumite(a.graduacao)
const avisoBranca = (b: Bateria, linhas: Atleta[]) => b.notas.includes('kumite') && linhas.some((a) => semKumite(a.graduacao))

export default function AbaResultados({ c }: { c: CtxExame }) {
  const { X } = c
  const aviso = useAviso()
  const agora = useAgora()
  const [busca, setBusca] = useState('')
  const [prof, setProf] = useState('')
  const [aplicar, setAplicar] = useState(false)
  const fin = X.baterias.filter((b) => b.status === 'finalizada')
  const pend = X.baterias.filter((b) => b.status !== 'finalizada')
  const todos = Object.values(X.resultados)
  const conta = (s: string) => todos.filter((r) => r.situacao === s).length
  const profs = [...new Set(X.atletas.map((a) => a.professor_nome || ''))].filter(Boolean).sort(cmpNome)
  const q = norm(busca)
  const linhas = (b: Bateria) => atletasDaBateria(X, b.id).filter((a) => (!prof || a.professor_nome === prof) && (!q || norm(a.nome).includes(q))).sort(cmpAtletaCom(X.faixas))
  const aplicaveis = X.atletas.filter((a) => a.aluno_id && !a.graduacao_aplicada_em && X.resultados[a.id]?.situacao === 'aprovado')

  function pdfResultados() {
    const secoes = fin.map((b) => {
      const cols = colunasDa(b), comps = compsDa(X, b), ls = linhas(b)
      return {
        titulo: `${b.nome}  (média = ${comps.map((x) => COMP[x]).join(' + ')} / ${comps.length}${avisoBranca(b, ls) ? '; faixa branca sem Kumitê' : ''})`,
        colunas: ['Atleta', 'Graduação', 'Professor', ...cols.map((x) => COMP[x]), 'Média', 'Situação'],
        linhas: ls.map((a) => {
          const r = X.resultados[a.id]
          return [a.nome, a.graduacao || '-', a.professor_nome || '-', ...cols.map((x) => (naoFaz(a, x) ? 'x' : r && r[x] != null ? fmtNota(r[x]) : '-')),
            r && r.media != null ? fmtMedia(r.media, X.ex) : '-', (SIT[r?.situacao ?? ''] || { t: '-' }).t]
        }),
        estilos: Object.fromEntries([...cols.map((_, i) => [3 + i, { halign: 'center' }]), [3 + cols.length, { halign: 'center', fontStyle: 'bold' }]]),
        destaque: (l: string[], col: number) => (col === l.length - 1 ? (l[col] === 'Aprovado' ? [30, 138, 85] : l[col] === 'Reprovado' ? [200, 35, 47] : null) : null),
      }
    }).filter((s) => s.linhas.length)
    if (!secoes.length) return aviso.erro('Nenhum atleta encontrado com esse filtro.')
    const tl = secoes.flatMap((s) => s.linhas)
    const qtd = (t: string) => tl.filter((l) => l[l.length - 1] === t).length
    baixarPDF({
      titulo: `${X.ex.nome} - Resultados`,
      subtitulo: [X.ex.data ? fmtDataLonga(X.ex.data) : '', X.ex.local, prof ? `Professor: ${prof}` : ''].filter(Boolean).join(' - '),
      resumo: `Aprovados: ${qtd('Aprovado')}   Reprovados: ${qtd('Reprovado')}   Ausentes: ${qtd('Ausente')}   Notas faltando: ${qtd('Notas faltando')}   (mínima ${fmtNota(X.ex.media_minima)})`,
      arquivo: `Resultados - ${X.ex.nome}`, paisagem: true, secoes,
    }).catch((e: Error) => aviso.erro(e))
  }
  function pdfFichas() {
    const [a4, m4, d4] = (X.ex.data || '').split('-')
    const data = X.ex.data ? `${d4}/${m4}/${a4}` : ''
    const atletas = fin.flatMap((b) => linhas(b).map((a) => {
      const r = X.resultados[a.id]
      const n = X.notas[a.id]
      const g = mesaDe(X, a.mesa_id)
      const por = (k: 'kihon' | 'kata' | 'kumite') => (n?.[`${k}_por`] ? nomeMembro(X, n[`${k}_por`]) : '')
      return {
        nome: a.nome, idade: a.idade, graduacao: (faixaDe(X.faixas, a.graduacao)?.nome ?? a.graduacao ?? '').replace(/^faixa\s+/i, ''), teorica: a.nota_teorica,
        notas: {
          kihon: b.notas.includes('kihon') ? n?.kihon : null, kata: b.notas.includes('kata') ? n?.kata : null,
          kumite: b.notas.includes('kumite') && !semKumite(a.graduacao) ? n?.kumite : null,
          kihon_por: por('kihon'), kata_por: por('kata'), kumite_por: por('kumite'),
        },
        media: r?.media != null ? fmtMedia(r.media, X.ex) : null, situacao: r?.situacao,
        extra: [b.nome, g ? `Grupo ${g.numero}` : '', `Prof. ${a.professor_nome || '-'}`, r?.situacao === 'faltou' ? 'AUSENTE' : ''].filter(Boolean).join(' - '),
      }
    }))
    if (!atletas.length) return aviso.erro('Nenhum atleta encontrado com esse filtro.')
    baixarFichas({ exame: X.ex.nome, data, atletas, arquivo: `Fichas preenchidas - ${X.ex.nome}${prof ? ` - ${prof}` : ''}` }).catch((e: Error) => aviso.erro(e))
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="text-xl font-bold text-stone-900">Resultados</h2><p className="text-sm text-stone-500">{regraTexto(X.ex)}</p></div>
        {fin.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <Botao variante="secundario" icone={<Download className="size-4" />} onClick={pdfResultados}>Baixar PDF</Botao>
            <Botao icone={<FileText className="size-4" />} disabled={pend.length > 0} onClick={pdfFichas}>Baixar fichas preenchidas</Botao>
          </div>
        )}
      </div>
      {fin.length > 0 && pend.length > 0 && <p className="-mt-3 text-xs text-stone-500">As fichas preenchidas ficam disponíveis quando todas as baterias forem finalizadas.</p>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([['aprovado', 'Aprovados', 'text-emerald-700'], ['reprovado', 'Reprovados', 'text-red-700'], ['faltou', 'Ausentes', 'text-stone-700'], ['incompleto', 'Notas faltando', 'text-amber-700']] as const).map(([k, t, cor]) => (
          <div key={k} className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm"><b className={`text-2xl ${cor}`}>{conta(k)}</b><p className="text-sm text-stone-500">{t}</p></div>
        ))}
      </div>

      {X.mestre && aplicaveis.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
          <Award className="size-6 shrink-0 text-emerald-700" />
          <p className="flex-1 text-sm text-emerald-900"><b>{aplicaveis.length} aluno(s) da academia aprovado(s).</b> Passe a faixa nova para a ficha deles: ela entra no histórico de graduações de cada um.</p>
          <Botao onClick={() => setAplicar(true)}>Passar faixas para as fichas</Botao>
        </div>
      )}

      {pend.length > 0 && <p className="text-sm text-stone-500">Aguardando finalizar: {pend.map((b) => b.nome).join(', ')}.</p>}
      <GraficoTempos X={X} />
      {!fin.length ? <Vazio titulo="Nenhum resultado ainda">As médias são calculadas quando o professor mestre finaliza cada bateria.</Vazio> : (
        <>
          <div className="flex flex-wrap gap-2">
            <div className="relative min-w-48 flex-1"><Search className="absolute left-3 top-2.5 size-4 text-stone-400" />
              <Entrada className="pl-9" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar atleta" /></div>
            <Selecao className="w-auto" value={prof} onChange={(e) => setProf(e.target.value)} vazio="Todos os professores" opcoes={profs.map((p) => ({ valor: p, rotulo: p }))} />
          </div>
          {fin.map((b) => {
            const ls = linhas(b)
            if (!ls.length) return null
            const cols = colunasDa(b), comps = compsDa(X, b)
            return (
              <section key={b.id} className="rounded-xl border border-stone-200 bg-white shadow-sm">
                <div className="flex flex-wrap items-center gap-2 border-b border-stone-100 px-5 py-3"><h3 className="flex-1 font-semibold text-stone-800">{b.nome}</h3><Cron b={b} agora={agora} /><CronFases b={b} agora={agora} /></div>
                <p className="px-5 pt-3 text-xs text-stone-500">Média = ({comps.map((x) => COMP[x]).join(' + ')}) ÷ {comps.length}{avisoBranca(b, ls) ? '. Faixa branca não faz Kumitê: a média dela não conta essa nota.' : ''}</p>
                <div className="overflow-x-auto p-2">
                  <table className="w-full text-sm">
                    <thead><tr className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500">
                      <th className="px-3 py-2">Atleta</th><th className="px-3 py-2">Professor</th>
                      {cols.map((x) => <th key={x} className={`px-3 py-2 text-center ${comps.includes(x) ? '' : 'text-stone-300'}`}>{COMP[x]}</th>)}
                      <th className="px-3 py-2 text-center">Média</th><th className="px-3 py-2">Situação</th></tr></thead>
                    <tbody className="divide-y divide-stone-100">
                      {ls.map((a) => {
                        const r = X.resultados[a.id]
                        const s = SIT[r?.situacao ?? ''] || { t: '—', c: 'cinza' as const }
                        return (
                          <tr key={a.id}>
                            <td className="px-3 py-2"><b>{a.nome}</b><div><FaixaTag X={X} g={a.graduacao} /></div></td>
                            <td className="px-3 py-2 text-stone-600">{a.professor_nome || '—'}</td>
                            {cols.map((x) => naoFaz(a, x)
                              ? <td key={x} className="px-3 py-2 text-center text-stone-300" title="Faixa branca não faz Kumitê">×</td>
                              : <td key={x} className={`px-3 py-2 text-center tabular-nums ${comps.includes(x) ? '' : 'text-stone-300'}`}>{r && r[x] != null ? fmtNota(r[x]) : '—'}</td>)}
                            <td className="px-3 py-2 text-center font-bold tabular-nums">{r && r.media != null ? fmtMedia(r.media, X.ex) : '—'}</td>
                            <td className="px-3 py-2"><Etiqueta cor={s.c}>{s.t}</Etiqueta>{a.graduacao_aplicada_em && <span className="ml-1"><Etiqueta cor="azul">Faixa na ficha</Etiqueta></span>}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )
          })}
        </>
      )}
      {aplicar && <ModalAplicar c={c} atletas={aplicaveis} onFechar={() => setAplicar(false)} />}
    </div>
  )
}

/** Aprovados → faixa nova no histórico de graduações do aluno. */
function ModalAplicar({ c, atletas, onFechar }: { c: CtxExame; atletas: Atleta[]; onFechar: () => void }) {
  const { X } = c
  const aviso = useAviso()
  const ativas = X.faixas.filter((f) => f.ativo !== false).sort((a, b) => a.ordem - b.ordem)
  const proxima = (g: string | null) => {
    const atual = faixaDe(ativas, g)
    if (!atual) return ''
    return ativas.find((f) => f.ordem > atual.ordem)?.id ?? atual.id
  }
  const [itens, setItens] = useState<Record<string, string>>(Object.fromEntries(atletas.map((a) => [a.id, proxima(a.graduacao)])))
  const [dataExame, setDataExame] = useState(X.ex.data && X.ex.data <= hojeISO() ? X.ex.data : hojeISO())
  const [salvando, setSalvando] = useState(false)
  async function salvar() {
    const lista = Object.entries(itens).filter(([, g]) => g).map(([atleta_id, graduacao_id]) => ({ atleta_id, graduacao_id }))
    if (!lista.length) return aviso.erro('Escolha a faixa nova de pelo menos um aluno.')
    if (dataExame > hojeISO()) return aviso.erro('A data do exame não pode ser no futuro.')
    setSalvando(true)
    try {
      const n = checar(await supabase.rpc('exame_aplicar_graduacoes', { p_exame: X.ex.id, p_data: dataExame, p_itens: lista })) as number
      aviso.ok(`${n} faixa(s) registrada(s) na ficha dos alunos! 🥋`)
      await c.atualizar(); onFechar()
    } catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }
  return (
    <Modal aberto onFechar={onFechar} titulo="Passar faixas para as fichas" largura="max-w-2xl"
      rodape={<><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao><Botao carregando={salvando} onClick={salvar}>Registrar faixas</Botao></>}>
      <div className="space-y-4">
        <p className="text-xs text-stone-500">Cada aluno aprovado ganha a faixa escolhida no histórico de graduações, com a data do exame. A próxima faixa já vem sugerida; troque se precisar, ou deixe em branco para pular o aluno.</p>
        <Campo rotulo="Data do exame" className="max-w-xs"><Entrada type="date" value={dataExame} max={hojeISO()} onChange={(e) => setDataExame(e.target.value)} /></Campo>
        <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200">
          {atletas.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
              <div className="min-w-0 flex-1"><b className="text-sm">{a.nome}</b><div className="text-xs text-stone-500">Hoje: <FaixaTag X={X} g={a.graduacao} /> · média {fmtMedia(X.resultados[a.id]?.media, X.ex)}</div></div>
              <Selecao className="w-48" value={itens[a.id]} vazio="Não registrar" onChange={(e) => setItens((x) => ({ ...x, [a.id]: e.target.value }))}
                opcoes={ativas.map((f) => ({ valor: f.id, rotulo: f.nome }))} />
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  )
}
