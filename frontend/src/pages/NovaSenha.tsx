import { FormEvent, useState } from 'react'
import { SimboloMarca } from '../components/Marca'
import { supabase, traduzirErro } from '../lib/supabase'
import { useAuth } from '../contexts/Sessao'
import { Botao, Campo, Entrada, Erro } from '../components/ui'

/** Aparece quando a pessoa abre o link de "esqueci a senha" recebido por e-mail. */
export default function NovaSenha() {
  const { fimRecuperacao } = useAuth()
  const [senha, setSenha] = useState('')
  const [confirma, setConfirma] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  async function salvar(e: FormEvent) {
    e.preventDefault()
    if (senha !== confirma) return setErro('As senhas não conferem.')
    setSalvando(true); setErro(null)
    const { error } = await supabase.auth.updateUser({ password: senha })
    setSalvando(false)
    if (error) return setErro(traduzirErro(error.message))
    window.history.replaceState(null, '', window.location.pathname + '#/')
    fimRecuperacao()
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-stone-50 p-6">
      <form onSubmit={salvar} className="w-full max-w-sm space-y-4 rounded-lg border border-stone-200 bg-white p-8">
        <SimboloMarca invertida className="mb-5 size-10" />
        <h1 className="text-2xl font-semibold">Criar nova senha</h1>
        {erro && <Erro msg={erro} />}
        <Campo rotulo="Nova senha"><Entrada type="password" minLength={6} required value={senha} onChange={(e) => setSenha(e.target.value)} /></Campo>
        <Campo rotulo="Repita a nova senha"><Entrada type="password" minLength={6} required value={confirma} onChange={(e) => setConfirma(e.target.value)} /></Campo>
        <Botao type="submit" carregando={salvando} className="w-full">Salvar e entrar</Botao>
      </form>
    </div>
  )
}
