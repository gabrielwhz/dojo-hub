// Prepara o ambiente que o placar e a mesa originais (Shiai Manager) esperam:
// o cliente do Supabase da academia (com os nomes novos das tabelas), as
// funções de súmula/PDF e as janelas (aviso, confirmação, modal).
import { supabase } from '../../lib/supabase'
import * as C from '../comum'
import * as A from '../arquivos'
import * as K from '../chave'

const TABELA = {
  competicoes: 'camp_competicoes', categorias: 'camp_categorias', chaves: 'camp_chaves', mesas: 'camp_mesas',
  lutas: 'camp_lutas', atletas: 'camp_atletas', competicao_membros: 'camp_membros',
}
const FUNCAO = {
  reservar_categoria: 'camp_reservar_categoria', registrar_luta: 'camp_registrar_luta', apagar_lutas: 'camp_apagar_lutas',
  concluir_categoria: 'camp_concluir_categoria', liberar_categoria: 'camp_liberar_categoria', reabrir_categoria: 'camp_reabrir_categoria',
}
const sb = {
  auth: supabase.auth,
  from: (t) => supabase.from(TABELA[t] || t),
  rpc: (f, a) => supabase.rpc(FUNCAO[f] || f, a),
  channel: (...a) => supabase.channel(...a),
  removeChannel: (c) => supabase.removeChannel(c),
}

const $ = (s, r = document) => r.querySelector(s)
const $$ = (s, r = document) => [...r.querySelectorAll(s)]

function erroTexto(e) {
  const m = (e && (e.message || e.error_description || e.msg)) || String(e || 'Erro desconhecido')
  if (/Could not find the function|function .* does not exist|relation .* does not exist|column .* does not exist|schema cache/i.test(m)) return 'O banco de dados ainda não foi atualizado para esta versão. Rode o SQL da atualização no Supabase.'
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Sem conexão com o servidor. Verifique a internet.'
  if (/row-level security|permission denied/i.test(m)) return 'Você não tem permissão para fazer isso nesta competição.'
  return m
}
function toast(msg, tipo = 'ok') {
  let box = $('#toasts')
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.setAttribute('aria-live', 'polite'); document.body.append(box) }
  const el = document.createElement('div')
  el.className = 'toast ' + tipo
  el.textContent = msg
  box.append(el)
  while (box.children.length > 3) box.firstElementChild.remove()
  setTimeout(() => el.remove(), tipo === 'erro' ? 6500 : 3500)
}
function modal({ titulo, corpo, largo = false, acoes = [] }) {
  const d = document.createElement('dialog')
  d.className = 'modal' + (largo ? ' largo' : '')
  d.innerHTML = `<div class="modal-head"><h2>${C.esc(titulo)}</h2><button type="button" class="x" aria-label="Fechar">×</button></div>
    <div class="modal-body">${corpo}</div>
    ${acoes.length ? `<div class="modal-foot">${acoes.map((a, i) => `<button type="button" class="btn ${a.classe || ''}" data-i="${i}">${C.esc(a.texto)}</button>`).join('')}</div>` : ''}`
  document.body.append(d)
  d.querySelector('.x').onclick = () => d.close()
  d.addEventListener('close', () => d.remove())
  acoes.forEach((a, i) => { d.querySelector(`[data-i="${i}"]`).onclick = () => (a.onClick ? a.onClick(d) : d.close()) })
  d.showModal()
  return d
}
function confirmar(texto, { titulo = 'Confirmar', ok = 'Confirmar', perigo = false } = {}) {
  return new Promise((res) => {
    let r = false
    const d = modal({ titulo, corpo: `<p>${texto}</p>`, acoes: [{ texto: 'Cancelar', classe: 'alt' }, { texto: ok, classe: perigo ? 'danger' : '', onClick: (dd) => { r = true; dd.close() } }] })
    d.addEventListener('close', () => res(r))
  })
}
async function comBotao(btn, fn) {
  const t = btn.textContent
  btn.disabled = true
  btn.textContent = 'Aguarde…'
  try { return await fn() } finally { btn.disabled = false; if (btn.textContent === 'Aguarde…') btn.textContent = t }
}

Object.assign(window, { sb, CONFIG_OK: true, $, $$, erroTexto, toast, modal, confirmar, comBotao, ...C, ...A, ...K })
