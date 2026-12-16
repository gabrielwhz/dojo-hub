// @ts-nocheck
import { COMP, fmtData } from "./base";
import { mesasAtivas as _ma, atletasDoGrupo as _ag, atletasDaBateria as _ab, nomeMembro as _nm, mesaNaFase as _mf, STATUS } from "../util";
import { baixarPDF } from "./pdf";
let X = null;
const mesasAtivas = id => _ma(X, id), atletasDoGrupo = id => _ag(X, id), atletasDaBateria = id => _ab(X, id);
const nomeMembro = id => _nm(X, id), mesaNaFase = (g, c) => _mf(X, g, c), statusTexto = s => STATUS[s]?.t || s;

const COLUNAS = ["#", "Nome", "Idade", "Graduação", "PCD", "Professor"];

const linhas = atletas => atletas.map((a, i) => [
  String(i + 1),
  a.nome,
  a.idade != null ? String(a.idade) : "-",
  a.graduacao || "-",
  a.pcd ? "Sim" : "",
  a.professor_nome || "-"
]);

function secoesDa(b, comTitulo) {
  const grupos = mesasAtivas(b.id);
  const atl = atletasDaBateria(b.id);
  const soltos = atl.filter(a => !grupos.some(m => m.id === a.mesa_id));
  const pcd = atl.filter(a => a.pcd).length;
  const secoes = [];

  grupos.forEach((m, k) => {
    secoes.push({
      novaPagina: k === 0,
      titulo: k === 0 && comTitulo ? b.nome : "",
      info: k === 0 ? `${statusTexto(b.status)} - ${atl.length} atleta(s)${pcd ? `, ${pcd} PCD` : ""} - ${grupos.length} avaliador(es) - Notas: ${b.notas.map(c => COMP[c]).join(" > ")}` : "",
      rotulo: `Grupo ${m.numero} - Avaliador: ${nomeMembro(m.examinador_id)}`,
      colunas: COLUNAS,
      linhas: atletasDoGrupo(m.id).length ? linhas(atletasDoGrupo(m.id)) : [["", "Nenhum atleta neste grupo", "", "", "", ""]],
      estilos: { 0: { cellWidth: 9 }, 2: { cellWidth: 14 }, 4: { cellWidth: 12 } }
    });
  });

  if (!grupos.length) {
    secoes.push({ novaPagina: true, titulo: comTitulo ? b.nome : "", info: `${statusTexto(b.status)} - nenhum avaliador nesta bateria`, colunas: COLUNAS, linhas: linhas(atl) });
  } else if (soltos.length) {
    secoes.push({ rotulo: "Sem grupo", colunas: COLUNAS, linhas: linhas(soltos) });
  }

  if (grupos.length) {
    secoes.push({
      rotulo: "Rodízio",
      nota: `Os grupos andam sempre para o próximo avaliador (${grupos.map(m => m.numero).join(" > ")} > ${grupos[0].numero})`,
      colunas: ["Grupo", ...b.notas.map(c => COMP[c])],
      linhas: grupos.map(g => [`Grupo ${g.numero} (${atletasDoGrupo(g.id).length})`, ...b.notas.map(c => {
        const m = mesaNaFase(g.id, c);

        return m ? `Avaliador ${m.numero} - ${nomeMembro(m.examinador_id)}` : "-";
      })])
    });
  }

  return secoes;
}

export function pdfBaterias(dados, baterias) {
  X = dados;
  const um = baterias.length === 1;

  return baixarPDF({
    titulo: um ? baterias[0].nome : "Baterias do exame",
    subtitulo: [X.ex.nome, X.ex.data ? fmtData(X.ex.data) : "", X.ex.local || ""].filter(Boolean).join(" - "),
    resumo: um ? "" : `${baterias.length} bateria(s), ${baterias.reduce((s, b) => s + atletasDaBateria(b.id).length, 0)} atleta(s).`,
    secoes: baterias.flatMap(b => secoesDa(b, !um)).map((s, i) => (i === 0 ? { ...s, novaPagina: false } : s)),
    arquivo: um ? baterias[0].nome : `Baterias ${X.ex.nome}`
  });
}
