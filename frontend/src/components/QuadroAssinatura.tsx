import { useEffect, useRef, useState } from 'react'
import { Eraser } from 'lucide-react'

/**
 * Quadro onde a pessoa assina com o dedo (celular) ou o mouse (computador).
 * Devolve a assinatura como imagem PNG em base64 ("data:image/png;base64,...")
 * pelo onChange, ou null quando o quadro está vazio.
 */
export default function QuadroAssinatura({ onChange }: { onChange: (png: string | null) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const desenhando = useRef(false)
  const ultimoPonto = useRef<{ x: number; y: number } | null>(null)
  const [vazio, setVazio] = useState(true)
  const temTraco = useRef(false)   // ref: valor sempre atual dentro dos eventos

  // Ajusta a resolução do quadro à tela (fica nítido em celulares)
  useEffect(() => {
    const c = canvasRef.current!
    const escala = window.devicePixelRatio || 1
    const { width, height } = c.getBoundingClientRect()
    c.width = width * escala
    c.height = height * escala
    const ctx = c.getContext('2d')!
    ctx.scale(escala, escala)
    ctx.lineWidth = 2.4
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#1f2937'
  }, [])

  const ponto = (e: React.PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  function inicio(e: React.PointerEvent) {
    e.preventDefault()
    canvasRef.current!.setPointerCapture(e.pointerId)
    desenhando.current = true
    ultimoPonto.current = ponto(e)
  }
  function mover(e: React.PointerEvent) {
    if (!desenhando.current) return
    const ctx = canvasRef.current!.getContext('2d')!
    const p = ponto(e)
    ctx.beginPath()
    ctx.moveTo(ultimoPonto.current!.x, ultimoPonto.current!.y)
    ctx.lineTo(p.x, p.y)
    ctx.stroke()
    ultimoPonto.current = p
    if (!temTraco.current) { temTraco.current = true; setVazio(false) }
  }
  function fim() {
    if (!desenhando.current) return
    desenhando.current = false
    if (temTraco.current) onChange(canvasRef.current!.toDataURL('image/png'))
  }
  function limpar() {
    const c = canvasRef.current!
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height)
    temTraco.current = false
    setVazio(true)
    onChange(null)
  }

  return (
    <div>
      <div className="relative rounded-xl border-2 border-dashed border-brand-300 bg-white">
        <canvas
          ref={canvasRef}
          className="h-44 w-full touch-none cursor-crosshair rounded-xl"
          onPointerDown={inicio} onPointerMove={mover} onPointerUp={fim} onPointerLeave={fim} onPointerCancel={fim}
        />
        {/* linha de base e dica */}
        <div className="pointer-events-none absolute inset-x-8 bottom-10 border-b border-stone-300" />
        {vazio && <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-stone-400">Assine aqui com o dedo ou o mouse</span>}
      </div>
      <div className="mt-2 flex justify-end">
        <button type="button" onClick={limpar} className="flex items-center gap-1.5 text-sm text-stone-500 hover:text-stone-800">
          <Eraser className="size-4" /> Limpar e assinar de novo
        </button>
      </div>
    </div>
  )
}
