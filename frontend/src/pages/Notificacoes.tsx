import CentralNotificacoes from '../components/CentralNotificacoes'
import { Cabecalho } from '../components/ui'

export default function Notificacoes() {
  return (
    <>
      <Cabecalho titulo="Notificações" subtitulo="Avisos do sistema e convites para outras academias." />
      <CentralNotificacoes />
    </>
  )
}
