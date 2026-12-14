// =============================================================================
// INÍCIO — primeira tela depois do login para quem ainda não tem academia
// (ou quer criar outra). Mostra as notificações do sistema, os convites
// recebidos e o botão para criar a academia.
// =============================================================================
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Building2, LogOut, Plus } from 'lucide-react'
import { useAcademia, useAuth } from '../contexts/Sessao'
import { PAPEIS } from '../lib/formato'
import CentralNotificacoes from '../components/CentralNotificacoes'
import { useNotificacoes } from '../lib/notificacoes'
import { Botao, Cartao } from '../components/ui'

export default function Inicio() {
  const { sessao, sair } = useAuth()
  const { academias, trocarAcademia } = useAcademia()
  const nav = useNavigate()
  const { ehAdmin } = useNotificacoes()
  const nome = (sessao?.user.user_metadata?.nome as string | undefined)?.split(' ')[0]

  return (
    <div className="min-h-screen bg-[#F4F6F5]">
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center gap-3 px-5 py-3">
          <div className="flex size-8 items-center justify-center rounded-lg bg-brand-600"><div className="size-3.5 rounded-full bg-brand-100" /></div>
          <span className="text-lg font-bold">Dojô</span>
          <span className="ml-auto hidden text-sm text-stone-500 sm:block">{sessao?.user.email}</span>
          {ehAdmin && <Botao variante="secundario" tamanho="sm" onClick={() => nav('/plataforma')}>Plataforma</Botao>}
          <Botao variante="fantasma" tamanho="sm" icone={<LogOut className="size-4" />} onClick={sair}>Sair</Botao>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 px-5 py-8">
        <div>
          <h1 className="text-2xl font-bold">Olá{nome ? `, ${nome}` : ''}! 🥋</h1>
          <p className="mt-1 text-stone-500">
            {academias.length === 0
              ? 'Você ainda não faz parte de nenhuma academia. Crie a sua ou aceite um convite abaixo.'
              : 'Escolha uma academia para entrar no painel.'}
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {/* Criar academia */}
          <button onClick={() => nav('/nova-academia')}
            className="group flex items-start gap-4 rounded-xl border-2 border-dashed border-brand-300 bg-white p-5 text-left transition hover:border-brand-600 hover:bg-brand-50">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white"><Plus className="size-5" /></span>
            <span>
              <span className="block font-semibold">Criar minha academia</span>
              <span className="mt-0.5 block text-sm text-stone-500">Você vira o dono, cadastra os dojôs e convida a equipe.</span>
            </span>
          </button>

          {/* Academias que a pessoa já faz parte */}
          {academias.map((a) => (
            <button key={a.id} onClick={() => { trocarAcademia(a.id); nav('/') }}
              className="group flex items-center gap-4 rounded-xl border border-stone-200 bg-white p-5 text-left shadow-sm transition hover:border-brand-400">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-100 text-brand-700"><Building2 className="size-5" /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{a.nome}</span>
                <span className="block text-sm text-stone-500">Você é {PAPEIS[a.papel].toLowerCase()}</span>
              </span>
              <ArrowRight className="size-4 text-stone-400 transition group-hover:translate-x-0.5 group-hover:text-brand-600" />
            </button>
          ))}
        </div>

        <CentralNotificacoes />

        {academias.length === 0 && (
          <Cartao className="p-5 text-sm text-stone-600">
            <b>Vai trabalhar na academia de outra pessoa?</b> Peça para o dono te convidar em <i>Configurações → Equipe</i>, usando o e-mail <b>{sessao?.user.email}</b>. O convite aparece aqui.
          </Cartao>
        )}
      </main>
    </div>
  )
}
