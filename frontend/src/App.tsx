import Campeonatos from './pages/campeonatos/Campeonatos'
import CampeonatoPagina from './pages/campeonatos/Campeonato'
import Exames from './pages/exames/Exames'
import ExamePagina from './pages/exames/Exame'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useAcademia, useAuth } from './contexts/Sessao'
import { Carregando } from './components/ui'
import Layout from './components/Layout'
import Entrar from './pages/Entrar'
import CriarAcademia from './pages/CriarAcademia'
import Painel from './pages/Painel'
import Dojos from './pages/Dojos'
import Alunos from './pages/Alunos'
import AlunoDetalhe from './pages/AlunoDetalhe'
import CadastroAluno from './pages/CadastroAluno'
import Matriculas from './pages/Matriculas'
import Financeiro from './pages/Financeiro'
import WhatsApp from './pages/WhatsApp'
import Ranking from './pages/ranking/Ranking'
import RankingPublico from './pages/publico/RankingPublico'
import SelfieCelular from './pages/publico/SelfieCelular'
import NovaSenha from './pages/NovaSenha'
import Inicio from './pages/Inicio'
import Plataforma from './pages/Plataforma'
import Conta from './pages/Conta'
import Suporte from './pages/Suporte'
import Notificacoes from './pages/Notificacoes'
import Configuracoes from './pages/config/Configuracoes'
import FichaMatricula from './pages/publico/FichaMatricula'
import AceitarConvite from './pages/publico/AceitarConvite'
import { supabaseConfigurado } from './lib/supabase'
import { AvisoNovaVersao, BarraProgresso } from './components/Avisos'

function Protegido() {
  const { sessao, pronto } = useAuth()
  const { academias, carregando } = useAcademia()
  const loc = useLocation()
  if (!pronto || (sessao && carregando)) return <Carregando />
  if (!sessao) return <Navigate to={`/entrar?voltar=${encodeURIComponent(loc.pathname)}`} replace />

  if (academias.length === 0 && loc.pathname !== '/conta') return <Navigate to="/inicio" replace />
  return <Layout />
}

function SoLogado({ children }: { children: JSX.Element }) {
  const { sessao, pronto } = useAuth()
  const loc = useLocation()
  if (!pronto) return <Carregando />
  if (!sessao) return <Navigate to={`/entrar?voltar=${encodeURIComponent(loc.pathname)}`} replace />
  return children
}

export default function App() {
  const { recuperandoSenha } = useAuth()
  if (recuperandoSenha) return <NovaSenha />
  if (!supabaseConfigurado) {
    return (
      <div className="mx-auto mt-24 max-w-lg rounded-lg border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        <h1 className="mb-2 text-lg font-semibold">Falta configurar a conexão com o Supabase</h1>
        Preencha a URL e a chave pública do projeto em <code>src/config.ts</code>.
      </div>
    )
  }
  return (
    <>
    <BarraProgresso />
    <AvisoNovaVersao />
    <Routes>

      <Route path="/matricula/:token" element={<FichaMatricula />} />
      <Route path="/ranking/:slug" element={<RankingPublico />} />
      <Route path="/selfie/:sessao" element={<SelfieCelular />} />
      <Route path="/entrar" element={<Entrar />} />
      <Route path="/convite/:token" element={<SoLogado><AceitarConvite /></SoLogado>} />
      <Route path="/nova-academia" element={<SoLogado><CriarAcademia /></SoLogado>} />
      <Route path="/inicio" element={<SoLogado><Inicio /></SoLogado>} />
      <Route path="/plataforma" element={<SoLogado><Plataforma /></SoLogado>} />

      <Route element={<Protegido />}>
        <Route path="/" element={<Painel />} />
        <Route path="/dojos" element={<Dojos />} />
        <Route path="/alunos" element={<Alunos />} />
        <Route path="/alunos/novo" element={<CadastroAluno />} />
        <Route path="/alunos/:id" element={<AlunoDetalhe />} />
        <Route path="/matriculas" element={<Matriculas />} />
        <Route path="/financeiro" element={<Financeiro />} />
        <Route path="/whatsapp" element={<WhatsApp />} />
        <Route path="/ranking" element={<Ranking />} />
        <Route path="/campeonatos" element={<Campeonatos />} />
        <Route path="/campeonatos/:id" element={<CampeonatoPagina />} />
        <Route path="/campeonatos/:id/:aba" element={<CampeonatoPagina />} />
        <Route path="/exames" element={<Exames />} />
        <Route path="/exames/:id" element={<ExamePagina />} />
        <Route path="/exames/:id/:aba" element={<ExamePagina />} />
        <Route path="/exames/:id/:aba/:sub" element={<ExamePagina />} />
        <Route path="/configuracoes" element={<Configuracoes />} />
        <Route path="/notificacoes" element={<Notificacoes />} />
        <Route path="/conta" element={<Conta />} />
        <Route path="/suporte" element={<Suporte />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </>
  )
}
