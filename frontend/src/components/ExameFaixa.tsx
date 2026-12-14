// Exame de faixa em lote: registra a graduação de vários alunos de uma vez
// (mesma data e examinador), sugerindo a próxima faixa de cada um.
import { useMemo, useState } from 'react'
import { Award, Search } from 'lucide-react'
import { checar, supabase } from '../lib/supabase'
import { hojeISO } from '../lib/formato'
import { useAcademia } from '../contexts/Sessao'
import { Faixa, Faixinha, proximaFaixa } from './Graduacoes'
import { AreaTexto, Botao, Campo, Entrada, Modal, Selecao, useAviso } from './ui'

type AlunoExame = { id: string; nome: string; idade: number; dojo_nome: string; graduacao_id: string | null; graduacao_nome: string | null; graduacao_cor: string | null }

export default function ModalExameFaixa({ alunos, faixas, onFechar, onSalvo }: {
  alunos: AlunoExame[]; faixas: Faixa[]; onFechar: () => void; onSalvo: () => void
}) {
  const { academia } = useAcademia()
  const aviso = useAviso()
  const [dataExame, setDataExame] = useState(hojeISO())
  const [examinador, setExaminador] = useState('')
  const [observacao, setObservacao] = useState('')
  const [busca, setBusca] = useState('')
  const [marcados, setMarcados] = useState<Record<string, string>>({})   // aluno_id → nova faixa
  const [salvando, setSalvando] = useState(false)

  const lista = useMemo(() => alunos.filter((a) => a.nome.toLowerCase().includes(busca.toLowerCase())), [alunos, busca])
  const qtd = Object.keys(marcados).length
  const opcoes = [...faixas].filter((f) => f.ativo !== false).sort((a, b) => a.ordem - b.ordem).map((f) => ({ valor: f.id, rotulo: f.nome }))

  function alternar(a: AlunoExame, marcar: boolean) {
    setMarcados((m) => {
      const n = { ...m }
      if (marcar) n[a.id] = proximaFaixa(faixas, a.graduacao_id)?.id ?? ''
      else delete n[a.id]
      return n
    })
  }

  async function salvar() {
    if (qtd === 0) return aviso.erro('Marque pelo menos um aluno')
    if (dataExame > hojeISO()) return aviso.erro('A data do exame não pode ser no futuro')
    setSalvando(true)
    try {
      const n = checar(await supabase.rpc('registrar_exame_faixa', {
        p_academy: academia!.id, p_data: dataExame, p_examinador: examinador || null, p_observacao: observacao || null,
        p_itens: Object.entries(marcados).map(([aluno_id, graduacao_id]) => ({ aluno_id, graduacao_id })),
      })) as number
      aviso.ok(`${n} graduação(ões) registrada(s)! 🥋`)
      onSalvo()
    } catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }

  return (
    <Modal aberto onFechar={onFechar} titulo="Exame de faixa" largura="max-w-3xl"
      rodape={<>
        <span className="mr-auto text-sm text-stone-500">{qtd} aluno(s) selecionado(s)</span>
        <Botao variante="secundario" onClick={onFechar}>Cancelar</Botao>
        <Botao icone={<Award className="size-4" />} carregando={salvando} disabled={qtd === 0} onClick={salvar}>Registrar graduações</Botao>
      </>}>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Campo rotulo="Data do exame"><Entrada type="date" max={hojeISO()} value={dataExame} onChange={(e) => setDataExame(e.target.value)} /></Campo>
        <Campo rotulo="Examinador (opcional)"><Entrada value={examinador} onChange={(e) => setExaminador(e.target.value)} placeholder="Ex.: Sensei Carlos" /></Campo>
        <Campo rotulo="Observação (opcional)"><AreaTexto rows={1} value={observacao} onChange={(e) => setObservacao(e.target.value)} placeholder="Ex.: Exame de dezembro" /></Campo>
      </div>
      <div className="relative mb-2">
        <Search className="absolute left-3 top-2.5 size-4 text-stone-400" />
        <Entrada className="pl-9" placeholder="Buscar aluno" value={busca} onChange={(e) => setBusca(e.target.value)} />
      </div>
      <p className="mb-2 text-xs text-stone-500">Marque quem foi aprovado. A próxima faixa já vem sugerida, mas dá para trocar.</p>
      <ul className="max-h-[45vh] divide-y divide-stone-100 overflow-y-auto rounded-lg border border-stone-200">
        {lista.length === 0 && <li className="px-4 py-8 text-center text-sm text-stone-500">Nenhum aluno ativo.</li>}
        {lista.map((a) => {
          const marcado = a.id in marcados
          return (
            <li key={a.id} className={`flex flex-wrap items-center gap-3 px-3 py-2 ${marcado ? 'bg-brand-50/60' : ''}`}>
              <input type="checkbox" className="size-4 accent-brand-600" checked={marcado} onChange={(e) => alternar(a, e.target.checked)} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{a.nome}</p>
                <p className="flex items-center gap-1.5 text-xs text-stone-500">
                  {a.idade} anos · {a.dojo_nome} · <Faixinha cor={a.graduacao_cor} /> {a.graduacao_nome ?? 'sem faixa'}
                </p>
              </div>
              {marcado && (
                <span className="flex items-center gap-2 text-xs text-stone-500">
                  nova faixa:
                  <Selecao className="w-44 py-1 text-xs" value={marcados[a.id]} onChange={(e) => setMarcados({ ...marcados, [a.id]: e.target.value })} opcoes={opcoes} />
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </Modal>
  )
}
