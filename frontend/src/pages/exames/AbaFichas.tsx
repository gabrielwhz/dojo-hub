// Fichas do avaliador: a nota do grupo que está com ele agora, ao vivo.
import { useEffect, useRef, useState } from 'react'
import { Check, CheckCircle2, Lock, Pause } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { Botao, Etiqueta, useAviso } from '../../components/ui'
import { useAgora } from '../../exames/useExame'
import { AvisoCaixa, CampoNota, ChipPcd, ChipStatus, Cron, CronFases, MetaAtleta, Rodadas, usePergunta, Vazio } from '../../exames/componentes'
import {
  atletasDoGrupo, bateriaDe, COMP, confirmado, fazFase, fmtNota, grupoNaMesa, lerNota, minhasMesasAtivas, semKumite,
  type Atleta, type Bateria, type Mesa,
} from '../../exames/util'
import type { CtxExame } from './Exame'

type Estado = '' | 'salvando' | 'ok' | 'erro'

export default function AbaFichas({ c }: { c: CtxExame }) {
  const { X } = c
  const agora = useAgora()
  const ordenar = (a: Mesa, b: Mesa) => bateriaDe(X, a.bateria_id)!.ordem - bateriaDe(X, b.bateria_id)!.ordem || a.numero - b.numero
  const ativas = minhasMesasAtivas(X).sort(ordenar)
  const proximas = X.mesas.filter((m) => m.examinador_id === X.me && bateriaDe(X, m.bateria_id)?.status === 'preparando').sort(ordenar)

  if (!ativas.length) {
    return (
      <div className="space-y-4">
        <Topo />
        <Vazio titulo="Nenhuma bateria em andamento com você">
          {proximas.length
            ? <>Você é avaliador em: {proximas.map((m, i) => <span key={m.id}>{i > 0 && ', '}<b>{bateriaDe(X, m.bateria_id)!.nome}</b> (Avaliador {m.numero})</span>)}. Assim que o professor mestre iniciar, as fichas aparecem aqui sozinhas.</>
            : X.mestre
              ? <>Você não é avaliador em nenhuma bateria em andamento. Acompanhe e controle tudo na aba <b>Baterias</b>.</>
              : 'Quando o professor mestre colocar você como avaliador e iniciar a bateria, as fichas aparecem aqui sozinhas.'}
        </Vazio>
      </div>
    )
  }
  return (
    <div className="space-y-6">
      <Topo texto="Digite a nota e passe para o próximo atleta: ela é salva e aparece para todos na hora." />
      {ativas.map((m) => <BlocoMesa key={m.id} c={c} m={m} b={bateriaDe(X, m.bateria_id)!} agora={agora} />)}
    </div>
  )
}

const Topo = ({ texto = 'As fichas aparecem aqui quando a bateria começar.' }: { texto?: string }) => (
  <div><h2 className="text-xl font-bold text-stone-900">Fichas</h2><p className="text-sm text-stone-500">{texto}</p></div>
)

function BlocoMesa({ c, m, b, agora }: { c: CtxExame; m: Mesa; b: Bateria; agora: number }) {
  const { X } = c
  const aviso = useAviso()
  const [janela, perguntar] = usePergunta()
  const g = grupoNaMesa(X, m.id, b.fase)
  const atl = g ? atletasDoGrupo(X, g.id) : []
  const pres = atl.filter((a) => fazFase(a, b.fase))
  const pausada = b.status === 'pausada'
  const conf = confirmado(X, m.id, b.fase)
  const [valores, setValores] = useState<Record<string, string>>({})
  const [sujos, setSujos] = useState<Record<string, boolean>>({})
  const [estado, setEstado] = useState<Record<string, Estado>>({})
  const [confirmando, setConfirmando] = useState(false)
  const voando = useRef<Record<string, number | null>>({})
  const refs = useRef<Record<string, HTMLInputElement | null>>({})

  // Valores do banco entram nos campos que a pessoa não está mexendo
  useEffect(() => {
    setValores((v) => {
      const n = { ...v }
      atl.forEach((a) => { const k = a.id; if (!sujos[k]) n[k] = fmtNota(X.notas[a.id]?.[b.fase]) })
      return n
    })
  }, [X.notas, b.fase, g?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const libera = (a: Atleta) => b.status === 'em_andamento' && !a.faltou && !conf && !(b.fase === 'kumite' && semKumite(a.graduacao))
  const campos = atl.filter(libera)
  const preenchidos = campos.filter((a) => (valores[a.id] ?? '').trim() !== '').length
  const feitas = pres.filter((a) => X.notas[a.id]?.[b.fase] != null).length

  async function salvar(a: Atleta): Promise<boolean> {
    const k = a.id
    const v = lerNota(valores[k])
    const atual = X.notas[a.id]?.[b.fase] ?? null
    if (Number.isNaN(v)) { setEstado((e) => ({ ...e, [k]: 'erro' })); aviso.erro(`${COMP[b.fase]}: digite uma nota de 0 a 10 (ex.: 8 ou 8,5).`); return false }
    if (v === (atual == null ? null : Number(atual))) { setSujos((s) => ({ ...s, [k]: false })); return true }
    if (k in voando.current && voando.current[k] === v) return true
    voando.current[k] = v
    setEstado((e) => ({ ...e, [k]: 'salvando' }))
    const { error } = await supabase.rpc('exame_lancar_nota', { p_atleta: a.id, p_campo: b.fase, p_valor: v })
    delete voando.current[k]
    if (error) { setEstado((e) => ({ ...e, [k]: 'erro' })); aviso.erro(error.message); return false }
    c.mexer((x) => ({ ...x, notas: { ...x.notas, [a.id]: { ...(x.notas[a.id] || { atleta_id: a.id, kihon: null, kata: null, kumite: null, kihon_por: null, kata_por: null, kumite_por: null }), [b.fase]: v } } }))
    setSujos((s) => ({ ...s, [k]: false }))
    setEstado((e) => ({ ...e, [k]: 'ok' }))
    c.avisar()
    setTimeout(() => setEstado((e) => (e[k] === 'ok' ? { ...e, [k]: '' } : e)), 2500)
    return true
  }

  function proximo(a: Atleta) {
    const i = campos.findIndex((x) => x.id === a.id)
    const prox = campos[i + 1]
    if (prox) { refs.current[prox.id]?.focus(); refs.current[prox.id]?.select() } else refs.current[a.id]?.blur()
  }

  async function confirmarNotas() {
    setConfirmando(true)
    try {
      for (const a of campos) if (sujos[a.id] && !(await salvar(a))) return aviso.erro('Corrija as notas marcadas em vermelho antes de confirmar.')
      for (let t = 0; t < 40 && Object.keys(voando.current).length; t++) await new Promise((r) => setTimeout(r, 100))
      const { error } = await supabase.rpc('exame_confirmar_mesa', { p_mesa: m.id, p_fase: b.fase })
      if (error) throw error
      aviso.ok(`Notas de ${COMP[b.fase]} confirmadas.`)
      await c.atualizar()
    } catch (e) { aviso.erro(e as Error) } finally { setConfirmando(false) }
  }
  async function desfazer() {
    if (!(await perguntar({ titulo: 'Corrigir notas', texto: 'Desfazer a confirmação para corrigir uma nota? Depois de corrigir, confirme de novo.', ok: 'Corrigir' }))) return
    const { error } = await supabase.rpc('exame_desfazer_confirmacao', { p_mesa: m.id, p_fase: b.fase })
    if (error) return aviso.erro(error.message)
    await c.atualizar()
  }

  return (
    <section className="space-y-3">
      {janela}
      <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <small className="flex-1 text-xs text-stone-500">{b.nome} · Avaliador {m.numero}</small>
          <Cron b={b} agora={agora} /><ChipStatus s={b.status} />
        </div>
        <h3 className="mt-1 text-2xl font-bold text-stone-900">{COMP[b.fase]} <span className="text-base font-medium text-stone-400">— Grupo {g?.numero ?? ''}</span></h3>
        {pausada && <div className="mt-2"><AvisoCaixa><Pause className="mr-1 inline size-4" />Bateria pausada pelo professor mestre. As notas ficam bloqueadas até ele retomar.</AvisoCaixa></div>}
        <div className="mt-3 flex flex-wrap items-center gap-3"><Rodadas b={b} pequeno /><CronFases b={b} agora={agora} /></div>
        <p className="mt-2 text-xs text-stone-500"><b>{feitas}/{pres.length}</b> notas de {COMP[b.fase]} lançadas neste grupo.</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {atl.map((a, i) => {
          const semKum = b.fase === 'kumite' && semKumite(a.graduacao)
          const lib = libera(a)
          const est = estado[a.id] ?? ''
          return (
            <article key={a.id} className={`rounded-xl border bg-white p-4 shadow-sm ${a.faltou ? 'border-red-200 opacity-70' : 'border-stone-200'}`}>
              <div className="flex items-start gap-3">
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-stone-100 text-xs font-bold text-stone-600">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <b className="text-stone-900">{a.nome}</b> {a.pcd && <ChipPcd obs={a.pcd_obs} />}
                  <MetaAtleta X={X} a={a} />
                </div>
                {a.faltou && <Etiqueta cor="vermelho">Ausente</Etiqueta>}
                {semKum && !a.faltou && <Etiqueta>Não faz Kumitê</Etiqueta>}
              </div>
              {!(semKum && !a.faltou) && (
                <label className="mt-3 block">
                  <span className="mb-1 flex items-center gap-1 text-xs font-medium text-stone-600">Nota de {COMP[b.fase]} {!lib && <Lock className="size-3" />}
                    <span className="ml-auto">
                      {est === 'salvando' && <span className="text-stone-400">salvando…</span>}
                      {est === 'ok' && <span className="inline-flex items-center gap-0.5 text-emerald-600"><Check className="size-3" />salvo</span>}
                      {est === 'erro' && <span className="text-red-600">não salvou</span>}
                    </span>
                  </span>
                  <CampoNota valor={valores[a.id] ?? ''} disabled={!lib} placeholder={lib ? '0 a 10' : '—'} enterKeyHint="next"
                    aria-label={`Nota de ${COMP[b.fase]} de ${a.nome}`}
                    className={est === 'erro' ? '!border-red-400' : est === 'ok' ? '!border-emerald-400' : ''}
                    onChange={(t) => { setValores((v) => ({ ...v, [a.id]: t })); setSujos((s) => ({ ...s, [a.id]: true })) }}
                    onBlur={() => { if (sujos[a.id]) salvar(a) }}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); proximo(a) } }}
                    onFocus={(e) => { refs.current[a.id] = e.currentTarget }} />
                </label>
              )}
            </article>
          )
        })}
        {!atl.length && <p className="text-sm text-stone-500">Nenhum atleta neste grupo.</p>}
      </div>

      <div className="rounded-xl border border-stone-200 bg-white p-4 text-center shadow-sm">
        {!pres.length ? <p className="text-sm text-stone-500">Nenhum atleta deste grupo faz {COMP[b.fase]} agora: não precisa confirmar.</p>
          : conf ? (
            <div className="flex flex-wrap items-center justify-center gap-2 text-sm text-emerald-800">
              <CheckCircle2 className="size-5 text-emerald-600" /> Notas de {COMP[b.fase]} confirmadas. Aguarde o professor mestre girar os grupos.
              <button className="font-medium text-brand-700 hover:underline" onClick={desfazer}>Corrigir</button>
            </div>
          ) : (
            <>
              <Botao className="w-full !py-3 !text-base" icone={<Check className="size-5" />} carregando={confirmando}
                disabled={preenchidos < campos.length || pausada} onClick={confirmarNotas}>Confirmar notas de {COMP[b.fase]}</Botao>
              <p className="mt-2 text-xs text-stone-500">{preenchidos < campos.length
                ? `Preencha todas as notas (${preenchidos}/${campos.length}) para confirmar.`
                : 'Confira as notas antes de confirmar. Depois de confirmar, o mestre pode girar os grupos.'}</p>
            </>
          )}
      </div>
    </section>
  )
}
