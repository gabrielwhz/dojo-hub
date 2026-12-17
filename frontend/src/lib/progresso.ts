import { useSyncExternalStore } from 'react'

let ativos = 0
const ouvintes = new Set<() => void>()
const avisar = () => ouvintes.forEach((f) => f())

export function comecarCarregamento() { ativos++; avisar() }
export function terminarCarregamento() { ativos = Math.max(0, ativos - 1); avisar() }

export function useCarregandoAlgo() {
  return useSyncExternalStore(
    (f) => { ouvintes.add(f); return () => ouvintes.delete(f) },
    () => ativos > 0,
  )
}
