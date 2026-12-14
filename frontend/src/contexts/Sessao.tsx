import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { checar, supabase } from '../lib/supabase'

// ---------------------------------------------------------------- Autenticação
type AuthValor = { sessao: Session | null; pronto: boolean; sair: () => Promise<void>; recuperandoSenha: boolean; fimRecuperacao: () => void }
const AuthCtx = createContext<AuthValor>({
  sessao: null, pronto: false, sair: async () => {}, recuperandoSenha: false, fimRecuperacao: () => {},
})
export const useAuth = () => useContext(AuthCtx)

export function ProvedorAuth({ children }: { children: ReactNode }) {
  const [sessao, setSessao] = useState<Session | null>(null)
  const [pronto, setPronto] = useState(false)
  const [recuperandoSenha, setRecuperando] = useState(false)
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSessao(data.session); setPronto(true) })
    const { data } = supabase.auth.onAuthStateChange((evento, s) => {
      setSessao(s)
      if (evento === 'PASSWORD_RECOVERY') setRecuperando(true)
    })
    return () => data.subscription.unsubscribe()
  }, [])
  const sair = async () => { await supabase.auth.signOut(); localStorage.removeItem('academia_atual') }
  return <AuthCtx.Provider value={{ sessao, pronto, sair, recuperandoSenha, fimRecuperacao: () => setRecuperando(false) }}>{children}</AuthCtx.Provider>
}

// ---------------------------------------------------------------- Academia atual
export type Papel = 'dono' | 'admin' | 'professor' | 'financeiro'
export type Academia = {
  id: string; nome: string; slug: string; papel: Papel
  dojosRestritos: string[] | null   // null = acesso a todos os dojôs
  acessoFinanceiro: boolean         // professor com acesso ao financeiro (dos dojôs dele)
  lancaRanking: boolean             // pode lançar pontos no ranking (dono/admin sempre; professor se o dono liberar)
}
export type Dojo = { id: string; nome: string; slug: string; ativo: boolean; token_matricula: string; matricula_online_ativa: boolean; cidade: string | null; uf: string | null }

type AcadCtx = {
  academias: Academia[]
  academia: Academia | null
  trocarAcademia: (id: string) => void
  dojos: Dojo[]
  dojoId: string | null            // null = todos os dojôs
  setDojoId: (id: string | null) => void
  recarregar: () => Promise<void>
  carregando: boolean
  pode: {
    dono: boolean
    gerir: boolean           // dono ou admin
    ensinar: boolean         // dono, admin ou professor
    financeiro: boolean      // vê o financeiro (professor só se tiver acesso, e só dos dojôs dele)
    financeiroTotal: boolean // financeiro da academia inteira (gerar mensalidades, despesas gerais)
    whatsapp: boolean        // dono, admin ou financeiro
    ranking: boolean         // lança pontos no ranking (professor: só atletas dos dojôs dele)
    rankingGeral: boolean    // edita/exclui competições (vale para todos os dojôs)
  }
}
const Ctx = createContext<AcadCtx>(null as any)
export const useAcademia = () => useContext(Ctx)

const ordemPapel: Papel[] = ['dono', 'admin', 'financeiro', 'professor']

export function ProvedorAcademia({ children }: { children: ReactNode }) {
  const { sessao } = useAuth()
  const [academias, setAcademias] = useState<Academia[]>([])
  const [atualId, setAtualId] = useState<string | null>(localStorage.getItem('academia_atual'))
  const [dojos, setDojos] = useState<Dojo[]>([])
  const [dojoId, setDojoIdState] = useState<string | null>(localStorage.getItem('dojo_atual') || null)
  const [carregandoInterno, setCarregando] = useState(true)
  const [carregadoPara, setCarregadoPara] = useState<string | null>(null)
  // Evita o instante em que a sessão já existe mas as academias ainda não foram lidas
  const carregando = carregandoInterno || (!!sessao && carregadoPara !== sessao.user.id)

  const recarregar = useCallback(async () => {
    if (!sessao) { setAcademias([]); setCarregadoPara(null); setCarregando(false); return }
    setCarregando(true)
    const linhas = checar(await supabase.rpc('minhas_academias')) as any[]
    // Um usuário pode ter várias linhas por academia (um papel por dojô): agrupa
    const mapa = new Map<string, Academia>()
    for (const l of linhas ?? []) {
      const a = mapa.get(l.academy_id)
      if (!a) {
        mapa.set(l.academy_id, { id: l.academy_id, nome: l.nome, slug: l.slug, papel: l.papel, dojosRestritos: l.dojo_id ? [l.dojo_id] : null, acessoFinanceiro: Boolean(l.acesso_financeiro), lancaRanking: l.lanca_ranking !== false && l.papel !== 'financeiro' })
      } else {
        if (ordemPapel.indexOf(l.papel) < ordemPapel.indexOf(a.papel)) a.papel = l.papel
        a.dojosRestritos = l.dojo_id && a.dojosRestritos ? [...a.dojosRestritos, l.dojo_id] : null
        a.acessoFinanceiro = a.acessoFinanceiro || Boolean(l.acesso_financeiro)
        a.lancaRanking = a.lancaRanking || (l.lanca_ranking !== false && l.papel !== 'financeiro')
      }
    }
    const lista = [...mapa.values()]
    setAcademias(lista)
    const escolhida = lista.find((a) => a.id === atualId) ?? lista[0]
    if (escolhida) {
      setAtualId(escolhida.id)
      localStorage.setItem('academia_atual', escolhida.id)
      const ds = checar(await supabase.from('dojos').select('*').eq('academy_id', escolhida.id).order('nome')) as Dojo[]
      setDojos(ds)
      if (dojoId && !ds.some((d) => d.id === dojoId)) setDojoIdState(null)
    } else {
      setDojos([])
    }
    setCarregadoPara(sessao.user.id)
    setCarregando(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessao?.user.id, atualId])

  useEffect(() => { recarregar().catch(() => { setCarregadoPara(sessao?.user.id ?? null); setCarregando(false) }) }, [recarregar])

  const academia = academias.find((a) => a.id === atualId) ?? null
  const papel = academia?.papel
  const pode = useMemo(() => {
    const gestaoOuFin = papel === 'dono' || papel === 'admin' || papel === 'financeiro'
    const profComFin = papel === 'professor' && Boolean(academia?.acessoFinanceiro)
    return {
      dono: papel === 'dono',
      gerir: papel === 'dono' || papel === 'admin',
      ensinar: papel === 'dono' || papel === 'admin' || papel === 'professor',
      financeiro: gestaoOuFin || profComFin,
      financeiroTotal: gestaoOuFin || (profComFin && !academia?.dojosRestritos),
      whatsapp: gestaoOuFin,
      ranking: papel === 'dono' || papel === 'admin' || (papel === 'professor' && Boolean(academia?.lancaRanking)),
      rankingGeral: papel === 'dono' || papel === 'admin' || (papel === 'professor' && Boolean(academia?.lancaRanking) && !academia?.dojosRestritos),
    }
  }, [papel, academia?.acessoFinanceiro, academia?.dojosRestritos, academia?.lancaRanking])

  const trocarAcademia = (id: string) => {
    localStorage.setItem('academia_atual', id)
    localStorage.removeItem('dojo_atual')
    setDojoIdState(null)
    setAtualId(id)
  }
  const setDojoId = (id: string | null) => {
    if (id) localStorage.setItem('dojo_atual', id); else localStorage.removeItem('dojo_atual')
    setDojoIdState(id)
  }

  return (
    <Ctx.Provider value={{ academias, academia, trocarAcademia, dojos, dojoId, setDojoId, recarregar, carregando, pode }}>
      {children}
    </Ctx.Provider>
  )
}
