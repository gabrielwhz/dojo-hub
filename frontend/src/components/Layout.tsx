import { ReactNode, useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  Award, Bell, ChevronsUpDown, ClipboardList, LayoutDashboard, LifeBuoy, LogOut, MapPin, Medal, Menu, MessageCircle,
  Settings, ShieldCheck, Trophy, Users, Wallet, X,
} from 'lucide-react'
import { useNotificacoes } from '../lib/notificacoes'
import { nomeDoUsuario, useFotoPerfil } from '../lib/perfil'
import { useAcademia, useAuth } from '../contexts/Sessao'
import { PAPEIS } from '../lib/formato'
import { Marca } from './Marca'
import { Avatar } from './ui'

type Item = { para: string; rotulo: string; icone: ReactNode; mostrar: boolean }
type Grupo = { titulo?: string; itens: Item[] }

export default function Layout() {
  const { academia, academias, trocarAcademia, dojos, dojoId, setDojoId, pode } = useAcademia()
  const { sessao, sair } = useAuth()
  const [gaveta, setGaveta] = useState(false)
  const { naoLidas, ehAdmin } = useNotificacoes()
  const nav = useNavigate()
  const local = useLocation()
  const foto = useFotoPerfil(sessao)
  const nome = nomeDoUsuario(sessao)

  useEffect(() => { setGaveta(false) }, [local.pathname])
  useEffect(() => {
    document.body.style.overflow = gaveta ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [gaveta])

  const i = (Icone: typeof Users) => <Icone className="size-[18px] shrink-0" strokeWidth={1.8} />
  const grupos: Grupo[] = [
    { itens: [
      { para: '/', rotulo: 'Painel', icone: i(LayoutDashboard), mostrar: true },
      { para: '/alunos', rotulo: 'Alunos', icone: i(Users), mostrar: true },
      { para: '/matriculas', rotulo: 'Matrículas', icone: i(ClipboardList), mostrar: pode.ensinar },
      { para: '/financeiro', rotulo: 'Financeiro', icone: i(Wallet), mostrar: pode.financeiro },
    ] },
    { titulo: 'Treino e eventos', itens: [
      { para: '/exames', rotulo: 'Exames de faixa', icone: i(Award), mostrar: pode.ensinar },
      { para: '/campeonatos', rotulo: 'Campeonatos', icone: i(Medal), mostrar: true },
      { para: '/ranking', rotulo: 'Ranking', icone: i(Trophy), mostrar: true },
    ] },
    { titulo: 'Academia', itens: [
      { para: '/dojos', rotulo: 'Dojôs', icone: i(MapPin), mostrar: true },
      { para: '/whatsapp', rotulo: 'WhatsApp', icone: i(MessageCircle), mostrar: pode.whatsapp },
      { para: '/configuracoes', rotulo: 'Configurações', icone: i(Settings), mostrar: pode.gerir },
      { para: '/suporte', rotulo: 'Suporte', icone: i(LifeBuoy), mostrar: true },
      { para: '/plataforma', rotulo: 'Plataforma', icone: i(ShieldCheck), mostrar: ehAdmin },
    ] },
  ].map((g) => ({ ...g, itens: g.itens.filter((x) => x.mostrar) })).filter((g) => g.itens.length > 0)

  const papel = academia ? `${PAPEIS[academia.papel]}${academia.papel === 'professor' && academia.acessoFinanceiro ? ', com financeiro' : ''}` : ''

  const lateral = (
    <div className="flex h-full flex-col bg-brand-900 text-brand-100">
      <div className="flex h-16 items-center justify-between px-5">
        <NavLink to="/" aria-label="Dojo Hub, ir para o painel" className="rounded-md"><Marca /></NavLink>
        <button className="rounded-md p-1.5 text-brand-200 hover:bg-white/10 lg:hidden" aria-label="Fechar menu" onClick={() => setGaveta(false)}><X className="size-5" /></button>
      </div>

      <div className="px-3">
        <label className="relative block">
          <span className="sr-only">Academia</span>
          <select
            value={academia?.id ?? ''}
            onChange={(e) => (e.target.value === '__inicio' ? nav('/inicio') : trocarAcademia(e.target.value))}
            className="w-full cursor-pointer appearance-none truncate rounded-md bg-white/[.07] py-2.5 pl-3 pr-8 text-sm font-medium text-white outline-none ring-1 ring-white/10 hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white/50 [&>option]:text-stone-900"
          >
            {academias.map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}
            <option value="__inicio">Criar ou entrar em outra academia…</option>
          </select>
          <ChevronsUpDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-brand-300" />
        </label>
        {papel && <p className="mt-1.5 px-1 text-xs text-brand-300">Você é {papel.toLowerCase()}</p>}
      </div>

      <nav aria-label="Principal" className="mt-4 flex-1 overflow-y-auto px-3 pb-4">
        {grupos.map((g, k) => (
          <div key={k} className={k > 0 ? 'mt-5' : ''}>
            {g.titulo && <p className="mb-1 px-3 text-xs font-medium text-brand-300">{g.titulo}</p>}
            <div className="space-y-0.5">
              {g.itens.map((x) => (
                <NavLink key={x.para} to={x.para} end={x.para === '/'}
                  className={({ isActive }) => `relative flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors ${isActive
                    ? 'bg-white/10 text-white before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-[#E8A93A]'
                    : 'text-brand-200 hover:bg-white/[.06] hover:text-white'}`}>
                  {x.icone}{x.rotulo}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-white/10 p-3">
        <NavLink to="/conta" className={({ isActive }) => `flex items-center gap-3 rounded-md px-2 py-2 hover:bg-white/[.06] ${isActive ? 'bg-white/10' : ''}`}>
          <Avatar nome={nome} url={foto} tamanho="sm" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-white">{nome}</span>
            <span className="block truncate text-xs text-brand-300">Minha conta</span>
          </span>
        </NavLink>
        <button onClick={sair} className="mt-1 flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-brand-200 hover:bg-white/[.06] hover:text-white">
          <LogOut className="size-[18px]" strokeWidth={1.8} />Sair
        </button>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen lg:pl-64">
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[80] focus:rounded-md focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:font-medium">Pular para o conteúdo</a>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 lg:block">{lateral}</aside>
      {gaveta && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-stone-950/45" onClick={() => setGaveta(false)} />
          <aside className="absolute inset-y-0 left-0 w-[86%] max-w-72 shadow-2xl animate-[janelaEntra_.16s_ease-out]">{lateral}</aside>
        </div>
      )}

      <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-stone-200 bg-white/95 px-4 backdrop-blur lg:px-8">
        <button className="-ml-1 rounded-md p-1.5 text-stone-600 hover:bg-stone-100 lg:hidden" aria-label="Abrir menu" onClick={() => setGaveta(true)}><Menu className="size-5" /></button>
        <NavLink to="/" aria-label="Dojo Hub, ir para o painel" className="mr-1 rounded-md lg:hidden"><Marca clara={false} /></NavLink>
        <label className="relative ml-auto lg:ml-0">
          <span className="sr-only">Dojô</span>
          <MapPin className="pointer-events-none absolute left-2.5 top-1/2 hidden size-4 -translate-y-1/2 text-stone-400 sm:block" />
          <select value={dojoId ?? ''} onChange={(e) => setDojoId(e.target.value || null)}
            className="h-9 max-w-[11rem] cursor-pointer appearance-none truncate rounded-md border border-stone-200 bg-white pl-3 pr-8 text-[13px] font-medium text-stone-800 outline-none [field-sizing:content] hover:border-stone-300 focus:border-brand-500 sm:max-w-[16rem] sm:pl-8">
            {(!academia?.dojosRestritos || academia.dojosRestritos.length > 1) && <option value="">Todos os dojôs</option>}
            {dojos.map((d) => <option key={d.id} value={d.id}>{d.nome}</option>)}
          </select>
          <ChevronsUpDown className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2 text-stone-400" />
        </label>
        <button onClick={() => nav('/notificacoes')} aria-label={naoLidas ? `Avisos, ${naoLidas} não lidos` : 'Avisos'} className="relative rounded-md p-2 text-stone-500 hover:bg-stone-100 hover:text-stone-800 lg:ml-auto">
          <Bell className="size-[18px]" />
          {naoLidas > 0 && <span className="absolute right-0.5 top-0.5 flex min-w-4 items-center justify-center rounded-full bg-[#D94A3D] px-1 text-[10px] font-semibold leading-4 text-white ring-2 ring-white">{naoLidas > 9 ? '9+' : naoLidas}</span>}
        </button>
      </header>

      {dojos.length === 0 && pode.gerir && (
        <div className="border-b border-brand-100 bg-brand-50">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm text-brand-900 lg:px-8">
            <span>Cadastre o primeiro dojô para começar a receber matrículas.</span>
            <button onClick={() => nav('/dojos')} className="font-semibold underline underline-offset-2">Cadastrar dojô</button>
          </div>
        </div>
      )}

      <main id="conteudo" className="mx-auto max-w-7xl px-4 pb-16 pt-6 lg:px-8 lg:pt-8"><Outlet /></main>
    </div>
  )
}
