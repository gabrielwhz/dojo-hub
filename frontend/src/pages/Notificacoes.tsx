import CentralNotificacoes from '../components/CentralNotificacoes'
import { Cabecalho } from '../components/ui'

/** Notificações dentro do painel (o sino no topo traz para cá). */
export default function Notificacoes() {
  return (
    <>
      <Cabecalho titulo="Notificações" subtitulo="Avisos do sistema e convites para outras academias." />
      <CentralNotificacoes />
    </>
  )
}
