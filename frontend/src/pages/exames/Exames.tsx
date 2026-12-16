// Lista dos exames de faixa da academia + criar exame.
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Award, CalendarDays, MapPin, Plus } from 'lucide-react'
import { checar, supabase } from '../../lib/supabase'
import { useCarregar } from '../../lib/useCarregar'
import { useAcademia, useAuth } from '../../contexts/Sessao'
import { Botao, Cabecalho, Carregando, Erro, Etiqueta, Modal, useAviso } from '../../components/ui'
import { Vazio } from '../../exames/componentes'
import { fmtDataLonga, type Exame } from '../../exames/util'
import FormExame, { lerFormExame, valoresIniciais, type ValoresExame } from './FormExame'

export default function Exames() {
  const { academia, pode } = useAcademia()
  const { sessao } = useAuth()
  const [criando, setCriando] = useState(false)
  const { dados, carregando, erro } = useCarregar(async () => {
    const [ex, cont] = await Promise.all([
      supabase.from('exames').select('*').eq('academy_id', academia!.id).order('data', { ascending: false, nullsFirst: true }).order('created_at', { ascending: false }),
      supabase.from('exame_atletas').select('exame_id'),
    ])
    const qtd: Record<string, number> = {}
    ;(cont.data ?? []).forEach((a) => { qtd[a.exame_id] = (qtd[a.exame_id] ?? 0) + 1 })
    return { exames: (checar(ex) ?? []) as Exame[], qtd }
  }, [academia?.id])

  return (
    <div>
      <Cabecalho titulo="Exames de faixa"
        subtitulo="Exames ao vivo, com todos os professores conectados: baterias, rodízio dos avaliadores, notas pelo celular e fichas da FBKI."
        acoes={pode.ensinar && <Botao icone={<Plus className="size-4" />} onClick={() => setCriando(true)}>Criar exame</Botao>} />
      {carregando ? <Carregando /> : erro ? <Erro msg={erro} /> : !dados!.exames.length ? (
        <Vazio titulo="Nenhum exame ainda">
          Crie um exame de faixa, coloque os alunos e chame os professores da academia para avaliar.
          {!pode.ensinar && ' Quando um professor chamar você para um exame, ele aparece aqui.'}
        </Vazio>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {dados!.exames.map((e) => (
            <Link key={e.id} to={`/exames/${e.id}`} className="group rounded-xl border border-stone-200 bg-white p-5 shadow-sm transition hover:border-brand-300 hover:shadow">
              <div className="flex items-start gap-3">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700"><Award className="size-5" /></span>
                <div className="min-w-0">
                  <h3 className="truncate font-semibold text-stone-900 group-hover:text-brand-800">{e.nome}</h3>
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-stone-500"><CalendarDays className="size-3.5" />{e.data ? fmtDataLonga(e.data) : 'Data a definir'}</p>
                  {e.local && <p className="mt-0.5 flex items-center gap-1.5 text-xs text-stone-500"><MapPin className="size-3.5" />{e.local}</p>}
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between">
                <span className="text-xs text-stone-500">{dados!.qtd[e.id] ?? 0} atleta(s)</span>
                <Etiqueta cor={e.owner_id === sessao?.user.id ? 'amarelo' : 'cinza'}>{e.owner_id === sessao?.user.id ? 'Professor mestre' : 'Professor'}</Etiqueta>
              </div>
            </Link>
          ))}
        </div>
      )}
      {criando && <ModalCriar onFechar={() => setCriando(false)} />}
    </div>
  )
}

function ModalCriar({ onFechar }: { onFechar: () => void }) {
  const { academia } = useAcademia()
  const { sessao } = useAuth()
  const aviso = useAviso()
  const nav = useNavigate()
  const [v, setV] = useState<ValoresExame>(valoresIniciais())
  const [salvando, setSalvando] = useState(false)
  async function criar() {
    let dados
    try { dados = lerFormExame(v) } catch (e) { return aviso.erro(e as Error) }
    setSalvando(true)
    try {
      const r = checar(await supabase.from('exames').insert({ ...dados, academy_id: academia!.id, owner_id: sessao!.user.id }).select('id').single()) as { id: string }
      nav(`/exames/${r.id}/atletas`)
    } catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }
  return (
    <Modal aberto onFechar={onFechar} titulo="Criar exame de faixa" largura="max-w-2xl"
      rodape={<><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao><Botao carregando={salvando} onClick={criar}>Criar exame</Botao></>}>
      <FormExame v={v} onChange={setV} />
    </Modal>
  )
}
