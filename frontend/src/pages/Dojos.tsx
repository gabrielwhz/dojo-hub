import AjudaPagina from '../components/Ajuda'
import { FormEvent, useState } from 'react'
import { Copy, ExternalLink, Pencil, Plus, RefreshCw, MapPin } from 'lucide-react'
import { checar, supabase } from '../lib/supabase'
import { useAcademia, Dojo } from '../contexts/Sessao'
import { urlApp } from '../lib/urls'
import { buscarCep, mascaraCep, mascaraTelefone, soDigitos } from '../lib/formato'
import { Botao, Cabecalho, Campo, Cartao, confirmar, Entrada, Etiqueta, Modal, useAviso } from '../components/ui'

const vazio = { nome: '', telefone: '', email: '', cep: '', logradouro: '', numero: '', complemento: '', bairro: '', cidade: '', uf: '' }

export default function Dojos() {
  const { academia, dojos, recarregar, pode } = useAcademia()
  const aviso = useAviso()
  const [editando, setEditando] = useState<Partial<Dojo> & Record<string, any> | null>(null)
  const [salvando, setSalvando] = useState(false)

  const link = (d: Dojo) => urlApp(`/matricula/${d.token_matricula}`)

  async function salvar(e: FormEvent) {
    e.preventDefault()
    if (!editando) return
    setSalvando(true)
    try {
      const { id, token_matricula, academy_id, created_at, updated_at, ...campos } = editando as any
      const slug = campos.nome.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
      const payload = { ...campos, cep: soDigitos(campos.cep ?? ''), uf: (campos.uf ?? '').toUpperCase() || null }
      if (id) checar(await supabase.from('dojos').update(payload).eq('id', id))
      else checar(await supabase.from('dojos').insert({ ...payload, slug, academy_id: academia!.id }))
      aviso.ok('Dojô salvo')
      setEditando(null)
      await recarregar()
    } catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }

  async function alternar(d: Dojo, campo: 'ativo' | 'matricula_online_ativa') {
    try {
      checar(await supabase.from('dojos').update({ [campo]: !d[campo] }).eq('id', d.id))
      await recarregar()
    } catch (e) { aviso.erro(e as Error) }
  }

  async function novoLink(d: Dojo) {
    if (!confirmar('Gerar um novo link? O link antigo deixará de funcionar.')) return
    try {
      checar(await supabase.from('dojos').update({ token_matricula: crypto.randomUUID() }).eq('id', d.id))
      await recarregar(); aviso.ok('Novo link gerado')
    } catch (e) { aviso.erro(e as Error) }
  }

  const set = (k: string, v: string) => setEditando((x) => ({ ...x!, [k]: v }))

  return (
    <>
      <Cabecalho titulo="Dojôs" subtitulo="Locais de treino da academia. Cada dojô tem sua própria base de alunos e seu link de matrícula."
        acoes={pode.gerir && <Botao icone={<Plus className="size-4" />} onClick={() => setEditando({ ...vazio })}>Novo dojô</Botao>} />
      <AjudaPagina id="dojos" passos={[
          <>Cadastre cada <b>local de treino</b> da academia. Cada dojô tem a própria lista de alunos.</>,
          <>Cada dojô tem um <b>link de matrícula</b>: copie e mande para os pais pelo WhatsApp ou Instagram.</>,
          <>Use <b>Pausar</b> para parar de receber fichas, e <b>Novo link</b> se o link foi parar onde não devia.</>,
        ]} />

      {dojos.length === 0 && (
        <Cartao className="p-10 text-center">
          <MapPin className="mx-auto size-10 text-stone-300" />
          <p className="mt-3 font-medium">Nenhum dojô cadastrado</p>
          <p className="mt-1 text-sm text-stone-500">Cadastre o primeiro local de treino para começar a receber matrículas.</p>
        </Cartao>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {dojos.map((d: any) => (
          <Cartao key={d.id} className="p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold">{d.nome}</h3>
                <p className="text-sm text-stone-500">{[d.logradouro, d.numero, d.bairro].filter(Boolean).join(', ') || 'Endereço não informado'}{d.cidade ? ` · ${d.cidade}/${d.uf ?? ''}` : ''}</p>
              </div>
              <div className="flex items-center gap-2">
                {d.ativo ? <Etiqueta cor="verde">Ativo</Etiqueta> : <Etiqueta>Inativo</Etiqueta>}
                {pode.gerir && <Botao variante="fantasma" tamanho="sm" onClick={() => setEditando(d)}><Pencil className="size-4" /></Botao>}
              </div>
            </div>

            <div className="mt-4 rounded-lg bg-stone-50 p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-stone-500">Link de matrícula online</span>
                {d.matricula_online_ativa ? <Etiqueta cor="verde">Recebendo fichas</Etiqueta> : <Etiqueta cor="amarelo">Pausado</Etiqueta>}
              </div>
              <div className="mt-2 truncate rounded-md border border-stone-200 bg-white px-2 py-1.5 font-mono text-xs text-stone-600">{link(d)}</div>
              <div className="mt-2 flex flex-wrap gap-2">
                <Botao tamanho="sm" variante="secundario" icone={<Copy className="size-3.5" />}
                  onClick={() => { navigator.clipboard.writeText(link(d)); aviso.ok('Link copiado! Envie aos pais pelo WhatsApp.') }}>Copiar</Botao>
                <a href={link(d)} target="_blank" rel="noreferrer"><Botao tamanho="sm" variante="secundario" icone={<ExternalLink className="size-3.5" />}>Abrir</Botao></a>
                {pode.gerir && <>
                  <Botao tamanho="sm" variante="fantasma" onClick={() => alternar(d, 'matricula_online_ativa')}>{d.matricula_online_ativa ? 'Pausar' : 'Reativar'}</Botao>
                  <Botao tamanho="sm" variante="fantasma" icone={<RefreshCw className="size-3.5" />} onClick={() => novoLink(d)}>Novo link</Botao>
                </>}
              </div>
            </div>
          </Cartao>
        ))}
      </div>

      <Modal aberto={!!editando} onFechar={() => setEditando(null)} titulo={editando?.id ? 'Editar dojô' : 'Novo dojô'}
        rodape={<>
          {editando?.id && <Botao variante="perigo" className="mr-auto" onClick={() => { alternar(editando as Dojo, 'ativo'); setEditando(null) }}>{editando.ativo ? 'Desativar' : 'Reativar'}</Botao>}
          <Botao variante="secundario" onClick={() => setEditando(null)}>Cancelar</Botao>
          <Botao form="form-dojo" type="submit" carregando={salvando}>Salvar</Botao>
        </>}>
        {editando && (
          <form id="form-dojo" onSubmit={salvar} className="grid gap-4 sm:grid-cols-6">
            <Campo rotulo="Nome *" className="sm:col-span-6"><Entrada required value={editando.nome ?? ''} onChange={(e) => set('nome', e.target.value)} placeholder="Ex.: Dojô Centro" /></Campo>
            <Campo rotulo="Telefone" className="sm:col-span-3"><Entrada value={editando.telefone ?? ''} onChange={(e) => set('telefone', mascaraTelefone(e.target.value))} /></Campo>
            <Campo rotulo="E-mail" className="sm:col-span-3"><Entrada type="email" value={editando.email ?? ''} onChange={(e) => set('email', e.target.value)} /></Campo>
            <Campo rotulo="CEP" className="sm:col-span-2"><Entrada value={mascaraCep(editando.cep ?? '')} onChange={async (e) => {
              set('cep', e.target.value)
              const end = await buscarCep(e.target.value)
              if (end) setEditando((x) => ({ ...x!, ...end }))
            }} /></Campo>
            <Campo rotulo="Rua" className="sm:col-span-4"><Entrada value={editando.logradouro ?? ''} onChange={(e) => set('logradouro', e.target.value)} /></Campo>
            <Campo rotulo="Número" className="sm:col-span-2"><Entrada value={editando.numero ?? ''} onChange={(e) => set('numero', e.target.value)} /></Campo>
            <Campo rotulo="Bairro" className="sm:col-span-4"><Entrada value={editando.bairro ?? ''} onChange={(e) => set('bairro', e.target.value)} /></Campo>
            <Campo rotulo="Cidade" className="sm:col-span-4"><Entrada value={editando.cidade ?? ''} onChange={(e) => set('cidade', e.target.value)} /></Campo>
            <Campo rotulo="UF" className="sm:col-span-2"><Entrada maxLength={2} value={editando.uf ?? ''} onChange={(e) => set('uf', e.target.value.toUpperCase())} /></Campo>
          </form>
        )}
      </Modal>
    </>
  )
}
