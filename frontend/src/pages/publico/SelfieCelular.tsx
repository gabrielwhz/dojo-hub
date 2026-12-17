// =============================================================================
// SELFIE PELO CELULAR — página pública: #/selfie/<código da sessão>
// Aberta pelo QR Code mostrado no computador durante a assinatura do contrato.
// O celular tira a foto e envia; o computador recebe sozinho.
// =============================================================================
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { CheckCircle2, Clock, RotateCcw, Send } from 'lucide-react'
import { checar, supabase } from '../../lib/supabase'
import { useCarregar } from '../../lib/useCarregar'
import CameraSelfie from '../../components/CameraSelfie'
import { Botao, Carregando, Erro } from '../../components/ui'

export default function SelfieCelular() {
  const { sessao } = useParams()
  const [foto, setFoto] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [enviada, setEnviada] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [abrirCamera, setAbrirCamera] = useState(false)

  const { dados: info, carregando } = useCarregar(async () => {
    const r = checar(await supabase.rpc('info_sessao_selfie', { p_sessao: sessao })) as any[]
    return r?.[0] ?? null
  }, [sessao])

  async function enviar() {
    setEnviando(true); setErro(null)
    try {
      checar(await supabase.rpc('enviar_selfie_sessao', { p_sessao: sessao, p_selfie: foto }))
      setEnviada(true)
    } catch (e) { setErro((e as Error).message) } finally { setEnviando(false) }
  }

  const academia = info?.academia_nome

  if (carregando) return <Carregando />
  if (!info) return <Tela academia={academia}><Erro msg="Código inválido. Gere um novo QR Code no computador." /></Tela>
  if (info.situacao === 'expirada' && !enviada) {
    return <Tela academia={academia}><div className="mt-10 text-center"><Clock className="mx-auto size-12 text-stone-400" /><p className="mt-3 font-semibold">Este QR Code expirou</p><p className="mt-1 text-sm text-stone-500">No computador, clique para gerar outro QR Code e leia de novo.</p></div></Tela>
  }
  if (enviada || info.situacao === 'enviada') {
    return (
      <Tela academia={academia}>
        <div className="mt-10 text-center">
          <CheckCircle2 className="mx-auto size-16 text-emerald-600" />
          <p className="mt-4 text-xl font-semibold">Selfie enviada!</p>
          <p className="mt-2 text-stone-600">Pode voltar para o <b>computador</b>: a foto já apareceu lá. Termine clicando em <b>Assinar e enviar matrícula</b>.</p>
        </div>
      </Tela>
    )
  }

  return (
    <Tela academia={academia}>
      <h1 className="text-lg font-semibold">Olá{info.nome ? `, ${info.nome.split(' ')[0]}` : ''}! 📸</h1>
      <p className="mb-5 mt-1 text-sm text-stone-600">Tire uma selfie com o rosto bem visível. Ela confirma que foi você quem assinou o contrato.</p>

      {foto ? (
        <div className="space-y-4 text-center">
          <img src={foto} alt="Sua selfie" className="mx-auto aspect-[3/4] w-full max-w-xs rounded-lg object-cover ring-2 ring-brand-300" />
          {erro && <Erro msg={erro} />}
          <div className="flex gap-2">
            <Botao variante="secundario" icone={<RotateCcw className="size-4" />} onClick={() => setFoto(null)}>Tirar outra</Botao>
            <Botao className="flex-1 py-3 text-base" icone={<Send className="size-4" />} carregando={enviando} onClick={enviar}>Enviar</Botao>
          </div>
        </div>
      ) : abrirCamera ? (
        <CameraSelfie onFoto={setFoto} onErro={(m) => { setErro(m); setAbrirCamera(false) }} />
      ) : (
        <div className="space-y-3">
          {erro && <Erro msg={erro} />}
          <Botao className="w-full py-4 text-base" onClick={() => { setErro(null); setAbrirCamera(true) }}>Abrir câmera</Botao>
        </div>
      )}
    </Tela>
  )
}

/** Moldura da página no celular (fica fora do componente para a câmera não reiniciar a cada atualização). */
function Tela({ academia, children }: { academia?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-stone-50">
      <header className="bg-brand-900 px-5 py-4 text-white">
        <p className="text-xs text-brand-200">Selfie para assinatura do contrato</p>
        <p className="font-semibold">{academia ?? 'Matrícula'}</p>
      </header>
      <main className="mx-auto w-full max-w-md flex-1 p-5">{children}</main>
    </div>
  )
}
