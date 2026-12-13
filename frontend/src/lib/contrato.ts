// Funções para mostrar e imprimir contratos.
// O texto dos contratos é escrito em Markdown simples:
//   # Título   ## Seção   **negrito**   *itálico*   (linha em branco = novo parágrafo)

const escapar = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Converte o Markdown do contrato em HTML (sempre escapando o texto antes). */
export function contratoParaHtml(markdown: string) {
  return escapar(markdown)
    .replace(/^## (.*)$/gm, '<h2>$1</h2>')
    .replace(/^# (.*)$/gm, '<h1>$1</h1>')
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/\*(.+?)\*/g, '<i>$1</i>')
    .split(/\n{2,}/)
    .map((bloco) => (bloco.startsWith('<h') ? bloco : `<p>${bloco.replace(/\n/g, '<br>')}</p>`))
    .join('')
}

export type ContratoParaImprimir = {
  conteudo_renderizado: string
  signatario_nome?: string | null
  signatario_cpf?: string | null
  assinado_em?: string | null
  assinatura_imagem?: string | null
  selfie_imagem?: string | null
  hash_conteudo?: string | null
  evidencias?: any
  provedor?: string | null
}

/**
 * Abre o contrato numa janela pronta para imprimir ou "Salvar como PDF".
 * Se foi assinado na ficha, inclui a assinatura, a selfie e o quadro de evidências.
 */
export function imprimirContrato(c: ContratoParaImprimir, nomeAcademia: string) {
  const w = window.open('', '_blank')
  if (!w) return
  const cpf = c.signatario_cpf?.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') ?? ''
  const assinaturaBloco = c.assinatura_imagem
    ? `<div class="assinado">
         <div class="linha">
           <img src="${c.assinatura_imagem}" class="ass">
           <div>${escapar(c.signatario_nome ?? '')}<br><small>CPF ${cpf} — Responsável</small></div>
         </div>
         <table class="evid">
           <tr><th colspan="2">Registro da assinatura eletrônica</th></tr>
           <tr><td>Assinado em</td><td>${c.assinado_em ? new Date(c.assinado_em).toLocaleString('pt-BR') : '—'}</td></tr>
           <tr><td>Método</td><td>${escapar(c.evidencias?.metodo ?? 'assinatura eletrônica')}</td></tr>
           <tr><td>IP</td><td>${escapar(c.evidencias?.ip ?? '—')}</td></tr>
           <tr><td>Navegador</td><td style="font-size:9pt">${escapar(c.evidencias?.navegador ?? '—')}</td></tr>
           <tr><td>Código do documento (SHA-256)</td><td style="font-family:monospace;font-size:8.5pt;word-break:break-all">${escapar(c.hash_conteudo ?? '—')}</td></tr>
           ${c.selfie_imagem ? `<tr><td>Selfie</td><td><img src="${c.selfie_imagem}" class="selfie"></td></tr>` : ''}
         </table>
       </div>`
    : `<div class="ass-papel"><div>${escapar(c.signatario_nome ?? '')}<br>Responsável</div><div>${escapar(nomeAcademia)}</div></div>`

  w.document.write(`<html><head><meta charset="utf-8"><title>Contrato — ${escapar(c.signatario_nome ?? '')}</title><style>
    body{font-family:Georgia,serif;max-width:720px;margin:40px auto;line-height:1.55;font-size:12.5pt;color:#111;padding:0 16px}
    h1{font-size:17pt;text-align:center}h2{font-size:12.5pt;margin-top:22px}
    .assinado{margin-top:36px;page-break-inside:avoid}.linha{display:flex;align-items:flex-end;gap:16px;border-bottom:1px solid #000;padding-bottom:6px}
    .ass{height:80px}.evid{margin-top:18px;width:100%;border-collapse:collapse;font-family:Arial,sans-serif;font-size:10pt}
    .evid th{background:#557570;color:#fff;text-align:left;padding:6px 8px}.evid td{border:1px solid #D6DCD8;padding:5px 8px;vertical-align:top}
    .selfie{height:110px;border-radius:6px}.ass-papel{margin-top:80px;display:flex;justify-content:space-between;gap:40px}
    .ass-papel div{flex:1;border-top:1px solid #000;padding-top:6px;text-align:center;font-size:11pt}
  </style></head><body>${contratoParaHtml(c.conteudo_renderizado)}${assinaturaBloco}<script>window.onload=()=>window.print()</script></body></html>`)
  w.document.close()
}
