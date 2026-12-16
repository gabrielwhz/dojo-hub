// Relatório de atletas por bateria e grupo, com presença (Presente / Ausente).
import { useState } from 'react'
import { Download, Printer, Search } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { Botao, Entrada, Etiqueta, useAviso } from '../../components/ui'
import { ChipPcd, ChipStatus, MetaAtleta, Vazio } from '../../exames/componentes'
import { baixarPDF, imprimir } from '../../exames/pdf/pdf'
import {
  atletasDaBateria, atletasDoGrupo, cmpAtletaCom, fmtDataLonga, mesasAtivas, nomeMembro, norm, ordenarPorAtletas,
  type Atleta, type Bateria, type DadosExame,
} from '../../exames/util'
import type { CtxExame } from './Exame'

const PRESENCA = { presente: 'Presente', ausente: 'Ausente', pendente: '' }
const presencaDe = (a: Atleta) => a.presenca || (a.faltou ? 'ausente' : 'pendente')

function blocos(X: DadosExame) {
  const lista: { b: Bateria | null; grupos: { titulo: string; atletas: Atleta[] }[]; atletas: Atleta[] }[] = X.baterias.map((b) => {
    const grupos = ordenarPorAtletas(mesasAtivas(X, b.id), (m) => X.atletas.findIndex((a) => a.mesa_id === m.id), (a, c) => a.numero - c.numero)
      .map((m) => ({ titulo: `Grupo ${m.numero} · Avaliador: ${nomeMembro(X, m.examinador_id)}`, atletas: atletasDoGrupo(X, m.id) }))
    const soltos = atletasDaBateria(X, b.id).filter((a) => !grupos.some((g) => g.atletas.includes(a)))
    if (soltos.length) grupos.push({ titulo: 'Sem grupo', atletas: soltos.sort(cmpAtletaCom(X.faixas)) })
    return { b, grupos, atletas: grupos.flatMap((g) => g.atletas) }
  })
  const sem = X.atletas.filter((a) => !a.bateria_id).sort(cmpAtletaCom(X.faixas))
  if (sem.length) lista.push({ b: null, grupos: [{ titulo: '', atletas: sem }], atletas: sem })
  return lista
}
function contar(atletas: Atleta[]) {
  const c = { presente: 0, ausente: 0, pendente: 0 }
  atletas.forEach((a) => { c[presencaDe(a)] += 1 })
  return c
}
const Contagem = ({ c }: { c: ReturnType<typeof contar> }) => (
  <span className="inline-flex flex-wrap gap-1.5"><Etiqueta cor="verde">{c.presente} presente(s)</Etiqueta><Etiqueta cor="vermelho">{c.ausente} ausente(s)</Etiqueta>{c.pendente > 0 && <Etiqueta>{c.pendente} a confirmar</Etiqueta>}</span>
)

export default function Relatorio({ c }: { c: CtxExame }) {
  const { X } = c
  const aviso = useAviso()
  const [busca, setBusca] = useState('')
  if (!X.atletas.length) return <Vazio titulo="Nenhum atleta cadastrado">Os atletas aparecem aqui, divididos por bateria, assim que forem cadastrados.</Vazio>
  const bl = blocos(X)
  const geral = contar(X.atletas)
  const t = norm(busca)
  const mostra = (a: Atleta) => !t || norm([a.nome, a.graduacao, a.professor_nome].join(' ')).includes(t)

  async function marcar(a: Atleta, v: 'presente' | 'ausente') {
    const novo = presencaDe(a) === v ? 'pendente' : v
    c.mexer((x) => ({ ...x, atletas: x.atletas.map((y) => (y.id === a.id ? { ...y, presenca: novo, faltou: novo === 'ausente' } : y)) }))
    const { error } = await supabase.rpc('exame_marcar_presenca', { p_atleta: a.id, p_presenca: novo })
    if (error) { aviso.erro(error.message); await c.recarregar(); return }
    c.avisar()
  }
  function dados() {
    const secoes: { titulo: string; colunas: string[]; linhas: string[][] }[] = []
    bl.forEach(({ b, grupos }) => grupos.forEach((g) => {
      if (!g.atletas.length) return
      secoes.push({
        titulo: [b ? b.nome : 'Sem bateria', g.titulo.replace(' · ', ' - ')].filter(Boolean).join(' - '),
        colunas: ['#', 'Nome', 'Idade', 'Faixa', 'Professor', 'Presença'],
        linhas: g.atletas.map((a, i) => [String(i + 1), a.nome, a.idade != null ? String(a.idade) : '', a.graduacao || '', a.professor_nome || '', PRESENCA[presencaDe(a)]]),
      })
    }))
    return {
      titulo: 'Relatório de atletas',
      subtitulo: [X.ex.nome, X.ex.data ? fmtDataLonga(X.ex.data) : '', X.ex.local || ''].filter(Boolean).join(' - '),
      resumo: `${X.atletas.length} atleta(s): ${geral.presente} presente(s), ${geral.ausente} ausente(s)${geral.pendente ? `, ${geral.pendente} a confirmar` : ''}.`,
      secoes, arquivo: `Relatorio ${X.ex.nome}`,
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="flex-1 font-semibold text-stone-800">Relatório de atletas</h3>
          <Botao variante="secundario" tamanho="sm" icone={<Printer className="size-3.5" />} onClick={() => imprimir(dados())}>Imprimir</Botao>
          <Botao variante="secundario" tamanho="sm" icone={<Download className="size-3.5" />} onClick={() => baixarPDF(dados()).catch((e: Error) => aviso.erro(e))}>Baixar PDF</Botao>
        </div>
        <p className="mt-1 text-xs text-stone-500">Todos os atletas que vão participar, divididos por bateria e grupo, do mais graduado para o menos graduado. Marque <b>Presente</b> ou <b>Ausente</b>: o atleta ausente fica como falta e não precisa de nota.</p>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-stone-500"><Contagem c={geral} /><span>{X.atletas.length} atleta(s) no total</span></div>
        <div className="relative mt-3">
          <Search className="absolute left-3 top-2.5 size-4 text-stone-400" />
          <Entrada className="pl-9" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por nome, faixa ou professor" />
        </div>
      </div>
      {bl.map(({ b, grupos, atletas }) => {
        const travada = !!b && b.status === 'finalizada'
        return (
          <section key={b?.id ?? 'sem'} className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center gap-2"><h3 className="flex-1 font-semibold text-stone-800">{b ? b.nome : 'Sem bateria'}</h3>{b && <ChipStatus s={b.status} />}</div>
            <div className="mt-1"><Contagem c={contar(atletas)} /></div>
            {travada && <p className="mt-2 text-xs text-stone-500">Bateria finalizada: a presença não pode mais ser alterada.</p>}
            {grupos.map((g, gi) => (
              <div key={gi} className="mt-3">
                {g.titulo && <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-stone-500">{g.titulo}</h4>}
                {!g.atletas.length ? <p className="text-sm text-stone-400">Nenhum atleta neste grupo.</p> : (
                  <ul className="divide-y divide-stone-100">
                    {g.atletas.filter(mostra).map((a) => {
                      const p = presencaDe(a)
                      return (
                        <li key={a.id} className={`flex flex-wrap items-center gap-3 py-2 ${p === 'ausente' ? 'opacity-70' : ''}`}>
                          <div className="min-w-0 flex-1"><b className="text-sm text-stone-900">{a.nome}</b> {a.pcd && <ChipPcd obs={a.pcd_obs} />}<MetaAtleta X={X} a={a} /></div>
                          <div className="inline-flex rounded-lg border border-stone-200 p-0.5 text-xs" role="group" aria-label={`Presença de ${a.nome}`}>
                            <button disabled={travada} onClick={() => marcar(a, 'presente')} aria-pressed={p === 'presente'}
                              className={`rounded-md px-3 py-1 font-medium disabled:opacity-50 ${p === 'presente' ? 'bg-emerald-600 text-white' : 'text-stone-600 hover:bg-stone-50'}`}>Presente</button>
                            <button disabled={travada} onClick={() => marcar(a, 'ausente')} aria-pressed={p === 'ausente'}
                              className={`rounded-md px-3 py-1 font-medium disabled:opacity-50 ${p === 'ausente' ? 'bg-red-600 text-white' : 'text-stone-600 hover:bg-stone-50'}`}>Ausente</button>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            ))}
          </section>
        )
      })}
    </div>
  )
}
