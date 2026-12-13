// =============================================================================
// FICHA DE MATRÍCULA ONLINE — página pública (sem login): #/matricula/<token>
// =============================================================================
// Se a academia usa "assinatura na ficha" (padrão), são 3 etapas:
//   1. Dados        → aluno, endereço, responsável e autorização LGPD
//   2. Contrato     → escolhe o plano e lê o contrato já preenchido
//   3. Assinatura   → assina no quadro + selfie e envia
// Se não usa, é só a etapa 1 (o contrato é enviado depois pela academia).
// =============================================================================
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { ArrowLeft, Check, CheckCircle2, FileText, PenLine, User } from 'lucide-react'
import { checar, supabase, urlPublicaLogo } from '../../lib/supabase'
import { useCarregar } from '../../lib/useCarregar'
import { reais } from '../../lib/formato'
import { contratoParaHtml } from '../../lib/contrato'
import FormularioFicha, { DadosFicha } from '../../components/FormularioFicha'
import QuadroAssinatura from '../../components/QuadroAssinatura'
import CapturaSelfie from '../../components/CapturaSelfie'
import { Botao, Carregando, Erro } from '../../components/ui'

type Dojo = {
  academia_nome: string; academia_logo: string | null; dojo_nome: string; cidade: string | null; uf: string | null
  assinatura_na_ficha: boolean; exigir_selfie: boolean; dia_vencimento: number
  planos: { id: string; nome: string; valor_mensal: number; taxa_matricula: number }[]
}

export default function FichaMatricula() {
  const { token } = useParams()
  const [etapa, setEtapa] = useState(1)
  const [ficha, setFicha] = useState<DadosFicha | null>(null)
  const [plano, setPlano] = useState('')
  const [protocolo, setProtocolo] = useState<string | null>(null)

  const { dados: dojo, carregando } = useCarregar(async () => {
    const r = checar(await supabase.rpc('dojo_publico', { p_token: token })) as Dojo[]
    return r?.[0] ?? null
  }, [token])

  useEffect(() => { window.scrollTo({ top: 0, behavior: 'smooth' }) }, [etapa, protocolo])
  useEffect(() => { if (dojo?.planos.length === 1) setPlano(dojo.planos[0].id) }, [dojo])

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
  const comAssinatura = dojo.assinatura_na_ficha

  async function enviarSemAssinatura(d: DadosFicha) {
    const id = checar(await supabase.rpc('enviar_ficha_matricula', {
      p_token: token, p_aluno: d.aluno, p_responsavel: d.responsavel, p_aceite_termos: true,
    })) as string
    setProtocolo(id)
  }

  return (
    <div className="min-h-screen bg-brand-50">
      <header className="bg-brand-900 text-white">
        <div className="mx-auto flex max-w-3xl items-center gap-4 px-5 py-6">
          {logo ? <img src={logo} className="size-14 rounded-xl bg-white object-contain p-1" /> :
            <div className="flex size-14 items-center justify-center rounded-xl bg-brand-600"><div className="size-6 rounded-full bg-brand-100" /></div>}
          <div>
            <p className="text-sm text-brand-200">Ficha de matrícula</p>
            <h1 className="text-xl font-bold">{dojo.academia_nome}</h1>
            <p className="text-sm text-brand-100">{dojo.dojo_nome}{dojo.cidade ? ` · ${dojo.cidade}/${dojo.uf ?? ''}` : ''}</p>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-5 py-8">
        {protocolo ? (
          <Concluido protocolo={protocolo} assinado={comAssinatura} onNovo={() => { setProtocolo(null); setFicha(null); setEtapa(1); setPlano('') }} />
        ) : (
          <>
            {comAssinatura && <Etapas atual={etapa} />}

            {etapa === 1 && (
              <FormularioFicha
                inicial={ficha}
                limparAoEnviar={false}
                textoBotao={comAssinatura ? 'Continuar para o contrato →' : 'Enviar ficha'}
                onEnviar={async (d) => {
                  if (!comAssinatura) return enviarSemAssinatura(d)
                  setFicha(d)
                  setEtapa(2)
                }}
              />
            )}

            {etapa === 2 && ficha && (
              <EtapaContrato token={token!} dojo={dojo} ficha={ficha} plano={plano} setPlano={setPlano}
                voltar={() => setEtapa(1)} avancar={() => setEtapa(3)} />
            )}

            {etapa === 3 && ficha && (
              <EtapaAssinatura token={token!} dojo={dojo} ficha={ficha} plano={plano}
                voltar={() => setEtapa(2)} concluir={setProtocolo} />
            )}
          </>
        )}
      </main>
    </div>
  )
}

/** Indicador das etapas no topo (1 Dados · 2 Contrato · 3 Assinatura). */
function Etapas({ atual }: { atual: number }) {
  const lista = [{ n: 1, rotulo: 'Dados', icone: User }, { n: 2, rotulo: 'Plano e contrato', icone: FileText }, { n: 3, rotulo: 'Assinatura', icone: PenLine }]
  return (
    <ol className="mb-6 flex items-center gap-2">
      {lista.map((e, i) => {
        const feito = atual > e.n, ativo = atual === e.n
        return (
          <li key={e.n} className="flex flex-1 items-center gap-2">
            <span className={`flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${feito ? 'bg-brand-600 text-white' : ativo ? 'bg-brand-100 text-brand-800 ring-2 ring-brand-600' : 'bg-stone-200 text-stone-500'}`}>
              {feito ? <Check className="size-4" /> : e.n}
            </span>
            <span className={`hidden text-sm sm:block ${ativo ? 'font-semibold text-stone-900' : 'text-stone-500'}`}>{e.rotulo}</span>
            {i < lista.length - 1 && <span className={`h-0.5 flex-1 rounded ${feito ? 'bg-brand-600' : 'bg-stone-200'}`} />}
          </li>
        )
      })}
    </ol>
  )
}

function EtapaContrato({ token, dojo, ficha, plano, setPlano, voltar, avancar }: {
  token: string; dojo: Dojo; ficha: DadosFicha; plano: string; setPlano: (p: string) => void; voltar: () => void; avancar: () => void
}) {
  const [leu, setLeu] = useState(false)
  // A prévia é montada pelo banco: é exatamente o texto que será assinado
  const { dados: texto, carregando, erro } = useCarregar(async () => {
    if (!plano) return null
    return checar(await supabase.rpc('previa_contrato_ficha', { p_token: token, p_aluno: ficha.aluno, p_responsavel: ficha.responsavel, p_plano: plano })) as string
  }, [plano])

  const secao = 'rounded-xl border border-stone-200 bg-white p-5 sm:p-6'
  return (
    <div className="space-y-5">
      <section className={secao}>
        <h2 className="mb-1 text-lg font-semibold">Escolha o plano</h2>
        <p className="mb-4 text-sm text-stone-500">Vencimento todo dia {dojo.dia_vencimento} de cada mês.</p>
        {dojo.planos.length === 0 ? (
          <Erro msg="A academia ainda não cadastrou planos. Entre em contato com a secretaria." />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {dojo.planos.map((p) => (
              <label key={p.id} className={`flex cursor-pointer items-center gap-3 rounded-xl border-2 p-4 transition ${plano === p.id ? 'border-brand-600 bg-brand-50' : 'border-stone-200 hover:border-brand-300'}`}>
                <input type="radio" name="plano" className="size-4 accent-brand-600" checked={plano === p.id} onChange={() => { setPlano(p.id); setLeu(false) }} />
                <span className="flex-1">
                  <span className="block font-semibold">{p.nome}</span>
                  {Number(p.taxa_matricula) > 0 && <span className="block text-xs text-stone-500">Taxa de matrícula: {reais(p.taxa_matricula)}</span>}
                </span>
                <span className="text-right"><span className="block text-lg font-bold text-brand-700">{reais(p.valor_mensal)}</span><span className="text-xs text-stone-500">por mês</span></span>
              </label>
            ))}
          </div>
        )}
      </section>

      {plano && (
        <section className={secao}>
          <h2 className="mb-1 text-lg font-semibold">Leia o contrato</h2>
          <p className="mb-4 text-sm text-stone-500">Ele já está preenchido com os dados informados. Confira antes de assinar.</p>
          {carregando ? <Carregando texto="Montando o contrato…" /> : erro ? <Erro msg={erro} /> : (
            <div className="max-h-96 overflow-y-auto rounded-lg border border-stone-200 bg-stone-50 p-5 font-serif text-[15px] leading-relaxed [&_h1]:mb-3 [&_h1]:text-center [&_h1]:text-lg [&_h1]:font-bold [&_h2]:mb-1 [&_h2]:mt-4 [&_h2]:font-bold [&_p]:mb-3"
              dangerouslySetInnerHTML={{ __html: contratoParaHtml(texto ?? '') }} />
          )}
          <label className="mt-4 flex items-start gap-3 text-sm text-stone-700">
            <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-brand-600" checked={leu} onChange={(e) => setLeu(e.target.checked)} />
            Li o contrato e concordo com todas as condições.
          </label>
        </section>
      )}

      <div className="flex gap-3">
        <Botao variante="secundario" icone={<ArrowLeft className="size-4" />} onClick={voltar}>Voltar</Botao>
        <Botao className="flex-1 py-3 text-base" disabled={!plano || !leu || !texto} onClick={avancar}>Continuar para a assinatura →</Botao>
      </div>
    </div>
  )
}

function EtapaAssinatura({ token, dojo, ficha, plano, voltar, concluir }: {
  token: string; dojo: Dojo; ficha: DadosFicha; plano: string; voltar: () => void; concluir: (protocolo: string) => void
}) {
  const [assinatura, setAssinatura] = useState<string | null>(null)
  const [selfie, setSelfie] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const nome = ficha.responsavel?.nome ?? ficha.aluno.nome
  const pronto = assinatura && (!dojo.exigir_selfie || selfie)

  async function enviar() {
    setEnviando(true); setErro(null)
    try {
      const id = checar(await supabase.rpc('enviar_ficha_matricula', {
        p_token: token, p_aluno: ficha.aluno, p_responsavel: ficha.responsavel, p_aceite_termos: true,
        p_plano: plano, p_assinatura: assinatura, p_selfie: selfie,
      })) as string
      concluir(id)
    } catch (e) { setErro((e as Error).message) } finally { setEnviando(false) }
  }

  const secao = 'rounded-xl border border-stone-200 bg-white p-5 sm:p-6'
  return (
    <div className="space-y-5">
      <section className={secao}>
        <h2 className="mb-1 text-lg font-semibold">Assinatura de {nome}</h2>
        <p className="mb-4 text-sm text-stone-500">Assine como você assina em documentos.</p>
        <QuadroAssinatura onChange={setAssinatura} />
      </section>

      {dojo.exigir_selfie && (
        <section className={secao}>
          <h2 className="mb-1 text-lg font-semibold">Selfie do responsável</h2>
          <p className="mb-4 text-sm text-stone-500">Confirma que foi você quem assinou. A foto precisa ser tirada agora e fica guardada só com o contrato.</p>
          <CapturaSelfie tokenDojo={token} nome={nome} onChange={setSelfie} />
        </section>
      )}

      {erro && <Erro msg={erro} />}
      <p className="text-xs text-stone-500">
        Ao enviar, registramos a data e a hora, o endereço IP, o navegador e um código único do contrato (SHA-256), que servem como prova da assinatura eletrônica.
      </p>
      <div className="flex gap-3">
        <Botao variante="secundario" icone={<ArrowLeft className="size-4" />} onClick={voltar}>Voltar</Botao>
        <Botao className="flex-1 py-3 text-base" disabled={!pronto} carregando={enviando} onClick={enviar}>Assinar e enviar matrícula</Botao>
      </div>
    </div>
  )
}

function Concluido({ protocolo, assinado, onNovo }: { protocolo: string; assinado: boolean; onNovo: () => void }) {
  return (
    <div className="rounded-2xl border border-emerald-200 bg-white p-8 text-center shadow-sm">
      <CheckCircle2 className="mx-auto size-14 text-emerald-600" />
      <h2 className="mt-4 text-2xl font-bold">{assinado ? 'Matrícula enviada e contrato assinado!' : 'Ficha enviada!'}</h2>
      <p className="mx-auto mt-2 max-w-md text-stone-600">
        {assinado
          ? 'A academia vai conferir os dados e ativar a matrícula. Você receberá a confirmação pelo WhatsApp.'
          : 'A academia vai revisar os dados e enviar o contrato para assinatura pelo WhatsApp do responsável.'}
      </p>
      <p className="mt-4 text-xs text-stone-400">Protocolo: {protocolo.slice(0, 8).toUpperCase()}</p>
      <Botao variante="secundario" className="mt-6" onClick={onNovo}>Matricular outro aluno (ex.: irmão)</Botao>
    </div>
  )
}
