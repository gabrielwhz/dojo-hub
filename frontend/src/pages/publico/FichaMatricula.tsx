import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { CheckCircle2 } from 'lucide-react'
import { checar, supabase, urlPublicaLogo } from '../../lib/supabase'
import { useCarregar } from '../../lib/useCarregar'
import FormularioFicha from '../../components/FormularioFicha'
import { Botao, Carregando } from '../../components/ui'

/** Página PÚBLICA (sem login): /matricula/<token do dojô> */
export default function FichaMatricula() {
  const { token } = useParams()
  const [protocolo, setProtocolo] = useState<string | null>(null)
  const { dados: dojo, carregando } = useCarregar(async () => {
    const r = checar(await supabase.rpc('dojo_publico', { p_token: token })) as any[]
    return r?.[0] ?? null
  }, [token])

  if (carregando) return <Carregando />
  if (!dojo) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6 text-center">
        <div>
          <h1 className="text-xl font-semibold">Link de matrícula indisponível</h1>
          <p className="mt-2 text-sm text-stone-500">Este link foi desativado ou não existe. Fale com a academia.</p>
        </div>
      </div>
    )
  }
  const logo = urlPublicaLogo(dojo.academia_logo)

  return (
    <div className="min-h-screen bg-brand-50">
      <header className="bg-brand-900 text-white">
        <div className="mx-auto flex max-w-3xl items-center gap-4 px-5 py-6">
          {logo ? <img src={logo} className="size-14 rounded-xl bg-white object-contain p-1" /> :
            <div className="flex size-14 items-center justify-center rounded-xl bg-brand-600"><div className="size-6 rounded-full bg-white" /></div>}
          <div>
            <p className="text-sm text-brand-200">Ficha de matrícula</p>
            <h1 className="text-xl font-bold">{dojo.academia_nome}</h1>
            <p className="text-sm text-brand-100">{dojo.dojo_nome}{dojo.cidade ? ` · ${dojo.cidade}/${dojo.uf ?? ''}` : ''}</p>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-5 py-8">
        {protocolo ? (
          <div className="rounded-2xl border border-emerald-200 bg-white p-8 text-center shadow-sm">
            <CheckCircle2 className="mx-auto size-14 text-emerald-600" />
            <h2 className="mt-4 text-2xl font-bold">Ficha enviada!</h2>
            <p className="mx-auto mt-2 max-w-md text-stone-600">
              A academia vai revisar os dados e enviar o <b>contrato para assinatura digital</b> pelo WhatsApp do responsável.
              Na assinatura serão pedidas uma selfie e uma foto do documento.
            </p>
            <p className="mt-4 text-xs text-stone-400">Protocolo: {protocolo.slice(0, 8).toUpperCase()}</p>
            <Botao variante="secundario" className="mt-6" onClick={() => setProtocolo(null)}>Matricular outro aluno (ex.: irmão)</Botao>
          </div>
        ) : (
          <FormularioFicha
            onEnviar={async ({ aluno, responsavel }) => {
              const id = checar(await supabase.rpc('enviar_ficha_matricula', {
                p_token: token, p_aluno: aluno, p_responsavel: responsavel, p_aceite_termos: true,
              })) as string
              setProtocolo(id)
              window.scrollTo({ top: 0, behavior: 'smooth' })
            }}
          />
        )}
      </main>
    </div>
  )
}
