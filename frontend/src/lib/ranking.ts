// Regras do ranking (mesmas do sistema de ranking original)

export const CATEGORIAS_IDADE = [
  { id: 'mirim_a', rotulo: 'Mirim A', faixa: 'até 5 anos' },
  { id: 'mirim_b', rotulo: 'Mirim B', faixa: '6–7 anos' },
  { id: 'mirim_c', rotulo: 'Mirim C', faixa: '8–9 anos' },
  { id: 'infantil_a', rotulo: 'Infantil A', faixa: '10–11 anos' },
  { id: 'infantil_b', rotulo: 'Infantil B', faixa: '12–13 anos' },
  { id: 'infanto', rotulo: 'Infanto', faixa: '14–15 anos' },
  { id: 'juvenil', rotulo: 'Juvenil', faixa: '16–17 anos' },
  { id: 'senior_a', rotulo: 'Sênior A', faixa: '18–34 anos' },
  { id: 'senior_b', rotulo: 'Sênior B', faixa: '35–44 anos' },
  { id: 'senior_c', rotulo: 'Sênior C', faixa: '45+ anos' },
]
export const nomeCategoria = (id?: string | null) => CATEGORIAS_IDADE.find((c) => c.id === id)?.rotulo ?? '—'

export const MODALIDADES = [
  { id: 'inscricao', rotulo: 'Inscrição' },
  { id: 'kata_individual', rotulo: 'Kata Individual' },
  { id: 'kata_equipe', rotulo: 'Kata Equipe' },
  { id: 'kumite_individual', rotulo: 'Kumitê Individual' },
  { id: 'kumite_equipe', rotulo: 'Kumitê Equipe' },
  { id: 'kumite_equipe_revezamento', rotulo: 'Kumitê Equipe com Revezamento' },
]
export const nomeModalidade = (id: string) => MODALIDADES.find((m) => m.id === id)?.rotulo ?? id

export const COLOCACOES = [
  { id: 'ouro', rotulo: '1º lugar (Ouro)', curto: '1º', emoji: '🥇' },
  { id: 'prata', rotulo: '2º lugar (Prata)', curto: '2º', emoji: '🥈' },
  { id: 'bronze', rotulo: '3º lugar (Bronze)', curto: '3º', emoji: '🥉' },
]

export const SEXOS = [
  { valor: 'M', rotulo: 'Masculino' },
  { valor: 'F', rotulo: 'Feminino' },
]
export const nomeSexo = (s?: string | null) => (s === 'M' ? 'Masculino' : s === 'F' ? 'Feminino' : '—')

/** Nome curto (primeiro + segundo nome), como no ranking público. */
export const nomeCurto = (n: string) => n.trim().split(/\s+/).slice(0, 2).join(' ')
