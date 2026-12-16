import { ReactNode, useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard, Award, Medal, Users, ClipboardList, Wallet, MessageCircle, Trophy, Settings, MapPin,
  LogOut, Menu, X, ChevronsUpDown, Plus, Bell, ShieldCheck } from 'lucide-react'
import { useNotificacoes } from '../lib/notificacoes'
import { useAcademia, useAuth } from '../contexts/Sessao'
import { PAPEIS } from '../lib/formato'

type Item = { para: string; rotulo: string; icone: ReactNode; mostrar: boolean }

export default function Layout() {
  const { academia, academias, trocarAcademia, dojos, dojoId, setDojoId, pode } = useAcademia()
  const { sessao, sair } = useAuth()
  const [menuAberto, setMenuAberto] = useState(false)
  const { naoLidas, ehAdmin } = useNotificacoes()
  const nav = useNavigate()

  const itens: Item[] = [
    { para: '/', rotulo: 'Painel', icone: <LayoutDashboard className="size-4" />, mostrar: true },
    { para: '/alunos', rotulo: 'Alunos', icone: <Users className="size-4" />, mostrar: true },
    { para: '/matriculas', rotulo: 'Matrículas', icone: <ClipboardList className="size-4" />, mostrar: pode.ensinar },
    { para: '/financeiro', rotulo: 'Financeiro', icone: <Wallet className="size-4" />, mostrar: pode.financeiro },
    { para: '/whatsapp', rotulo: 'WhatsApp', icone: <MessageCircle className="size-4" />, mostrar: pode.whatsapp },
    { para: '/ranking', rotulo: 'Ranking', icone: <Trophy className="size-4" />, mostrar: true },
    { para: '/campeonatos', rotulo: 'Campeonatos', icone: <Medal className="size-4" />, mostrar: true },
    { para: '/exames', rotulo: 'Exames de faixa', icone: <Award className="size-4" />, mostrar: pode.ensinar },
    { para: '/dojos', rotulo: 'Dojôs', icone: <MapPin className="size-4" />, mostrar: true },
    { para: '/configuracoes', rotulo: 'Configurações', icone: <Settings className="size-4" />, mostrar: pode.gerir },
    { para: '/plataforma', rotulo: 'Plataforma', icone: <ShieldCheck className="size-4" />, mostrar: ehAdmin },
  ]

  const lateral = (
    <div className="flex h-full flex-col bg-brand-950 text-brand-100">
      <div className="flex items-center gap-2.5 px-5 py-5">
        <div className="flex size-8 items-center justify-center rounded-lg bg-brand-600"><div className="size-3.5 rounded-full bg-brand-100" /></div>
        <span className="text-lg font-bold tracking-tight text-white">Dojô</span>
      </div>

      {/* Seletor de academia */}
      <div className="px-3">
        <label className="relative block">
          <select
            value={academia?.id ?? ''}
            onChange={(e) => (e.target.value === '__inicio' ? nav('/inicio') : trocarAcademia(e.target.value))}
            className="w-full appearance-none rounded-lg bg-brand-900 py-2.5 pl-3 pr-8 text-sm font-medium text-white outline-none ring-1 ring-brand-800 focus:ring-brand-400"
          >
            {academias.map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}
            <option value="__inicio">Início · criar outra academia…</option>
          </select>
          <ChevronsUpDown className="pointer-events-none absolute right-2.5 top-3 size-4 text-brand-300" />
        </label>
        {academia && <p className="mt-1.5 px-1 text-xs text-brand-300">Você é {PAPEIS[academia.papel].toLowerCase()}{academia.papel === 'professor' && academia.acessoFinanceiro && ' · com financeiro'}</p>}
      </div>

      <nav className="mt-5 flex-1 space-y-0.5 px-3">
        {itens.filter((i) => i.mostrar).map((i) => (
          <NavLink key={i.para} to={i.para} end={i.para === '/'} onClick={() => setMenuAberto(false)}
            className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${isActive ? 'bg-brand-600 text-white' : 'hover:bg-brand-900 hover:text-white'}`}>
            {i.icone}{i.rotulo}
          </NavLink>
        ))}
      </nav>

      <div className="border-t border-brand-900 p-3">
        <div className="truncate px-2 text-xs text-brand-300">{sessao?.user.email}</div>
        <button onClick={sair} className="mt-1 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-brand-900 hover:text-white">
          <LogOut className="size-4" /> Sair
        </button>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen lg:pl-64">
      <aside className="fixed inset-y-0 left-0 hidden w-64 lg:block">{lateral}</aside>
      {menuAberto && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setMenuAberto(false)} />
          <aside className="absolute inset-y-0 left-0 w-64">{lateral}</aside>
        </div>
      )}

      <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-stone-200 bg-white/90 px-4 backdrop-blur lg:px-8">
        <button className="lg:hidden" onClick={() => setMenuAberto(!menuAberto)}>{menuAberto ? <X /> : <Menu />}</button>
        <MapPin className="hidden size-4 text-stone-400 sm:block" />
        <select value={dojoId ?? ''} onChange={(e) => setDojoId(e.target.value || null)}
          className="rounded-lg border border-stone-200 bg-white py-1.5 pl-2 pr-8 text-sm font-medium outline-none focus:border-brand-500">
          {(!academia?.dojosRestritos || academia.dojosRestritos.length > 1) && <option value="">Todos os dojôs</option>}
          {dojos.map((d) => <option key={d.id} value={d.id}>{d.nome}</option>)}
        </select>
        {dojos.length === 0 && pode.gerir && (
          <button onClick={() => nav('/dojos')} className="flex items-center gap-1 text-sm font-medium text-brand-600 hover:underline">
            <Plus className="size-4" /> Cadastre seu primeiro dojô
          </button>
        )}
        {/* Sino de notificações */}
        <button onClick={() => nav('/notificacoes')} title="Notificações" className="relative ml-auto rounded-lg p-2 text-stone-500 hover:bg-stone-100 hover:text-stone-800">
          <Bell className="size-5" />
          {naoLidas > 0 && <span className="absolute -right-0.5 -top-0.5 flex min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">{naoLidas > 9 ? '9+' : naoLidas}</span>}
        </button>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 lg:px-8 lg:py-8"><Outlet /></main>
    </div>
  )
}
