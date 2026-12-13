import { FormEvent, useState } from 'react'
import { Botao, Campo, Entrada, Selecao, AreaTexto, Erro } from './ui'
import { buscarCep, cpfValido, idade, mascaraCep, mascaraCpf, mascaraTelefone, soDigitos } from '../lib/formato'

export type DadosFicha = {
  aluno: Record<string, string>
  responsavel: Record<string, string> | null
}

const alunoVazio = { nome: '', data_nascimento: '', cpf: '', sexo: '', telefone: '', email: '', cep: '', logradouro: '', numero: '', complemento: '', bairro: '', cidade: '', uf: '', observacoes_saude: '' }
const respVazio = { nome: '', cpf: '', telefone: '', email: '', parentesco: '' }

/** Ficha de matrícula (usada no link público e no cadastro manual do ADM).
 *  Não tem graduação nem foto: esses campos são só do administrador. */
export default function FormularioFicha({ onEnviar, textoBotao = 'Enviar ficha', comTermos = true, inicial, limparAoEnviar = true }: {
  onEnviar: (d: DadosFicha) => Promise<void>
  textoBotao?: string
  comTermos?: boolean
  inicial?: DadosFicha | null          // para voltar a esta etapa sem perder o que foi digitado
  limparAoEnviar?: boolean
}) {
  const [a, setA] = useState(() => inicial ? {
    ...alunoVazio, ...inicial.aluno,
    cpf: mascaraCpf(inicial.aluno.cpf ?? ''), telefone: mascaraTelefone(inicial.aluno.telefone ?? ''), cep: mascaraCep(inicial.aluno.cep ?? ''),
  } : alunoVazio)
  const [r, setR] = useState(() => inicial?.responsavel ? {
    ...respVazio, ...inicial.responsavel,
    cpf: mascaraCpf(inicial.responsavel.cpf ?? ''), telefone: mascaraTelefone(inicial.responsavel.telefone ?? ''),
  } : respVazio)
  const [proprio, setProprio] = useState(Boolean(inicial && !inicial.responsavel))
  const [aceite, setAceite] = useState(!comTermos || Boolean(inicial))
  const [erros, setErros] = useState<Record<string, string>>({})
  const [erroGeral, setErroGeral] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  const anos = a.data_nascimento ? idade(a.data_nascimento) : null
  const maior = anos !== null && anos >= 18
  const usarProprio = maior && proprio

  const setAluno = (k: string, v: string) => setA((x) => ({ ...x, [k]: v }))
  const setResp = (k: string, v: string) => setR((x) => ({ ...x, [k]: v }))

  async function cepAlterado(v: string) {
    setAluno('cep', mascaraCep(v))
    if (soDigitos(v).length === 8) {
      const end = await buscarCep(v)
      if (end) setA((x) => ({ ...x, ...end }))
    }
  }

  function validar() {
    const e: Record<string, string> = {}
    if (a.nome.trim().split(' ').length < 2) e.nome = 'Informe o nome completo'
    if (!a.data_nascimento) e.data_nascimento = 'Obrigatório'
    if (a.cpf && !cpfValido(a.cpf)) e.cpf = 'CPF inválido'
    if (usarProprio) {
      if (!a.cpf) e.cpf = 'Obrigatório para aluno maior de idade'
      if (soDigitos(a.telefone).length < 10) e.telefone = 'Informe o WhatsApp com DDD'
    } else {
      if (r.nome.trim().split(' ').length < 2) e.r_nome = 'Informe o nome completo'
      if (!cpfValido(r.cpf)) e.r_cpf = 'CPF inválido'
      if (soDigitos(r.telefone).length < 10) e.r_telefone = 'Informe o WhatsApp com DDD'
    }
    if (!a.cep || !a.logradouro || !a.numero || !a.cidade) e.endereco = 'Preencha o endereço completo'
    setErros(e)
    return Object.keys(e).length === 0
  }

  async function enviar(ev: FormEvent) {
    ev.preventDefault()
    setErroGeral(null)
    if (!validar()) return
    setEnviando(true)
    try {
      const aluno = { ...a, cpf: soDigitos(a.cpf), telefone: soDigitos(a.telefone), cep: soDigitos(a.cep) }
      const responsavel = usarProprio ? null : { ...r, cpf: soDigitos(r.cpf), telefone: soDigitos(r.telefone) }
      await onEnviar({ aluno, responsavel })
      if (limparAoEnviar) { setA(alunoVazio); setR(respVazio); setAceite(!comTermos) }
    } catch (e) {
      setErroGeral((e as Error).message)
    } finally {
      setEnviando(false)
    }
  }

  const secao = 'rounded-xl border border-stone-200 bg-white p-5 sm:p-6'
  return (
    <form onSubmit={enviar} className="space-y-5">
      <section className={secao}>
        <h2 className="mb-4 text-lg font-semibold">Dados do aluno</h2>
        <div className="grid gap-4 sm:grid-cols-6">
          <Campo rotulo="Nome completo *" erro={erros.nome} className="sm:col-span-6">
            <Entrada value={a.nome} onChange={(e) => setAluno('nome', e.target.value)} />
          </Campo>
          <Campo rotulo="Data de nascimento *" erro={erros.data_nascimento} className="sm:col-span-2"
            ajuda={anos !== null ? `${anos} anos` : undefined}>
            <Entrada type="date" value={a.data_nascimento} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setAluno('data_nascimento', e.target.value)} />
          </Campo>
          <Campo rotulo={usarProprio ? 'CPF *' : 'CPF'} erro={erros.cpf} className="sm:col-span-2">
            <Entrada value={a.cpf} inputMode="numeric" placeholder="000.000.000-00" onChange={(e) => setAluno('cpf', mascaraCpf(e.target.value))} />
          </Campo>
          <Campo rotulo="Sexo" className="sm:col-span-2">
            <Selecao value={a.sexo} onChange={(e) => setAluno('sexo', e.target.value)} vazio="—" opcoes={[{ valor: 'F', rotulo: 'Feminino' }, { valor: 'M', rotulo: 'Masculino' }]} />
          </Campo>
          {maior && (
            <>
              <Campo rotulo={usarProprio ? 'WhatsApp *' : 'Telefone'} erro={erros.telefone} className="sm:col-span-3">
                <Entrada value={a.telefone} inputMode="tel" placeholder="(00) 00000-0000" onChange={(e) => setAluno('telefone', mascaraTelefone(e.target.value))} />
              </Campo>
              <Campo rotulo="E-mail" className="sm:col-span-3">
                <Entrada type="email" value={a.email} onChange={(e) => setAluno('email', e.target.value)} />
              </Campo>
            </>
          )}
        </div>

        <h3 className="mb-3 mt-6 text-sm font-semibold uppercase tracking-wide text-stone-500">Endereço</h3>
        {erros.endereco && <p className="mb-2 text-xs text-red-600">{erros.endereco}</p>}
        <div className="grid gap-4 sm:grid-cols-6">
          <Campo rotulo="CEP *" className="sm:col-span-2" ajuda="Preenche o endereço automaticamente">
            <Entrada value={a.cep} inputMode="numeric" placeholder="00000-000" onChange={(e) => cepAlterado(e.target.value)} />
          </Campo>
          <Campo rotulo="Rua *" className="sm:col-span-4"><Entrada value={a.logradouro} onChange={(e) => setAluno('logradouro', e.target.value)} /></Campo>
          <Campo rotulo="Número *" className="sm:col-span-1"><Entrada value={a.numero} onChange={(e) => setAluno('numero', e.target.value)} /></Campo>
          <Campo rotulo="Complemento" className="sm:col-span-2"><Entrada value={a.complemento} onChange={(e) => setAluno('complemento', e.target.value)} /></Campo>
          <Campo rotulo="Bairro" className="sm:col-span-3"><Entrada value={a.bairro} onChange={(e) => setAluno('bairro', e.target.value)} /></Campo>
          <Campo rotulo="Cidade *" className="sm:col-span-4"><Entrada value={a.cidade} onChange={(e) => setAluno('cidade', e.target.value)} /></Campo>
          <Campo rotulo="UF" className="sm:col-span-2"><Entrada value={a.uf} maxLength={2} onChange={(e) => setAluno('uf', e.target.value.toUpperCase())} /></Campo>
        </div>
        <Campo rotulo="Observações de saúde (alergias, restrições, medicamentos)" className="mt-4">
          <AreaTexto rows={2} value={a.observacoes_saude} onChange={(e) => setAluno('observacoes_saude', e.target.value)} />
        </Campo>
      </section>

      <section className={secao}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Responsável financeiro</h2>
          {maior && (
            <label className="flex items-center gap-2 text-sm text-stone-600">
              <input type="checkbox" checked={proprio} onChange={(e) => setProprio(e.target.checked)} className="size-4 accent-brand-600" />
              O próprio aluno é o responsável
            </label>
          )}
        </div>
        {usarProprio ? (
          <p className="text-sm text-stone-500">As cobranças e o contrato serão enviados para o próprio aluno.</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-6">
            <Campo rotulo="Nome completo *" erro={erros.r_nome} className="sm:col-span-4"><Entrada value={r.nome} onChange={(e) => setResp('nome', e.target.value)} /></Campo>
            <Campo rotulo="Parentesco" className="sm:col-span-2">
              <Selecao value={r.parentesco} onChange={(e) => setResp('parentesco', e.target.value)} vazio="—"
                opcoes={['mãe', 'pai', 'avó', 'avô', 'tia', 'tio', 'outro'].map((p) => ({ valor: p, rotulo: p[0].toUpperCase() + p.slice(1) }))} />
            </Campo>
            <Campo rotulo="CPF *" erro={erros.r_cpf} className="sm:col-span-2">
              <Entrada value={r.cpf} inputMode="numeric" placeholder="000.000.000-00" onChange={(e) => setResp('cpf', mascaraCpf(e.target.value))} />
            </Campo>
            <Campo rotulo="WhatsApp *" erro={erros.r_telefone} className="sm:col-span-2">
              <Entrada value={r.telefone} inputMode="tel" placeholder="(00) 00000-0000" onChange={(e) => setResp('telefone', mascaraTelefone(e.target.value))} />
            </Campo>
            <Campo rotulo="E-mail" className="sm:col-span-2"><Entrada type="email" value={r.email} onChange={(e) => setResp('email', e.target.value)} /></Campo>
          </div>
        )}
      </section>

      {erroGeral && <Erro msg={erroGeral} />}

      {comTermos && (
        <label className="flex items-start gap-3 rounded-xl border border-stone-200 bg-white p-4 text-sm text-stone-600">
          <input type="checkbox" checked={aceite} onChange={(e) => setAceite(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-brand-600" />
          <span>Declaro que as informações são verdadeiras e autorizo a academia a usar estes dados para a matrícula, o envio do contrato para assinatura e avisos de cobrança por WhatsApp e e-mail, conforme a LGPD.</span>
        </label>
      )}
      <Botao type="submit" carregando={enviando} disabled={!aceite} className="w-full py-3 text-base">{textoBotao}</Botao>
    </form>
  )
}
