import { useEffect, useRef, useState } from 'react'
import { Camera, RotateCcw, Upload } from 'lucide-react'

/** Reduz a foto para no máximo 640px e converte em JPEG (fica leve para salvar). */
async function reduzirImagem(fonte: CanvasImageSource, largura: number, altura: number) {
  const max = 640
  const escala = Math.min(1, max / Math.max(largura, altura))
  const c = document.createElement('canvas')
  c.width = Math.round(largura * escala)
  c.height = Math.round(altura * escala)
  c.getContext('2d')!.drawImage(fonte, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.75)
}

/**
 * Selfie do responsável no momento da assinatura (prova de que foi ele).
 * Tenta abrir a câmera direto no navegador; se não der, permite escolher/tirar
 * a foto pelo celular. Devolve a imagem JPEG em base64 pelo onChange.
 */
export default function CapturaSelfie({ onChange }: { onChange: (jpeg: string | null) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const arquivoRef = useRef<HTMLInputElement>(null)
  const [foto, setFoto] = useState<string | null>(null)
  const [cameraAberta, setCameraAberta] = useState(false)
  const [erroCamera, setErroCamera] = useState(false)

  const pararCamera = () => { streamRef.current?.getTracks().forEach((t) => t.stop()); streamRef.current = null; setCameraAberta(false) }
  useEffect(() => pararCamera, [])

  async function abrirCamera() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false })
      streamRef.current = stream
      setCameraAberta(true)
      setTimeout(() => { if (videoRef.current) { videoRef.current.srcObject = stream; videoRef.current.play() } }, 0)
    } catch {
      setErroCamera(true)
      arquivoRef.current?.click()   // sem câmera no navegador: abre o seletor de foto
    }
  }

  async function tirarFoto() {
    const v = videoRef.current!
    const img = await reduzirImagem(v, v.videoWidth, v.videoHeight)
    pararCamera()
    setFoto(img)
    onChange(img)
  }

  async function arquivoEscolhido(arq: File) {
    const bitmap = await createImageBitmap(arq)
    const img = await reduzirImagem(bitmap, bitmap.width, bitmap.height)
    setFoto(img)
    onChange(img)
  }

  function refazer() { setFoto(null); onChange(null) }

  return (
    <div className="rounded-xl border border-stone-200 bg-stone-50 p-4">
      {foto ? (
        <div className="flex items-center gap-4">
          <img src={foto} alt="Selfie" className="size-24 rounded-xl object-cover ring-2 ring-brand-300" />
          <div className="text-sm">
            <p className="font-medium text-emerald-700">Selfie registrada ✓</p>
            <button type="button" onClick={refazer} className="mt-1 flex items-center gap-1 text-stone-500 hover:text-stone-800"><RotateCcw className="size-3.5" /> Tirar outra</button>
          </div>
        </div>
      ) : cameraAberta ? (
        <div className="space-y-3">
          <video ref={videoRef} playsInline muted className="mx-auto aspect-[4/3] w-full max-w-sm rounded-xl bg-black object-cover [transform:scaleX(-1)]" />
          <div className="flex justify-center gap-2">
            <button type="button" onClick={tirarFoto} className="flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"><Camera className="size-4" /> Tirar foto</button>
            <button type="button" onClick={pararCamera} className="rounded-lg px-3 py-2 text-sm text-stone-600 hover:bg-stone-200">Cancelar</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={abrirCamera} className="flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700">
            <Camera className="size-4" /> Abrir câmera
          </button>
          <button type="button" onClick={() => arquivoRef.current?.click()} className="flex items-center gap-2 rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm text-stone-700 hover:bg-stone-50">
            <Upload className="size-4" /> Enviar foto
          </button>
          {erroCamera && <span className="text-xs text-amber-700">Não foi possível abrir a câmera; escolha ou tire uma foto pelo celular.</span>}
        </div>
      )}
      <input ref={arquivoRef} type="file" accept="image/*" capture="user" className="hidden"
        onChange={(e) => { if (e.target.files?.[0]) arquivoEscolhido(e.target.files[0]); e.target.value = '' }} />
    </div>
  )
}
