import { FormEvent, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { supabase, traduzirErro } from '../lib/supabase'
import { urlBase } from '../lib/urls'
import { useAuth } from '../contexts/Sessao'
import { Botao, Campo, Entrada, Erro } from '../components/ui'

type Modo = 'entrar' | 'cadastrar' | 'recuperar'

export default function Entrar() {
  const { sessao } = useAuth()
  const [params] = useSearchParams()
  const [modo, setModo] = useState<Modo>('entrar')
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [nome, setNome] = useState('')
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)

  if (sessao) return <Navigate to={params.get('voltar') || '/'} replace />

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setErro(null); setInfo(null); setCarregando(true)
    try {
      if (modo === 'entrar') {
        const { error } = await supabase.auth.signInWithPassword({ email, password: senha })
        if (error) throw error
      } else if (modo === 'cadastrar') {
        const { data, error } = await supabase.auth.signUp({
          email, password: senha,
          options: { data: { nome }, emailRedirectTo: urlBase() },
        })
        if (error) throw error
        if (!data.session) setInfo('Conta criada! Enviamos um link de confirmação para o seu e-mail.')
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: urlBase() })
        if (error) throw error
        setInfo('Se o e-mail estiver cadastrado, você receberá um link para redefinir a senha.')
      }
    } catch (e) {
      setErro(traduzirErro((e as Error).message))
    } finally {
      setCarregando(false)
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-brand-900 lg:block">
        <div className="absolute -right-24 -top-24 size-96 rounded-full bg-brand-500/40 blur-3xl" />
        <div className="absolute -bottom-32 -left-16 size-96 rounded-full bg-brand-100/10 blur-3xl" />
        <div className="relative flex h-full flex-col justify-between p-12 text-white">
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-lg bg-brand-600"><div className="size-4 rounded-full bg-brand-100" /></div>
            <span className="text-xl font-bold">Dojô</span>
          </div>
          <div>
            <h2 className="text-4xl font-bold leading-tight">Sua academia de karatê<br />organizada em um só lugar.</h2>
            <p className="mt-4 max-w-md text-brand-100/80">Matrículas online com assinatura digital, mensalidades com boleto e cobrança no WhatsApp, controle de cada dojô e ranking de competições.</p>
          </div>
          <p className="text-sm text-brand-300">Oss! 🥋</p>
        </div>
      </div>

      <div className="flex items-center justify-center p-6">
        <form onSubmit={enviar} className="w-full max-w-sm space-y-4">
          <div>
            <h1 className="text-2xl font-bold">
              {modo === 'entrar' ? 'Entrar' : modo === 'cadastrar' ? 'Criar conta' : 'Recuperar senha'}
            </h1>
            <p className="mt-1 text-sm text-stone-500">
              {modo === 'cadastrar' ? 'Depois você cria a sua academia.' : 'Acesse o painel da sua academia.'}
            </p>
          </div>
          {erro && <Erro msg={erro} />}
          {info && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{info}</div>}
          {modo === 'cadastrar' && (
            <Campo rotulo="Seu nome"><Entrada value={nome} onChange={(e) => setNome(e.target.value)} required /></Campo>
          )}
          <Campo rotulo="E-mail"><Entrada type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></Campo>
          {modo !== 'recuperar' && (
            <Campo rotulo="Senha"><Entrada type="password" value={senha} onChange={(e) => setSenha(e.target.value)} required minLength={6}
              autoComplete={modo === 'entrar' ? 'current-password' : 'new-password'} /></Campo>
          )}
          <Botao type="submit" carregando={carregando} className="w-full">
            {modo === 'entrar' ? 'Entrar' : modo === 'cadastrar' ? 'Criar conta' : 'Enviar link'}
          </Botao>
          <div className="flex justify-between text-sm">
            {modo === 'entrar'
              ? <button type="button" className="text-brand-600 hover:underline" onClick={() => setModo('cadastrar')}>Criar conta</button>
              : <button type="button" className="text-brand-600 hover:underline" onClick={() => setModo('entrar')}>Já tenho conta</button>}
            {modo === 'entrar' && <button type="button" className="text-stone-500 hover:underline" onClick={() => setModo('recuperar')}>Esqueci a senha</button>}
          </div>
        </form>
      </div>
    </div>
  )
}
