// Formulário do exame: nome, data, local e a regra da média (igual ao original).
import { Campo, Entrada, Selecao } from '../../components/ui'
import { CampoNota, Caixa, Chips } from '../../exames/componentes'
import { COMP, fmtNota, lerNota, type Comp, type Exame } from '../../exames/util'

export type ValoresExame = { nome: string; data: string; local: string; componentes: Comp[]; media: string; casas: string; arred: string }

export const valoresIniciais = (ex?: Partial<Exame>): ValoresExame => ({
  nome: ex?.nome ?? '', data: ex?.data ?? '', local: ex?.local ?? '',
  componentes: ex?.componentes ?? ['kihon', 'kata', 'kumite', 'teorica'],
  media: fmtNota(ex?.media_minima ?? 7), casas: String(ex?.casas_decimais ?? 1), arred: ex?.arredondamento ?? 'cima',
})

export function lerFormExame(v: ValoresExame) {
  const nome = v.nome.trim()
  if (!nome) throw new Error('Escreva o nome do exame.')
  if (!v.componentes.length) throw new Error('Marque pelo menos uma nota para entrar na média.')
  const media = lerNota(v.media)
  if (media == null || isNaN(media)) throw new Error('A média mínima precisa ser um número de 0 a 10.')
  return {
    nome, data: v.data || null, local: v.local.trim() || null,
    componentes: (['kihon', 'kata', 'kumite', 'teorica'] as Comp[]).filter((c) => v.componentes.includes(c)),
    media_minima: media, casas_decimais: Number(v.casas), arredondamento: v.arred,
  }
}

export default function FormExame({ v, onChange }: { v: ValoresExame; onChange: (v: ValoresExame) => void }) {
  const set = (p: Partial<ValoresExame>) => onChange({ ...v, ...p })
  return (
    <div className="space-y-4">
      <Campo rotulo="Nome do exame">
        <Entrada value={v.nome} maxLength={120} autoFocus placeholder="Ex.: Exame de faixa — dezembro 2026" onChange={(e) => set({ nome: e.target.value })} />
      </Campo>
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo rotulo="Data"><Entrada type="date" value={v.data} onChange={(e) => set({ data: e.target.value })} /></Campo>
        <Campo rotulo="Local"><Entrada value={v.local} maxLength={160} placeholder="Ex.: Dojô Centro" onChange={(e) => set({ local: e.target.value })} /></Campo>
      </div>
      <Caixa titulo="Cálculo da média">
        <p className="text-xs text-stone-500">Marque as notas que entram na média. O sistema soma as notas marcadas e divide pela quantidade marcada.</p>
        <Chips itens={(Object.keys(COMP) as Comp[]).map((c) => ({ id: c, rotulo: COMP[c] }))} marcados={v.componentes} onChange={(c) => set({ componentes: c })} />
        <div className="grid gap-3 pt-2 sm:grid-cols-3">
          <Campo rotulo="Média mínima para aprovação">
            <CampoNota valor={v.media} onChange={(t) => set({ media: t })} className="!text-left !text-sm !font-normal" />
          </Campo>
          <Campo rotulo="Casas decimais da média">
            <Selecao value={v.casas} onChange={(e) => set({ casas: e.target.value })}
              opcoes={[{ valor: '1', rotulo: '1 casa (ex.: 7,8)' }, { valor: '2', rotulo: '2 casas (ex.: 7,75)' }]} />
          </Campo>
          <Campo rotulo="Arredondamento">
            <Selecao value={v.arred} onChange={(e) => set({ arred: e.target.value })}
              opcoes={[{ valor: 'cima', rotulo: 'Sempre para cima (8,41 → 8,5)' }, { valor: 'normal', rotulo: 'Normal (8,41 → 8,4)' }]} />
          </Campo>
        </div>
        <p className="text-xs text-stone-500">A aprovação é decidida pela média já arredondada.</p>
      </Caixa>
    </div>
  )
}
