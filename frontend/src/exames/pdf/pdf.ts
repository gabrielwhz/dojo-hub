// @ts-nocheck
import { carregarScript, salvarPDF, esc, noApp } from "./base";

const JSPDF = "https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js";
const TABELA = "https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.2/dist/jspdf.plugin.autotable.min.js";

const AZUL = [61, 88, 84];

const limpo = v => String(v ?? "").replace(/[—–]/g, "-").replace(/[“”]/g, '"').replace(/[^\x20-\x7E -ÿ]/g, "");

export function nomeArquivo(txt) {
  return limpo(txt).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9 _-]+/g, "").trim().replace(/\s+/g, " ") || "documento";
}

export async function baixarPDF({ titulo, subtitulo = "", resumo = "", secoes, arquivo, paisagem = false }) {
  await carregarScript(JSPDF);
  await carregarScript(TABELA);

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: paisagem ? "landscape" : "portrait", unit: "mm", format: "a4" });
  const larg = doc.internal.pageSize.getWidth();
  let y = 16;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(...AZUL);
  doc.text(limpo(titulo), 14, y);
  y += 6;

  if (subtitulo) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(90, 100, 120);
    doc.text(limpo(subtitulo), 14, y);
    y += 5;
  }

  if (resumo) {
    doc.setFontSize(10);
    doc.setTextColor(40, 40, 40);
    doc.text(limpo(resumo), 14, y);
    y += 5;
  }

  secoes.forEach((s, i) => {
    if (s.novaPagina && i > 0) {
      doc.addPage();
      y = 10;
    }

    if (s.titulo) {
      if (y > doc.internal.pageSize.getHeight() - 30) {
        doc.addPage();
        y = 16;
      }

      doc.setFont("helvetica", "bold");
      doc.setFontSize(12);
      doc.setTextColor(...AZUL);
      doc.text(limpo(s.titulo), 14, y + 5);
      y += 7;
    }

    if (s.info) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(90, 100, 120);
      doc.text(limpo(s.info), 14, y + 3);
      y += 7;
    }

    if (s.rotulo) {
      if (y > doc.internal.pageSize.getHeight() - 30) {
        doc.addPage();
        y = 16;
      }

      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.setTextColor(...AZUL);
      doc.text(limpo(s.rotulo), 14, y + 4);
      y += 6;
    }

    if (s.nota) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(90, 100, 120);
      doc.text(limpo(s.nota), 14, y + 3);
      y += 6;
    }

    doc.autoTable({
      startY: y,
      head: [s.colunas.map(limpo)],
      body: s.linhas.map(l => l.map(limpo)),
      theme: "grid",
      styles: { font: "helvetica", fontSize: 9, cellPadding: 1.8, lineColor: [213, 219, 230], lineWidth: 0.2 },
      headStyles: { fillColor: AZUL, textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [245, 247, 251] },
      columnStyles: s.estilos || {},
      margin: { left: 14, right: 14 },
      didParseCell: d => {
        if (d.section === "body" && s.destaque) {
          const cor = s.destaque(s.linhas[d.row.index], d.column.index);

          if (cor) {
            d.cell.styles.textColor = cor;
            d.cell.styles.fontStyle = "bold";
          }
        }
      }
    });

    y = doc.lastAutoTable.finalY + (i < secoes.length - 1 ? 8 : 0);
  });

  const paginas = doc.getNumberOfPages();

  for (let p = 1; p <= paginas; p++) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(120, 120, 120);
    doc.text(`Gerado em ${new Date().toLocaleString("pt-BR")}`, 14, doc.internal.pageSize.getHeight() - 8);
    doc.text(`Página ${p} de ${paginas}`, larg - 14, doc.internal.pageSize.getHeight() - 8, { align: "right" });
  }

  await salvarPDF(doc, `${nomeArquivo(arquivo)}.pdf`);
}

export async function imprimir(dados) {
  if (noApp()) {
    return baixarPDF(dados);
  }

  const { titulo, subtitulo = "", resumo = "", secoes } = dados;
  const tabela = s => `${s.titulo ? `<h2>${esc(s.titulo)}</h2>` : ""}<table><thead><tr>${s.colunas.map(c => `<th>${esc(c)}</th>`).join("")}</tr></thead>
    <tbody>${s.linhas.map(l => `<tr>${l.map(v => `<td>${esc(v)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title><style>
    @page { size: A4; margin: 14mm; }
    body { font: 10pt/1.35 Helvetica, Arial, sans-serif; color: #222; margin: 0; }
    h1 { font-size: 16pt; color: #3D5854; margin: 0 0 2mm; }
    h2 { font-size: 12pt; color: #3D5854; margin: 6mm 0 2mm; break-after: avoid; }
    p { margin: 0 0 1mm; color: #5A6478; }
    table { width: 100%; border-collapse: collapse; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; }
    th { background: #3D5854; color: #fff; text-align: left; padding: 1.6mm 2mm; font-size: 9pt; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    td { border: .2mm solid #D5DBE6; padding: 1.6mm 2mm; font-size: 9pt; }
    tbody tr:nth-child(even) td { background: #F5F7FB; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  </style></head><body><h1>${esc(titulo)}</h1>${subtitulo ? `<p>${esc(subtitulo)}</p>` : ""}${resumo ? `<p>${esc(resumo)}</p>` : ""}${secoes.map(tabela).join("")}</body></html>`;

  document.querySelector("iframe.impressao")?.remove();

  const f = document.createElement("iframe");

  f.className = "impressao";
  f.setAttribute("aria-hidden", "true");
  f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  document.body.appendChild(f);

  await new Promise(ok => {
    f.onload = ok;
    f.srcdoc = html;
  });

  f.contentWindow.focus();
  f.contentWindow.print();
}
