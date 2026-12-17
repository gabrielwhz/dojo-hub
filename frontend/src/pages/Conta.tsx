import { FormEvent, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Camera, Trash2 } from 'lucide-react'
import { supabase, traduzirErro } from '../lib/supabase'
import { avisarPerfilAtualizado, nomeDoUsuario, useFotoPerfil } from '../lib/perfil'
import { useAuth } from '../contexts/Sessao'
import { Avatar, Botao, Cabecalho, Campo, Cartao, Entrada, Modal, useAviso } from '../components/ui'

async function reduzirImagem(arquivo: File, lado = 320): Promise<Blob> {
  const url = URL.createObjectURL(arquivo)
  try {
    const img = await new Promise<HTMLImageElement>((ok, falha) => { const i = new Image(); i.onload = () => ok(i); i.onerror = falha; i.src = url })
    const menor = Math.min(img.width, img.height)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = lado
    canvas.getContext('2d')!.drawImage(img, (img.width - menor) / 2, (img.height - menor) / 2, menor, menor, 0, 0, lado, lado)
    return await new Promise<Blob>((ok, falha) => canvas.toBlob((b) => (b ? ok(b) : falha(new Error('Não foi possível ler a imagem.'))), 'image/jpeg', 0.86))
  } finally {
    URL.revokeObjectURL(url)
  }
}

export default function Conta() {
  const { sessao, sair } = useAuth()
  const aviso = useAviso()
  const nav = useNavigate()
  const usuario = sessao!.user
  const foto = useFotoPerfil(sessao)
  const arquivo = useRef<HTMLInputElement>(null)

  const [nome, setNome] = useState(nomeDoUsuario(sessao))
  const [salvandoNome, setSalvandoNome] = useState(false)
  const [enviandoFoto, setEnviandoFoto] = useState(false)
  const [senha, setSenha] = useState({ atual: '', nova: '', repetir: '' })
  const [salvandoSenha, setSalvandoSenha] = useState(false)
  const [excluir, setExcluir] = useState(false)

  async function salvarNome(e: FormEvent) {
    e.preventDefault()
    if (!nome.trim()) return aviso.erro('Digite o seu nome.')
    setSalvandoNome(true)
    const { error } = await supabase.auth.updateUser({ data: { nome: nome.trim() } })
    setSalvandoNome(false)
    if (error) return aviso.erro(traduzirErro(error.message))
    aviso.ok('Nome atualizado.')
  }

  async function trocarFoto(f: File) {
    if (!f.type.startsWith('image/')) return aviso.erro('Escolha uma imagem (JPG, PNG ou WebP).')
    setEnviandoFoto(true)
    try {
      const imagem = await reduzirImagem(f)
      const caminho = `${usuario.id}/foto.jpg`
      const { error } = await supabase.storage.from('avatares').upload(caminho, imagem, { upsert: true, contentType: 'image/jpeg' })
      if (error) throw error
      const r = await supabase.auth.updateUser({ data: { avatar_path: caminho, avatar_em: Date.now() } })
      if (r.error) throw r.error
      avisarPerfilAtualizado()
      aviso.ok('Foto atualizada.')
    } catch (e) {
      aviso.erro(traduzirErro((e as Error).message))
    } finally {
      setEnviandoFoto(false)
    }
  }

  async function removerFoto() {
    setEnviandoFoto(true)
    await supabase.storage.from('avatares').remove([`${usuario.id}/foto.jpg`])
    const { error } = await supabase.auth.updateUser({ data: { avatar_path: null } })
    setEnviandoFoto(false)
    if (error) return aviso.erro(traduzirErro(error.message))
    avisarPerfilAtualizado()
    aviso.ok('Foto removida.')
  }

  async function salvarSenha(e: FormEvent) {
    e.preventDefault()
    if (senha.nova.length < 8) return aviso.erro('A nova senha precisa ter pelo menos 8 caracteres.')
    if (senha.nova !== senha.repetir) return aviso.erro('A confirmação não é igual à nova senha.')
    setSalvandoSenha(true)
    try {
      const conferida = await supabase.auth.signInWithPassword({ email: usuario.email!, password: senha.atual })
      if (conferida.error) throw new Error('A senha atual está incorreta.')
      const { error } = await supabase.auth.updateUser({ password: senha.nova })
      if (error) throw error
      setSenha({ atual: '', nova: '', repetir: '' })
      aviso.ok('Senha alterada.')
    } catch (e) {
      aviso.erro(traduzirErro((e as Error).message))
    } finally {
      setSalvandoSenha(false)
    }
  }

  return (
    <>
      <Cabecalho titulo="Minha conta" subtitulo="Seus dados de acesso, que valem para todas as academias em que você participa." />
      <div className="grid max-w-3xl grid-cols-1 gap-6">
        <Cartao titulo="Perfil">
          <form onSubmit={salvarNome} className="grid grid-cols-1 gap-6 p-5 sm:grid-cols-[auto_1fr] sm:items-start">
            <div className="flex flex-col items-center gap-2">
              <div className="relative">
                <Avatar nome={nome || usuario.email || '?'} url={foto} tamanho="lg" />
                <button type="button" onClick={() => arquivo.current?.click()} disabled={enviandoFoto} aria-label="Trocar foto"
                  className="absolute -bottom-1 -right-1 rounded-full bg-brand-600 p-2 text-white ring-2 ring-white hover:bg-brand-700 disabled:opacity-60">
                  <Camera className="size-4" />
                </button>
                <input ref={arquivo} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) trocarFoto(f) }} />
              </div>
              {foto && <button type="button" onClick={removerFoto} disabled={enviandoFoto} className="text-xs font-medium text-stone-500 hover:text-red-700">Remover foto</button>}
            </div>
            <div className="space-y-4">
              <Campo rotulo="Nome"><Entrada value={nome} onChange={(e) => setNome(e.target.value)} maxLength={80} autoComplete="name" /></Campo>
              <Campo rotulo="E-mail" ajuda="Para trocar o e-mail, fale com o suporte."><Entrada value={usuario.email ?? ''} disabled /></Campo>
              <div className="flex justify-end"><Botao type="submit" carregando={salvandoNome}>Salvar nome</Botao></div>
            </div>
          </form>
        </Cartao>

        <Cartao titulo="Senha">
          <form onSubmit={salvarSenha} className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
            <Campo rotulo="Senha atual" className="sm:col-span-2"><Entrada type="password" value={senha.atual} onChange={(e) => setSenha({ ...senha, atual: e.target.value })} required autoComplete="current-password" /></Campo>
            <Campo rotulo="Nova senha" ajuda="Pelo menos 8 caracteres."><Entrada type="password" value={senha.nova} onChange={(e) => setSenha({ ...senha, nova: e.target.value })} required minLength={8} autoComplete="new-password" /></Campo>
            <Campo rotulo="Repita a nova senha"><Entrada type="password" value={senha.repetir} onChange={(e) => setSenha({ ...senha, repetir: e.target.value })} required minLength={8} autoComplete="new-password" /></Campo>
            <div className="flex justify-end sm:col-span-2"><Botao type="submit" carregando={salvandoSenha}>Alterar senha</Botao></div>
          </form>
        </Cartao>

        <section className="rounded-lg border border-red-200 bg-white">
          <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center">
            <div className="flex-1">
              <h2 className="text-[15px] font-semibold text-red-800">Excluir conta</h2>
              <p className="mt-0.5 text-sm text-stone-600">Apaga o seu acesso de forma definitiva e tira você da equipe de todas as academias. Os dados das academias continuam com elas.</p>
            </div>
            <Botao variante="perigo" icone={<Trash2 className="size-4" />} onClick={() => setExcluir(true)}>Excluir conta</Botao>
          </div>
        </section>
      </div>

      {excluir && <ModalExcluir onFechar={() => setExcluir(false)} aoExcluir={async () => { await sair(); nav('/entrar', { replace: true }); aviso.ok('Sua conta foi excluída.') }} />}
    </>
  )
}

function ModalExcluir({ onFechar, aoExcluir }: { onFechar: () => void; aoExcluir: () => Promise<void> }) {
  const { sessao } = useAuth()
  const [senha, setSenha] = useState('')
  const [texto, setTexto] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [excluindo, setExcluindo] = useState(false)
  const pronto = senha.length > 0 && texto.trim().toUpperCase() === 'EXCLUIR'

  async function confirmar() {
    setErro(null); setExcluindo(true)
    try {
      if (sessao?.user.user_metadata?.avatar_path) await supabase.storage.from('avatares').remove([sessao.user.user_metadata.avatar_path])
      const { error } = await supabase.rpc('excluir_minha_conta', { p_senha: senha })
      if (error) throw error
      await aoExcluir()
    } catch (e) {
      setErro(traduzirErro((e as Error).message))
      setExcluindo(false)
    }
  }

  return (
    <Modal aberto onFechar={onFechar} titulo="Excluir conta" largura="max-w-md"
      rodape={<>
        <Botao variante="secundario" onClick={onFechar}>Cancelar</Botao>
        <Botao className="!border-red-700 !bg-red-700 !text-white hover:!bg-red-800" variante="perigo" disabled={!pronto} carregando={excluindo} onClick={confirmar}>Excluir de vez</Botao>
      </>}>
      <div className="space-y-4 text-sm text-stone-700">
        <p>Isso não pode ser desfeito. Exames e campeonatos que você criou passam para o dono da academia.</p>
        <p>Se você for dono de uma academia, exclua a academia em Configurações antes.</p>
        {erro && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 font-medium text-red-800">{erro}</p>}
        <Campo rotulo="Sua senha"><Entrada type="password" value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="current-password" /></Campo>
        <Campo rotulo='Digite "EXCLUIR" para confirmar'><Entrada value={texto} onChange={(e) => setTexto(e.target.value)} /></Campo>
      </div>
    </Modal>
  )
}
