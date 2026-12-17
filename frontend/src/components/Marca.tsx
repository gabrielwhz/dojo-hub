/**
 * Marca do sistema: o nó da faixa (obi) dentro de um quadrado.
 * `invertida`: quadrado índigo com faixa branca (para fundos claros).
 */
export function SimboloMarca({ className = 'size-6', invertida = false }: { className?: string; invertida?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <rect width="24" height="24" rx="5.5" fill={invertida ? '#1E2B4D' : '#fff'} />
      <g fill={invertida ? '#fff' : '#1E2B4D'}>
        <path d="M3 9.4h18v2.8H3z" />
        <rect x="9.6" y="7.9" width="4.8" height="5.8" rx="1" />
        <path d="M10.5 13.2 8.3 19l2 .6 1.6-6zM13.5 13.2l2.2 5.8-2 .6-1.6-6z" />
      </g>
    </svg>
  )
}

export function Marca({ className = '', tamanho = 'md', invertida = false }: { className?: string; tamanho?: 'md' | 'lg'; invertida?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-2 font-semibold tracking-[-0.01em] ${tamanho === 'lg' ? 'text-xl' : 'text-[16px]'} ${className}`}>
      <SimboloMarca invertida={invertida} className={tamanho === 'lg' ? 'size-8' : 'size-[22px]'} />
      Dojô
    </span>
  )
}
