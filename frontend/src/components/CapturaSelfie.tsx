import { useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { Camera, Loader2, Monitor, RotateCcw, Smartphone } from 'lucide-react'
import { checar, supabase } from '../lib/supabase'
import { urlApp } from '../lib/urls'
import CameraSelfie from './CameraSelfie'

/** Celular/tablet? (tela de toque ou navegador de celular) */
const ehCelular = () =>
  /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
  (window.matchMedia('(pointer: coarse)').matches && window.innerWidth < 1024)

/**
 * Selfie do responsável no momento da assinatura.
 * - No CELULAR: abre a câmera frontal na própria página.
 * - No COMPUTADOR: mostra um QR Code. A pessoa lê com o celular, tira a foto
 *   lá e a foto aparece aqui sozinha (o computador pergunta a cada 2 segundos).
 * Não é possível enviar foto da galeria: a selfie precisa ser tirada na hora.
 */
export default function CapturaSelfie({ tokenDojo, nome, onChange }: {
  tokenDojo: string; nome: string; onChange: (jpeg: string | null) => void
}) {
  const [modo, setModo] = useState<'inicio' | 'camera' | 'qr'>(() => (ehCelular() ? 'inicio' : 'qr'))
  const [foto, setFoto] = useState<string | null>(null)
  const [origem, setOrigem] = useState<'aqui' | 'celular'>('aqui')
  const [erro, setErro] = useState<string | null>(null)

  function registrar(jpeg: string, de: 'aqui' | 'celular') {
    setFoto(jpeg); setOrigem(de); setModo('inicio'); setErro(null); onChange(jpeg)
  }
  function refazer() {
    setFoto(null); onChange(null)
    setModo(ehCelular() ? 'camera' : 'qr')
  }

  if (foto) {
    return (
      <div className="flex items-center gap-4 rounded-lg border border-emerald-200 bg-emerald-50/60 p-4">
        <img src={foto} alt="Selfie" className="size-24 rounded-lg object-cover ring-2 ring-emerald-300" />
        <div className="text-sm">
          <p className="font-medium text-emerald-700">Selfie registrada ✓{origem === 'celular' && ' (tirada pelo celular)'}</p>
          <button type="button" onClick={refazer} className="mt-1 flex items-center gap-1 text-stone-500 hover:text-stone-800"><RotateCcw className="size-3.5" /> Tirar outra</button>
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-lg border border-stone-200 bg-stone-50 p-4">
      {modo === 'qr' && (
        <PeloCelular tokenDojo={tokenDojo} nome={nome}
          onFoto={(jpeg) => registrar(jpeg, 'celular')}
          usarWebcam={() => { setErro(null); setModo('camera') }} />
      )}

      {modo === 'camera' && (
        <CameraSelfie
          onFoto={(jpeg) => registrar(jpeg, 'aqui')}
          onErro={(msg) => { setErro(msg); setModo(ehCelular() ? 'inicio' : 'qr') }}
          onCancelar={() => setModo(ehCelular() ? 'inicio' : 'qr')} />
      )}

      {modo === 'inicio' && (
        <div className="space-y-3 text-center">
          <button type="button" onClick={() => { setErro(null); setModo('camera') }}
            className="mx-auto flex items-center gap-2 rounded-lg bg-brand-600 px-6 py-3 font-medium text-white hover:bg-brand-700">
            <Camera className="size-5" /> Abrir câmera e tirar selfie
          </button>
        </div>
      )}

      {erro && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-center text-sm text-amber-800">{erro}</p>}
    </div>
  )
}

/** QR Code que leva o celular à página de selfie; fica esperando a foto chegar. */
function PeloCelular({ tokenDojo, nome, onFoto, usarWebcam }: {
  tokenDojo: string; nome: string; onFoto: (jpeg: string) => void; usarWebcam: () => void
}) {
  const [qr, setQr] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [expirou, setExpirou] = useState(false)
  const [tentativa, setTentativa] = useState(0)
  const onFotoRef = useRef(onFoto)
  onFotoRef.current = onFoto

  useEffect(() => {
    let ativo = true
    let intervalo: ReturnType<typeof setInterval> | undefined
    let limite: ReturnType<typeof setTimeout> | undefined
    setQr(null); setErro(null); setExpirou(false)
    ;(async () => {
      try {
        const sessao = checar(await supabase.rpc('criar_sessao_selfie', { p_token_dojo: tokenDojo, p_nome: nome })) as string
        const link = urlApp(`/selfie/${sessao}`)
        const imagem = await QRCode.toDataURL(link, { width: 240, margin: 1, color: { dark: '#2D3E3B', light: '#FFFFFF' } })
        if (!ativo) return
        setQr(imagem)
        // pergunta ao banco a cada 2s se a foto já chegou
        intervalo = setInterval(async () => {
          const { data } = await supabase.rpc('buscar_selfie_sessao', { p_sessao: sessao })
          if (data && ativo) { clearInterval(intervalo); onFotoRef.current(data as string) }
        }, 2000)
        limite = setTimeout(() => { clearInterval(intervalo); if (ativo) setExpirou(true) }, 15 * 60_000)
      } catch (e) { if (ativo) setErro((e as Error).message) }
    })()
    return () => { ativo = false; clearInterval(intervalo); clearTimeout(limite) }
  }, [tokenDojo, nome, tentativa])

  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
      <div className="flex size-[200px] shrink-0 items-center justify-center rounded-lg border border-stone-200 bg-white p-2">
        {expirou ? (
          <button type="button" onClick={() => setTentativa((t) => t + 1)} className="text-center text-sm text-brand-700 hover:underline">
            QR Code expirou.<br />Clique para gerar outro
          </button>
        ) : qr ? <img src={qr} alt="QR Code para tirar a selfie pelo celular" className="size-full" />
          : erro ? <p className="text-center text-xs text-red-600">{erro}</p>
          : <Loader2 className="size-6 animate-spin text-stone-400" />}
      </div>
      <div className="space-y-3 text-sm text-stone-700">
        <p className="flex items-center gap-2 font-semibold text-stone-900"><Smartphone className="size-4 text-brand-600" /> Tire a selfie pelo celular</p>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Abra a <b>câmera do celular</b> e aponte para o QR Code.</li>
          <li>Toque no link que aparecer e permita o uso da câmera.</li>
          <li>Tire a selfie e toque em <b>Enviar</b>.</li>
        </ol>
        {qr && !expirou && <p className="flex items-center gap-2 text-xs text-stone-500"><Loader2 className="size-3.5 animate-spin" /> Aguardando a foto do celular… ela aparece aqui sozinha.</p>}
        <button type="button" onClick={usarWebcam} className="flex items-center gap-1.5 text-xs text-stone-500 underline hover:text-stone-800">
          <Monitor className="size-3.5" /> Prefiro usar a webcam deste computador
        </button>
      </div>
    </div>
  )
}
