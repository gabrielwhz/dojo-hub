// Categorias da competição (com os atletas inscritos em cada uma).
import { useState } from 'react'
import { ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react'
import { checar, supabase } from '../../lib/supabase'
import { Botao, Modal, useAviso } from '../../components/ui'
import { usePergunta, Vazio } from '../../exames/componentes'
import { faixaIdade } from '../../shiai/comum'
import { atletasDaCat, ChipMod, ChipPcdC, comCodigos, lerLinhas, linhaDe, LinhasCategoria, SEXOC, type Cat } from './comum'
import type { CtxCamp } from './Campeonato'

export default function CampCategorias({ c }: { c: CtxCamp }) {
  const { D } = c
  const aviso = useAviso()
  const [janela, perguntar] = usePergunta()
  const [abertas, setAbertas] = useState<string[]>([])
  const [modal, setModal] = useState<Cat | 'nova' | null>(null)
  const trava = D.comp.status !== 'inscricoes'

  async function excluir(cat: Cat) {
    const n = atletasDaCat(D, cat.id).length
    if (!(await perguntar({ titulo: 'Excluir categoria', ok: 'Excluir', perigo: true,
      texto: <>Excluir a categoria <b>{cat.nome}</b>?{n ? ` Os ${n} atleta(s) inscritos nela continuam cadastrados, mas ficam sem essa categoria.` : ''}{D.chaves[cat.id] ? ' A chave sorteada também será apagada.' : ''}</> }))) return
    const { error } = await supabase.from('camp_categorias').delete().eq('id', cat.id)
    if (error) return aviso.erro(error.message)
    aviso.ok('Categoria excluída.'); await c.recarregar()
  }
  const todasAbertas = D.cats.length > 0 && D.cats.every((x) => abertas.includes(x.id))

  return (
    <div className="space-y-4">
      {janela}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="text-xl font-bold text-stone-900">Categorias</h2><p className="text-sm text-stone-500">{D.cats.length} categoria(s). Clique em uma categoria para ver os atletas inscritos nela.</p></div>
        <div className="flex gap-2">
          {D.cats.length > 0 && <Botao variante="secundario" onClick={() => setAbertas(todasAbertas ? [] : D.cats.map((x) => x.id))}>{todasAbertas ? 'Recolher todas' : 'Mostrar atletas de todas'}</Botao>}
          {!trava && <Botao icone={<Plus className="size-4" />} onClick={() => setModal('nova')}>Adicionar categorias</Botao>}
        </div>
      </div>
      {!D.cats.length ? <Vazio titulo="Nenhuma categoria ainda">Adicione as categorias para os professores poderem inscrever os atletas.</Vazio> : (
        <div className="space-y-2">
          {D.cats.map((cat) => {
            const l = atletasDaCat(D, cat.id)
            const aberta = abertas.includes(cat.id)
            return (
              <section key={cat.id} className="rounded-xl border border-stone-200 bg-white shadow-sm">
                <div className="flex flex-wrap items-center gap-3 p-3">
                  <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => setAbertas(aberta ? abertas.filter((x) => x !== cat.id) : [...abertas, cat.id])}>
                    <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-brand-50 font-bold text-brand-800" title="Código">{cat.codigo ?? ''}</span>
                    <span className="min-w-0">
                      <b className="block text-stone-900">{cat.nome}</b>
                      <span className="flex flex-wrap items-center gap-1.5 text-xs text-stone-500"><ChipMod m={cat.modalidade} />{cat.pcd && <ChipPcdC />}{SEXOC[cat.sexo]} — {faixaIdade(cat)}{cat.faixas ? ` — ${cat.faixas}` : ''}</span>
                    </span>
                    <span className="ml-auto inline-flex items-center gap-1 text-sm text-stone-500"><ChevronRight className={`size-4 transition ${aberta ? 'rotate-90' : ''}`} />{l.length} atleta(s)</span>
                  </button>
                  {!trava && (
                    <div className="flex gap-1">
                      <Botao variante="fantasma" tamanho="sm" icone={<Pencil className="size-3.5" />} onClick={() => setModal(cat)}>Editar</Botao>
                      <Botao variante="fantasma" tamanho="sm" icone={<Trash2 className="size-3.5" />} className="!text-red-600" onClick={() => excluir(cat)}>Excluir</Botao>
                    </div>
                  )}
                </div>
                {aberta && (
                  <div className="border-t border-stone-100 p-3">
                    {!l.length ? <p className="text-sm text-stone-500">Nenhum atleta inscrito nesta categoria.</p> : (
                      <table className="w-full text-sm">
                        <thead><tr className="text-left text-xs uppercase tracking-wide text-stone-500"><th className="px-2 py-1">Nome</th><th className="px-2 py-1">Idade</th><th className="px-2 py-1">Faixa</th><th className="px-2 py-1">Equipe</th><th className="px-2 py-1">Cadastrado por</th></tr></thead>
                        <tbody className="divide-y divide-stone-100">
                          {l.map((a) => (
                            <tr key={a.id}><td className="px-2 py-1.5"><b>{a.nome}</b> {a.pcd && <ChipPcdC />}{a.pcd && a.pcd_descricao && <div className="text-xs text-stone-500">{a.pcd_descricao}</div>}</td>
                              <td className="px-2 py-1.5">{a.idade ?? ''}</td><td className="px-2 py-1.5">{a.graduacao || ''}</td><td className="px-2 py-1.5">{a.equipe || ''}</td>
                              <td className="px-2 py-1.5 text-stone-500">{a.created_by === D.me ? 'Você' : a.cadastrado_por_nome || ''}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                )}
              </section>
            )
          })}
        </div>
      )}
      {modal && <ModalCategorias c={c} cat={modal === 'nova' ? null : modal} onFechar={() => setModal(null)} />}
    </div>
  )
}

function ModalCategorias({ c, cat, onFechar }: { c: CtxCamp; cat: Cat | null; onFechar: () => void }) {
  const { D } = c
  const aviso = useAviso()
  const [linhas, setLinhas] = useState([linhaDe(cat ?? { modalidade: 'kata', sexo: 'M' })])
  const [salvando, setSalvando] = useState(false)
  async function salvar() {
    let lista
    try { lista = lerLinhas(linhas) } catch (e) { return aviso.erro(e as Error) }
    if (!lista.length) return aviso.erro('Preencha pelo menos uma categoria.')
    setSalvando(true)
    try {
      if (cat) {
        const { id: _x, ...row } = lista[0]
        if (row.codigo == null) row.codigo = cat.codigo
        const igual = D.cats.find((x) => x.id !== cat.id && x.codigo === row.codigo)
        if (igual) throw new Error(`O código ${row.codigo} já é da categoria "${igual.nome}".`)
        checar(await supabase.from('camp_categorias').update(row).eq('id', cat.id))
        aviso.ok('Categoria atualizada.')
      } else {
        const igual = lista.map((n: any) => D.cats.find((x) => n.codigo != null && x.codigo === n.codigo)).find(Boolean)
        if (igual) throw new Error(`O código ${igual.codigo} já é da categoria "${igual.nome}".`)
        const rows = comCodigos(lista, D.cats.map((x) => x.codigo || 0)).map(({ id: _x, ...r }) => ({ ...r, competicao_id: D.comp.id }))
        checar(await supabase.from('camp_categorias').insert(rows))
        aviso.ok(`${rows.length} categoria(s) adicionada(s).`)
      }
      await c.recarregar(); onFechar()
    } catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }
  return (
    <Modal aberto onFechar={onFechar} titulo={cat ? 'Editar categoria' : 'Adicionar categorias'} largura="max-w-4xl"
      rodape={<><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao><Botao carregando={salvando} onClick={salvar}>{cat ? 'Salvar alterações' : 'Salvar categorias'}</Botao></>}>
      <LinhasCategoria linhas={linhas} onChange={setLinhas} minimo={1} adicionar={!cat} />
      {!cat && <p className="mt-2 text-xs text-stone-500">Deixe o código em branco para numerar automaticamente. Cada nova categoria copia a modalidade e o sexo da anterior.</p>}
    </Modal>
  )
}
