// Aba "Exame": regra da média, professores (da equipe da academia), ajustes e excluir.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, Save, Trash2 } from 'lucide-react'
import { checar, supabase } from '../../lib/supabase'
import { Avatar, Botao, Etiqueta, useAviso } from '../../components/ui'
import { usePergunta } from '../../exames/componentes'
import { fmtDataLonga, regraTexto } from '../../exames/util'
import FormExame, { lerFormExame, valoresIniciais } from './FormExame'
import type { CtxExame } from './Exame'

type Pessoa = { user_id: string; nome: string; email: string; papel_academia: string; no_exame: boolean }
const PAPEL: Record<string, string> = { dono: 'Dono', admin: 'Administrador', professor: 'Professor' }

export default function AbaExame({ c }: { c: CtxExame }) {
  const { X } = c
  const aviso = useAviso()
  const nav = useNavigate()
  const [janela, perguntar] = usePergunta()
  const [equipe, setEquipe] = useState<Pessoa[]>([])
  const [v, setV] = useState(valoresIniciais(X.ex))
  const [ocupado, setOcupado] = useState('')
  const nAtl = (uid: string) => X.atletas.filter((a) => a.created_by === uid).length

  useEffect(() => {
    supabase.rpc('exame_equipe_disponivel', { p_exame: X.ex.id }).then((r) => setEquipe((r.data ?? []) as Pessoa[]))
  }, [X.ex.id, X.membros.length])
  useEffect(() => { setV(valoresIniciais(X.ex)) }, [X.ex])

  const fora = equipe.filter((p) => !X.membros.some((m) => m.user_id === p.user_id))

  async function chamar(p: Pessoa) {
    setOcupado(p.user_id)
    try {
      const nome = checar(await supabase.rpc('exame_adicionar_membro', { p_exame: X.ex.id, p_user: p.user_id })) as string
      aviso.ok(`${nome} agora faz parte do exame.`)
      await c.atualizar()
    } catch (e) { aviso.erro(e as Error) } finally { setOcupado('') }
  }
  async function remover(uid: string) {
    const m = X.membros.find((x) => x.user_id === uid)
    if (!m) return
    const mesas = X.mesas.filter((x) => x.examinador_id === uid).length
    if (!(await perguntar({ titulo: 'Remover professor', ok: 'Remover', perigo: true,
      texto: <>Remover <b>{m.nome || m.email}</b> do exame? Os atletas que ele cadastrou continuam.{mesas ? ` Ele é avaliador em ${mesas} grupo(s), que ficam sem professor avaliador.` : ''}</> }))) return
    try {
      if (mesas) checar(await supabase.from('exame_mesas').update({ examinador_id: null }).eq('exame_id', X.ex.id).eq('examinador_id', uid))
      checar(await supabase.from('exame_membros').delete().eq('exame_id', X.ex.id).eq('user_id', uid))
      aviso.ok('Professor removido.')
      await c.atualizar()
    } catch (e) { aviso.erro(e as Error) }
  }
  async function salvar() {
    let dados
    try { dados = lerFormExame(v) } catch (e) { return aviso.erro(e as Error) }
    setOcupado('salvar')
    try { checar(await supabase.from('exames').update(dados).eq('id', X.ex.id)); aviso.ok('Ajustes salvos.'); await c.atualizar() }
    catch (e) { aviso.erro(e as Error) } finally { setOcupado('') }
  }
  async function excluir() {
    if (!(await perguntar({ titulo: 'Excluir exame', ok: 'Excluir', perigo: true, senha: true,
      texto: <>Excluir o exame <b>{X.ex.nome}</b> com atletas, baterias, notas e resultados? Não dá para desfazer. (As faixas já passadas para a ficha dos alunos continuam no histórico deles.)</> }))) return
    const { error } = await supabase.from('exames').delete().eq('id', X.ex.id)
    if (error) return aviso.erro(error.message)
    c.avisar(); nav('/exames')
  }
  async function sair() {
    if (!(await perguntar({ titulo: 'Sair do exame', texto: 'Sair deste exame? Você deixa de ver este exame. Os atletas que você cadastrou continuam nele.', ok: 'Sair', perigo: true }))) return
    const { error } = await supabase.from('exame_membros').delete().eq('exame_id', X.ex.id).eq('user_id', X.me)
    if (error) return aviso.erro(error.message)
    c.avisar(); nav('/exames')
  }

  const ehMembroNormal = !X.mestre && X.membros.some((m) => m.user_id === X.me && m.papel !== 'mestre')
  return (
    <div className="space-y-5">
      {janela}
      <div><h2 className="text-xl font-bold text-stone-900">{X.ex.nome}</h2><p className="text-sm text-stone-500">{[X.ex.data ? fmtDataLonga(X.ex.data) : 'Data a definir', X.ex.local].filter(Boolean).join(' · ')}</p></div>
      <div className="rounded-xl border border-brand-200 bg-brand-50/60 p-4"><b className="text-sm text-brand-900">Regra da média</b><p className="text-sm text-brand-900">{regraTexto(X.ex)}</p></div>

      <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
        <h3 className="mb-2 font-semibold text-stone-800">Professores ({X.membros.length})</h3>
        <ul className="divide-y divide-stone-100">
          {X.membros.map((m) => (
            <li key={m.user_id} className="flex items-center gap-3 py-2.5">
              <Avatar nome={m.nome || m.email || '?'} tamanho="sm" />
              <div className="min-w-0 flex-1">
                <b className="text-sm">{m.nome || 'Sem nome'}</b>{m.user_id === X.me && <span className="text-sm text-stone-400"> (você)</span>}
                <div className="flex flex-wrap gap-x-3 text-xs text-stone-500"><span>{m.email}</span><span>{nAtl(m.user_id)} atleta(s)</span></div>
              </div>
              {m.papel === 'mestre' ? <Etiqueta cor="amarelo">Mestre</Etiqueta>
                : X.mestre && <button className="text-xs font-medium text-red-600 hover:underline" onClick={() => remover(m.user_id)}>Remover</button>}
            </li>
          ))}
        </ul>
        {X.mestre && (
          <div className="mt-4 border-t border-stone-100 pt-4">
            <h4 className="text-sm font-semibold text-stone-700">Chamar professores da academia</h4>
            <p className="mb-2 text-xs text-stone-500">Professores do exame cadastram os próprios alunos e lançam as notas das baterias em que forem avaliadores. Para aparecer aqui, a pessoa precisa estar na equipe da academia (Configurações → Equipe).</p>
            {!fora.length ? <p className="text-sm text-stone-400">Todos os professores da academia já estão no exame.</p> : (
              <ul className="divide-y divide-stone-100">
                {fora.map((p) => (
                  <li key={p.user_id} className="flex items-center gap-3 py-2">
                    <Avatar nome={p.nome} tamanho="sm" />
                    <div className="min-w-0 flex-1"><b className="text-sm">{p.nome}</b><div className="text-xs text-stone-500">{p.email} · {PAPEL[p.papel_academia] ?? p.papel_academia}</div></div>
                    <Botao variante="secundario" tamanho="sm" icone={<Plus className="size-3.5" />} carregando={ocupado === p.user_id} onClick={() => chamar(p)}>Chamar</Botao>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {X.mestre ? (
        <>
          <section className="space-y-4 rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
            <h3 className="font-semibold text-stone-800">Ajustes do exame</h3>
            <FormExame v={v} onChange={setV} />
            <Botao icone={<Save className="size-4" />} carregando={ocupado === 'salvar'} onClick={salvar}>Salvar ajustes</Botao>
            <p className="text-xs text-stone-500">Se mudar a regra da média, os resultados das baterias já finalizadas são recalculados sozinhos.</p>
          </section>
          <section className="rounded-xl border border-red-200 bg-white p-5">
            <h3 className="font-semibold text-red-800">Excluir exame</h3>
            <p className="mb-3 text-sm text-stone-600">Apaga o exame com atletas, baterias, notas e resultados. Não dá para desfazer.</p>
            <Botao variante="perigo" icone={<Trash2 className="size-4" />} onClick={excluir}>Excluir este exame</Botao>
          </section>
        </>
      ) : ehMembroNormal && (
        <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
          <h3 className="font-semibold text-stone-800">Sair do exame</h3>
          <p className="mb-3 text-sm text-stone-600">Você deixa de ver este exame. Os atletas que você cadastrou continuam nele.</p>
          <Botao variante="secundario" onClick={sair}>Sair do exame</Botao>
        </section>
      )}
    </div>
  )
}
