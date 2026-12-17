import { Plus, Trash2 } from 'lucide-react'
import { checar, supabase } from '../../lib/supabase'
import { useCarregar } from '../../lib/useCarregar'
import { useAcademia } from '../../contexts/Sessao'
import { CATEGORIAS_IDADE } from '../../lib/ranking'
import { Botao, Carregando, Cartao, confirmar, Entrada, Erro, Tabela, Td, useAviso } from '../../components/ui'

/** Tipos de competição e seus pontos (inscrição, ouro, prata, bronze). */
export default function Pontuacao() {
  const { academia, pode } = useAcademia()
  const aviso = useAviso()
  const { dados, carregando, erro, recarregar } = useCarregar(async () =>
    checar(await supabase.from('ranking_tipos_competicao').select('*').eq('academy_id', academia!.id).order('ordem')) as any[], [academia?.id])

  async function atualizar(t: any, campo: string, valor: string) {
    const v = campo === 'nome' ? valor : Number(valor)
    if (t[campo] === v) return
    try { checar(await supabase.from('ranking_tipos_competicao').update({ [campo]: v }).eq('id', t.id)); aviso.ok('Pontuação atualizada — o ranking é recalculado automaticamente'); recarregar() }
    catch (e) { aviso.erro(e as Error) }
  }
  async function adicionar() {
    try {
      checar(await supabase.from('ranking_tipos_competicao').insert({ academy_id: academia!.id, nome: 'Novo tipo', ordem: (dados?.length ?? 0) + 1 }))
      recarregar()
    } catch (e) { aviso.erro(e as Error) }
  }
  async function excluir(t: any) {
    if (!await confirmar(`Excluir o tipo "${t.nome}"?`)) return
    try { checar(await supabase.from('ranking_tipos_competicao').delete().eq('id', t.id)); recarregar() }
    catch { aviso.erro('Existem competições usando este tipo. Altere-as antes de excluir.') }
  }

  if (carregando) return <Carregando />
  if (erro) return <Erro msg={erro} />
  const num = 'w-20 text-center tabular-nums'

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      <Cartao titulo="Pontos por tipo de competição" className="lg:col-span-2"
        acao={pode.gerir && <Botao tamanho="sm" variante="secundario" icone={<Plus className="size-3.5" />} onClick={adicionar}>Novo tipo</Botao>}>
        <Tabela colunas={['Tipo', 'Inscrição', 'Ouro', 'Prata', 'Bronze', '']}>
          {dados!.map((t) => (
            <tr key={t.id}>
              <Td>{pode.gerir ? <Entrada className="w-56" defaultValue={t.nome} onBlur={(e) => atualizar(t, 'nome', e.target.value)} /> : <b>{t.nome}</b>}</Td>
              {['pontos_inscricao', 'pontos_ouro', 'pontos_prata', 'pontos_bronze'].map((c) => (
                <Td key={c}>{pode.gerir ? <Entrada type="number" min={0} className={num} defaultValue={t[c]} onBlur={(e) => atualizar(t, c, e.target.value)} /> : <span className="font-semibold">{t[c]}</span>}</Td>
              ))}
              <Td>{pode.gerir && <Botao tamanho="sm" variante="fantasma" onClick={() => excluir(t)}><Trash2 className="size-4" /></Botao>}</Td>
            </tr>
          ))}
        </Tabela>
        <p className="border-t border-stone-100 px-5 py-3 text-xs text-stone-500">
          Pontos do atleta = inscrição (se marcado como inscrito) + a colocação em cada modalidade. Alterar a tabela recalcula todo o ranking.
        </p>
      </Cartao>
      <Cartao titulo="Categorias de idade">
        <ul className="divide-y divide-stone-100 text-sm">
          {CATEGORIAS_IDADE.map((c) => (
            <li key={c.id} className="flex justify-between px-5 py-2"><span className="font-medium">{c.rotulo}</span><span className="text-stone-500">{c.faixa}</span></li>
          ))}
        </ul>
        <p className="border-t border-stone-100 px-5 py-3 text-xs text-stone-500">Calculadas pela data de nascimento da ficha de matrícula.</p>
      </Cartao>
    </div>
  )
}
