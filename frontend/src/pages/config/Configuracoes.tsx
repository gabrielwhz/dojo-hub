import { ModalExcluirDeVez, ZonaDePerigo } from '../../components/ExcluirDeVez'
import { CartaoPagamentos, CartaoWhatsApp, useStatusIntegracoes } from '../../components/IntegracoesGerenciadas'
import AjudaPagina from '../../components/Ajuda'
import { useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowDown, ArrowUp, Copy, Plus, Trash2, Upload } from 'lucide-react'
import { checar, supabase, urlPublicaLogo } from '../../lib/supabase'
import { useCarregar } from '../../lib/useCarregar'
import { useAcademia } from '../../contexts/Sessao'
import { PAPEIS, reais } from '../../lib/formato'
import { urlApp } from '../../lib/urls'
import { integracao } from '../../lib/integracoes'
import { SUPABASE_URL } from '../../config'
import {
  Abas, AreaTexto, Botao, Cabecalho, Campo, Carregando, Cartao, confirmar, Entrada, Erro, Etiqueta, Modal, Selecao, Tabela, Td, useAviso,
} from '../../components/ui'

export default function Configuracoes() {
  const [params, setParams] = useSearchParams()
  const aba = params.get('aba') ?? 'academia'
  return (
    <>
      <Cabecalho titulo="Configurações" />
      <AjudaPagina id="configuracoes" passos={[
          <><b>Academia</b>: dados, logo, multa e juros. <b>Planos</b>: os valores que aparecem na ficha de matrícula.</>,
          <><b>Graduações</b>: as faixas e suas cores. <b>Contrato</b>: o texto que os pais leem e assinam na ficha.</>,
          <><b>Equipe</b>: convide professores e financeiro. <b>Integrações</b>: boleto e PIX (Asaas) e WhatsApp.</>,
        ]} />
      <Abas ativa={aba} onChange={(a) => setParams({ aba: a })} abas={[
        { id: 'academia', rotulo: 'Academia' }, { id: 'planos', rotulo: 'Planos' }, { id: 'graduacoes', rotulo: 'Graduações' },
        { id: 'contrato', rotulo: 'Contrato' }, { id: 'equipe', rotulo: 'Equipe' }, { id: 'integracoes', rotulo: 'Integrações' },
      ]} />
      {aba === 'academia' && <Academia />}
      {aba === 'planos' && <Planos />}
      {aba === 'graduacoes' && <Graduacoes />}
      {aba === 'contrato' && <Contrato />}
      {aba === 'equipe' && <Equipe />}
      {aba === 'integracoes' && <Integracoes />}
    </>
  )
}

// ---------------------------------------------------------------- Academia
function Academia() {
  const { academia, recarregar: recarregarCtx } = useAcademia()
  const aviso = useAviso()
  const navegar = useNavigate()
  const [excluindo, setExcluindo] = useState(false)
  const [saldoPreso, setSaldoPreso] = useState<number | null>(null)
  async function abrirExclusao() {
    // Dinheiro ainda na conta de recebimento: precisa transferir antes de excluir
    setSaldoPreso(null)
    try {
      const st = (await supabase.rpc('status_integracoes', { p_academy: academia!.id })).data as any
      if (st?.pagamento?.gerenciado && st.pagamento.status === 'aprovada') {
        const r = await integracao<{ saldo: number | null }>('pg_saldo', { academia: academia!.id })
        if ((r.saldo ?? 0) > 0) setSaldoPreso(r.saldo)
      }
    } catch { /* sem integração: segue */ }
    setExcluindo(true)
  }
  const logoRef = useRef<HTMLInputElement>(null)
  const { dados, setDados, carregando, erro, recarregar } = useCarregar(async () =>
    checar(await supabase.from('academies').select('*').eq('id', academia!.id).single()) as any, [academia?.id])
  if (carregando) return <Carregando />
  if (erro) return <Erro msg={erro} />
  const a = dados!
  const set = (k: string, v: any) => setDados({ ...a, [k]: v })

  async function salvar() {
    try {
      checar(await supabase.from('academies').update({
        nome: a.nome, cnpj: a.cnpj, email: a.email, telefone: a.telefone,
        multa_percentual: Number(a.multa_percentual), juros_mes_percentual: Number(a.juros_mes_percentual),
        dia_vencimento_padrao: Number(a.dia_vencimento_padrao),
      }).eq('id', a.id))
      aviso.ok('Dados da academia salvos'); recarregarCtx()
    } catch (e) { aviso.erro(e as Error) }
  }
  async function logo(arq: File) {
    try {
      const caminho = `${a.id}/logo-${Date.now()}.${arq.name.split('.').pop()}`
      const { error } = await supabase.storage.from('logos').upload(caminho, arq, { upsert: true, contentType: arq.type })
      if (error) throw error
      checar(await supabase.from('academies').update({ logo_path: caminho }).eq('id', a.id))
      aviso.ok('Logo atualizado'); recarregar()
    } catch (e) { aviso.erro(e as Error) }
  }

  return (
    <>
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      <Cartao titulo="Dados da academia" className="lg:col-span-2">
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <Campo rotulo="Nome" className="sm:col-span-2"><Entrada value={a.nome} onChange={(e) => set('nome', e.target.value)} /></Campo>
          <Campo rotulo="CNPJ"><Entrada value={a.cnpj ?? ''} onChange={(e) => set('cnpj', e.target.value)} /></Campo>
          <Campo rotulo="Telefone"><Entrada value={a.telefone ?? ''} onChange={(e) => set('telefone', e.target.value)} /></Campo>
          <Campo rotulo="E-mail" className="sm:col-span-2"><Entrada value={a.email ?? ''} onChange={(e) => set('email', e.target.value)} /></Campo>
          <div className="sm:col-span-2 border-t border-stone-100 pt-4"><h4 className="text-sm font-semibold">Regras de cobrança</h4></div>
          <Campo rotulo="Multa por atraso (%)"><Entrada type="number" step="0.01" value={a.multa_percentual} onChange={(e) => set('multa_percentual', e.target.value)} /></Campo>
          <Campo rotulo="Juros ao mês (%)"><Entrada type="number" step="0.01" value={a.juros_mes_percentual} onChange={(e) => set('juros_mes_percentual', e.target.value)} /></Campo>
          <Campo rotulo="Dia de vencimento padrão" ajuda="Entre 1 e 28"><Entrada type="number" min={1} max={28} value={a.dia_vencimento_padrao} onChange={(e) => set('dia_vencimento_padrao', e.target.value)} /></Campo>
        </div>
        <div className="flex justify-end border-t border-stone-100 px-5 py-3"><Botao onClick={salvar}>Salvar</Botao></div>
      </Cartao>
      <Cartao titulo="Logo">
        <div className="flex flex-col items-center gap-4 p-5">
          {a.logo_path ? <img src={urlPublicaLogo(a.logo_path)!} className="size-32 rounded-lg border border-stone-200 object-contain p-2" />
            : <div className="flex size-32 items-center justify-center rounded-lg border-2 border-dashed border-stone-200 text-sm text-stone-400">Sem logo</div>}
          <Botao variante="secundario" icone={<Upload className="size-4" />} onClick={() => logoRef.current?.click()}>Enviar logo</Botao>
          <input ref={logoRef} type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && logo(e.target.files[0])} />
          <p className="text-center text-xs text-stone-500">Aparece na ficha de matrícula online.</p>
        </div>
      </Cartao>
    </div>

    {academia?.papel === 'dono' && (
      <ZonaDePerigo titulo="Excluir esta academia"
        texto="Apaga a academia inteira: dojôs, equipe, alunos, matrículas, financeiro, ranking e integrações."
        botao="Excluir academia" onClick={abrirExclusao} />
    )}
    <ModalExcluirDeVez aberto={excluindo} onFechar={() => setExcluindo(false)} titulo="Excluir academia de vez"
      nome={a.nome} rotuloNome="o nome da academia"
      avisos={[
        <>Apaga <b>tudo</b>: dojôs, equipe, alunos, matrículas, contratos, cobranças, caixa, ranking, fotos e documentos.</>,
        <>Os professores e administradores perdem o acesso na hora.</>,
        <>Boletos e Pix em aberto são cancelados no banco, e o WhatsApp é desconectado.</>,
      ]}
      bloqueio={saldoPreso ? <>Ainda há <b>{reais(saldoPreso)}</b> na conta de recebimento desta academia. Antes de excluir, transfira esse dinheiro em <b>Configurações → Integrações → Transferir agora</b>.</> : undefined}
      onConfirmar={async (nome, senha) => {
        const { data, error } = await supabase.rpc('excluir_academia', { p_academy: a.id, p_nome: nome, p_senha: senha })
        if (error) return error.message
        if (!(data as any)?.ok) return (data as any)?.erro ?? 'Não foi possível excluir.'
        aviso.ok(`A academia ${a.nome} foi excluída.`)
        await recarregarCtx()
        navegar('/inicio')
        return null
      }} />
    </>
  )
}

// ---------------------------------------------------------------- Planos
function Planos() {
  const { academia, dojos } = useAcademia()
  const aviso = useAviso()
  const [ed, setEd] = useState<any | null>(null)
  const { dados, carregando, erro, recarregar } = useCarregar(async () =>
    checar(await supabase.from('planos').select('*, dojos(nome)').eq('academy_id', academia!.id).order('nome')) as any[], [academia?.id])

  async function salvar() {
    try {
      const p = { nome: ed.nome, valor_mensal: Number(String(ed.valor_mensal).replace(',', '.')), taxa_matricula: Number(String(ed.taxa_matricula || 0).replace(',', '.')), dojo_id: ed.dojo_id || null, ativo: ed.ativo }
      if (ed.id) checar(await supabase.from('planos').update(p).eq('id', ed.id))
      else checar(await supabase.from('planos').insert({ ...p, academy_id: academia!.id }))
      aviso.ok('Plano salvo'); setEd(null); recarregar()
    } catch (e) { aviso.erro(e as Error) }
  }

  if (carregando) return <Carregando />
  if (erro) return <Erro msg={erro} />
  return (
    <Cartao titulo="Planos de mensalidade" acao={<Botao tamanho="sm" icone={<Plus className="size-3.5" />} onClick={() => setEd({ nome: '', valor_mensal: '', taxa_matricula: '', dojo_id: '', ativo: true })}>Novo plano</Botao>}>
      <Tabela colunas={['Plano', 'Mensalidade', 'Taxa de matrícula', 'Vale para', 'Status', '']} vazio="Nenhum plano. Ex.: Infantil 2x/semana — R$ 150">
        {dados!.map((p) => (
          <tr key={p.id}>
            <Td className="font-medium">{p.nome}</Td>
            <Td className="tabular-nums">{reais(p.valor_mensal)}</Td>
            <Td className="tabular-nums">{reais(p.taxa_matricula)}</Td>
            <Td className="text-stone-600">{p.dojos?.nome ?? 'Todos os dojôs'}</Td>
            <Td>{p.ativo ? <Etiqueta cor="verde">Ativo</Etiqueta> : <Etiqueta>Inativo</Etiqueta>}</Td>
            <Td><Botao tamanho="sm" variante="fantasma" onClick={() => setEd({ ...p, dojo_id: p.dojo_id ?? '' })}>Editar</Botao></Td>
          </tr>
        ))}
      </Tabela>
      <Modal aberto={!!ed} onFechar={() => setEd(null)} titulo={ed?.id ? 'Editar plano' : 'Novo plano'}
        rodape={<><Botao variante="secundario" onClick={() => setEd(null)}>Cancelar</Botao><Botao onClick={salvar}>Salvar</Botao></>}>
        {ed && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo rotulo="Nome" className="sm:col-span-2"><Entrada value={ed.nome} onChange={(e) => setEd({ ...ed, nome: e.target.value })} placeholder="Ex.: Adulto 3x/semana" /></Campo>
            <Campo rotulo="Mensalidade (R$)"><Entrada inputMode="decimal" value={ed.valor_mensal} onChange={(e) => setEd({ ...ed, valor_mensal: e.target.value })} /></Campo>
            <Campo rotulo="Taxa de matrícula (R$)"><Entrada inputMode="decimal" value={ed.taxa_matricula} onChange={(e) => setEd({ ...ed, taxa_matricula: e.target.value })} /></Campo>
            <Campo rotulo="Vale para" className="sm:col-span-2"><Selecao value={ed.dojo_id} vazio="Todos os dojôs" onChange={(e) => setEd({ ...ed, dojo_id: e.target.value })} opcoes={dojos.map((d) => ({ valor: d.id, rotulo: d.nome }))} /></Campo>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-600" checked={ed.ativo} onChange={(e) => setEd({ ...ed, ativo: e.target.checked })} /> Plano ativo</label>
          </div>
        )}
      </Modal>
    </Cartao>
  )
}

// ---------------------------------------------------------------- Graduações
function Graduacoes() {
  const { academia } = useAcademia()
  const aviso = useAviso()
  const { dados, carregando, erro, recarregar } = useCarregar(async () =>
    checar(await supabase.from('graduacoes').select('*').eq('academy_id', academia!.id).order('ordem')) as any[], [academia?.id])

  async function atualizar(g: any, campos: any) {
    try { checar(await supabase.from('graduacoes').update(campos).eq('id', g.id)); recarregar() } catch (e) { aviso.erro(e as Error) }
  }
  async function adicionar() {
    const ordem = Math.max(0, ...(dados ?? []).map((g) => g.ordem)) + 1
    try { checar(await supabase.from('graduacoes').insert({ academy_id: academia!.id, nome: 'Nova faixa', cor_hex: '#888888', ordem })); recarregar() } catch (e) { aviso.erro(e as Error) }
  }
  async function mover(i: number, dir: -1 | 1) {
    const a = dados![i], b = dados![i + dir]
    if (!b) return
    try {
      // troca a ordem usando um valor temporário (ordem é única por academia)
      checar(await supabase.from('graduacoes').update({ ordem: -1 }).eq('id', a.id))
      checar(await supabase.from('graduacoes').update({ ordem: a.ordem }).eq('id', b.id))
      checar(await supabase.from('graduacoes').update({ ordem: b.ordem }).eq('id', a.id))
      recarregar()
    } catch (e) { aviso.erro(e as Error) }
  }
  async function excluir(g: any) {
    if (!await confirmar(`Excluir "${g.nome}"? Só é possível se nenhum aluno usar esta faixa.`)) return
    try { checar(await supabase.from('graduacoes').delete().eq('id', g.id)); recarregar() } catch { aviso.erro('Esta faixa está em uso. Desative-a em vez de excluir.') }
  }

  if (carregando) return <Carregando />
  if (erro) return <Erro msg={erro} />
  return (
    <Cartao titulo="Faixas e graduações" acao={<Botao tamanho="sm" icone={<Plus className="size-3.5" />} onClick={adicionar}>Adicionar</Botao>}>
      <ul className="divide-y divide-stone-100">
        {dados!.map((g, i) => (
          <li key={g.id} className={`flex flex-wrap items-center gap-3 px-5 py-3 ${g.ativo ? '' : 'opacity-50'}`}>
            <div className="flex flex-col">
              <button className="text-stone-400 hover:text-stone-700 disabled:opacity-20" disabled={i === 0} onClick={() => mover(i, -1)}><ArrowUp className="size-3.5" /></button>
              <button className="text-stone-400 hover:text-stone-700 disabled:opacity-20" disabled={i === dados!.length - 1} onClick={() => mover(i, 1)}><ArrowDown className="size-3.5" /></button>
            </div>
            <input type="color" value={g.cor_hex ?? '#888888'} onChange={(e) => atualizar(g, { cor_hex: e.target.value })} className="h-8 w-12 cursor-pointer rounded border border-stone-200" />
            <Entrada className="w-56" defaultValue={g.nome} onBlur={(e) => e.target.value !== g.nome && atualizar(g, { nome: e.target.value })} />
            <Entrada className="w-28" defaultValue={g.kyu_dan ?? ''} placeholder="kyu/dan" onBlur={(e) => e.target.value !== (g.kyu_dan ?? '') && atualizar(g, { kyu_dan: e.target.value || null })} />
            <label className="ml-auto flex items-center gap-2 text-xs text-stone-500"><input type="checkbox" className="size-4 accent-brand-600" checked={g.ativo} onChange={() => atualizar(g, { ativo: !g.ativo })} /> Ativa</label>
            <Botao tamanho="sm" variante="fantasma" onClick={() => excluir(g)}><Trash2 className="size-4" /></Botao>
          </li>
        ))}
      </ul>
    </Cartao>
  )
}

// ---------------------------------------------------------------- Contrato
const VARS_CONTRATO = ['academia_nome', 'academia_cnpj', 'dojo_nome', 'dojo_endereco', 'aluno_nome', 'aluno_cpf', 'aluno_nascimento', 'aluno_idade', 'aluno_endereco',
  'responsavel_nome', 'responsavel_cpf', 'responsavel_telefone', 'responsavel_email', 'plano_nome', 'valor_mensal', 'dia_vencimento', 'multa_percentual', 'juros_mes_percentual', 'data_hoje']

function Contrato() {
  const { academia } = useAcademia()
  const aviso = useAviso()
  const { dados, setDados, carregando, erro } = useCarregar(async () => {
    const modelo = checar(await supabase.from('modelos_contrato').select('*').eq('academy_id', academia!.id).eq('padrao', true).maybeSingle()) as any
    return { modelo }
  }, [academia?.id])
  if (carregando) return <Carregando />
  if (erro) return <Erro msg={erro} />
  const { modelo } = dados!

  async function salvarModelo() {
    try {
      if (modelo?.id) checar(await supabase.from('modelos_contrato').update({ conteudo_markdown: modelo.conteudo_markdown }).eq('id', modelo.id))
      else checar(await supabase.from('modelos_contrato').insert({ academy_id: academia!.id, nome: 'Contrato padrão', padrao: true, conteudo_markdown: modelo?.conteudo_markdown ?? '' }))
      aviso.ok('Modelo de contrato salvo. Vale para os próximos contratos.')
    } catch (e) { aviso.erro(e as Error) }
  }
  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-brand-200 bg-brand-50 p-4 text-sm text-stone-700">
        <b>Como o contrato é assinado:</b> na ficha online, os pais escolhem o plano, leem este contrato já preenchido, assinam na tela e tiram uma selfie.
        Ficam registrados o texto exato e o código SHA-256 dele, a assinatura, a selfie, a data e a hora, o IP e o navegador.
        A academia só confere e aceita ou recusa em <b>Matrículas</b>.
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Cartao titulo="Modelo de contrato" className="lg:col-span-2" acao={<Botao tamanho="sm" onClick={salvarModelo}>Salvar</Botao>}>
          <div className="p-5">
            <AreaTexto rows={26} className="font-mono text-xs leading-relaxed" value={modelo?.conteudo_markdown ?? ''}
              onChange={(e) => setDados({ ...dados!, modelo: { ...(modelo ?? {}), conteudo_markdown: e.target.value } })} />
            <p className="mt-2 text-xs text-stone-500">Formato: <code># Título</code>, <code>## Seção</code>, <code>**negrito**</code>. Revise o texto com um advogado.</p>
          </div>
        </Cartao>
        <Cartao titulo="Variáveis">
          <div className="space-y-1 p-5">
            <p className="mb-3 text-xs text-stone-500">São trocadas automaticamente pelos dados da matrícula. Clique para copiar.</p>
            {VARS_CONTRATO.map((v) => (
              <button key={v} onClick={() => { navigator.clipboard.writeText(`{{${v}}}`); aviso.ok(`{{${v}}} copiado`) }}
                className="block w-full rounded px-2 py-1 text-left font-mono text-xs text-stone-700 hover:bg-brand-50 hover:text-brand-700">{`{{${v}}}`}</button>
            ))}
          </div>
        </Cartao>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- Equipe
type Acesso = { papel: string; todos: boolean; dojos: string[]; financeiro: boolean; ranking: boolean }

/**
 * Escolha de papel, dojôs (um, vários ou todos) e acesso ao financeiro.
 * O acesso ao financeiro só aparece para Professor: ele vê o financeiro
 * apenas dos dojôs marcados (ou de todos, se "Todos os dojôs" estiver marcado).
 */
function SeletorAcesso({ valor, onChange }: { valor: Acesso; onChange: (a: Acesso) => void }) {
  const { dojos } = useAcademia()
  const alternarDojo = (id: string, marcar: boolean) =>
    onChange({ ...valor, dojos: marcar ? [...valor.dojos, id] : valor.dojos.filter((d) => d !== id) })
  const nomesDojos = valor.todos ? 'todos os dojôs' : dojos.filter((d) => valor.dojos.includes(d.id)).map((d) => d.nome).join(', ') || 'nenhum dojô'

  return (
    <div className="space-y-4">
      <Campo rotulo="Papel">
        <Selecao value={valor.papel} onChange={(e) => onChange({ ...valor, papel: e.target.value })}
          opcoes={['professor', 'financeiro', 'admin'].map((p) => ({ valor: p, rotulo: PAPEIS[p] }))} />
      </Campo>

      <div>
        <p className="mb-1.5 text-sm font-medium text-stone-700">Acesso aos dojôs</p>
        <div className="rounded-lg border border-stone-200">
          <label className="flex items-center gap-2 border-b border-stone-100 px-3 py-2 text-sm font-medium">
            <input type="checkbox" className="size-4 accent-brand-600" checked={valor.todos} onChange={(e) => onChange({ ...valor, todos: e.target.checked })} />
            Todos os dojôs <span className="font-normal text-stone-500">(inclusive os que forem criados depois)</span>
          </label>
          {!valor.todos && dojos.map((d) => (
            <label key={d.id} className="flex items-center gap-2 px-3 py-1.5 pl-8 text-sm">
              <input type="checkbox" className="size-4 accent-brand-600" checked={valor.dojos.includes(d.id)} onChange={(e) => alternarDojo(d.id, e.target.checked)} />
              {d.nome}
            </label>
          ))}
        </div>
      </div>

      {valor.papel === 'professor' && (
        <label className="flex items-start gap-3 rounded-lg border border-stone-200 p-3">
          <input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={valor.financeiro} onChange={(e) => onChange({ ...valor, financeiro: e.target.checked })} />
          <span className="text-sm">
            <span className="font-medium">Acesso ao financeiro</span>
            <span className="block text-stone-500">
              Vê as cobranças, recebe pagamentos em espécie e lança no caixa <b>somente de {nomesDojos}</b>.
              {valor.todos && ' Com todos os dojôs, também gera as mensalidades e vê as despesas gerais da academia.'}
            </span>
          </span>
        </label>
      )}
      {valor.papel === 'professor' && (
        <label className="flex items-start gap-3 rounded-lg border border-stone-200 p-3">
          <input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={valor.ranking} onChange={(e) => onChange({ ...valor, ranking: e.target.checked })} />
          <span className="text-sm">
            <span className="font-medium">Pode lançar pontos no ranking</span>
            <span className="block text-stone-500">
              Cadastra competições e marca inscrições e medalhas <b>somente dos atletas de {nomesDojos}</b>.
              {valor.todos ? ' Como tem todos os dojôs, também edita e exclui competições.' : ' Editar ou excluir competições fica com você (valem para todos os dojôs).'}
              {' '}Sem essa opção, ele só vê o ranking.
            </span>
          </span>
        </label>
      )}
      {valor.papel === 'financeiro' && <p className="text-xs text-stone-500">O papel Financeiro já tem acesso ao financeiro dos dojôs escolhidos.</p>}
      {valor.papel === 'admin' && <p className="text-xs text-stone-500">Administrador pode tudo nos dojôs escolhidos, exceto excluir ou transferir a academia.</p>}
    </div>
  )
}

const acessoValido = (a: Acesso) => a.todos || a.dojos.length > 0

function Equipe() {
  const { academia, dojos, pode } = useAcademia()
  const aviso = useAviso()
  const [convite, setConvite] = useState<(Acesso & { email: string }) | null>(null)
  const [editando, setEditando] = useState<(Acesso & { user_id: string; email: string }) | null>(null)
  const [salvando, setSalvando] = useState(false)
  const { dados, carregando, erro, recarregar } = useCarregar(async () => {
    const membros = checar(await supabase.rpc('equipe_academia', { p_academy: academia!.id })) as any[]
    const convites = checar(await supabase.from('academy_invites').select('*').eq('academy_id', academia!.id).is('aceito_em', null).order('created_at', { ascending: false })) as any[]
    return { membros, convites }
  }, [academia?.id])

  const linkConvite = (t: string) => urlApp(`/convite/${t}`)
  const nomeDojo = (id: string) => dojos.find((d) => d.id === id)?.nome ?? '—'

  async function convidar() {
    if (!convite || !convite.email.includes('@')) return aviso.erro('Informe o e-mail')
    if (!acessoValido(convite)) return aviso.erro('Marque pelo menos um dojô (ou "Todos os dojôs")')
    setSalvando(true)
    try {
      const r = checar(await supabase.from('academy_invites').insert({
        academy_id: academia!.id, email: convite.email.trim().toLowerCase(), papel: convite.papel,
        dojo_ids: convite.todos ? null : convite.dojos,
        acesso_financeiro: convite.papel === 'professor' && convite.financeiro,
        lanca_ranking: convite.papel !== 'professor' || convite.ranking,
      }).select().single()) as any
      navigator.clipboard?.writeText(linkConvite(r.token)).catch(() => {})
      aviso.ok('Convite criado e link copiado. O convite também aparece para a pessoa na tela Início, ao entrar com esse e-mail.')
      setConvite(null); recarregar()
    } catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }
  async function salvarAcesso() {
    if (!editando || !acessoValido(editando)) return aviso.erro('Marque pelo menos um dojô (ou "Todos os dojôs")')
    setSalvando(true)
    try {
      checar(await supabase.rpc('atualizar_acesso_membro', {
        p_academy: academia!.id, p_user: editando.user_id, p_papel: editando.papel,
        p_dojos: editando.todos ? null : editando.dojos, p_financeiro: editando.financeiro, p_ranking: editando.ranking,
      }))
      aviso.ok('Acesso atualizado'); setEditando(null); recarregar()
    } catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }
  async function remover(m: any) {
    if (!await confirmar(`Remover ${m.email} da equipe? A pessoa perde o acesso a esta academia.`)) return
    try { checar(await supabase.rpc('remover_membro', { p_academy: academia!.id, p_user: m.user_id })); aviso.ok('Removido da equipe'); recarregar() }
    catch (e) { aviso.erro(e as Error) }
  }
  async function cancelarConvite(c: any) {
    try { checar(await supabase.from('academy_invites').delete().eq('id', c.id)); recarregar() } catch (e) { aviso.erro(e as Error) }
  }

  const ChipsDojos = ({ todos, ids }: { todos: boolean; ids: string[] }) => todos
    ? <span className="text-stone-600">Todos os dojôs</span>
    : <span className="flex flex-wrap gap-1">{ids.map((id) => <Etiqueta key={id}>{nomeDojo(id)}</Etiqueta>)}</span>

  if (carregando) return <Carregando />
  if (erro) return <Erro msg={erro} />
  return (
    <div className="space-y-6">
      <Cartao titulo="Equipe" acao={<Botao tamanho="sm" icone={<Plus className="size-3.5" />}
        onClick={() => setConvite({ email: '', papel: 'professor', todos: dojos.length <= 1, dojos: [], financeiro: false, ranking: true })}>Convidar</Botao>}>
        <Tabela colunas={['E-mail', 'Papel', 'Dojôs', 'Financeiro', 'Ranking', '']}>
          {dados!.membros.map((m) => {
            const ids = (m.dojos as any[]).map((d) => d.id)
            const temFin = m.papel === 'dono' || m.papel === 'admin' || m.papel === 'financeiro' || m.acesso_financeiro
            return (
              <tr key={m.user_id}>
                <Td className="font-medium">{m.email}</Td>
                <Td><Etiqueta cor={m.papel === 'dono' ? 'vermelho' : m.papel === 'admin' ? 'roxo' : m.papel === 'financeiro' ? 'verde' : 'azul'}>{PAPEIS[m.papel]}</Etiqueta></Td>
                <Td><ChipsDojos todos={m.todos_dojos} ids={ids} /></Td>
                <Td>{temFin ? <span className="text-emerald-700">✓ {m.papel === 'professor' ? (m.todos_dojos ? 'todos os dojôs' : 'dos dojôs dele') : 'sim'}</span> : <span className="text-stone-400">não</span>}</Td>
                <Td>{m.papel === 'financeiro' ? <span className="text-stone-400">—</span> : m.papel !== 'professor' || m.lanca_ranking !== false ? <span className="text-emerald-700">✓ lança pontos</span> : <span className="text-stone-400">só vê</span>}</Td>
                <Td className="whitespace-nowrap text-right">
                  {m.papel !== 'dono' && pode.gerir && <>
                    <Botao tamanho="sm" variante="fantasma" onClick={() => setEditando({ user_id: m.user_id, email: m.email, papel: m.papel, todos: m.todos_dojos, dojos: ids, financeiro: m.acesso_financeiro, ranking: m.lanca_ranking !== false })}>Editar acesso</Botao>
                    <Botao tamanho="sm" variante="fantasma" onClick={() => remover(m)}><Trash2 className="size-4" /></Botao>
                  </>}
                </Td>
              </tr>
            )
          })}
        </Tabela>
      </Cartao>

      {dados!.convites.length > 0 && (
        <Cartao titulo="Convites pendentes">
          <Tabela colunas={['E-mail', 'Papel', 'Dojôs', 'Expira em', '']}>
            {dados!.convites.map((c) => {
              const ids: string[] = c.dojo_ids?.length ? c.dojo_ids : c.dojo_id ? [c.dojo_id] : []
              return (
                <tr key={c.id}>
                  <Td>{c.email}</Td>
                  <Td>{PAPEIS[c.papel]}{c.papel === 'professor' && c.acesso_financeiro && <span className="ml-1 text-xs text-emerald-700">+ financeiro</span>}{c.papel === 'professor' && c.lanca_ranking === false && <span className="ml-1 text-xs text-stone-500">· sem ranking</span>}</Td>
                  <Td><ChipsDojos todos={ids.length === 0} ids={ids} /></Td>
                  <Td className="text-stone-600">{new Date(c.expira_em).toLocaleDateString('pt-BR')}</Td>
                  <Td className="whitespace-nowrap text-right">
                    <Botao tamanho="sm" variante="fantasma" icone={<Copy className="size-3.5" />} onClick={() => { navigator.clipboard.writeText(linkConvite(c.token)); aviso.ok('Link copiado') }}>Copiar link</Botao>
                    <Botao tamanho="sm" variante="fantasma" onClick={() => cancelarConvite(c)}><Trash2 className="size-4" /></Botao>
                  </Td>
                </tr>
              )
            })}
          </Tabela>
        </Cartao>
      )}

      <div className="rounded-lg bg-stone-100 p-4 text-sm text-stone-600">
        <b>Professor:</b> vê os alunos dos dojôs dele, cuida das graduações, aceita ou recusa matrículas e lança resultados no ranking. Com <b>acesso ao financeiro</b>, também vê e recebe as cobranças desses dojôs. Você escolhe se ele <b>pode lançar pontos no ranking</b> (só dos atletas dos dojôs dele).<br />
        <b>Financeiro:</b> cobranças, baixas em espécie, caixa e WhatsApp dos dojôs escolhidos.<br />
        <b>Administrador:</b> tudo, exceto excluir ou transferir a academia.
      </div>

      <Modal aberto={!!convite} onFechar={() => setConvite(null)} titulo="Convidar para a equipe"
        rodape={<><Botao variante="secundario" onClick={() => setConvite(null)}>Cancelar</Botao><Botao carregando={salvando} onClick={convidar}>Criar convite</Botao></>}>
        {convite && (
          <div className="space-y-4">
            <Campo rotulo="E-mail da pessoa" ajuda="Ela precisa entrar no sistema com este mesmo e-mail. O convite aparece na tela Início dela.">
              <Entrada type="email" value={convite.email} onChange={(e) => setConvite({ ...convite, email: e.target.value })} />
            </Campo>
            <SeletorAcesso valor={convite} onChange={(a) => setConvite({ ...convite, ...a })} />
          </div>
        )}
      </Modal>

      <Modal aberto={!!editando} onFechar={() => setEditando(null)} titulo={`Acesso de ${editando?.email ?? ''}`}
        rodape={<><Botao variante="secundario" onClick={() => setEditando(null)}>Cancelar</Botao><Botao carregando={salvando} onClick={salvarAcesso}>Salvar acesso</Botao></>}>
        {editando && <SeletorAcesso valor={editando} onChange={(a) => setEditando({ ...editando, ...a })} />}
      </Modal>
    </div>
  )
}

// ---------------------------------------------------------------- Integrações
const URL_SUPABASE = SUPABASE_URL

function Integracoes() {
  const { academia } = useAcademia()
  const aviso = useAviso()
  const { dados, recarregar, carregando } = useCarregar(async () => {
    const r = checar(await supabase.from('integracoes').select('*').eq('academy_id', academia!.id)) as any[]
    // As integrações feitas pelo QR code / conta de recebimento aparecem nos cartões de cima
    return Object.fromEntries(r.filter((i) => !i.config?.gerenciado).map((i) => [i.tipo, i]))
  }, [academia?.id])
  const gerenciadas = useStatusIntegracoes()
  if (carregando) return <Carregando />

  const copiar = (t: string) => { navigator.clipboard.writeText(t); aviso.ok('Copiado') }
  const token = () => crypto.randomUUID().replace(/-/g, '')
  const Link = ({ href, children }: { href: string; children: React.ReactNode }) =>
    <a href={href} target="_blank" rel="noreferrer" className="font-medium text-brand-700 underline">{children}</a>

  return (
    <>
      <div className="mb-5 rounded-lg border border-brand-100 bg-brand-50/60 p-4 text-sm text-stone-700">
        <b className="text-stone-900">Tudo pronto em poucos minutos:</b> conecte o WhatsApp lendo um QR code e ative os recebimentos preenchendo os
        dados de quem recebe. Não precisa criar contas nem copiar chaves.
      </div>
      {gerenciadas.carregando && !gerenciadas.dados ? <Carregando /> : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <CartaoWhatsApp st={gerenciadas.dados?.whatsapp ?? null} onMudou={() => { gerenciadas.recarregar(); recarregar() }} />
          <CartaoPagamentos st={gerenciadas.dados?.pagamento ?? null} onMudou={() => { gerenciadas.recarregar(); recarregar() }} />
        </div>
      )}

      <details className="group mt-8 rounded-lg border border-stone-200 bg-white">
        <summary className="cursor-pointer list-none px-5 py-4 text-sm font-medium text-stone-700">
          <span className="mr-2 inline-block transition group-open:rotate-90">▸</span>
          Opções avançadas: usar contas próprias (API oficial da Meta, Asaas próprio, Z-API)
        </summary>
        <div className="border-t border-stone-100 p-5">
          <p className="mb-5 text-sm text-stone-600">
            Só para quem já tem contas próprias nesses serviços. Se a academia conectar pelo QR code ou ativar os recebimentos acima, aquela opção passa a valer no lugar destas.
          </p>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <CartaoIntegracao titulo="Boleto e PIX — Asaas" tipo="pagamento" atual={dados!.pagamento} onSalvo={recarregar}
          campos={[{ k: 'sandbox', rotulo: 'Modo de testes (sandbox)', tipo: 'check' }]}
          provedores={[{ valor: 'asaas', rotulo: 'Asaas' }]} rotuloSegredo="Chave de API do Asaas"
          passos={() => [
            <>Crie a conta da academia no <Link href="https://www.asaas.com">Asaas</Link>. Para testar sem dinheiro de verdade, use o <Link href="https://sandbox.asaas.com">Asaas Sandbox</Link> e deixe "Modo de testes" marcado.</>,
            <>No Asaas, abra <b>Integrações → Chave de API</b>, gere a chave (começa com <code>$aact_</code>) e cole abaixo.</>,
            <>Clique em <b>Salvar</b>. Depois, no Asaas, abra <b>Integrações → Webhooks</b>, crie um webhook com a <b>URL</b> e o <b>token</b> abaixo e marque os eventos indicados.</>,
          ]}
          extra={(cfg) => (
            <div className="space-y-2 rounded-lg bg-stone-50 p-3 text-xs">
              <p className="font-medium text-stone-700">Dados para o webhook do Asaas:</p>
              <Copiavel rotulo="URL" valor={`${URL_SUPABASE}/functions/v1/webhook-pagamento?academia=${academia!.id}`} copiar={copiar} />
              <Copiavel rotulo="Token de autenticação" valor={cfg.webhook_token} copiar={copiar} />
              <p className="text-stone-500">Eventos: PAYMENT_RECEIVED, PAYMENT_CONFIRMED, PAYMENT_DELETED, PAYMENT_REFUNDED</p>
            </div>
          )} novoConfig={() => ({ sandbox: true, webhook_token: token() })} />

        <CartaoIntegracao titulo="WhatsApp" tipo="whatsapp" atual={dados!.whatsapp} onSalvo={recarregar}
          provedores={[{ valor: 'meta', rotulo: 'Meta (API oficial)' }, { valor: 'zapi', rotulo: 'Z-API' }, { valor: 'evolution', rotulo: 'Evolution API' }]}
          camposPorProvedor={{
            meta: [
              { k: 'phone_number_id', rotulo: 'Identificação do número de telefone (Phone number ID)' },
              { k: 'waba_id', rotulo: 'Identificação da conta do WhatsApp Business (WABA ID)' },
            ],
            zapi: [{ k: 'instance_id', rotulo: 'ID da instância' }, { k: 'client_token', rotulo: 'Client-Token (segurança da conta)' }],
            evolution: [{ k: 'base_url', rotulo: 'URL do servidor' }, { k: 'instance', rotulo: 'Nome da instância' }],
          }}
          rotuloSegredo="Token (Meta: token permanente · Z-API: token da instância · Evolution: API key)"
          passos={(prov) => prov === 'meta' ? [
            <>No <Link href="https://developers.facebook.com/apps">Meta for Developers</Link>, crie um app com <b>WhatsApp</b> e adicione o número da academia (ele não pode estar em uso no aplicativo WhatsApp).</>,
            <>Em <b>WhatsApp → Configuração da API</b>, copie o <b>Phone number ID</b> e o <b>WABA ID</b>.</>,
            <>No <Link href="https://business.facebook.com/settings/system-users">Business Manager → Usuários do sistema</Link>, gere um <b>token permanente</b> com as permissões <code>whatsapp_business_messaging</code> e <code>whatsapp_business_management</code>.</>,
            <>Salve e vá em <b>WhatsApp → Criar templates na Meta</b>. O passo a passo completo está em <code>docs/WHATSAPP-META.md</code>.</>,
          ] : prov === 'zapi' ? [
            <>Crie uma instância no <Link href="https://www.z-api.io">Z-API</Link> e leia o QR Code com o WhatsApp da academia (<b>Aparelhos conectados</b>).</>,
            <>Copie o <b>ID</b> e o <b>Token da instância</b>. Na aba <b>Segurança</b>, gere o <b>Client-Token</b>.</>,
            <>Cole abaixo, salve e depois ative o Client-Token no Z-API.</>,
          ] : [
            <>Instale ou contrate um servidor Evolution API e crie uma instância conectada ao WhatsApp da academia.</>,
            <>Cole a URL do servidor, o nome da instância e a API key.</>,
          ]}
          extra={(_, prov) => prov === 'meta' ? <p className="rounded-lg bg-brand-50 p-3 text-xs text-stone-700">Pela API oficial, só templates aprovados podem iniciar conversa. Depois de salvar, vá em <b>WhatsApp</b> e clique em <b>Criar templates na Meta</b>.</p> : null}
          novoConfig={() => ({})} />
      </div>
        </div>
      </details>
    </>
  )
}

function Copiavel({ rotulo, valor, copiar }: { rotulo: string; valor?: string; copiar: (t: string) => void }) {
  if (!valor) return null
  return (
    <div>
      <span className="text-stone-500">{rotulo}</span>
      <button onClick={() => copiar(valor)} className="mt-0.5 flex w-full items-center gap-2 truncate rounded border border-stone-200 bg-white px-2 py-1 text-left font-mono hover:border-brand-500">
        <span className="truncate">{valor}</span><Copy className="ml-auto size-3 shrink-0" />
      </button>
    </div>
  )
}

type CampoInteg = { k: string; rotulo: string; tipo?: 'texto' | 'check' }
function CartaoIntegracao({ titulo, tipo, atual, onSalvo, provedores, campos = [], camposPorProvedor, rotuloSegredo, extra, novoConfig, passos }: {
  titulo: string; tipo: string; atual: any; onSalvo: () => void; provedores: { valor: string; rotulo: string }[]
  passos?: (prov: string) => React.ReactNode[]
  campos?: CampoInteg[]; camposPorProvedor?: Record<string, CampoInteg[]>; rotuloSegredo: string
  extra?: (cfg: any, prov: string) => React.ReactNode; novoConfig: () => any
}) {
  const { academia } = useAcademia()
  const aviso = useAviso()
  const [prov, setProv] = useState(atual?.provedor ?? provedores[0].valor)
  const [cfg, setCfg] = useState<any>(atual?.config ?? novoConfig())
  const [segredo, setSegredo] = useState('')
  const [salvando, setSalvando] = useState(false)
  const lista = [...campos, ...(camposPorProvedor?.[prov] ?? [])]

  async function salvar() {
    if (!atual?.segredo_id && !segredo) return aviso.erro(`Informe: ${rotuloSegredo}`)
    setSalvando(true)
    try {
      checar(await supabase.rpc('salvar_integracao', { p_academy: academia!.id, p_tipo: tipo, p_provedor: prov, p_config: cfg, p_segredo: segredo || null }))
      aviso.ok(`${titulo}: configuração salva`); setSegredo(''); onSalvo()
    } catch (e) { aviso.erro(e as Error) } finally { setSalvando(false) }
  }

  return (
    <Cartao titulo={titulo} acao={atual ? <Etiqueta cor="verde">Conectado</Etiqueta> : <Etiqueta>Não configurado</Etiqueta>}>
      <div className="space-y-4 p-5">
        {provedores.length > 1 && <Campo rotulo="Provedor"><Selecao value={prov} onChange={(e) => setProv(e.target.value)} opcoes={provedores} /></Campo>}
        {passos && (
          <ol className="space-y-2 rounded-lg border border-brand-100 bg-brand-50/60 p-3 text-xs leading-relaxed text-stone-700">
            {passos(prov).map((p, i) => (
              <li key={i} className="flex gap-2"><span className="mt-px flex size-4 shrink-0 items-center justify-center rounded-full bg-brand-600 text-[10px] font-semibold text-white">{i + 1}</span><span>{p}</span></li>
            ))}
          </ol>
        )}
        {lista.map((c) => c.tipo === 'check' ? (
          <label key={c.k} className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-600" checked={!!cfg[c.k]} onChange={(e) => setCfg({ ...cfg, [c.k]: e.target.checked })} />{c.rotulo}</label>
        ) : (
          <Campo key={c.k} rotulo={c.rotulo}><Entrada value={cfg[c.k] ?? ''} onChange={(e) => setCfg({ ...cfg, [c.k]: e.target.value })} /></Campo>
        ))}
        <Campo rotulo={rotuloSegredo} ajuda={atual?.segredo_id ? 'Já salvo (criptografado). Preencha só para trocar.' : 'Fica criptografado no Supabase Vault.'}>
          <Entrada type="password" value={segredo} onChange={(e) => setSegredo(e.target.value)} placeholder={atual?.segredo_id ? '••••••••' : ''} />
        </Campo>
        {extra?.(cfg, prov)}
        <Botao className="w-full" carregando={salvando} onClick={salvar}>Salvar</Botao>
      </div>
    </Cartao>
  )
}
