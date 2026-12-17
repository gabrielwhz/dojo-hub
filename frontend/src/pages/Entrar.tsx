import { FormEvent, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { supabase, traduzirErro } from '../lib/supabase'
import { urlBase } from '../lib/urls'
import { useAuth } from '../contexts/Sessao'
import { Botao, Campo, Entrada, Erro } from '../components/ui'
import { Marca } from '../components/Marca'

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
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <div className="relative hidden overflow-hidden bg-brand-900 text-white lg:flex lg:flex-col lg:justify-between lg:p-12">
        <Marca tamanho="lg" />
        <div>
          <Mural />
          <h2 className="mt-12 max-w-lg text-[34px] font-semibold leading-[1.15] tracking-[-0.02em]">A secretaria da sua academia de karatê, do contrato à faixa preta.</h2>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed text-brand-200">Matrícula online com assinatura digital, mensalidades por boleto e Pix, exames de faixa, campeonatos e ranking, para um ou vários dojôs.</p>
        </div>
        <p className="text-[13px] text-brand-300">Feito para senseis e equipes de academias.</p>
      </div>

      <div className="flex items-center justify-center p-6">
        <form onSubmit={enviar} className="w-full max-w-sm space-y-4">
          <Marca invertida className="mb-8 text-stone-900 lg:hidden" />
          <div>
            <h1 className="text-2xl font-semibold tracking-[-0.01em]">
              {modo === 'entrar' ? 'Entrar' : modo === 'cadastrar' ? 'Criar conta' : 'Recuperar senha'}
            </h1>
            <p className="mt-1 text-sm text-stone-500">
              {modo === 'cadastrar' ? 'Depois você cria a sua academia.' : 'Use o e-mail e a senha da sua conta.'}
            </p>
          </div>
          {erro && <Erro msg={erro} />}
          {info && <div role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{info}</div>}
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
          <div className="flex justify-between pt-1 text-sm">
            {modo === 'entrar'
              ? <button type="button" className="font-medium text-brand-600 hover:underline" onClick={() => setModo('cadastrar')}>Criar conta</button>
              : <button type="button" className="font-medium text-brand-600 hover:underline" onClick={() => setModo('entrar')}>Já tenho conta</button>}
            {modo === 'entrar' && <button type="button" className="text-stone-500 hover:underline" onClick={() => setModo('recuperar')}>Esqueci a senha</button>}
          </div>
        </form>
      </div>
    </div>
  )
}

/** Fileiras de plaquetas do dojô (nafudakake), em tons de índigo, com a cor de cada faixa no topo. */
function Mural() {
  const faixas = ['#F5F5F5', '#F2C94C', '#F2994A', '#3FA34D', '#3FA34D', '#7B4BB7', '#7A4A2A', '#7A4A2A', '#111111', '#111111', '#111111', '#F2C94C', '#F5F5F5', '#F2994A']
  return (
    <div aria-hidden className="flex gap-2">
      {faixas.map((c, i) => (
        <span key={i} className="flex h-36 w-8 flex-col overflow-hidden rounded-[2px] bg-white/[.07] ring-1 ring-white/10" style={{ height: `${8 + ((i * 7) % 4)}rem` }}>
          <span className="h-1.5 w-full" style={{ background: c }} />
        </span>
      ))}
    </div>
  )
}
