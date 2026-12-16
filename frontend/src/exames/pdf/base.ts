// @ts-nocheck
// Funções de apoio dos PDFs (iguais às do sistema "Exame de Faixa" original).
const scripts = {};
export function carregarScript(url) {
  if (!scripts[url]) {
    scripts[url] = new Promise((ok, falha) => {
      const sc = document.createElement("script");
      sc.src = url;
      sc.onload = ok;
      sc.onerror = () => { delete scripts[url]; falha(new Error("Não foi possível carregar o gerador de PDF. Verifique a internet.")); };
      document.head.appendChild(sc);
    });
  }
  return scripts[url];
}
export const noApp = () => false;
export async function salvarPDF(doc, nome) { doc.save(nome); }
export function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
export function fmtNota(n) {
  return n == null || n === "" || isNaN(n) ? "" : String(Number(Number(n).toFixed(2))).replace(".", ",");
}
export function fmtData(iso) {
  if (!iso) return "";
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(a, m - 1, d).toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });
}
export const COMP = { kihon: "Kihon", kata: "Katá", kumite: "Kumitê", teorica: "Teórica" };
