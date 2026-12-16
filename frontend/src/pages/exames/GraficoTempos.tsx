// Tempo das baterias: total, média, a mais longa e quanto durou cada fase.
import { useAgora } from '../../exames/useExame'
import { COMP, FASES, fmtSeg, segundosBateria, tempoFase, temTempos, type DadosExame, type Fase } from '../../exames/util'

const COR: Record<Fase, string> = { kihon: 'bg-brand-500', kata: 'bg-amber-500', kumite: 'bg-rose-500' }

export default function GraficoTempos({ X }: { X: DadosExame }) {
  const agora = useAgora()
  const lista = X.baterias.filter((b) => b.iniciada_em).map((b) => ({
    b, s: segundosBateria(b, agora) ?? 0, fases: temTempos(b) ? b.notas.map((f) => ({ f, s: tempoFase(b, f, agora) })) : [],
  }))
  if (!lista.length) return null
  const max = Math.max(...lista.map((x) => x.s), 1)
  const feitas = lista.filter((x) => x.b.finalizada_em)
  const total = feitas.reduce((t, x) => t + x.s, 0)
  const media = feitas.length ? Math.round(total / feitas.length) : 0
  const longa = feitas.length ? feitas.reduce((a, x) => (x.s > a.s ? x : a)) : null
  const porFase = FASES.map((f) => {
    const v = feitas.flatMap((x) => x.fases.filter((y) => y.f === f && y.s > 0).map((y) => y.s))
    return { f, n: v.length, media: v.length ? Math.round(v.reduce((a, s) => a + s, 0) / v.length) : 0 }
  }).filter((x) => x.n)
  const usadas = FASES.filter((f) => lista.some((x) => x.fases.some((y) => y.f === f)))
  const Num = ({ r, v }: { r: string; v: string }) => <div className="rounded-lg bg-stone-50 px-3 py-2"><small className="block text-xs text-stone-500">{r}</small><b className="tabular-nums text-stone-900">{v}</b></div>

  return (
    <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
      <h3 className="mb-3 font-semibold text-stone-800">Tempo das baterias</h3>
      {feitas.length > 0 && <div className="mb-3 grid gap-2 sm:grid-cols-3"><Num r="Total" v={fmtSeg(total)} /><Num r="Média por bateria" v={fmtSeg(media)} /><Num r="Mais longa" v={longa!.b.nome} /></div>}
      {porFase.length > 0 && <div className="mb-3 grid gap-2 sm:grid-cols-3">{porFase.map((x) => <Num key={x.f} r={`Média de ${COMP[x.f]}`} v={fmtSeg(x.media)} />)}</div>}
      {usadas.length > 0 && <div className="mb-2 flex gap-3 text-xs text-stone-600">{usadas.map((f) => <span key={f} className="inline-flex items-center gap-1"><i className={`size-2.5 rounded-sm ${COR[f]}`} />{COMP[f]}</span>)}</div>}
      <div className="space-y-2">
        {lista.map(({ b, s, fases }) => (
          <div key={b.id} className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 text-xs">
            <span className="truncate text-stone-700" title={b.nome}>{b.nome}</span>
            <span className="flex h-3 overflow-hidden rounded-full bg-stone-100" title={fases.map((y) => `${COMP[y.f]} ${fmtSeg(y.s)}`).join(' · ')}>
              {fases.length
                ? fases.filter((y) => y.s > 0).map((y) => <i key={y.f} className={`${COR[y.f]} ${!b.finalizada_em && b.fase === y.f ? 'animate-pulse' : ''}`} style={{ width: `${(y.s / max) * 100}%` }} />)
                : <i className={`bg-brand-500 ${b.finalizada_em ? '' : 'animate-pulse'}`} style={{ width: `${Math.max(2, Math.round((s / max) * 100))}%` }} />}
            </span>
            <span className="tabular-nums text-stone-600">{fmtSeg(s)}</span>
          </div>
        ))}
      </div>
      {lista.some((x) => !x.b.finalizada_em) && <p className="mt-2 text-xs text-stone-500">Barras piscando: baterias ainda em andamento.</p>}
      {feitas.length > 1 && <p className="mt-1 text-xs text-stone-500">Média por atleta: {fmtSeg(Math.round(total / Math.max(1, feitas.reduce((t, x) => t + X.atletas.filter((a) => a.bateria_id === x.b.id).length, 0))))}.</p>}
    </section>
  )
}
