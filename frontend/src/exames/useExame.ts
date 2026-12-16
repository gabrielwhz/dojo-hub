// Carrega o exame inteiro e mantém tudo ao vivo para todos os professores:
// muda no banco (tempo real) → recarrega; também avisa os outros por "broadcast"
// e confere de novo a cada 20 s e quando a pessoa volta para a aba.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/Sessao'
import { cmpAtletaCom, cmpNome, ordenarPorAtletas, type DadosExame } from './util'

const TABELAS = ['exame_atletas', 'exame_baterias', 'exame_mesas', 'exame_notas', 'exame_resultados', 'exame_membros', 'exame_confirmacoes']

export function useExame(id: string, academiaId: string | undefined) {
  const { sessao } = useAuth()
  const me = sessao?.user.id ?? ''
  const [X, setX] = useState<DadosExame | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [naoExiste, setNaoExiste] = useState(false)
  const [aoVivo, setAoVivo] = useState(false)
  const canal = useRef<RealtimeChannel | null>(null)
  const fila = useRef<Promise<unknown>>(Promise.resolve())
  const seq = useRef(0)

  const carregar = useCallback(async () => {
    const minha = ++seq.current
    const [ex, mem, atl, bat, mes, nts, res, conf] = await Promise.all([
      supabase.from('exames').select('*').eq('id', id).maybeSingle(),
      supabase.from('exame_membros').select('*').eq('exame_id', id),
      supabase.from('exame_atletas').select('*').eq('exame_id', id),
      supabase.from('exame_baterias').select('*').eq('exame_id', id).order('ordem'),
      supabase.from('exame_mesas').select('*').eq('exame_id', id).order('numero'),
      supabase.from('exame_notas').select('*').eq('exame_id', id),
      supabase.from('exame_resultados').select('*').eq('exame_id', id),
      supabase.from('exame_confirmacoes').select('*').eq('exame_id', id),
    ])
    if (minha !== seq.current) return false
    const falha = [ex, mem, atl, bat, mes, nts, res, conf].find((r) => r.error)
    if (falha) { setErro(falha.error!.message); setAoVivo(false); return false }
    if (!ex.data) { setNaoExiste(true); return false }
    const fx = await supabase.from('graduacoes').select('id, nome, cor_hex, ordem, ativo').eq('academy_id', ex.data.academy_id).order('ordem')
    const faixas = fx.data ?? []
    const cmp = cmpAtletaCom(faixas)
    const atletas = (atl.data ?? []).sort(cmp)
    const papel = (mem.data ?? []).find((m) => m.user_id === me)?.papel
    const { data: ehMestre } = await supabase.rpc('exame_e_mestre', { p_exame: id })
    setErro(null)
    setX({
      me, ex: ex.data, mestre: Boolean(ehMestre) || papel === 'mestre',
      membros: (mem.data ?? []).sort((a, b) => (a.papel === 'mestre' ? -1 : b.papel === 'mestre' ? 1 : cmpNome(a.nome, b.nome))),
      atletas,
      baterias: ordenarPorAtletas(bat.data ?? [], (b) => atletas.findIndex((a) => a.bateria_id === b.id), (a, b) => a.ordem - b.ordem),
      mesas: mes.data ?? [],
      notas: Object.fromEntries((nts.data ?? []).map((n) => [n.atleta_id, n])),
      resultados: Object.fromEntries((res.data ?? []).map((r) => [r.atleta_id, r])),
      confirmacoes: conf.data ?? [],
      faixas,
    })
    return true
  }, [id, me])

  const recarregar = useCallback(() => {
    fila.current = fila.current.then(carregar, carregar)
    return fila.current as Promise<boolean>
  }, [carregar])

  /** Avisa os outros professores para recarregarem na hora. */
  const avisar = useCallback(() => { canal.current?.send({ type: 'broadcast', event: 'sync', payload: {} }) }, [])

  useEffect(() => {
    if (!me) return
    setX(null); setNaoExiste(false)
    recarregar()
    let agenda: ReturnType<typeof setTimeout> | undefined
    const agendar = () => { clearTimeout(agenda); agenda = setTimeout(() => recarregar(), 250) }
    let c = supabase.channel(`exame-${id}`, { config: { broadcast: { self: false } } })
    TABELAS.forEach((t) => { c = c.on('postgres_changes', { event: '*', schema: 'public', table: t, filter: `exame_id=eq.${id}` }, agendar) })
    c = c.on('postgres_changes', { event: '*', schema: 'public', table: 'exames', filter: `id=eq.${id}` }, agendar)
      .on('broadcast', { event: 'sync' }, agendar)
    c.subscribe((st) => { setAoVivo(st === 'SUBSCRIBED'); if (st === 'SUBSCRIBED') agendar() })
    canal.current = c
    const timer = setInterval(() => { if (!document.hidden) agendar() }, 20000)
    const aoVoltar = () => { if (!document.hidden) agendar() }
    document.addEventListener('visibilitychange', aoVoltar)
    return () => {
      clearTimeout(agenda); clearInterval(timer)
      document.removeEventListener('visibilitychange', aoVoltar)
      supabase.removeChannel(c); canal.current = null
    }
  }, [id, me, academiaId, recarregar])

  /** Atualiza só na tela (antes do banco responder), como no original. */
  const mexer = useCallback((f: (x: DadosExame) => DadosExame) => setX((x) => (x ? f(x) : x)), [])

  return { X, erro, naoExiste, aoVivo, recarregar, avisar, mexer }
}

/** Relógio que bate a cada segundo (para os cronômetros). */
export function useAgora(ativo = true) {
  const [agora, setAgora] = useState(Date.now())
  useEffect(() => {
    if (!ativo) return
    const t = setInterval(() => setAgora(Date.now()), 1000)
    return () => clearInterval(t)
  }, [ativo])
  return agora
}
