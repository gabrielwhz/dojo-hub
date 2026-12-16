// Súmulas: sorteio das chaves, PDFs/ZIP e, com a competição em andamento, o acompanhamento ao vivo.
import { useState } from 'react'
import { Download, FileArchive, FolderOpen, Trash2 } from 'lucide-react'
import { checar, supabase } from '../../lib/supabase'
import { Botao, Campo, Etiqueta, Modal, Selecao, useAviso } from '../../components/ui'
import { AvisoCaixa, usePergunta, Vazio } from '../../exames/componentes'
import { Chave, nomeArquivoKumite, nomeArquivoSumula, paginaSumula, paginasKumite } from '../../shiai/chave'
import { baixarBlob, criarPDF, criarPDFBytes, criarZIP, esperar, nomeSeguro } from '../../shiai/arquivos'
import { faixaIdade, quando } from '../../shiai/comum'
import { atletasDaCat, catById, MODC, nomeCat, resultadosDe, SEXOC, type Cat, type DadosCamp } from './comum'
import type { CtxCamp } from './Campeonato'

export function estadoChave(D: DadosCamp, c: Cat): { cls: '' | 'ok' | 'vivo' | 'mudou'; txt: string; d?: { novos: number; saiu: number } } {
  const ch = D.chaves[c.id]
  if (!ch) return { cls: '', txt: 'Súmula ainda não gerada' }
  if (D.comp.status !== 'inscricoes') {
    const m = D.mesas[c.id]
    if (m?.status === 'concluida') return { cls: 'ok', txt: 'Categoria concluída' }
    if (m?.status === 'andamento') return { cls: 'vivo', txt: m.reservado_por ? `Em andamento${m.koto ? ' — ' + m.koto : ''}` : 'Em andamento (sem mesa aberta)' }
    return { cls: '', txt: 'Aguardando a mesa' }
  }
  const d = Chave.diferencas(ch.dados, atletasDaCat(D, c.id))
  return d.novos || d.saiu ? { cls: 'mudou', txt: 'Atletas mudaram depois do sorteio', d } : { cls: 'ok', txt: 'Súmula gerada', d }
}

export async function salvarChaves(D: DadosCamp, lista: Cat[]) {
  if (!lista.length) return
  const rows = lista.map((c) => ({ categoria_id: c.id, competicao_id: D.comp.id, dados: Chave.sortear(atletasDaCat(D, c.id)), updated_at: new Date().toISOString() }))
  checar(await supabase.from('camp_chaves').upsert(rows, { onConflict: 'categoria_id' }))
}

const COR_PONTO = { '': 'bg-stone-300', ok: 'bg-emerald-500', vivo: 'bg-sky-500 animate-pulse', mudou: 'bg-amber-500' }

export default function CampSumulas({ c }: { c: CtxCamp }) {
  const { D } = c
  const aviso = useAviso()
  const [janela, perguntar] = usePergunta()
  const [sel, setSel] = useState<string | null>(null)
  const [gerando, setGerando] = useState('')
  const [ocupado, setOcupado] = useState('')
  const [branco, setBranco] = useState(false)
  const [sortearTodasAberto, setSortearTodasAberto] = useState(false)
  if (!D.cats.length) return <Vazio titulo="Sem categorias">Crie as categorias na aba Categorias.</Vazio>

  const trava = D.comp.status !== 'inscricoes'
  const comAtl = D.cats.filter((x) => atletasDaCat(D, x.id).length)
  const sorteadas = D.cats.filter((x) => D.chaves[x.id])
  const concluidas = D.cats.filter((x) => D.mesas[x.id]?.status === 'concluida').length
  const cat = catById(D, sel ?? '') ?? D.cats.find((x) => atletasDaCat(D, x.id).length) ?? D.cats[0]

  async function comProgresso(chave: string, fn: (avisar: (t: string) => void) => Promise<unknown>) {
    if (gerando) return
    setGerando(chave)
    try { await fn((t) => setGerando(`${chave}:${t}`)) }
    catch (e) { console.error(e); aviso.erro('Não foi possível gerar o arquivo neste navegador. Tente pelo Google Chrome.') }
    finally { setGerando('') }
  }
  const rotulo = (chave: string, padrao: string) => (gerando.startsWith(chave + ':') ? gerando.slice(chave.length + 1) : padrao)
  const nomeComp = () => nomeSeguro(D.comp.nome)
  async function paginasDe(cats: Cat[], avisar: (t: string) => void) {
    const out = []
    for (let i = 0; i < cats.length; i++) { avisar(`Gerando ${i + 1} de ${cats.length}…`); await esperar(10); out.push({ cat: cats[i], pagina: await paginaSumula(D.comp, cats[i], D.chaves[cats[i].id].dados) }) }
    return out
  }

  async function sortear(lista: Cat[], msg: string) {
    setOcupado('sortear')
    try { await salvarChaves(D, lista); aviso.ok(msg); await c.recarregar() } catch (e) { aviso.erro(e as Error) } finally { setOcupado('') }
  }
  async function sortearUma() {
    if (D.chaves[cat.id] && !(await perguntar({ titulo: 'Sortear de novo', ok: 'Sortear de novo', texto: 'Sortear esta categoria de novo? A súmula atual será substituída.' }))) return
    sortear([cat], 'Súmula gerada.')
  }
  function sortearTodas() {
    const faltam = comAtl.filter((x) => !D.chaves[x.id])
    if (faltam.length === comAtl.length) return sortear(comAtl, `${comAtl.length} súmula(s) gerada(s).`)
    setSortearTodasAberto(true)
  }
  async function apagarUma() {
    if (!(await perguntar({ titulo: 'Apagar súmula', ok: 'Apagar', perigo: true, texto: <>Apagar a súmula de <b>{cat.nome}</b>? Os atletas continuam inscritos; só o sorteio é apagado.</> }))) return
    const { error } = await supabase.from('camp_chaves').delete().eq('categoria_id', cat.id)
    if (error) return aviso.erro(error.message)
    aviso.ok('Súmula apagada.'); await c.recarregar()
  }
  async function apagarTodas() {
    if (!(await perguntar({ titulo: 'Apagar todas as súmulas', ok: 'Apagar todas', perigo: true, texto: `Apagar as ${sorteadas.length} súmula(s) geradas? Os atletas continuam inscritos; só os sorteios são apagados.` }))) return
    const { error } = await supabase.from('camp_chaves').delete().eq('competicao_id', D.comp.id)
    if (error) return aviso.erro(error.message)
    aviso.ok('Súmulas apagadas.'); await c.recarregar()
  }
  const pdfUma = () => comProgresso('pdfUma', async (av) => { av('Gerando…'); baixarBlob(criarPDF([await paginaSumula(D.comp, cat, D.chaves[cat.id].dados)]), nomeArquivoSumula(cat) + '.pdf') })
  const pdfTodas = () => comProgresso('pdfTodas', async (av) => { const pgs = await paginasDe(sorteadas, av); baixarBlob(criarPDF(pgs.map((p) => p.pagina)), `Súmulas - ${nomeComp()}.pdf`); aviso.ok(`${pgs.length} súmula(s) em um único PDF.`) })
  const zipTodas = () => comProgresso('zipTodas', async (av) => {
    const pgs = await paginasDe(sorteadas, av)
    av('Montando o ZIP…'); await esperar(10)
    const pasta = `Súmulas - ${nomeComp()}`, usados = new Set<string>()
    const arquivos = pgs.map(({ cat: x, pagina }) => {
      let nome = nomeArquivoSumula(x), k = 2
      while (usados.has(nome.toLowerCase())) nome = `${nomeArquivoSumula(x)} (${k++})`
      usados.add(nome.toLowerCase())
      return { nome: `${pasta}/${nome}.pdf`, dados: criarPDFBytes([pagina]) }
    })
    baixarBlob(criarZIP(arquivos), `${pasta}.zip`); aviso.ok(`${arquivos.length} súmula(s) no ZIP.`)
  })
  const kumiteBranco = () => comProgresso('kumBranco', async (av) => {
    av('Gerando…')
    const k = cat?.modalidade === 'kumite' ? cat : null
    baixarBlob(criarPDF(await paginasKumite(D.comp, k, [])), `Súmula de kumitê em branco${k ? ' - Cód ' + k.codigo : ''}.pdf`)
  })

  return (
    <div className="space-y-4">
      {janela}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="text-xl font-bold text-stone-900">Súmulas</h2>
          <p className="text-sm text-stone-500">{trava ? `${concluidas} de ${sorteadas.length} categoria(s) concluída(s). Atualiza sozinho.` : `${sorteadas.length} súmula(s) gerada(s). ${comAtl.length} categoria(s) com atletas.`}</p></div>
        {!trava && <Botao disabled={!comAtl.length} carregando={ocupado === 'sortear'} onClick={sortearTodas}>Sortear todas</Botao>}
      </div>
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 bg-white p-3 shadow-sm">
        <span className="mr-1 text-xs text-stone-500">Downloads:</span>
        <Botao variante="secundario" tamanho="sm" icone={<Download className="size-3.5" />} disabled={!sorteadas.length || !!gerando} onClick={pdfTodas}>{rotulo('pdfTodas', 'Todas em um único PDF')}</Botao>
        <Botao variante="secundario" tamanho="sm" icone={<FileArchive className="size-3.5" />} disabled={!sorteadas.length || !!gerando} onClick={zipTodas}>{rotulo('zipTodas', 'Todas em ZIP (uma por arquivo)')}</Botao>
        <Botao variante="secundario" tamanho="sm" icone={<Download className="size-3.5" />} onClick={() => setBranco(true)}>Súmula em branco</Botao>
        <Botao variante="secundario" tamanho="sm" icone={<Download className="size-3.5" />} disabled={!!gerando} onClick={kumiteBranco}>{rotulo('kumBranco', 'Súmula de kumitê')}</Botao>
        <span className="flex-1" />
        {!trava && <Botao variante="fantasma" tamanho="sm" icone={<Trash2 className="size-3.5" />} className="!text-red-600" disabled={!sorteadas.length} onClick={apagarTodas}>Apagar todas</Botao>}
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,20rem)_1fr] lg:items-start">
        <div className="max-h-[70vh] space-y-1 overflow-y-auto rounded-xl border border-stone-200 bg-white p-2 shadow-sm">
          {D.cats.map((x) => {
            const st = estadoChave(D, x)
            return (
              <button key={x.id} onClick={() => setSel(x.id)} className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left ${x.id === cat.id ? 'bg-brand-50 ring-1 ring-brand-200' : 'hover:bg-stone-50'}`}>
                <span className={`size-2.5 shrink-0 rounded-full ${COR_PONTO[st.cls]}`} title={st.txt} />
                <span className="min-w-0"><b className="block truncate text-sm text-stone-900">{x.codigo}. {nomeCat(x)}</b>
                  <span className="text-xs text-stone-500">{MODC[x.modalidade]} {SEXOC[x.sexo]}{x.pcd ? ' PCD' : ''} — {atletasDaCat(D, x.id).length} atleta(s)</span></span>
              </button>
            )
          })}
        </div>
        {trava ? <AoVivo c={c} cat={cat} gerando={gerando} comProgresso={comProgresso} rotulo={rotulo} /> : (
          <Detalhe D={D} cat={cat} ocupado={ocupado} gerando={gerando} rotulo={rotulo} onSortear={sortearUma} onPdf={pdfUma} onApagar={apagarUma} />
        )}
      </div>
      {branco && <ModalBranco D={D} onFechar={() => setBranco(false)} onErro={() => aviso.erro('Não foi possível gerar o PDF neste navegador. Tente pelo Google Chrome.')} />}
      {sortearTodasAberto && (() => {
        const faltam = comAtl.filter((x) => !D.chaves[x.id])
        return (
          <Modal aberto onFechar={() => setSortearTodasAberto(false)} titulo="Sortear todas"
            rodape={<>
              <Botao variante="secundario" onClick={() => setSortearTodasAberto(false)}>Cancelar</Botao>
              {faltam.length > 0 && <Botao variante="secundario" onClick={() => { setSortearTodasAberto(false); sortear(faltam, `${faltam.length} súmula(s) gerada(s).`) }}>Sortear só as que faltam ({faltam.length})</Botao>}
              <Botao onClick={() => { setSortearTodasAberto(false); sortear(comAtl, `${comAtl.length} súmula(s) gerada(s).`) }}>Sortear todas de novo ({comAtl.length})</Botao>
            </>}>
            <p className="text-sm text-stone-700">{comAtl.length - faltam.length} de {comAtl.length} categoria(s) com atletas já têm súmula. O que você quer fazer?</p>
          </Modal>
        )
      })()}
    </div>
  )
}

function Cabeca({ D, cat, children }: { D: DadosCamp; cat: Cat; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start gap-3">
      <div className="min-w-0 flex-1">
        <h3 className="text-lg font-semibold text-stone-900">{cat.codigo}. {nomeCat(cat)}</h3>
        <p className="text-xs text-stone-500">{MODC[cat.modalidade]} {SEXOC[cat.sexo]}{cat.pcd ? ' PCD' : ''} — {faixaIdade(cat)}{cat.faixas ? ` — ${cat.faixas}` : ''} — {atletasDaCat(D, cat.id).length} atleta(s)</p>
      </div>
      {children}
    </div>
  )
}

function Detalhe({ D, cat, ocupado, gerando, rotulo, onSortear, onPdf, onApagar }: { D: DadosCamp; cat: Cat; ocupado: string; gerando: string; rotulo: (k: string, p: string) => string; onSortear: () => void; onPdf: () => void; onApagar: () => void }) {
  const l = atletasDaCat(D, cat.id)
  const ch = D.chaves[cat.id]
  const st = estadoChave(D, cat)
  const mudou = st.cls === 'mudou' ? [st.d!.novos ? `${st.d!.novos} atleta(s) entrou(aram)` : '', st.d!.saiu ? `${st.d!.saiu} atleta(s) saiu(saíram)` : ''].filter(Boolean).join(' e ') : ''
  return (
    <section className="space-y-3 rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
      <Cabeca D={D} cat={cat}>
        <Botao variante={ch ? 'secundario' : 'primario'} tamanho="sm" disabled={!l.length} carregando={ocupado === 'sortear'} onClick={onSortear}>{ch ? 'Sortear de novo' : 'Sortear chave'}</Botao>
        {ch && <>
          <Botao tamanho="sm" icone={<Download className="size-3.5" />} disabled={!!gerando} onClick={onPdf}>{rotulo('pdfUma', 'Baixar PDF')}</Botao>
          <Botao variante="fantasma" tamanho="sm" icone={<Trash2 className="size-3.5" />} className="!text-red-600" onClick={onApagar}>Apagar</Botao>
        </>}
      </Cabeca>
      {mudou && <AvisoCaixa>Depois do sorteio, {mudou} nesta categoria. Sorteie de novo para atualizar a súmula.</AvisoCaixa>}
      {ch?.dados.conflitos ? <AvisoCaixa>Não deu para separar todos os atletas da mesma equipe na primeira luta ({ch.dados.conflitos} luta(s) entre colegas de equipe).</AvisoCaixa> : null}
      {ch ? <>
        <div className="overflow-x-auto rounded-lg border border-stone-100 bg-stone-50/50 p-2 [&_svg]:h-auto [&_svg]:max-w-full" dangerouslySetInnerHTML={{ __html: Chave.svg(ch.dados) }} />
        <p className="text-xs text-stone-500">Gerada em {new Date(ch.dados.em || ch.updated_at).toLocaleString('pt-BR')}. Os números nos círculos são a ordem das lutas.</p>
      </> : <p className="text-sm text-stone-500">{l.length ? <>Esta categoria tem {l.length} atleta(s). Clique em <b>Sortear chave</b> para gerar a súmula.</> : 'Nenhum atleta inscrito nesta categoria.'}</p>}
    </section>
  )
}

function AoVivo({ c, cat, gerando, comProgresso, rotulo }: { c: CtxCamp; cat: Cat; gerando: string; comProgresso: (k: string, fn: (a: (t: string) => void) => Promise<unknown>) => void; rotulo: (k: string, p: string) => string }) {
  const { D } = c
  const aviso = useAviso()
  const [janela, perguntar] = usePergunta()
  const ch = D.chaves[cat.id]
  const m = D.mesas[cat.id]
  const lutas = D.lutas[cat.id] || {}
  if (!ch) return <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm"><Cabeca D={D} cat={cat} /><p className="mt-2 text-sm text-stone-500">Esta categoria não foi sorteada antes do início da competição, então não aparece na mesa.</p></section>
  const resultados = resultadosDe(D, cat.id)
  const res = Chave.resolver(ch.dados, resultados)
  const qtdLutas = Object.keys(lutas).length
  const lutasKumite = res.ordem.map((p: any) => lutas[p.key]).filter(Boolean)
  const base = nomeArquivoSumula(cat)
  const pdfVencedores = async () => paginaSumula(D.comp, cat, ch.dados, { resultados, semAssinaturas: true, titulo: 'Súmula com vencedores', nota: res.concluida ? '' : 'Resultado parcial: a categoria ainda não foi concluída.' })

  async function rpc(nome: string, ok: string, pergunta: { titulo: string; texto: string; ok: string }) {
    if (!(await perguntar(pergunta))) return
    const { error } = await supabase.rpc(nome, { p_categoria: cat.id })
    if (error) return aviso.erro(error.message)
    aviso.ok(ok); await c.recarregar()
  }
  const baixar = (qual: 'venc' | 'kumite' | 'zip') => comProgresso(qual, async (av) => {
    av('Gerando…')
    if (qual === 'venc') return baixarBlob(criarPDF([await pdfVencedores()]), `Vencedores - ${base}.pdf`)
    if (qual === 'kumite') return baixarBlob(criarPDF(await paginasKumite(D.comp, cat, lutasKumite)), `${nomeArquivoKumite(cat)}.pdf`)
    const arqs: { nome: string; paginas: unknown[] }[] = []
    if (qtdLutas || res.S === 1) arqs.push({ nome: `Vencedores - ${base}.pdf`, paginas: [await pdfVencedores()] })
    if (cat.modalidade === 'kumite' && lutasKumite.length) { av('Gerando a súmula de kumitê…'); arqs.push({ nome: `${nomeArquivoKumite(cat)}.pdf`, paginas: await paginasKumite(D.comp, cat, lutasKumite) }) }
    const pasta = nomeSeguro(`Cód ${cat.codigo} - ${nomeCat(cat)} - ${MODC[cat.modalidade]} ${SEXOC[cat.sexo]}`)
    av('Montando o ZIP…'); await esperar(10)
    baixarBlob(criarZIP(arqs.map((a) => ({ nome: `${pasta}/${a.nome}`, dados: criarPDFBytes(a.paginas) }))), `${pasta}.zip`)
  })

  return (
    <section className="space-y-4 rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
      {janela}
      <Cabeca D={D} cat={cat} />
      {m?.status === 'concluida' ? <AvisoCaixa cor="verde"><b>Categoria concluída.</b> {m.koto ? `${m.koto} — ` : ''}{quando(m.concluida_em || m.atualizado_em)}</AvisoCaixa>
        : m?.reservado_por ? <AvisoCaixa cor="azul"><span className="mr-1 inline-block size-2 animate-pulse rounded-full bg-sky-500" /><b>Em andamento{m.koto ? ` no ${m.koto}` : ''}</b> — mesa aberta por {m.reservado_nome || 'um mesário'}.</AvisoCaixa>
          : <AvisoCaixa>Aguardando um koto abrir esta categoria na mesa.</AvisoCaixa>}
      {res.classificacao.length > 0 && res.concluida && (
        <div className="grid gap-2 sm:grid-cols-4">
          {res.classificacao.map((a: any, i: number) => (
            <div key={i} className={`rounded-lg p-3 text-center ${i === 0 ? 'bg-amber-50 ring-1 ring-amber-200' : i === 1 ? 'bg-stone-100' : 'bg-orange-50'}`}>
              <span className="text-xs font-bold text-stone-500">{i + 1}º</span><b className="block text-sm">{a.nome}</b><small className="text-xs text-stone-500">{a.equipe || ''}</small>
            </div>
          ))}
        </div>
      )}
      <div className="overflow-x-auto rounded-lg border border-stone-100 bg-stone-50/50 p-2 [&_svg]:h-auto [&_svg]:max-w-full" dangerouslySetInnerHTML={{ __html: Chave.svg(ch.dados, { resultados }) }} />
      {res.ordem.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500"><th className="px-3 py-2">Luta</th><th className="px-3 py-2">Fase</th><th className="px-3 py-2">AKA</th><th className="px-3 py-2">AO</th><th className="px-3 py-2">Vencedor</th></tr></thead>
            <tbody className="divide-y divide-stone-100">
              {res.ordem.map((p: any) => (
                <tr key={p.key}>
                  <td className="px-3 py-2"><span className="grid size-7 place-items-center rounded-full bg-stone-100 text-xs font-bold">{p.numero}</span></td>
                  <td className="px-3 py-2 text-stone-600">{p.fase}</td>
                  <td className="px-3 py-2"><span className="mr-1 rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">AKA</span>{p.aka ? p.aka.nome : <span className="text-stone-400">a definir</span>}</td>
                  <td className="px-3 py-2"><span className="mr-1 rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-bold text-white">AO</span>{p.ao ? p.ao.nome : <span className="text-stone-400">a definir</span>}</td>
                  <td className="px-3 py-2">{p.vencedor ? <b className={p.vencedor === 'aka' ? 'text-red-700' : 'text-blue-700'}>{(p.vencedor === 'aka' ? p.aka : p.ao).nome}</b> : <span className="text-stone-400">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="text-sm text-stone-500">Categoria com um atleta só: ele é o campeão sem lutar.</p>}
      {D.papel === 'dono' && D.comp.status === 'andamento' && (m?.reservado_por || m?.status === 'concluida') && (
        <div className="flex gap-2">
          {m?.reservado_por && m.status !== 'concluida' && <Botao variante="secundario" tamanho="sm" onClick={() => rpc('camp_liberar_categoria', 'Mesa liberada.', { titulo: 'Liberar mesa', ok: 'Liberar', texto: 'Liberar a mesa desta categoria? O koto que estava com ela perde o acesso, e outro koto pode abri-la. Os resultados já registrados ficam salvos.' })}>Liberar a mesa desta categoria</Botao>}
          {m?.status === 'concluida' && <Botao variante="secundario" tamanho="sm" onClick={() => rpc('camp_reabrir_categoria', 'Categoria reaberta.', { titulo: 'Reabrir categoria', ok: 'Reabrir', texto: 'Reabrir esta categoria para corrigir resultados? Ela volta a ficar disponível na mesa.' })}>Reabrir categoria</Botao>}
        </div>
      )}
      <div className="rounded-xl border border-stone-200 p-4">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <FolderOpen className="size-5 text-brand-600" /><h4 className="flex-1 font-semibold text-stone-800">Pasta de arquivos da categoria</h4>
          <Botao variante="secundario" tamanho="sm" icone={<FileArchive className="size-3.5" />} disabled={!(qtdLutas || res.S === 1) || !!gerando} onClick={() => baixar('zip')}>{rotulo('zip', 'Baixar a pasta (ZIP)')}</Botao>
        </div>
        <ul className="divide-y divide-stone-100 text-sm">
          <li className="flex items-center gap-3 py-2"><span className="flex-1">Súmula de {MODC[cat.modalidade]} — com vencedores{res.concluida ? '' : qtdLutas ? ' (parcial)' : ''}</span>
            <Botao variante="fantasma" tamanho="sm" disabled={!(qtdLutas || res.S === 1) || !!gerando} onClick={() => baixar('venc')}>{rotulo('venc', 'Baixar')}</Botao></li>
          {cat.modalidade === 'kumite' && <li className="flex items-center gap-3 py-2"><span className="flex-1">Súmula de kumitê — {lutasKumite.length ? `${lutasKumite.length} luta(s) registrada(s)` : 'aguardando as lutas'}</span>
            <Botao variante="fantasma" tamanho="sm" disabled={!lutasKumite.length || !!gerando} onClick={() => baixar('kumite')}>{rotulo('kumite', 'Baixar')}</Botao></li>}
        </ul>
        {cat.modalidade === 'kumite' && !lutasKumite.length && <p className="text-xs text-stone-500">A súmula de kumitê é preenchida sozinha pela mesa, luta por luta, e aparece aqui assim que a primeira luta for registrada.</p>}
      </div>
      <Etiqueta cor="cinza">{qtdLutas} luta(s) registrada(s)</Etiqueta>
    </section>
  )
}

function ModalBranco({ D, onFechar, onErro }: { D: DadosCamp; onFechar: () => void; onErro: () => void }) {
  const [n, setN] = useState('8')
  const [gerando, setGerando] = useState(false)
  async function baixar() {
    setGerando(true)
    try { baixarBlob(criarPDF([await paginaSumula(D.comp, null, Chave.vazia(+n))]), `Súmula em branco - ${n} atletas.pdf`); onFechar() }
    catch (e) { console.error(e); onErro() } finally { setGerando(false) }
  }
  return (
    <Modal aberto onFechar={onFechar} titulo="Súmula em branco"
      rodape={<><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao><Botao carregando={gerando} onClick={baixar}>Baixar PDF</Botao></>}>
      <p className="mb-3 text-sm text-stone-500">Para preencher à mão no dia da competição.</p>
      <Campo rotulo="Quantidade de atletas"><Selecao value={n} onChange={(e) => setN(e.target.value)} opcoes={['2', '4', '8', '16', '32'].map((x) => ({ valor: x, rotulo: `${x} atletas` }))} /></Campo>
    </Modal>
  )
}
