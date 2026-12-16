// Lista de campeonatos da academia + criar competição (com as categorias).
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CalendarDays, MapPin, Plus } from 'lucide-react'
import { checar, supabase } from '../../lib/supabase'
import { useCarregar } from '../../lib/useCarregar'
import { useAcademia, useAuth } from '../../contexts/Sessao'
import { Botao, Cabecalho, Carregando, Erro, Etiqueta, Modal, useAviso } from '../../components/ui'
import { Vazio } from '../../exames/componentes'
import { fmtDatas } from '../../shiai/comum'
import { ChipFase, comCodigos, FormCompeticao, lerComp, lerLinhas, linhaDe, LinhasCategoria, Logo, valoresComp, type Comp } from './comum'

export default function Campeonatos() {
  const { academia, pode } = useAcademia()
  const { sessao } = useAuth()
  const [criando, setCriando] = useState(false)
  const { dados, carregando, erro } = useCarregar(async () => {
    const r = await supabase.from('camp_competicoes').select('*').eq('academy_id', academia!.id).order('created_at', { ascending: false })
    return (checar(r) ?? []) as Comp[]
  }, [academia?.id])
  return (
    <div>
      <Cabecalho titulo="Campeonatos"
        subtitulo="Organize competições de karatê: categorias, inscrições, súmulas sorteadas, mesa do koto com placar e resultados ao vivo."
        acoes={pode.ensinar && <Botao icone={<Plus className="size-4" />} onClick={() => setCriando(true)}>Criar competição</Botao>} />
      {carregando ? <Carregando /> : erro ? <Erro msg={erro} /> : !dados!.length ? (
        <Vazio titulo="Nenhuma competição ainda">Crie uma competição, monte as categorias e chame professores e mesários da academia.{!pode.ensinar && ' Quando o organizador chamar você, a competição aparece aqui.'}</Vazio>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {dados!.map((c) => (
            <Link key={c.id} to={`/campeonatos/${c.id}`} className="group rounded-xl border border-stone-200 bg-white p-5 shadow-sm transition hover:border-brand-300 hover:shadow">
              <div className="flex items-start gap-3">
                <Logo comp={c} tamanho="size-12" />
                <div className="min-w-0">
                  <h3 className="truncate font-semibold text-stone-900 group-hover:text-brand-800">{c.nome}</h3>
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-stone-500"><CalendarDays className="size-3.5" />{fmtDatas(c.datas)}</p>
                  {c.local && <p className="mt-0.5 flex items-center gap-1.5 text-xs text-stone-500"><MapPin className="size-3.5" />{c.local}</p>}
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between gap-2">
                <ChipFase f={c.status} />
                {c.owner_id === sessao?.user.id && <Etiqueta cor="amarelo">Organizador</Etiqueta>}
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
  const [v, setV] = useState(valoresComp())
  const [linhas, setLinhas] = useState([linhaDe({ modalidade: 'kata', sexo: 'M' })])
  const [salvando, setSalvando] = useState(false)
  async function criar() {
    let dados, cats
    try { dados = lerComp(v); cats = lerLinhas(linhas) } catch (e) { return aviso.erro(e as Error) }
    setSalvando(true)
    try {
      const c = checar(await supabase.from('camp_competicoes').insert({ ...dados, academy_id: academia!.id, owner_id: sessao!.user.id }).select('id').single()) as { id: string }
      if (cats.length) checar(await supabase.from('camp_categorias').insert(comCodigos(cats, []).map(({ id: _x, ...r }) => ({ ...r, competicao_id: c.id }))))
      nav(`/campeonatos/${c.id}`)
    } catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }
  return (
    <Modal aberto onFechar={onFechar} titulo="Criar competição" largura="max-w-4xl"
      rodape={<><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao><Botao carregando={salvando} onClick={criar}>Criar competição</Botao></>}>
      <div className="space-y-6">
        <FormCompeticao v={v} onChange={setV} onErro={(e) => aviso.erro(e)} />
        <div>
          <h3 className="font-semibold text-stone-800">Categorias</h3>
          <p className="mb-3 text-xs text-stone-500">Deixe o código em branco para numerar automaticamente. Você pode adicionar ou mudar categorias depois, dentro da competição.</p>
          <LinhasCategoria linhas={linhas} onChange={setLinhas} />
        </div>
      </div>
    </Modal>
  )
}
