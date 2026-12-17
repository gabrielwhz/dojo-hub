const OURO = '#E8A93A'

export function SimboloMarca({ className = 'size-6', clara = false }: { className?: string; clara?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <g fill={clara ? '#FFFFFF' : '#1E2B4D'}>
        <rect width="15.4" height="7.4" rx="1.1" />
        <rect x="16.6" width="7.4" height="15.4" rx="1.1" />
        <rect x="8.6" y="16.6" width="15.4" height="7.4" rx="1.1" />
        <rect y="8.6" width="7.4" height="15.4" rx="1.1" />
      </g>
      <rect x="8.6" y="8.6" width="6.8" height="6.8" rx="1.1" fill={OURO} />
    </svg>
  )
}

export function Marca({ className = '', tamanho = 'md', clara = true }: { className?: string; tamanho?: 'md' | 'lg'; clara?: boolean }) {
  return (
    <span className={`inline-flex items-center font-semibold leading-none tracking-[-0.04em] ${tamanho === 'lg' ? 'gap-3 text-[26px]' : 'gap-2 text-[19px]'} ${clara ? 'text-white' : 'text-brand-900'} ${className}`}>
      <SimboloMarca clara={clara} className={tamanho === 'lg' ? 'size-8' : 'size-[22px]'} />
      dojohub
    </span>
  )
}
