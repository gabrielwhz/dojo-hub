// =============================================================================
// Confirmação forte para exclusões que não têm volta (aluno, academia):
// a pessoa digita o NOME exato + a SENHA da conta. O banco confere os dois.
// =============================================================================
import { useState, type ReactNode } from 'react'
import { AlertTriangle, Eye, EyeOff, Trash2 } from 'lucide-react'
import { Botao, Campo, Entrada, Modal } from './ui'

const normalizar = (s?: string | null) => (s ?? '').trim().replace(/\s+/g, ' ').toLowerCase()

export function ModalExcluirDeVez({ aberto, onFechar, titulo, nome, rotuloNome, avisos, bloqueio, onConfirmar, textoBotao = 'Excluir de vez' }: {
  aberto: boolean
  onFechar: () => void
  titulo: string
  nome: string | null | undefined  // o nome que precisa ser digitado
  rotuloNome: string               // "o nome do aluno" / "o nome da academia"
  avisos: ReactNode[]              // o que vai ser apagado / o que fica
  bloqueio?: ReactNode             // se houver, mostra e não deixa excluir
  onConfirmar: (nome: string, senha: string) => Promise<string | null>   // devolve a mensagem de erro, ou null se deu certo
  textoBotao?: string
}) {
  const [digitado, setDigitado] = useState('')
  const [senha, setSenha] = useState('')
  const [verSenha, setVerSenha] = useState(false)
  const [erro, setErro] = useState('')
  const [excluindo, setExcluindo] = useState(false)
  const nomeConfere = !!normalizar(nome) && normalizar(digitado) === normalizar(nome)

  function fechar() { setDigitado(''); setSenha(''); setErro(''); onFechar() }
  async function excluir() {
    setExcluindo(true); setErro('')
    try {
      const e = await onConfirmar(digitado, senha)
      if (e) { setErro(e); setSenha('') } else fechar()
    } finally { setExcluindo(false) }
  }

  return (
    <Modal aberto={aberto} onFechar={fechar} titulo={titulo}
      rodape={<>
        <Botao variante="secundario" onClick={fechar}>Cancelar</Botao>
        <Botao variante="perigo" icone={<Trash2 className="size-4" />} carregando={excluindo}
          disabled={!!bloqueio || !nomeConfere || !senha} onClick={excluir}>{textoBotao}</Botao>
      </>}>
      <div className="space-y-4">
        <div className="flex gap-3 rounded-lg bg-red-50 p-4 text-sm text-red-900">
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-red-600" />
          <div className="space-y-1.5">
            <p className="font-semibold">Isso não pode ser desfeito.</p>
            <ul className="list-disc space-y-1 pl-4">{avisos.map((a, i) => <li key={i}>{a}</li>)}</ul>
          </div>
        </div>

        {bloqueio ? <div className="rounded-lg bg-amber-50 p-4 text-sm text-amber-900">{bloqueio}</div> : (
          <>
            <Campo rotulo={<>Para confirmar, digite {rotuloNome}: <b className="select-all text-stone-900">{nome}</b></>}>
              <Entrada value={digitado} onChange={(e) => setDigitado(e.target.value)} autoComplete="off" placeholder={nome ?? undefined}
                className={digitado && !nomeConfere ? 'border-red-300' : ''} />
            </Campo>
            <Campo rotulo="Senha da sua conta">
              <div className="relative">
                <Entrada type={verSenha ? 'text' : 'password'} value={senha} autoComplete="current-password"
                  onChange={(e) => setSenha(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && nomeConfere && senha && excluir()} />
                <button type="button" className="absolute right-2 top-2 text-stone-400 hover:text-stone-700" onClick={() => setVerSenha(!verSenha)}
                  aria-label={verSenha ? 'Esconder senha' : 'Mostrar senha'}>
                  {verSenha ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </Campo>
            {erro && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{erro}</p>}
          </>
        )}
      </div>
    </Modal>
  )
}

/** Cartão "Zona de perigo" que fica no fim da página. */
export function ZonaDePerigo({ titulo, texto, botao, onClick }: { titulo: string; texto: ReactNode; botao: string; onClick: () => void }) {
  return (
    <div className="mt-8 rounded-lg border border-red-200 bg-white p-5">
      <p className="text-sm font-semibold text-red-700">Zona de perigo</p>
      <div className="mt-2 flex flex-wrap items-center gap-4">
        <div className="min-w-60 flex-1">
          <p className="font-medium text-stone-900">{titulo}</p>
          <p className="text-sm text-stone-600">{texto}</p>
        </div>
        <Botao variante="perigo" icone={<Trash2 className="size-4" />} onClick={onClick}>{botao}</Botao>
      </div>
    </div>
  )
}
