import { useState } from 'react'
import { CalendarDays, MapPin, Plus } from 'lucide-react'
import { checar, supabase } from '../../lib/supabase'
import { useCarregar } from '../../lib/useCarregar'
import { useAcademia } from '../../contexts/Sessao'
import { data, hojeISO } from '../../lib/formato'
import { Botao, Campo, Carregando, Cartao, confirmar, Entrada, Erro, Etiqueta, Modal, Selecao, useAviso, Medalha } from '../../components/ui'

export default function Competicoes({ irParaResultados }: { irParaResultados: () => void }) {
  const { academia, pode } = useAcademia()
  const aviso = useAviso()
  const [ed, setEd] = useState<any | null>(null)
  const { dados, carregando, erro, recarregar } = useCarregar(async () => {
    const comps = checar(await supabase.from('ranking_competicoes').select('*, ranking_tipos_competicao(nome, pontos_inscricao, pontos_ouro, pontos_prata, pontos_bronze), ranking_resultados(count)')
      .eq('academy_id', academia!.id).order('data', { ascending: false })) as any[]
    const tipos = checar(await supabase.from('ranking_tipos_competicao').select('*').eq('academy_id', academia!.id).order('ordem')) as any[]
    return { comps, tipos }
  }, [academia?.id])

  async function salvar() {
    try {
      const p = { nome: ed.nome, data: ed.data, local: ed.local || null, tipo_id: ed.tipo_id }
      if (!p.nome || !p.tipo_id) return aviso.erro('Preencha o nome e o tipo da competição')
      if (ed.id) checar(await supabase.from('ranking_competicoes').update(p).eq('id', ed.id))
      else checar(await supabase.from('ranking_competicoes').insert({ ...p, academy_id: academia!.id }))
      aviso.ok('Competição salva'); setEd(null); recarregar()
    } catch (e) { aviso.erro(e as Error) }
  }
  async function excluir() {
    if (!await confirmar(`Excluir "${ed.nome}" e todos os resultados lançados nela?`)) return
    try { checar(await supabase.from('ranking_competicoes').delete().eq('id', ed.id)); setEd(null); recarregar() } catch (e) { aviso.erro(e as Error) }
  }

  if (carregando) return <Carregando />
  if (erro) return <Erro msg={erro} />
  const { comps, tipos } = dados!

  return (
    <>
      {pode.ranking && (
        <div className="mb-4 flex justify-end">
          <Botao icone={<Plus className="size-4" />} onClick={() => setEd({ nome: '', data: hojeISO(), local: '', tipo_id: tipos[0]?.id ?? '' })}>Nova competição</Botao>
        </div>
      )}
      {comps.length === 0 && <Cartao className="p-10 text-center text-sm text-stone-500">Nenhuma competição cadastrada ainda.</Cartao>}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {comps.map((c) => {
          const t = c.ranking_tipos_competicao
          return (
            <Cartao key={c.id} className="flex flex-col p-5">
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-semibold leading-snug">{c.nome}</h3>
                <Etiqueta cor="verde">{t?.nome}</Etiqueta>
              </div>
              <div className="mt-2 space-y-1 text-sm text-stone-500">
                <div className="flex items-center gap-1.5"><CalendarDays className="size-3.5" /> {data(c.data)}</div>
                {c.local && <div className="flex items-center gap-1.5"><MapPin className="size-3.5" /> {c.local}</div>}
              </div>
              <div className="mt-4 grid grid-cols-4 gap-1.5 text-center text-xs">
                {([['Inscr.', t?.pontos_inscricao], ['ouro', t?.pontos_ouro], ['prata', t?.pontos_prata], ['bronze', t?.pontos_bronze]] as const).map(([r, p]) => (
                  <div key={r} className="rounded-md bg-brand-50 py-1.5"><div className="flex justify-center text-stone-500">{r === 'Inscr.' ? r : <Medalha tipo={r} />}</div><div className="font-semibold text-brand-800">{p}</div></div>
                ))}
              </div>
              <div className="mt-4 flex items-center justify-between">
                <span className="text-xs text-stone-500">{c.ranking_resultados?.[0]?.count ?? 0} resultado(s)</span>
                {pode.ranking && (
                  <div className="flex gap-1">
                    {pode.rankingGeral && <Botao tamanho="sm" variante="fantasma" onClick={() => setEd({ ...c })}>Editar</Botao>}
                    <Botao tamanho="sm" variante="secundario" onClick={() => { localStorage.setItem('ranking_comp', c.id); irParaResultados() }}>Lançar resultados</Botao>
                  </div>
                )}
              </div>
            </Cartao>
          )
        })}
      </div>

      <Modal aberto={!!ed} onFechar={() => setEd(null)} titulo={ed?.id ? 'Editar competição' : 'Nova competição'}
        rodape={<>
          {ed?.id && <Botao variante="perigo" className="mr-auto" onClick={excluir}>Excluir</Botao>}
          <Botao variante="secundario" onClick={() => setEd(null)}>Cancelar</Botao><Botao onClick={salvar}>Salvar</Botao>
        </>}>
        {ed && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo rotulo="Nome" className="sm:col-span-2"><Entrada value={ed.nome} onChange={(e) => setEd({ ...ed, nome: e.target.value })} placeholder="Ex.: Copa Campinas de Karatê" /></Campo>
            <Campo rotulo="Data"><Entrada type="date" value={ed.data} onChange={(e) => setEd({ ...ed, data: e.target.value })} /></Campo>
            <Campo rotulo="Local"><Entrada value={ed.local ?? ''} onChange={(e) => setEd({ ...ed, local: e.target.value })} /></Campo>
            <Campo rotulo="Tipo de competição" className="sm:col-span-2" ajuda="Define os pontos de inscrição e de cada medalha (aba Pontuação).">
              <Selecao value={ed.tipo_id} onChange={(e) => setEd({ ...ed, tipo_id: e.target.value })}
                opcoes={tipos.map((t) => ({ valor: t.id, rotulo: `${t.nome} — inscr. ${t.pontos_inscricao} · ouro ${t.pontos_ouro} · prata ${t.pontos_prata} · bronze ${t.pontos_bronze}` }))} />
            </Campo>
          </div>
        )}
      </Modal>
    </>
  )
}
