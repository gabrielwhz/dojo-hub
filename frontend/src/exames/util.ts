// =============================================================================
// Exames de faixa — tipos e regras (mesmas do sistema "Exame de Faixa" original)
// =============================================================================
export type Exame = {
  id: string; academy_id: string; owner_id: string; nome: string; data: string | null; local: string | null
  componentes: Comp[]; media_minima: number; casas_decimais: number; arredondamento: 'cima' | 'normal'
  avaliadores: string[]; created_at: string
}
export type Membro = { exame_id: string; user_id: string; nome: string | null; email: string | null; papel: 'mestre' | 'professor' }
export type Atleta = {
  id: string; exame_id: string; aluno_id: string | null; nome: string; idade: number | null; graduacao: string | null
  nota_teorica: number | null; professor_nome: string | null; created_by: string; bateria_id: string | null; mesa_id: string | null
  ordem: number; faltou: boolean; presenca: 'pendente' | 'presente' | 'ausente'; pcd: boolean; pcd_obs: string | null
  graduacao_aplicada_em: string | null; created_at: string
}
export type Fase = 'kihon' | 'kata' | 'kumite'
export type Comp = Fase | 'teorica'
export type StatusBateria = 'preparando' | 'em_andamento' | 'pausada' | 'finalizada'
export type Bateria = {
  id: string; exame_id: string; nome: string; ordem: number; status: StatusBateria; fase: Fase; notas: Fase[]
  iniciada_em: string | null; finalizada_em: string | null; tempos: Record<string, number>; fase_desde: string | null; created_at: string
}
export type Mesa = { id: string; bateria_id: string; exame_id: string; numero: number; examinador_id: string | null; ativa: boolean; created_at: string }
export type Nota = { atleta_id: string; kihon: number | null; kata: number | null; kumite: number | null; kihon_por: string | null; kata_por: string | null; kumite_por: string | null }
export type Resultado = {
  atleta_id: string; bateria_id: string | null; kihon: number | null; kata: number | null; kumite: number | null; teorica: number | null
  componentes: Comp[]; media_minima: number; media: number | null; situacao: 'aprovado' | 'reprovado' | 'faltou' | 'incompleto'
}
export type Confirmacao = { mesa_id: string; fase: Fase; bateria_id: string }
export type FaixaAcad = { id: string; nome: string; cor_hex: string | null; ordem: number; ativo?: boolean }

/** Tudo do exame, carregado de uma vez (o "X" do sistema original). */
export type DadosExame = {
  me: string; ex: Exame; mestre: boolean; membros: Membro[]; atletas: Atleta[]; baterias: Bateria[]; mesas: Mesa[]
  notas: Record<string, Nota>; resultados: Record<string, Resultado>; confirmacoes: Confirmacao[]; faixas: FaixaAcad[]
}

export const COMP: Record<Comp, string> = { kihon: 'Kihon', kata: 'Katá', kumite: 'Kumitê', teorica: 'Teórica' }
export const FASES: Fase[] = ['kihon', 'kata', 'kumite']

export const norm = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
export const cmpNome = (a: unknown, b: unknown) => String(a ?? '').localeCompare(String(b ?? ''), 'pt-BR', { sensitivity: 'base' })

// ---------------------------------------------------------------- faixas
/** Cores padrão (para atletas de fora com faixa que a academia não tem). */
const PADRAO: { nome: string; cor: string }[] = [
  { nome: 'Branca', cor: '#FFFFFF' }, { nome: 'Amarela', cor: '#F2C200' }, { nome: 'Vermelha', cor: '#D12A3A' },
  { nome: 'Laranja', cor: '#F07D16' }, { nome: 'Verde', cor: '#1E8A55' }, { nome: 'Roxa', cor: '#6B3FA0' },
  { nome: 'Marrom', cor: '#7A4A22' }, { nome: 'Preta', cor: '#111111' },
]
/** "Faixa Verde 2" → "verde 2" (para comparar nomes). */
export const baseFaixa = (g: unknown) => norm(g).replace(/^faixa\s+/, '').replace(/\s*\(.*\)$/, '').trim()
export const semKumite = (g: unknown) => baseFaixa(g).startsWith('branca')

export function faixaDe(faixas: FaixaAcad[], g: string | null | undefined) {
  if (!g) return null
  const b = baseFaixa(g)
  return faixas.find((f) => baseFaixa(f.nome) === b) ?? null
}
export function ordemFaixa(faixas: FaixaAcad[], g: string | null | undefined) {
  const f = faixaDe(faixas, g)
  if (f) return f.ordem
  const i = PADRAO.findIndex((p) => baseFaixa(g).startsWith(norm(p.nome)))
  return i < 0 ? -1 : i * 10
}
export function corFaixa(faixas: FaixaAcad[], g: string | null | undefined) {
  const f = faixaDe(faixas, g)
  if (f?.cor_hex) return f.cor_hex
  const p = PADRAO.find((x) => baseFaixa(g).startsWith(norm(x.nome)))
  return p?.cor ?? '#AAB2C2'
}

const idadeOrd = (a: { idade: number | null }) => (a.idade == null ? 999 : Number(a.idade))
/** Ordem de todas as listas: graduação (da mais alta para a mais baixa), idade e nome. */
export const cmpAtletaCom = (faixas: FaixaAcad[]) => (a: Pick<Atleta, 'graduacao' | 'idade' | 'nome'>, b: Pick<Atleta, 'graduacao' | 'idade' | 'nome'>) =>
  ordemFaixa(faixas, b.graduacao) - ordemFaixa(faixas, a.graduacao) || cmpNome(a.graduacao, b.graduacao)
  || idadeOrd(a) - idadeOrd(b) || cmpNome(a.nome, b.nome)

// ---------------------------------------------------------------- notas
export function lerNota(txt: unknown): number | null {
  const t = String(txt ?? '').trim().replace(',', '.')
  if (t === '') return null
  const n = Number(t)
  return Number.isFinite(n) && n >= 0 && n <= 10 ? Math.round(n * 100) / 100 : NaN
}
export const fmtNota = (n: unknown) => (n == null || n === '' || isNaN(Number(n)) ? '' : String(Number(Number(n).toFixed(2))).replace('.', ','))
export const fmtMedia = (v: unknown, ex?: Pick<Exame, 'casas_decimais'>) =>
  v == null || v === '' || isNaN(Number(v)) ? '' : Number(v).toFixed(ex?.casas_decimais ?? 2).replace('.', ',')

/** Só deixa digitar nota de 0 a 10 com até 2 casas (igual ao campo "so-nota" original). */
export function limparNota(txt: string, anterior: string) {
  let t = String(txt ?? '').replace(/\./g, ',').replace(/[^0-9,]/g, '')
  const i = t.indexOf(',')
  if (i >= 0) t = t.slice(0, i + 1) + t.slice(i + 1).replace(/,/g, '').slice(0, 2)
  t = t.replace(/^0+(?=\d)/, '')
  const valida = t === '' || (Number(t.replace(',', '.')) <= 10 && !/^10,\d*[1-9]/.test(t))
  return valida ? t : anterior
}

export function regraTexto(ex: Exame) {
  const n = ex.componentes.length
  const casas = ex.casas_decimais ?? 2
  const arred = (ex.arredondamento ?? 'cima') === 'cima' ? 'para cima' : 'arredondamento normal'
  return `Média = (${ex.componentes.map((c) => COMP[c]).join(' + ')}) ÷ ${n}, com ${casas} casa${casas > 1 ? 's' : ''} decimal${casas > 1 ? 'is' : ''} (${arred}) · aprovado com ${fmtNota(ex.media_minima)} ou mais`
}

export function fmtDataLonga(iso: string | null) {
  if (!iso) return ''
  const [a, m, d] = iso.split('-').map(Number)
  return new Date(a, m - 1, d).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' })
}

// ---------------------------------------------------------------- baterias, grupos e rodízio
export const bateriaDe = (X: DadosExame, id: string | null) => X.baterias.find((b) => b.id === id)
export const mesaDe = (X: DadosExame, id: string | null) => X.mesas.find((m) => m.id === id)
export const mesasDaBateria = (X: DadosExame, bid: string) => X.mesas.filter((m) => m.bateria_id === bid)
  .sort((a, b) => a.numero - b.numero || String(a.created_at).localeCompare(String(b.created_at)))
export const mesasAtivas = (X: DadosExame, bid: string) => mesasDaBateria(X, bid).filter((m) => m.ativa !== false)
export const atletasDoGrupo = (X: DadosExame, mid: string) => X.atletas.filter((a) => a.mesa_id === mid).sort(cmpAtletaCom(X.faixas))
export const atletasDaBateria = (X: DadosExame, bid: string) => X.atletas.filter((a) => a.bateria_id === bid)

/** Avaliador (mesa) que está com o grupo `mesaGrupo` na fase `fase`. */
export function mesaNaFase(X: DadosExame, mesaGrupo: string, fase: Fase) {
  const m = mesaDe(X, mesaGrupo)
  if (!m) return null
  const ms = mesasAtivas(X, m.bateria_id)
  const i = ms.findIndex((q) => q.id === m.id)
  if (i < 0) return null
  const rot = Math.max(0, bateriaDe(X, m.bateria_id)!.notas.indexOf(fase))
  return ms[(i + rot) % ms.length]
}
/** Grupo que está com o avaliador `mesaId` na fase `fase`. */
export function grupoNaMesa(X: DadosExame, mesaId: string, fase: Fase) {
  const m = mesaDe(X, mesaId)
  if (!m) return null
  const ms = mesasAtivas(X, m.bateria_id)
  const i = ms.findIndex((q) => q.id === m.id)
  const n = ms.length
  if (i < 0) return null
  const rot = Math.max(0, bateriaDe(X, m.bateria_id)!.notas.indexOf(fase))
  return ms[((i - rot) % n + n) % n]
}
export function atletasNaMesaAgora(X: DadosExame, mesaId: string) {
  const m = mesaDe(X, mesaId)
  const b = m && bateriaDe(X, m.bateria_id)
  const g = b ? grupoNaMesa(X, m.id, b.fase) : null
  return g ? atletasDoGrupo(X, g.id) : []
}
export const confirmado = (X: DadosExame, mesaId: string, fase: Fase) => X.confirmacoes.some((c) => c.mesa_id === mesaId && c.fase === fase)
export const fazFase = (a: Atleta, f: Fase) => !a.faltou && !(f === 'kumite' && semKumite(a.graduacao))
export function pendentes(X: DadosExame, b: Bateria) {
  return mesasAtivas(X, b.id).filter((m) => atletasNaMesaAgora(X, m.id).some((a) => fazFase(a, b.fase)) && !confirmado(X, m.id, b.fase))
}
export function minhasMesasAtivas(X: DadosExame) {
  return X.mesas.filter((m) => m.ativa !== false && m.examinador_id === X.me && ['em_andamento', 'pausada'].includes(bateriaDe(X, m.bateria_id)?.status ?? ''))
}
export function nomeMembro(X: DadosExame, uid: string | null) {
  if (!uid) return 'Sem avaliador'
  const m = X.membros.find((p) => p.user_id === uid)
  return m ? (m.nome || m.email || '—') : 'Professor removido'
}
export function ordenarPorAtletas<T>(lista: T[], primeiro: (i: T) => number, desempate: (a: T, b: T) => number) {
  const pos = new Map(lista.map((i) => [i, primeiro(i)]))
  const p = (i: T) => (pos.get(i)! < 0 ? Infinity : pos.get(i)!)
  return [...lista].sort((a, b) => p(a) - p(b) || desempate(a, b))
}

export const STATUS: Record<StatusBateria, { t: string; c: 'cinza' | 'verde' | 'amarelo' | 'azul' }> = {
  preparando: { t: 'Aguardando início', c: 'cinza' },
  em_andamento: { t: 'Em andamento', c: 'verde' },
  pausada: { t: 'Pausada', c: 'amarelo' },
  finalizada: { t: 'Finalizada', c: 'azul' },
}

// ---------------------------------------------------------------- cronômetro
export function fmtSeg(t: number) {
  const s = Math.round(t)
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), seg = Math.floor(s % 60)
  const dd = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}:${dd(m)}:${dd(seg)}` : `${dd(m)}:${dd(seg)}`
}
export function segundosBateria(b: Bateria, agora = Date.now()) {
  if (!b.iniciada_em) return null
  const fim = b.finalizada_em ? new Date(b.finalizada_em).getTime() : agora
  return Math.max(0, Math.floor((fim - new Date(b.iniciada_em).getTime()) / 1000))
}
export function tempoFase(b: Bateria, f: Fase, agora = Date.now()) {
  const base = Number((b.tempos || {})[f] || 0)
  const correndo = b.fase === f && b.fase_desde && !b.finalizada_em && b.status !== 'preparando'
  return Math.max(0, base + (correndo ? (agora - new Date(b.fase_desde!).getTime()) / 1000 : 0))
}
export const temTempos = (b: Bateria) => b.notas.some((f) => tempoFase(b, f) > 0)

/** Divide k itens em n partes quase iguais. */
export const dividir = (k: number, n: number) => Array.from({ length: n }, (_, i) => Math.floor(k / n) + (i < k % n ? 1 : 0))
export function fatiar<T>(lista: T[], n: number) {
  let i = 0
  return dividir(lista.length, n).map((t) => lista.slice(i, (i += t)))
}
export type PlanoBateria = { nome: string; notas: Fase[]; mesas: { examinador_id: string; atletas: string[] }[] }
export const planoBateria = (nome: string, notas: Fase[], atletas: Atleta[], ex: string[]): PlanoBateria => ({
  nome, notas,
  mesas: fatiar(atletas, Math.min(ex.length, atletas.length)).map((atl, m) => ({ examinador_id: ex[m], atletas: atl.map((a) => a.id) })),
})
export const proximaOrdem = (X: DadosExame) => X.baterias.reduce((m, b) => Math.max(m, b.ordem), 0) + 1
/** Avaliadores padrão do exame (na ordem), só os que ainda estão no exame. */
export const avaliadoresPadrao = (X: DadosExame) => (X.ex.avaliadores || []).filter((id) => X.membros.some((m) => m.user_id === id))
