import { FormEvent, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { checar, supabase } from '../lib/supabase'
import { useAcademia, useAuth } from '../contexts/Sessao'
import { Botao, Campo, Entrada, Erro } from '../components/ui'

export default function CriarAcademia() {
  const { recarregar, trocarAcademia, academias } = useAcademia()
  const { sair } = useAuth()
  const nav = useNavigate()
  const [nome, setNome] = useState('')
  const [primeiroDojo, setPrimeiroDojo] = useState('')
  const [cidade, setCidade] = useState('')
  const [uf, setUf] = useState('')
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  async function criar(e: FormEvent) {
    e.preventDefault()
    setCarregando(true); setErro(null)
    try {
      const id = checar(await supabase.rpc('criar_academia', { p_nome: nome })) as string
      if (primeiroDojo.trim()) {
        const slug = primeiroDojo.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
        checar(await supabase.from('dojos').insert({ academy_id: id, nome: primeiroDojo.trim(), slug: slug || 'principal', cidade, uf: uf.toUpperCase() || null }))
      }
      trocarAcademia(id)
      await recarregar()
      nav('/')
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setCarregando(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-brand-50 p-6">
      <form onSubmit={criar} className="w-full max-w-md space-y-5 rounded-2xl border border-stone-200 bg-white p-8 shadow-sm">
        <div>
          <div className="mb-4 flex size-11 items-center justify-center rounded-xl bg-brand-600"><div className="size-5 rounded-full bg-white" /></div>
          <h1 className="text-2xl font-bold">Crie a sua academia</h1>
          <p className="mt-1 text-sm text-stone-500">Você será o dono e poderá convidar professores e a equipe financeira depois.</p>
        </div>
        {erro && <Erro msg={erro} />}
        <Campo rotulo="Nome da academia"><Entrada value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Academia Bushido de Karatê" required minLength={3} /></Campo>
        <div className="rounded-lg bg-stone-50 p-4">
          <p className="mb-3 text-sm font-medium text-stone-700">Primeiro dojô (local de treino) <span className="font-normal text-stone-500">— opcional</span></p>
          <div className="space-y-3">
            <Entrada value={primeiroDojo} onChange={(e) => setPrimeiroDojo(e.target.value)} placeholder="Ex.: Dojô Centro" />
            <div className="grid grid-cols-[1fr_80px] gap-2">
              <Entrada value={cidade} onChange={(e) => setCidade(e.target.value)} placeholder="Cidade" />
              <Entrada value={uf} onChange={(e) => setUf(e.target.value.slice(0, 2))} placeholder="UF" />
            </div>
          </div>
        </div>
        <Botao type="submit" carregando={carregando} className="w-full">Criar academia</Botao>
        <div className="text-center text-sm">
          {academias.length > 0
            ? <button type="button" onClick={() => nav('/')} className="text-stone-500 hover:underline">Voltar ao painel</button>
            : <button type="button" onClick={sair} className="text-stone-500 hover:underline">Sair</button>}
        </div>
      </form>
    </div>
  )
}
