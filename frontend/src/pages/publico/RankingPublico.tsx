import { useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Trophy } from 'lucide-react'
import { checar, supabase, urlPublicaLogo } from '../../lib/supabase'
import { useCarregar } from '../../lib/useCarregar'
import ListaRanking, { LinhaRanking } from '../../components/ListaRanking'
import { EscolhaVisao, FiltrosRanking, PlacarDojos } from '../ranking/RankingGeral'
import { Carregando, Erro } from '../../components/ui'

/** Página PÚBLICA (sem login): #/ranking/<slug-da-academia>. Só nomes abreviados. */
export default function RankingPublico() {
  const { slug } = useParams()
  const [f, setF] = useState<Record<string, string>>({})
  const [busca, setBusca] = useState('')

  const { dados: acad, carregando: carregandoAcad } = useCarregar(async () => {
    const r = checar(await supabase.rpc('ranking_publico_academia', { p_slug: slug })) as any[]
    return r?.[0] ?? null
  }, [slug])

  const { dados, carregando, erro } = useCarregar(async () => {
    if (!acad) return []
    return checar(await supabase.rpc('ranking_publico', {
      p_slug: slug, p_sexo: f.sexo || null, p_categoria: f.categoria || null, p_modalidade: f.modalidade || null,
      p_dojo: f.dojo || null, p_ano: f.ano ? Number(f.ano) : null,
    })) as LinhaRanking[]
  }, [slug, acad, f.sexo, f.categoria, f.modalidade, f.dojo, f.ano])

  const lista = useMemo(() => (dados ?? []).filter((l) => !busca || l.nome.toLowerCase().includes(busca.toLowerCase())), [dados, busca])

  if (carregandoAcad) return <Carregando />
  if (!acad) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6 text-center">
        <div><Trophy className="mx-auto size-10 text-stone-300" /><h1 className="mt-3 text-xl font-semibold">Ranking indisponível</h1>
          <p className="mt-1 text-sm text-stone-500">Esta academia não publicou o ranking.</p></div>
      </div>
    )
  }
  const logo = urlPublicaLogo(acad.academia_logo)

  return (
    <div className="min-h-screen bg-stone-50">
      <header className="bg-brand-900 text-white">
        <div className="mx-auto flex max-w-4xl items-center gap-4 px-5 py-6">
          {logo ? <img src={logo} className="size-14 rounded-lg bg-white object-contain p-1" /> :
            <div className="flex size-14 items-center justify-center rounded-lg bg-brand-600"><Trophy className="size-7" /></div>}
          <div>
            <p className="text-sm text-brand-200">Ranking de atletas</p>
            <h1 className="text-xl font-semibold">{acad.academia_nome}</h1>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-5 py-6">
        <EscolhaVisao dojos={acad.dojos} dojo={f.dojo ?? ''} setDojo={(d) => setF({ ...f, dojo: d })} />
        <FiltrosRanking f={f} setF={(n) => setF({ ...n, dojo: f.dojo ?? '' })} busca={busca} setBusca={setBusca} />
        {carregando ? <Carregando texto="Carregando ranking…" /> : erro ? <Erro msg={erro} /> : (
          <>
            {!f.dojo && !busca && <PlacarDojos linhas={dados ?? []} onEscolher={(nome) => setF({ ...f, dojo: acad.dojos.find((d: any) => d.nome === nome)?.id ?? '' })} />}
            <ListaRanking linhas={lista} vazio="Nenhum atleta pontuou com esses filtros." />
          </>
        )}
        <p className="mt-8 text-center text-xs text-stone-400">Pontuação acumulada por inscrições e colocações em competições oficiais.</p>
      </main>
    </div>
  )
}
