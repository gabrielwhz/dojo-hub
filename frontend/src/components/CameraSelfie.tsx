import { useEffect, useRef, useState } from 'react'
import { Camera, Loader2 } from 'lucide-react'

/** Reduz a foto para no máximo 640px e converte em JPEG (fica leve para salvar). */
function capturarJpeg(video: HTMLVideoElement) {
  const max = 640
  const escala = Math.min(1, max / Math.max(video.videoWidth, video.videoHeight))
  const c = document.createElement('canvas')
  c.width = Math.round(video.videoWidth * escala)
  c.height = Math.round(video.videoHeight * escala)
  const ctx = c.getContext('2d')!
  // espelha, igual à imagem que a pessoa vê na tela
  ctx.translate(c.width, 0)
  ctx.scale(-1, 1)
  ctx.drawImage(video, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.75)
}

/**
 * Câmera frontal ao vivo. Só permite foto tirada NA HORA (sem enviar arquivo da galeria).
 * Chama onFoto(jpegBase64) quando a pessoa clica em "Tirar foto".
 * Se a câmera não abrir, chama onErro(mensagem).
 */
export default function CameraSelfie({ onFoto, onErro, onCancelar }: {
  onFoto: (jpeg: string) => void; onErro: (msg: string) => void; onCancelar?: () => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [pronta, setPronta] = useState(false)

  useEffect(() => {
    let stream: MediaStream | null = null
    let cancelado = false
    ;(async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('sem suporte')
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 } }, audio: false })
        if (cancelado) { stream.getTracks().forEach((t) => t.stop()); return }
        const v = videoRef.current!
        v.srcObject = stream
        await v.play()
        setPronta(true)
      } catch (e) {
        const negado = (e as DOMException)?.name === 'NotAllowedError'
        onErro(negado
          ? 'A permissão da câmera foi negada. Toque no cadeado ao lado do endereço do site, permita a câmera e tente de novo.'
          : 'Não foi possível abrir a câmera deste aparelho.')
      }
    })()
    return () => { cancelado = true; stream?.getTracks().forEach((t) => t.stop()) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="space-y-3">
      <div className="relative mx-auto aspect-[3/4] w-full max-w-xs overflow-hidden rounded-2xl bg-black sm:aspect-[4/3] sm:max-w-sm">
        <video ref={videoRef} playsInline muted className="size-full object-cover [transform:scaleX(-1)]" />
        {!pronta && <div className="absolute inset-0 flex items-center justify-center text-sm text-white/80"><Loader2 className="mr-2 size-4 animate-spin" /> Abrindo a câmera…</div>}
        {/* guia para posicionar o rosto */}
        {pronta && <div className="pointer-events-none absolute inset-[18%_22%] rounded-[50%] border-2 border-dashed border-white/60" />}
      </div>
      <div className="flex justify-center gap-2">
        <button type="button" disabled={!pronta} onClick={() => onFoto(capturarJpeg(videoRef.current!))}
          className="flex items-center gap-2 rounded-xl bg-brand-600 px-6 py-3 font-medium text-white hover:bg-brand-700 disabled:opacity-50">
          <Camera className="size-5" /> Tirar foto
        </button>
        {onCancelar && <button type="button" onClick={onCancelar} className="rounded-xl px-4 py-3 text-sm text-stone-600 hover:bg-stone-200">Cancelar</button>}
      </div>
    </div>
  )
}
