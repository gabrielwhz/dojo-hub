import AjudaPagina from '../../components/Ajuda'
import { useState } from 'react'
import { Copy, ExternalLink, Globe } from 'lucide-react'
import { checar, supabase } from '../../lib/supabase'
import { useCarregar } from '../../lib/useCarregar'
import { useAcademia } from '../../contexts/Sessao'
import { urlApp } from '../../lib/urls'
import { Abas, Botao, Cabecalho, useAviso } from '../../components/ui'
import RankingGeral from './RankingGeral'
import RankingProfessores from './RankingProfessores'
import Competicoes from './Competicoes'
import LancarResultados from './LancarResultados'
import Pontuacao from './Pontuacao'

export default function Ranking() {
  const { academia, pode } = useAcademia()
  const aviso = useAviso()
  const [aba, setAba] = useState('geral')
  const { dados: acad, recarregar } = useCarregar(async () =>
    checar(await supabase.from('academies').select('slug, ranking_publico').eq('id', academia!.id).single()) as any, [academia?.id])

  const link = acad ? urlApp(`/ranking/${acad.slug}`) : ''
  async function alternarPublico() {
    try {
      checar(await supabase.from('academies').update({ ranking_publico: !acad.ranking_publico }).eq('id', academia!.id))
      aviso.ok(acad.ranking_publico ? 'Ranking público desativado' : 'Ranking público ativado! Copie o link para divulgar.')
      recarregar()
    } catch (e) { aviso.erro(e as Error) }
  }

  const abas = [
    { id: 'geral', rotulo: 'Ranking geral' },
    { id: 'professores', rotulo: 'Professores' },
    { id: 'competicoes', rotulo: 'Competições' },
    ...(pode.ensinar ? [{ id: 'resultados', rotulo: 'Lançar resultados' }] : []),
    { id: 'pontuacao', rotulo: 'Pontuação' },
  ]

  return (
    <>
      <Cabecalho titulo="Ranking" subtitulo="Pontuação acumulada por inscrições e colocações nas competições."
        acoes={pode.gerir && acad && (
          <div className="flex flex-wrap items-center gap-2">
            {acad.ranking_publico && <>
              <Botao variante="secundario" tamanho="sm" icone={<Copy className="size-3.5" />} onClick={() => { navigator.clipboard.writeText(link); aviso.ok('Link do ranking público copiado') }}>Copiar link público</Botao>
              <a href={link} target="_blank" rel="noreferrer"><Botao variante="fantasma" tamanho="sm" icone={<ExternalLink className="size-3.5" />}>Abrir</Botao></a>
            </>}
            <Botao variante={acad.ranking_publico ? 'fantasma' : 'secundario'} tamanho="sm" icone={<Globe className="size-3.5" />} onClick={alternarPublico}>
              {acad.ranking_publico ? 'Desativar público' : 'Ativar ranking público'}
            </Botao>
          </div>
        )} />
      <AjudaPagina id="ranking" passos={[
          <>Em <b>Pontuação</b>, confira quantos pontos vale a inscrição e cada medalha em cada tipo de competição.</>,
          <>Em <b>Competições</b>, cadastre o campeonato (nome, data, local e tipo).</>,
          <>Em <b>Lançar resultados</b>: primeiro marque os <b>inscritos</b>, depois escolha a modalidade e marque 1º, 2º ou 3º lugar.</>,
          <>O <b>Ranking geral</b> e o de <b>Professores</b> são calculados sozinhos. Se quiser, ative o ranking público e divulgue o link.</>,
        ]} />
      <Abas ativa={aba} onChange={setAba} abas={abas} />
      {aba === 'geral' && <RankingGeral />}
      {aba === 'professores' && <RankingProfessores />}
      {aba === 'competicoes' && <Competicoes irParaResultados={() => setAba('resultados')} />}
      {aba === 'resultados' && <LancarResultados />}
      {aba === 'pontuacao' && <Pontuacao />}
    </>
  )
}
