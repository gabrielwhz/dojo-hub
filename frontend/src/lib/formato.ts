export const reais = (v: number | string | null | undefined) =>
  Number(v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export const data = (d: string | null | undefined) => {
  if (!d) return '—'
  const [a, m, dia] = d.slice(0, 10).split('-')
  return `${dia}/${m}/${a}`
}

export const mesAno = (d: string | null | undefined) => (d ? `${d.slice(5, 7)}/${d.slice(0, 4)}` : '—')

export const soDigitos = (s: string) => s.replace(/\D/g, '')

export function mascaraCpf(v: string) {
  return soDigitos(v).slice(0, 11)
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d{1,2})$/, '$1-$2')
}

export function mascaraTelefone(v: string) {
  const d = soDigitos(v).slice(0, 11)
  if (d.length <= 10) return d.replace(/(\d{2})(\d)/, '($1) $2').replace(/(\d{4})(\d)/, '$1-$2')
  return d.replace(/(\d{2})(\d)/, '($1) $2').replace(/(\d{5})(\d)/, '$1-$2')
}

export const mascaraCep = (v: string) => soDigitos(v).slice(0, 8).replace(/(\d{5})(\d)/, '$1-$2')

export function cpfValido(cpf: string) {
  const c = soDigitos(cpf)
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false
  const dv = (n: number) => {
    let s = 0
    for (let i = 0; i < n; i++) s += Number(c[i]) * (n + 1 - i)
    const r = (s * 10) % 11
    return r === 10 ? 0 : r
  }
  return dv(9) === Number(c[9]) && dv(10) === Number(c[10])
}

export function idade(nasc: string) {
  const n = new Date(nasc + 'T00:00:00')
  const h = new Date()
  let i = h.getFullYear() - n.getFullYear()
  if (h.getMonth() < n.getMonth() || (h.getMonth() === n.getMonth() && h.getDate() < n.getDate())) i--
  return i
}

export const hojeISO = () => {
  const d = new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

export const primeiroDiaMes = (iso = hojeISO()) => iso.slice(0, 8) + '01'

export function somaMes(iso: string, n: number) {
  const [a, m] = iso.split('-').map(Number)
  const d = new Date(a, m - 1 + n, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
}

export const iniciais = (nome: string) =>
  nome.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase()

export async function buscarCep(cep: string) {
  const c = soDigitos(cep)
  if (c.length !== 8) return null
  try {
    const r = await fetch(`https://viacep.com.br/ws/${c}/json/`)
    const j = await r.json()
    if (j.erro) return null
    return { logradouro: j.logradouro, bairro: j.bairro, cidade: j.localidade, uf: j.uf }
  } catch {
    return null
  }
}

export const PAPEIS: Record<string, string> = {
  dono: 'Dono', admin: 'Administrador', professor: 'Professor', financeiro: 'Financeiro',
}

export const FORMAS: Record<string, string> = {
  boleto: 'Boleto', pix: 'PIX', dinheiro: 'Dinheiro', cartao: 'Cartão', transferencia: 'Transferência',
}

export const PERIODOS: Record<number, { rotulo: string; unidade: string }> = {
  1: { rotulo: 'Mensal', unidade: 'mês' },
  2: { rotulo: 'Bimestral', unidade: 'bimestre' },
  3: { rotulo: 'Trimestral', unidade: 'trimestre' },
  4: { rotulo: 'Quadrimestral', unidade: 'quadrimestre' },
  6: { rotulo: 'Semestral', unidade: 'semestre' },
  12: { rotulo: 'Anual', unidade: 'ano' },
}

export const OPCOES_PERIODO = Object.entries(PERIODOS).map(([valor, p]) => ({ valor, rotulo: p.rotulo }))

export const valorPorPeriodo = (valor: number | string | null | undefined, meses: number | null | undefined) =>
  `${reais(valor)} por ${PERIODOS[meses ?? 1]?.unidade ?? 'mês'}`

export const TIPOS_DOC: Record<string, string> = {
  ficha_assinada: 'Ficha em papel', contrato_pagamento: 'Contrato assinado', documento_identidade: 'Documento de identidade',
  atestado: 'Atestado médico', comprovante_bolsa: 'Comprovante da bolsa', outro: 'Outro',
}

export const MOTIVOS_BOLSA = ['Atleta da equipe', 'Projeto social', 'Mérito', 'Filho de professor ou funcionário', 'Parceria', 'Outro']

export const nomeArquivoSeguro = (nome: string) => nome.replace(/[^\w.\-]+/g, '_')
