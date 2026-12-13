// Contador global de carregamentos em andamento.
// A <BarraProgresso/> no topo da tela aparece enquanto o contador for maior que zero.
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
