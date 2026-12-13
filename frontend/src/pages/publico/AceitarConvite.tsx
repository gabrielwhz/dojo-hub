import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { checar, supabase } from '../../lib/supabase'
import { useAcademia, useAuth } from '../../contexts/Sessao'
import { Botao, Carregando, Erro } from '../../components/ui'

export default function AceitarConvite() {
  const { token } = useParams()
  const { sessao, sair } = useAuth()
  const { recarregar, trocarAcademia } = useAcademia()
  const nav = useNavigate()
  const [erro, setErro] = useState<string | null>(null)

  useEffect(() => {
    (async () => {
      try {
        const id = checar(await supabase.rpc('aceitar_convite', { p_token: token })) as string
        trocarAcademia(id)
        await recarregar()
        nav('/')
      } catch (e) {
        setErro((e as Error).message)
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-md space-y-4 text-center">
        {!erro ? <Carregando texto="Aceitando convite…" /> : (
          <>
            <Erro msg={erro} />
            <p className="text-sm text-stone-500">Você está conectado como <b>{sessao?.user.email}</b>. O convite precisa ser aceito com o mesmo e-mail para o qual foi enviado.</p>
            <Botao variante="secundario" onClick={sair}>Entrar com outra conta</Botao>
          </>
        )}
      </div>
    </div>
  )
}
