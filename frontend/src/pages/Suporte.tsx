import { FormEvent, useState } from 'react'
import { CheckCircle2, Mail, Send } from 'lucide-react'
import { useAcademia, useAuth } from '../contexts/Sessao'
import { checar, supabase } from '../lib/supabase'
import { CATEGORIAS_SUPORTE, EMAIL_SUPORTE, enviarMensagem } from '../lib/suporte'
import { useCarregar } from '../lib/useCarregar'
import AjudaPagina from '../components/Ajuda'
import { AreaTexto, Botao, Cabecalho, Campo, Carregando, Cartao, Entrada, Erro, Etiqueta, Selecao } from '../components/ui'

const vazio = { categoria: 'duvida', assunto: '', mensagem: '' }

export default function Suporte() {
  const { academia } = useAcademia()
  const { sessao } = useAuth()
  const [f, setF] = useState(vazio)
  const [enviando, setEnviando] = useState(false)
  const [erroEnvio, setErroEnvio] = useState<string | null>(null)
  const [enviado, setEnviado] = useState<number | null>(null)

  const { dados, carregando, erro, recarregar } = useCarregar(async () =>
    checar(await supabase.from('suporte_chamados').select('id, protocolo, categoria, assunto, status, created_at')
      .eq('user_id', sessao!.user.id).order('created_at', { ascending: false }).limit(20)) as any[], [sessao?.user.id])

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setErroEnvio(null)
    setEnviando(true)
    try {
      const r = await enviarMensagem({
        academia: academia!.id, ...f,
        contexto: { navegador: navigator.userAgent },
      })
      setEnviado(r.protocolo)
      setF(vazio)
      recarregar()
    } catch (e) {
      setErroEnvio((e as Error).message)
    } finally {
      setEnviando(false)
    }
  }

  const restante = 5000 - f.mensagem.length

  return (
    <>
      <Cabecalho titulo="Suporte" subtitulo="Fale com a equipe do Dojo Hub. A resposta chega no seu e-mail." />
      <AjudaPagina passos={[
        <>Escolha o tipo, escreva um assunto curto e conte o que aconteceu. Se for um erro, diga em qual tela e o que você estava fazendo.</>,
        <>A mensagem vai direto para a nossa equipe, com o nome da academia, para agilizar o atendimento.</>,
        <>Respondemos no e-mail <b>{sessao?.user.email}</b>. Cada mensagem recebe um número de protocolo.</>,
      ]} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Cartao titulo="Nova mensagem" className="lg:col-span-2">
          {enviado ? (
            <div className="px-5 py-12 text-center">
              <CheckCircle2 className="mx-auto size-10 text-emerald-600" />
              <p className="mt-3 text-lg font-semibold">Mensagem enviada</p>
              <p className="mt-1 text-sm text-stone-600">Protocolo <b className="tabular-nums">#{enviado}</b>. Vamos responder em <b>{sessao?.user.email}</b>.</p>
              <Botao variante="secundario" className="mt-5" onClick={() => setEnviado(null)}>Escrever outra mensagem</Botao>
            </div>
          ) : (
            <form onSubmit={enviar} className="space-y-4 p-5">
              <div className="grid gap-4 sm:grid-cols-3">
                <Campo rotulo="Tipo">
                  <Selecao value={f.categoria} onChange={(e) => setF({ ...f, categoria: e.target.value })}
                    opcoes={Object.entries(CATEGORIAS_SUPORTE).map(([valor, rotulo]) => ({ valor, rotulo }))} />
                </Campo>
                <Campo rotulo="Assunto" className="sm:col-span-2">
                  <Entrada value={f.assunto} maxLength={120} required minLength={3} onChange={(e) => setF({ ...f, assunto: e.target.value })}
                    placeholder="Ex.: Boleto não foi gerado para um aluno" />
                </Campo>
              </div>
              <Campo rotulo="Mensagem" ajuda={restante < 500 ? `${restante} caracteres restantes` : undefined}>
                <AreaTexto rows={8} value={f.mensagem} maxLength={5000} required minLength={10} onChange={(e) => setF({ ...f, mensagem: e.target.value })}
                  placeholder="Conte o que aconteceu, em qual tela e, se possível, o nome do aluno ou da cobrança envolvida." />
              </Campo>
              {erroEnvio && <Erro msg={erroEnvio} />}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-stone-500">Respondemos em {sessao?.user.email}</p>
                <Botao type="submit" carregando={enviando} icone={<Send className="size-4" />}>Enviar mensagem</Botao>
              </div>
            </form>
          )}
        </Cartao>

        <div className="min-w-0 space-y-6">
          <Cartao titulo="Suas mensagens">
            {carregando ? <Carregando /> : erro ? <div className="p-5"><Erro msg={erro} /></div> : dados!.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-stone-500">Nenhuma mensagem enviada ainda.</p>
            ) : (
              <ul className="divide-y divide-stone-100">
                {dados!.map((c) => (
                  <li key={c.id} className="px-5 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <span className="min-w-0">
                        <b className="block truncate text-sm font-medium">{c.assunto}</b>
                        <span className="text-xs text-stone-500">#{c.protocolo} · {CATEGORIAS_SUPORTE[c.categoria]} · {new Date(c.created_at).toLocaleDateString('pt-BR')}</span>
                      </span>
                      {c.status === 'resolvido' ? <Etiqueta cor="verde">Resolvido</Etiqueta> : <Etiqueta cor="azul">Recebido</Etiqueta>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Cartao>
          <Cartao titulo="Prefere escrever do seu e-mail?">
            <a href={`mailto:${EMAIL_SUPORTE}`} className="flex items-center gap-2 px-5 py-4 text-sm font-medium text-brand-700 hover:underline">
              <Mail className="size-4 shrink-0" /><span className="truncate">{EMAIL_SUPORTE}</span>
            </a>
          </Cartao>
        </div>
      </div>
    </>
  )
}
