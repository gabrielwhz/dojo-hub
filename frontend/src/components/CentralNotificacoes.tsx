import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, Bell, Check, ExternalLink, Info, Megaphone, Plus, Sparkles, Trash2, UserPlus, Wrench, X } from 'lucide-react'
import { checar, supabase } from '../lib/supabase'
import { avisarMudancaNotificacoes, Aviso, useNotificacoes } from '../lib/notificacoes'
import { useAcademia } from '../contexts/Sessao'
import { PAPEIS } from '../lib/formato'
import { AreaTexto, Botao, Campo, Carregando, Cartao, confirmar, Entrada, Etiqueta, Modal, Selecao, useAviso } from './ui'

const TIPOS: Record<Aviso['tipo'], { rotulo: string; icone: React.ReactNode; cor: 'azul' | 'verde' | 'vermelho' | 'amarelo'; fundo: string }> = {
  info:       { rotulo: 'Informação', icone: <Info className="size-4" />,          cor: 'azul',     fundo: 'bg-sky-50 text-sky-700' },
  novidade:   { rotulo: 'Novidade',   icone: <Sparkles className="size-4" />,      cor: 'verde',    fundo: 'bg-emerald-50 text-emerald-700' },
  importante: { rotulo: 'Importante', icone: <AlertTriangle className="size-4" />, cor: 'vermelho', fundo: 'bg-red-50 text-red-700' },
  manutencao: { rotulo: 'Manutenção', icone: <Wrench className="size-4" />,        cor: 'amarelo',  fundo: 'bg-amber-50 text-amber-700' },
}

/**
 * Lista de notificações: convites para academias + avisos do sistema.
 * Ao abrir, marca os avisos como lidos (depois de 2 segundos).
 * Administradores da plataforma também podem publicar e remover avisos aqui.
 */
export default function CentralNotificacoes() {
  const { avisos, convites, ehAdmin, carregando, marcarTodasLidas, aceitarConvite, recusarConvite } = useNotificacoes()
  const { recarregar, trocarAcademia } = useAcademia()
  const aviso = useAviso()
  const nav = useNavigate()
  const [publicando, setPublicando] = useState(false)
  const [ocupado, setOcupado] = useState<string | null>(null)

  useEffect(() => {
    if (carregando) return
    const t = setTimeout(() => marcarTodasLidas(), 2000)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carregando, avisos.length])

  async function aceitar(token: string) {
    setOcupado(token)
    try {
      const id = await aceitarConvite(token)
      aviso.ok('Convite aceito! Bem-vindo à equipe.')
      trocarAcademia(id)
      await recarregar()
      nav('/')
    } catch (e) { aviso.erro(e as Error) } finally { setOcupado(null) }
  }
  async function recusar(token: string) {
    if (!await confirmar('Recusar este convite?')) return
    try { await recusarConvite(token); aviso.ok('Convite recusado') } catch (e) { aviso.erro(e as Error) }
  }
  async function remover(a: Aviso) {
    if (!await confirmar(`Remover o aviso "${a.titulo}" para todos os usuários?`)) return
    try { checar(await supabase.from('avisos_sistema').delete().eq('id', a.id)); avisarMudancaNotificacoes() } catch (e) { aviso.erro(e as Error) }
  }
  async function alternar(a: Aviso) {
    try { checar(await supabase.from('avisos_sistema').update({ ativo: !a.ativo }).eq('id', a.id)); avisarMudancaNotificacoes() } catch (e) { aviso.erro(e as Error) }
  }

  if (carregando) return <Carregando />

  return (
    <div className="space-y-6">
      {/* Convites */}
      {convites.length > 0 && (
        <Cartao titulo={<span className="flex items-center gap-2"><UserPlus className="size-4 text-brand-600" /> Convites para academias</span>}>
          <ul className="divide-y divide-stone-100">
            {convites.map((c) => (
              <li key={c.token} className="flex flex-wrap items-center gap-3 px-5 py-4">
                <div className="min-w-0 flex-1">
                  <p className="font-medium"><b>{c.academia_nome}</b> convidou você como <b>{PAPEIS[c.papel]?.toLowerCase()}</b>{c.dojo_nome ? ` (${c.dojo_nome})` : ''}.</p>
                  <p className="text-xs text-stone-500">Recebido em {new Date(c.convidado_em).toLocaleDateString('pt-BR')} · vale até {new Date(c.expira_em).toLocaleDateString('pt-BR')}</p>
                </div>
                <div className="flex gap-2">
                  <Botao variante="perigo" tamanho="sm" icone={<X className="size-3.5" />} onClick={() => recusar(c.token)}>Recusar</Botao>
                  <Botao tamanho="sm" icone={<Check className="size-3.5" />} carregando={ocupado === c.token} onClick={() => aceitar(c.token)}>Aceitar</Botao>
                </div>
              </li>
            ))}
          </ul>
        </Cartao>
      )}

      {/* Avisos do sistema */}
      <Cartao titulo={<span className="flex items-center gap-2"><Bell className="size-4 text-brand-600" /> Avisos do sistema</span>}
        acao={ehAdmin && <Botao tamanho="sm" icone={<Plus className="size-3.5" />} onClick={() => setPublicando(true)}>Publicar aviso</Botao>}>
        {avisos.length === 0 ? (
          <div className="px-5 py-12 text-center text-sm text-stone-500"><Megaphone className="mx-auto mb-2 size-8 text-stone-300" />Nenhum aviso por enquanto.</div>
        ) : (
          <ul className="divide-y divide-stone-100">
            {avisos.map((a) => {
              const t = TIPOS[a.tipo] ?? TIPOS.info
              const inativo = !a.ativo || (a.expira_em && new Date(a.expira_em) < new Date())
              return (
                <li key={a.id} className={`flex gap-4 px-5 py-4 ${!a.lido && !inativo ? 'bg-brand-50/50' : ''} ${inativo ? 'opacity-50' : ''}`}>
                  <div className={`flex size-9 shrink-0 items-center justify-center rounded-full ${t.fundo}`}>{t.icone}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold">{a.titulo}</p>
                      <Etiqueta cor={t.cor}>{t.rotulo}</Etiqueta>
                      {!a.lido && !inativo && <span className="size-2 rounded-full bg-brand-600" title="Não lido" />}
                      {inativo && <Etiqueta>oculto</Etiqueta>}
                    </div>
                    <p className="mt-1 whitespace-pre-line text-sm text-stone-700">{a.mensagem}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-stone-500">
                      <span>{new Date(a.publicado_em).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' })}</span>
                      {a.link && <a href={a.link} target="_blank" rel="noreferrer" className="flex items-center gap-1 font-medium text-brand-700 hover:underline">Saiba mais <ExternalLink className="size-3" /></a>}
                      {ehAdmin && <>
                        <button onClick={() => alternar(a)} className="underline hover:text-stone-800">{a.ativo ? 'Ocultar' : 'Mostrar'}</button>
                        <button onClick={() => remover(a)} className="flex items-center gap-1 text-red-600 hover:underline"><Trash2 className="size-3" /> Remover</button>
                      </>}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Cartao>

      {publicando && <ModalPublicar onFechar={() => setPublicando(false)} />}
    </div>
  )
}

/** Formulário para o administrador da plataforma publicar um aviso para todos. */
function ModalPublicar({ onFechar }: { onFechar: () => void }) {
  const aviso = useAviso()
  const [f, setF] = useState({ titulo: '', mensagem: '', tipo: 'novidade', link: '', expira_em: '' })
  const [salvando, setSalvando] = useState(false)
  async function publicar() {
    setSalvando(true)
    try {
      checar(await supabase.from('avisos_sistema').insert({
        titulo: f.titulo, mensagem: f.mensagem, tipo: f.tipo, link: f.link || null,
        expira_em: f.expira_em ? new Date(f.expira_em + 'T23:59:59').toISOString() : null,
      }))
      aviso.ok('Aviso publicado para todos os usuários')
      avisarMudancaNotificacoes()
      onFechar()
    } catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }
  return (
    <Modal aberto onFechar={onFechar} titulo="Publicar aviso para todos os usuários"
      rodape={<><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao><Botao carregando={salvando} disabled={!f.titulo || !f.mensagem} onClick={publicar}>Publicar</Botao></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo rotulo="Título" className="sm:col-span-2"><Entrada value={f.titulo} maxLength={120} onChange={(e) => setF({ ...f, titulo: e.target.value })} placeholder="Ex.: Nova função: exame de faixa em lote" /></Campo>
        <Campo rotulo="Mensagem" className="sm:col-span-2"><AreaTexto rows={4} value={f.mensagem} onChange={(e) => setF({ ...f, mensagem: e.target.value })} /></Campo>
        <Campo rotulo="Tipo">
          <Selecao value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value })} opcoes={Object.entries(TIPOS).map(([valor, t]) => ({ valor, rotulo: t.rotulo }))} />
        </Campo>
        <Campo rotulo="Some sozinho em (opcional)"><Entrada type="date" value={f.expira_em} onChange={(e) => setF({ ...f, expira_em: e.target.value })} /></Campo>
        <Campo rotulo="Link “Saiba mais” (opcional)" className="sm:col-span-2"><Entrada value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} placeholder="https://…" /></Campo>
      </div>
    </Modal>
  )
}
