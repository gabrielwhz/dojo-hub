// Campeonatos (antigo Shiai Manager): tipos, carregamento e peças em comum.
import { useCallback, useEffect, useState } from 'react'
import { ImagePlus, Plus, X } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/Sessao'
import { Botao, Campo, Entrada, Etiqueta, Selecao } from '../../components/ui'
import { atribuirCodigos, iniciais, nomeCategoria } from '../../shiai/comum'

export type Fase = 'inscricoes' | 'andamento' | 'finalizada'
export type Comp = { id: string; academy_id: string; owner_id: string; nome: string; local: string | null; datas: string[]; federacao: string | null; logo: string | null; status: Fase; created_at: string }
export type Cat = { id: string; competicao_id: string; codigo: number | null; nome: string; modalidade: 'kata' | 'kumite'; sexo: 'M' | 'F' | 'X'; idade_min: number | null; idade_max: number | null; faixas: string | null; pcd: boolean }
export type AtletaC = { id: string; competicao_id: string; aluno_id: string | null; created_by: string; cadastrado_por_nome: string | null; nome: string; idade: number | null; sexo: 'M' | 'F'; graduacao: string | null; equipe: string | null; categorias: string[]; pcd: boolean; pcd_descricao: string | null }
export type MembroC = { competicao_id: string; user_id: string; nome: string | null; email: string | null; papel: 'professor' | 'mesario' }
export type MesaC = { categoria_id: string; status: 'livre' | 'andamento' | 'concluida'; koto: string | null; reservado_por: string | null; reservado_nome: string | null; concluida_em: string | null; atualizado_em: string; classificacao: unknown }
export type Luta = { id: string; categoria_id: string; chave: string; vencedor: 'aka' | 'ao'; vencedor_id: string | null; [k: string]: unknown }
export type Papel = 'dono' | 'professor' | 'mesario'

export type DadosCamp = {
  me: string; comp: Comp; papel: Papel; cats: Cat[]; atletas: AtletaC[]
  chaves: Record<string, { categoria_id: string; dados: any; updated_at: string }>
  membros: MembroC[]; mesas: Record<string, MesaC>; lutas: Record<string, Record<string, Luta>>
}

export const PAPEL: Record<Papel, string> = { dono: 'Organizador', professor: 'Professor', mesario: 'Mesário' }
export const MODC = { kata: 'Kata', kumite: 'Kumitê' } as const
export const SEXOC = { M: 'Masculino', F: 'Feminino', X: 'Misto' } as const

export function useCampeonato(id: string) {
  const { sessao } = useAuth()
  const me = sessao?.user.id ?? ''
  const [D, setD] = useState<DadosCamp | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [naoExiste, setNaoExiste] = useState(false)

  const carregar = useCallback(async () => {
    const { data: comp, error } = await supabase.from('camp_competicoes').select('*').eq('id', id).maybeSingle()
    if (error) { setErro(error.message); return }
    if (!comp) { setNaoExiste(true); return }
    const { data: papel } = await supabase.rpc('camp_papel_na', { c: id })
    const p = (papel || 'professor') as Papel
    const dono = p === 'dono'
    const [cats, atl, ch, mem, me2, lu] = await Promise.all([
      p !== 'mesario' ? supabase.from('camp_categorias').select('*').eq('competicao_id', id).order('codigo') : null,
      p !== 'mesario' ? supabase.from('camp_atletas').select('*').eq('competicao_id', id) : null,
      dono ? supabase.from('camp_chaves').select('categoria_id,dados,updated_at').eq('competicao_id', id) : null,
      dono ? supabase.from('camp_membros').select('*').eq('competicao_id', id).order('created_at') : null,
      dono && comp.status !== 'inscricoes' ? supabase.from('camp_mesas').select('*').eq('competicao_id', id) : null,
      dono && comp.status !== 'inscricoes' ? supabase.from('camp_lutas').select('*').eq('competicao_id', id) : null,
    ])
    const falha = [cats, atl, ch, mem, me2, lu].find((r) => r?.error)
    if (falha) { setErro(falha.error!.message); return }
    const lutas: DadosCamp['lutas'] = {}
    for (const l of (lu?.data ?? []) as Luta[]) (lutas[l.categoria_id] ??= {})[l.chave] = l
    setErro(null)
    setD({
      me, comp, papel: p,
      cats: (cats?.data ?? []) as Cat[],
      atletas: ((atl?.data ?? []) as AtletaC[]).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' })),
      chaves: Object.fromEntries(((ch?.data ?? []) as any[]).map((c) => [c.categoria_id, c])),
      membros: (mem?.data ?? []) as MembroC[],
      mesas: Object.fromEntries(((me2?.data ?? []) as MesaC[]).map((m) => [m.categoria_id, m])),
      lutas,
    })
  }, [id, me])

  useEffect(() => { if (me) { setD(null); carregar() } }, [carregar, me])

  // Ao vivo: com a competição em andamento, o organizador acompanha a mesa
  useEffect(() => {
    if (!D || D.papel !== 'dono' || D.comp.status !== 'andamento') return
    const c = supabase.channel(`camp-${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'camp_mesas', filter: `competicao_id=eq.${id}` }, () => carregar())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'camp_lutas', filter: `competicao_id=eq.${id}` }, () => carregar())
      .subscribe()
    const t = setInterval(() => { if (!document.hidden) carregar() }, 15000)
    return () => { supabase.removeChannel(c); clearInterval(t) }
  }, [D?.papel, D?.comp.status, id, carregar]) // eslint-disable-line react-hooks/exhaustive-deps

  const mexer = useCallback((f: (d: DadosCamp) => DadosCamp) => setD((d) => (d ? f(d) : d)), [])
  return { D, erro, naoExiste, recarregar: carregar, mexer }
}

export const catById = (D: DadosCamp, id: string) => D.cats.find((c) => c.id === id)
export const atletasDaCat = (D: DadosCamp, cid: string) =>
  D.atletas.filter((a) => (a.categorias || []).includes(cid)).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' }))
export const resultadosDe = (D: DadosCamp, cid: string) =>
  Object.fromEntries(Object.entries(D.lutas[cid] || {}).map(([k, l]) => [k, { vencedor: l.vencedor, vencedor_id: l.vencedor_id }]))

export const ChipFase = ({ f }: { f: Fase }) => (
  <Etiqueta cor={f === 'andamento' ? 'verde' : f === 'finalizada' ? 'azul' : 'amarelo'}>{f === 'andamento' ? 'Em andamento' : f === 'finalizada' ? 'Finalizada' : 'Inscrições abertas'}</Etiqueta>
)
export const ChipMod = ({ m }: { m: 'kata' | 'kumite' }) => <Etiqueta cor={m === 'kata' ? 'azul' : 'vermelho'}>{MODC[m]}</Etiqueta>
export const ChipPcdC = () => <Etiqueta cor="azul">PCD</Etiqueta>
export const nomeCat = (c: Cat) => nomeCategoria(c) as string

export function Logo({ comp, tamanho = 'size-14' }: { comp: { logo: string | null; nome: string }; tamanho?: string }) {
  return comp.logo
    ? <img src={comp.logo} alt="" className={`${tamanho} shrink-0 rounded-lg object-contain ring-1 ring-stone-200`} />
    : <span className={`${tamanho} grid shrink-0 place-items-center rounded-lg bg-brand-600 text-lg font-semibold text-white`}>{iniciais(comp.nome)}</span>
}

// ---------------------------------------------------------------- categorias (linhas editáveis)
export type LinhaCat = { id?: string; codigo: string; nome: string; modalidade: 'kata' | 'kumite'; sexo: 'M' | 'F' | 'X'; idade_min: string; idade_max: string; faixas: string; pcd: boolean }
export const linhaDe = (c?: Partial<Cat>): LinhaCat => ({
  id: c?.id, codigo: c?.codigo != null ? String(c.codigo) : '', nome: c?.nome ?? '', modalidade: c?.modalidade ?? 'kata', sexo: c?.sexo ?? 'M',
  idade_min: c?.idade_min != null ? String(c.idade_min) : '', idade_max: c?.idade_max != null ? String(c.idade_max) : '', faixas: c?.faixas ?? '', pcd: !!c?.pcd,
})
const num = (v: string) => (v === '' ? null : parseInt(v, 10))
/** Lê e confere as linhas (mesmas mensagens do original). */
export function lerLinhas(linhas: LinhaCat[]) {
  const out: Omit<Cat, 'id' | 'competicao_id'>[] & { id?: string }[] = []
  for (const l of linhas) {
    const c = { id: l.id, codigo: num(l.codigo), nome: l.nome.trim(), modalidade: l.modalidade, sexo: l.sexo, idade_min: num(l.idade_min), idade_max: num(l.idade_max), faixas: l.faixas.trim() || null, pcd: l.pcd }
    if (!c.nome && c.codigo == null && c.idade_min == null && c.idade_max == null && !c.faixas) continue
    if (!c.nome) throw new Error('Dê um nome para cada categoria.')
    if (c.codigo != null && (isNaN(c.codigo) || c.codigo < 1)) throw new Error(`O código da categoria "${c.nome}" precisa ser um número a partir de 1.`)
    if (c.codigo != null && out.some((o: any) => o.codigo === c.codigo)) throw new Error(`O código ${c.codigo} está repetido na lista.`)
    if (c.idade_min != null && c.idade_max != null && c.idade_min > c.idade_max) throw new Error(`Na categoria "${c.nome}", a idade inicial é maior que a final.`)
    ;(out as any[]).push(c)
  }
  return out as any[]
}
export const comCodigos = (lista: any[], usados: number[]) => (atribuirCodigos as (l: any[], u: number[]) => any[])(lista, usados)

export function LinhasCategoria({ linhas, onChange, minimo = 0, adicionar = true }: { linhas: LinhaCat[]; onChange: (l: LinhaCat[]) => void; minimo?: number; adicionar?: boolean }) {
  const set = (i: number, p: Partial<LinhaCat>) => onChange(linhas.map((l, k) => (k === i ? { ...l, ...p } : l)))
  return (
    <div className="space-y-3">
      {linhas.map((l, i) => (
        <div key={i} className="grid grid-cols-2 gap-2 rounded-lg border border-stone-200 bg-stone-50/60 p-3 sm:grid-cols-12">
          <Campo rotulo="Código" className="sm:col-span-1"><Entrada type="number" min={1} inputMode="numeric" placeholder="auto" value={l.codigo} onChange={(e) => set(i, { codigo: e.target.value })} /></Campo>
          <Campo rotulo="Nome da categoria" className="col-span-2 sm:col-span-4"><Entrada maxLength={100} placeholder="Ex.: Infantil 9 e 10 anos" value={l.nome} onChange={(e) => set(i, { nome: e.target.value })} /></Campo>
          <Campo rotulo="Modalidade" className="sm:col-span-2"><Selecao value={l.modalidade} onChange={(e) => set(i, { modalidade: e.target.value as 'kata' })} opcoes={[{ valor: 'kata', rotulo: 'Kata' }, { valor: 'kumite', rotulo: 'Kumitê' }]} /></Campo>
          <Campo rotulo="Sexo" className="sm:col-span-2"><Selecao value={l.sexo} onChange={(e) => set(i, { sexo: e.target.value as 'M' })} opcoes={[{ valor: 'M', rotulo: 'Masculino' }, { valor: 'F', rotulo: 'Feminino' }, { valor: 'X', rotulo: 'Misto' }]} /></Campo>
          <Campo rotulo="Idade de" className="sm:col-span-1"><Entrada type="number" min={0} max={120} value={l.idade_min} onChange={(e) => set(i, { idade_min: e.target.value })} /></Campo>
          <Campo rotulo="até" className="sm:col-span-1"><Entrada type="number" min={0} max={120} value={l.idade_max} onChange={(e) => set(i, { idade_max: e.target.value })} /></Campo>
          <div className="flex items-end justify-end sm:col-span-1">
            <button type="button" className="rounded-md p-2 text-stone-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30" aria-label="Remover esta categoria"
              disabled={linhas.length <= minimo} onClick={() => onChange(linhas.filter((_, k) => k !== i))}><X className="size-4" /></button>
          </div>
          <Campo rotulo="Faixas (opcional)" className="col-span-2 sm:col-span-9"><Entrada maxLength={80} placeholder="Ex.: Branca a amarela" value={l.faixas} onChange={(e) => set(i, { faixas: e.target.value })} /></Campo>
          <label className="col-span-2 flex items-end gap-2 pb-2 text-sm sm:col-span-3"><input type="checkbox" className="size-4 accent-brand-600" checked={l.pcd} onChange={(e) => set(i, { pcd: e.target.checked })} /> Categoria PCD</label>
        </div>
      ))}
      {adicionar && (
        <Botao variante="secundario" tamanho="sm" icone={<Plus className="size-3.5" />}
          onClick={() => { const u = linhas[linhas.length - 1]; onChange([...linhas, linhaDe({ modalidade: u?.modalidade, sexo: u?.sexo, pcd: u?.pcd })]) }}>Adicionar categoria</Botao>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- dados da competição
export type ValoresComp = { nome: string; local: string; federacao: string; datas: string[]; logo: string | null }
export const valoresComp = (c?: Partial<Comp>): ValoresComp => ({ nome: c?.nome ?? '', local: c?.local ?? '', federacao: c?.federacao ?? '', datas: c?.datas?.length ? [...c.datas] : [''], logo: c?.logo ?? null })
export function lerComp(v: ValoresComp) {
  const nome = v.nome.trim()
  if (!nome) throw new Error('Escreva o nome da competição.')
  return { nome, local: v.local.trim() || null, federacao: v.federacao.trim() || null, datas: [...new Set(v.datas.filter(Boolean))].sort(), logo: v.logo }
}
function lerImagem(file: File, max = 320) {
  return new Promise<string>((res, rej) => {
    if (!file || !/^image\//.test(file.type)) return rej(new Error('Escolha um arquivo de imagem (PNG ou JPG).'))
    const fr = new FileReader()
    fr.onerror = () => rej(new Error('Não foi possível ler a imagem.'))
    fr.onload = () => {
      const img = new Image()
      img.onerror = () => rej(new Error('Esse formato de imagem não é suportado. Use PNG ou JPG.'))
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height))
        const c = document.createElement('canvas')
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
        c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
        res(c.toDataURL('image/png'))
      }
      img.src = fr.result as string
    }
    fr.readAsDataURL(file)
  })
}
export function FormCompeticao({ v, onChange, onErro }: { v: ValoresComp; onChange: (v: ValoresComp) => void; onErro: (e: Error) => void }) {
  const set = (p: Partial<ValoresComp>) => onChange({ ...v, ...p })
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4">
        <Logo comp={{ logo: v.logo, nome: v.nome || '?' }} />
        <div className="space-y-1">
          <span className="text-sm font-medium text-stone-700">Logo da competição</span>
          <div className="flex gap-3">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-50">
              <ImagePlus className="size-4" /> Escolher imagem
              <input type="file" hidden accept="image/png,image/jpeg,image/webp" onChange={async (e) => {
                const f = e.target.files?.[0]; e.target.value = ''
                if (f) try { set({ logo: await lerImagem(f) }) } catch (err) { onErro(err as Error) }
              }} />
            </label>
            {v.logo && <button type="button" className="text-sm font-medium text-red-600 hover:underline" onClick={() => set({ logo: null })}>Remover</button>}
          </div>
        </div>
      </div>
      <Campo rotulo="Nome da competição"><Entrada maxLength={120} placeholder="Ex.: I Copa Regional de Karatê" value={v.nome} onChange={(e) => set({ nome: e.target.value })} /></Campo>
      <Campo rotulo="Local"><Entrada maxLength={160} placeholder="Ex.: Ginásio Municipal" value={v.local} onChange={(e) => set({ local: e.target.value })} /></Campo>
      <div>
        <span className="mb-1 block text-sm font-medium text-stone-700">Data</span>
        <div className="space-y-2">
          {v.datas.map((d, i) => (
            <div key={i} className="flex items-center gap-3">
              <Entrada type="date" className="max-w-xs" value={d} aria-label="Dia da competição" onChange={(e) => set({ datas: v.datas.map((x, k) => (k === i ? e.target.value : x)) })} />
              <button type="button" className="text-sm font-medium text-red-600 hover:underline" onClick={() => set({ datas: v.datas.length === 1 ? [''] : v.datas.filter((_, k) => k !== i) })}>Remover</button>
            </div>
          ))}
          <Botao variante="secundario" tamanho="sm" icone={<Plus className="size-3.5" />} onClick={() => set({ datas: [...v.datas, ''] })}>Adicionar outro dia</Botao>
        </div>
      </div>
      <Campo rotulo="Federação"><Entrada maxLength={120} placeholder="Ex.: Federação Baiana de Karatê" value={v.federacao} onChange={(e) => set({ federacao: e.target.value })} /></Campo>
    </div>
  )
}
