import { useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Bell, ChevronDown, LogOut, Menu, Plus, X } from 'lucide-react'
import { useNotificacoes } from '../lib/notificacoes'
import { useAcademia, useAuth } from '../contexts/Sessao'
import { PAPEIS } from '../lib/formato'
import { Marca } from './Marca'

type Item = { para: string; rotulo: string; mostrar: boolean }

/*
 * Estrutura "Aizome": barra índigo no topo com a academia, o dojô e a conta;
 * logo abaixo, a navegação principal. No celular a navegação vira uma gaveta.
 */
export default function Layout() {
  const { academia, academias, trocarAcademia, dojos, dojoId, setDojoId, pode } = useAcademia()
  const { sessao, sair } = useAuth()
  const [gaveta, setGaveta] = useState(false)
  const [menuConta, setMenuConta] = useState(false)
  const { naoLidas, ehAdmin } = useNotificacoes()
  const nav = useNavigate()
  const local = useLocation()
  const contaRef = useRef<HTMLDivElement>(null)

  useEffect(() => { setGaveta(false); setMenuConta(false) }, [local.pathname])
  useEffect(() => {
    if (!menuConta) return
    const fora = (e: MouseEvent) => { if (!contaRef.current?.contains(e.target as Node)) setMenuConta(false) }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setMenuConta(false)
    document.addEventListener('mousedown', fora); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', fora); document.removeEventListener('keydown', esc) }
  }, [menuConta])
  useEffect(() => {
    document.body.style.overflow = gaveta ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [gaveta])

  const itens: Item[] = [
    { para: '/', rotulo: 'Painel', mostrar: true },
    { para: '/alunos', rotulo: 'Alunos', mostrar: true },
    { para: '/matriculas', rotulo: 'Matrículas', mostrar: pode.ensinar },
    { para: '/financeiro', rotulo: 'Financeiro', mostrar: pode.financeiro },
    { para: '/exames', rotulo: 'Exames de faixa', mostrar: pode.ensinar },
    { para: '/campeonatos', rotulo: 'Campeonatos', mostrar: true },
    { para: '/ranking', rotulo: 'Ranking', mostrar: true },
    { para: '/dojos', rotulo: 'Dojôs', mostrar: true },
    { para: '/whatsapp', rotulo: 'WhatsApp', mostrar: pode.whatsapp },
    { para: '/configuracoes', rotulo: 'Configurações', mostrar: pode.gerir },
    { para: '/plataforma', rotulo: 'Plataforma', mostrar: ehAdmin },
  ].filter((i) => i.mostrar)

  const email = sessao?.user.email ?? ''
  const nome = (sessao?.user.user_metadata?.nome as string | undefined) || email.split('@')[0]
  const iniciais = nome.split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase()
  const papel = academia ? `${PAPEIS[academia.papel]}${academia.papel === 'professor' && academia.acessoFinanceiro ? ', com financeiro' : ''}` : ''

  const seletorAcademia = (escuro: boolean) => (
    <label className="relative block min-w-0">
      <span className="sr-only">Academia</span>
      <select
        value={academia?.id ?? ''}
        onChange={(e) => (e.target.value === '__inicio' ? nav('/inicio') : trocarAcademia(e.target.value))}
        className={escuro
          ? 'max-w-[22rem] cursor-pointer appearance-none truncate [field-sizing:content] rounded-md bg-transparent py-1.5 pl-2 pr-7 text-sm font-medium text-brand-100 outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white/60 [&>option]:text-stone-900'
          : 'h-10 w-full appearance-none rounded-md border border-stone-300 bg-white pl-3 pr-8 text-sm font-medium outline-none focus:border-brand-500'}
      >
        {academias.map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}
        <option value="__inicio">Criar ou entrar em outra academia…</option>
      </select>
      <ChevronDown className={`pointer-events-none absolute right-1.5 top-1/2 size-4 -translate-y-1/2 ${escuro ? 'text-brand-300' : 'text-stone-400'}`} />
    </label>
  )

  const link = (i: Item, gav = false) => (
    <NavLink key={i.para} to={i.para} end={i.para === '/'}
      className={({ isActive }) => gav
        ? `block rounded-md px-3 py-2.5 text-[15px] font-medium ${isActive ? 'bg-brand-50 text-brand-800' : 'text-stone-700 hover:bg-stone-50'}`
        : `relative whitespace-nowrap px-3 pb-3 pt-2.5 text-sm font-medium transition-colors ${isActive ? 'text-white after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-white' : 'text-brand-200 hover:text-white'}`}>
      {i.rotulo}
    </NavLink>
  )

  return (
    <div className="min-h-screen">
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[80] focus:rounded-md focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:font-medium">Pular para o conteúdo</a>
      <header className="sticky top-0 z-30 bg-brand-900 text-white">
        <div className="mx-auto flex h-14 max-w-[1320px] items-center gap-3 px-4 lg:px-8">
          <button className="-ml-1 rounded-md p-1.5 text-brand-100 hover:bg-white/10 lg:hidden" aria-label="Abrir menu" onClick={() => setGaveta(true)}><Menu className="size-5" /></button>
          <NavLink to="/" className="rounded-md text-white" aria-label="Dojô, ir para o painel"><Marca /></NavLink>
          <div className="ml-2 hidden h-6 border-l border-white/15 pl-3 md:block">{seletorAcademia(true)}</div>

          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <label className="relative">
              <span className="sr-only">Dojô</span>
              <select value={dojoId ?? ''} onChange={(e) => setDojoId(e.target.value || null)}
                className="max-w-[11rem] cursor-pointer appearance-none truncate [field-sizing:content] rounded-md bg-white/10 py-1.5 pl-2.5 pr-7 text-[13px] font-medium text-white outline-none hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white/60 [&>option]:text-stone-900">
                {(!academia?.dojosRestritos || academia.dojosRestritos.length > 1) && <option value="">Todos os dojôs</option>}
                {dojos.map((d) => <option key={d.id} value={d.id}>{d.nome}</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute right-1.5 top-1/2 size-3.5 -translate-y-1/2 text-brand-200" />
            </label>
            <button onClick={() => nav('/notificacoes')} aria-label={naoLidas ? `Avisos, ${naoLidas} não lidos` : 'Avisos'} className="relative rounded-md p-2 text-brand-100 hover:bg-white/10 hover:text-white">
              <Bell className="size-[18px]" />
              {naoLidas > 0 && <span className="absolute right-0.5 top-0.5 flex min-w-4 items-center justify-center rounded-full bg-[#D94A3D] px-1 text-[10px] font-semibold leading-4 text-white ring-2 ring-brand-900">{naoLidas > 9 ? '9+' : naoLidas}</span>}
            </button>
            <div ref={contaRef} className="relative">
              <button onClick={() => setMenuConta(!menuConta)} aria-expanded={menuConta} aria-haspopup="menu" aria-label="Sua conta"
                className="flex size-8 items-center justify-center rounded-full bg-brand-700 text-xs font-semibold text-white ring-1 ring-white/15 hover:ring-white/40">
                {iniciais || '?'}
              </button>
              {menuConta && (
                <div role="menu" className="absolute right-0 top-10 w-64 origin-top-right rounded-lg border border-stone-200 bg-white py-1.5 text-stone-800 shadow-xl animate-[menuEntra_.12s_ease-out]">
                  <div className="border-b border-stone-100 px-4 pb-2.5 pt-1.5">
                    <p className="truncate text-sm font-medium">{nome}</p>
                    <p className="truncate text-xs text-stone-500">{email}</p>
                    {papel && <p className="mt-1 text-xs text-stone-500">{papel} em {academia?.nome}</p>}
                  </div>
                  <button role="menuitem" onClick={() => nav('/inicio')} className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm hover:bg-stone-50"><Plus className="size-4 text-stone-400" />Outra academia</button>
                  <button role="menuitem" onClick={sair} className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm hover:bg-stone-50"><LogOut className="size-4 text-stone-400" />Sair</button>
                </div>
              )}
            </div>
          </div>
        </div>
        <nav aria-label="Principal" className="mx-auto hidden max-w-[1320px] gap-0.5 overflow-x-auto px-5 lg:flex">
          {itens.map((i) => link(i))}
        </nav>
      </header>

      {gaveta && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-stone-950/45" onClick={() => setGaveta(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-[86%] max-w-80 flex-col bg-white shadow-2xl animate-[janelaEntra_.16s_ease-out]">
            <div className="flex h-14 items-center justify-between bg-brand-900 px-4 text-white">
              <Marca />
              <button aria-label="Fechar menu" onClick={() => setGaveta(false)} className="rounded-md p-1.5 text-brand-100 hover:bg-white/10"><X className="size-5" /></button>
            </div>
            <div className="border-b border-stone-100 p-4">
              {seletorAcademia(false)}
              {papel && <p className="mt-1.5 text-xs text-stone-500">Você é {papel.toLowerCase()}</p>}
            </div>
            <nav aria-label="Principal" className="flex-1 space-y-0.5 overflow-y-auto p-3">{itens.map((i) => link(i, true))}</nav>
            <div className="border-t border-stone-100 p-3">
              <p className="truncate px-3 text-xs text-stone-500">{email}</p>
              <button onClick={sair} className="mt-1 flex w-full items-center gap-2 rounded-md px-3 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-50"><LogOut className="size-4" />Sair</button>
            </div>
          </aside>
        </div>
      )}

      {dojos.length === 0 && pode.gerir && (
        <div className="border-b border-brand-100 bg-brand-50">
          <div className="mx-auto flex max-w-[1320px] flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm text-brand-900 lg:px-8">
            <span>Cadastre o primeiro dojô para começar a receber matrículas.</span>
            <button onClick={() => nav('/dojos')} className="font-semibold underline underline-offset-2">Cadastrar dojô</button>
          </div>
        </div>
      )}

      <main id="conteudo" className="mx-auto max-w-[1320px] px-4 pb-16 pt-6 lg:px-8 lg:pt-8"><Outlet /></main>
    </div>
  )
}

