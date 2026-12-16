// @ts-nocheck
import { carregarScript, fmtNota, salvarPDF } from "./base";
import { MODELOS, GERAIS, KATA_ITENS, KATA_ESCALA, KUMITE_ITENS, modeloDe } from "./fichas-modelos";
import { nomeArquivo } from "./pdf";

const JSPDF = "https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js";
const CINZA = 217;
const X0 = 10;
const W = 190;

let imagens = null;

async function carregarImagem(url) {
  const r = await fetch(url);

  if (!r.ok) {
    throw new Error("Não foi possível carregar as imagens da ficha.");
  }

  const blob = await r.blob();

  return new Promise(res => {
    const fr = new FileReader();

    fr.onload = () => res(fr.result);
    fr.readAsDataURL(blob);
  });
}

const limpo = v => String(v ?? "").replace(/[—–]/g, "-").replace(/[^\x20-\x7E -ÿ]/g, "");

function ferramentas(doc) {
  const caixa = (x, y, w, h, fundo = false, grossa = false) => {
    doc.setLineWidth(grossa ? 0.45 : 0.2);
    doc.setDrawColor(0);

    if (fundo) {
      doc.setFillColor(CINZA, CINZA, CINZA);
      doc.rect(x, y, w, h, "FD");
    } else {
      doc.rect(x, y, w, h);
    }
  };

  const texto = (t, x, y, { w = 0, tam = 8, neg = false, alinha = "left", cor = 0 } = {}) => {
    const s = limpo(t);

    doc.setFont("helvetica", neg ? "bold" : "normal");
    doc.setTextColor(cor);

    let f = tam;

    doc.setFontSize(f);

    while (w && f > 3.6 && doc.getTextWidth(s) > w - 1) {
      f -= 0.25;
      doc.setFontSize(f);
    }

    const px = alinha === "center" ? x + w / 2 : alinha === "right" ? x + w - 0.8 : x + 0.8;

    doc.text(s, px, y, { align: alinha === "left" ? "left" : alinha, baseline: "middle" });
  };

  const celula = (t, x, y, w, h, op = {}) => {
    caixa(x, y, w, h, op.fundo, op.grossa);

    if (t !== "" && t != null) {
      texto(t, x, y + h / 2, { w, alinha: op.alinha || "left", tam: op.tam || 8, neg: op.neg, cor: op.cor || 0 });
    }
  };

  const marca = (x, y, lado, marcado) => {
    doc.setLineWidth(0.25);
    doc.rect(x, y, lado, lado);

    if (marcado) {
      doc.setLineWidth(0.5);
      doc.line(x + 0.5, y + 0.5, x + lado - 0.5, y + lado - 0.5);
      doc.line(x + lado - 0.5, y + 0.5, x + 0.5, y + lado - 0.5);
    }
  };

  return { caixa, texto, celula, marca };
}

function desenharExamePara(doc, F, x, y, w, h, mod, alvo) {
  F.caixa(x, y, w, h);

  if (mod.id === "Verd-Estágio") {
    const ops = ["I", "II", "III"];
    const larg = (w - 14) / 3;

    ops.forEach((e, i) => {
      const px = x + 2 + i * larg;

      F.marca(px, y + h / 2 - 1.4, 2.8, e === alvo.estagio);
      F.texto(`${e}º`, px + 3, y + h / 2, { tam: 7.5, neg: true });
    });
    F.texto("ESTÁGIO", x + w - 13, y + h / 2, { tam: 7, neg: true });
    return;
  }

  const t = alvo.para || "";

  doc.setFontSize(8);
  doc.setFont("helvetica", "bold");

  const tw = doc.getTextWidth(limpo(t));
  const px = x + (w - tw - 4) / 2;

  F.marca(px, y + h / 2 - 1.4, 2.8, !!t);
  F.texto(t, px + 3.5, y + h / 2, { tam: 8, neg: true });
}

function ficha(doc, F, y0, d) {
  const mod = MODELOS[d.modelo.id];
  const dan = !!mod.dan;

  const hTopo = dan ? 68 : 46;

  F.caixa(X0, y0, W, hTopo, false, true);
  doc.addImage(imagens.logo, "PNG", X0 + 2, y0 + 1.5, 9, 8.5);
  F.texto("FBKI - FEDERAÇÃO BAIANA DE KARATÊ INTERESTILOS", X0, y0 + 6, { w: W, tam: 12.5, neg: true, alinha: "center" });

  let y = y0 + 10.5;

  F.celula("", X0 + 2, y, 92, 6);
  F.texto("Clube:", X0 + 2, y + 3, { tam: 8, neg: true });
  F.texto(d.clube, X0 + 16, y + 3, { w: 78, tam: 8, neg: true, alinha: "center" });
  F.celula("", X0 + 95, y, 50, 6);
  F.texto("Data Exame:", X0 + 95, y + 3, { tam: 8, neg: true });
  F.texto(d.data, X0 + 118, y + 3, { w: 27, tam: 8, neg: true, alinha: "center" });
  F.celula("EXAME PARA:", X0 + 147, y, 41, 6, { fundo: true, neg: true, alinha: "center", tam: 8 });
  y += 6;
  F.celula("", X0 + 2, y, 92, 6);
  F.texto("Atleta:", X0 + 2, y + 3, { tam: 8, neg: true });
  F.texto(d.nome, X0 + 16, y + 3, { w: 78, tam: 8.5, neg: true, alinha: "center" });
  F.celula("", X0 + 95, y, 50, 6);
  F.texto("Idade:", X0 + 95, y + 3, { tam: 8, neg: true });
  F.texto(d.idade, X0 + 118, y + 3, { w: 27, tam: 8.5, neg: true, alinha: "center" });
  desenharExamePara(doc, F, X0 + 147, y, 41, 6, d.modelo, d.modelo);

  y += 7.5;
  F.celula("NOTAS", X0 + 10, y, 120, 5, { fundo: true, neg: true, alinha: "center", tam: 8.5 });
  y += 6;

  const bloco = (rot, nota, quem, x, yy) => {
    F.celula(rot, x, yy, 18, 6, { neg: true, tam: 8 });
    F.celula(nota, x + 18, yy, 18, 6, { neg: true, tam: 9.5, alinha: "center" });
    F.caixa(x, yy + 6, 36, 10);
    F.texto("EXAMINADOR:", x, yy + 8.2, { w: 36, tam: 5.5, neg: true, alinha: "center" });
    F.texto(quem || "", x, yy + 12.5, { w: 36, tam: 6.5, alinha: "center" });
    doc.setLineWidth(0.15);
    doc.line(x + 2, yy + 14.6, x + 34, yy + 14.6);
  };

  const n = d.notas;

  if (dan) {
    bloco("PROVA", d.teorica, "", X0 + 10, y);
    bloco("KIHON", n.kihon, n.kihon_por, X0 + 52, y);
    bloco("KATÁ", n.kata, n.kata_por, X0 + 94, y);
    bloco("KUMITÊ", n.kumite, n.kumite_por, X0 + 10, y + 18);
    bloco("CONTROLE", "", "", X0 + 52, y + 18);
    bloco("P. SOCORROS", "", "", X0 + 94, y + 18);
  } else {
    bloco("KIHON", n.kihon, n.kihon_por, X0 + 10, y);
    bloco("KATÁ", n.kata, n.kata_por, X0 + 52, y);
    bloco("KUMITÊ", n.kumite, n.kumite_por, X0 + 94, y);
  }

  F.celula(dan ? "MÉDIA" : "NOTA FINAL", X0 + 147, y, 24, 6, { neg: true, tam: 8 });
  F.celula(d.media, X0 + 171, y, 17, 6, { neg: true, tam: 9.5, alinha: "center" });
  F.celula(`APROVADO (  ${d.situacao === "aprovado" ? "X" : "  "}  )`, X0 + 147, y + 7, 41, 4.6, { neg: true, tam: 7.5, alinha: "center" });
  F.celula(`REPROVADO (  ${d.situacao === "reprovado" ? "X" : "  "}  )`, X0 + 147, y + 11.6, 41, 4.6, { neg: true, tam: 7.5, alinha: "center" });

  if (dan) {
    F.celula("TAMESHIWARE (0,2pts)", X0 + 147, y + 18, 41, 4.6, { neg: true, tam: 6.5, alinha: "center" });
    F.celula("( ) SIM   ( ) NÃO", X0 + 147, y + 22.6, 41, 4.6, { tam: 6.5, alinha: "center" });
    F.celula("PRIMEIROS SOCORROS", X0 + 147, y + 27.2, 41, 4.6, { neg: true, tam: 6.5, alinha: "center" });
    F.celula("( ) SIM   ( ) NÃO", X0 + 147, y + 31.8, 41, 4.6, { tam: 6.5, alinha: "center" });
  }

  y = y0 + hTopo + 1.5;
  doc.setLineDashPattern([0.6, 0.6], 0);
  doc.setLineWidth(0.2);
  doc.line(X0, y, X0 + W, y);
  doc.setLineDashPattern([], 0);

  const yb = y + 1.5;
  const hBaixo = dan ? 118 : 90;

  F.caixa(X0, yb, W, hBaixo, false, true);
  y = yb + 2;
  F.celula("", X0 + 2, y, 44, 6);
  F.texto("Clube:", X0 + 2, y + 3, { tam: 8, neg: true });
  F.texto(d.clube, X0 + 13, y + 3, { w: 33, tam: 7.5, neg: true, alinha: "right" });
  F.celula("", X0 + 46, y, 49, 6);
  F.texto("Data Exame:", X0 + 46, y + 3, { tam: 8, neg: true });
  F.texto(d.data, X0 + 66, y + 3, { w: 29, tam: 7.5, neg: true, alinha: "right" });
  F.celula("", X0 + 96, y, 49, 6);
  F.texto("Idade:", X0 + 96, y + 3, { tam: 8, neg: true });
  F.texto(d.idade, X0 + 110, y + 3, { w: 35, tam: 8, neg: true, alinha: "right" });
  F.celula("EXAME PARA:", X0 + 147, y, 41, 6, { fundo: true, neg: true, alinha: "center", tam: 8 });
  y += 6;
  F.celula("", X0 + 2, y, 93, 6);
  F.texto("Atleta:", X0 + 2, y + 3, { tam: 8, neg: true });
  F.texto(d.nome, X0 + 15, y + 3, { w: 80, tam: 8.5, neg: true, alinha: "center" });
  F.celula("NOTA FINAL", X0 + 96, y, 24, 6, { fundo: true, neg: true, tam: 8 });
  F.celula(d.media, X0 + 120, y, 25, 6, { neg: true, tam: 9, alinha: "center" });
  desenharExamePara(doc, F, X0 + 147, y, 41, 6, d.modelo, d.modelo);
  y += 7;

  const H = 3.5;
  const lista = (titulo, itens, x, yy, w, linhas, { marcaW = 5, fundoTit = true, tamItem = 5.8 } = {}) => {
    if (titulo !== null) {
      F.celula(titulo, x, yy, w, 4.2, { fundo: fundoTit, neg: true, alinha: "center", tam: 7 });
      yy += 4.2;
    }

    for (let i = 0; i < linhas; i++) {
      F.caixa(x, yy + i * H, marcaW, H);
      F.celula(itens[i] || "", x + marcaW, yy + i * H, w - marcaW, H, { alinha: "center", tam: tamItem });
    }

    return yy + linhas * H;
  };

  if (dan) {
    const linhas = Math.max(...mod.kihon.map(c => c.length));

    F.celula(mod.kihonTitulo, X0 + 2, y, 186, 4.2, { fundo: true, neg: true, alinha: "center", tam: 7 });
    lista(null, mod.kihon[0], X0 + 2, y + 4.2, 93, linhas);
    let yy = lista(null, mod.kihon[1], X0 + 95, y + 4.2, 93, linhas);

    y = yy + 2;
    const g = [...GERAIS, ...(mod.geraisExtra || [])];

    F.celula("GERAIS", X0 + 2, y, 94, 4.2, { fundo: true, neg: true, alinha: "center", tam: 7 });
    lista(null, g, X0 + 2, y + 4.2, 47, g.length);
    lista(null, KATA_ITENS, X0 + 49, y + 4.2, 47, g.length);
    lista("KATÁ", KATA_ESCALA, X0 + 98, y, 44, g.length, { tamItem: 5 });
    yy = lista("APLICAÇÃO DO KATÁ", mod.aplicacao, X0 + 144, y, 44, g.length);

    y = yy + 2;
    lista("BASES", mod.bases, X0 + 2, y, 94, 4);
    lista("TESTE DE CONTROLE", KATA_ESCALA.slice(0, 4), X0 + 98, y, 44, 4, { tamItem: 5 });
    yy = lista("KUMITE", KUMITE_ITENS.slice(0, 4), X0 + 144, y, 44, 4);
    y = yy + 1.5;
  } else {
    const linhas = Math.max(5, ...mod.kihon.map(c => c.length));

    F.celula(mod.kihonTitulo, X0 + 2, y, 143, 4.2, { fundo: true, neg: true, alinha: "center", tam: 7 });
    [0, 1, 2].forEach(c => lista(null, mod.kihon[c] || [], X0 + 2 + c * 47.67, y + 4.2, 47.67, linhas));
    lista("BASES", mod.bases, X0 + 147, y, 41, linhas);
    y += 4.2 + linhas * H + 2;

    F.celula("GERAIS", X0 + 2, y, 94, 4.2, { fundo: true, neg: true, alinha: "center", tam: 7 });
    lista(null, GERAIS, X0 + 2, y + 4.2, 47, 7);
    lista(null, KATA_ITENS, X0 + 49, y + 4.2, 47, 7);
    lista("KATÁ", KATA_ESCALA, X0 + 98, y, 47, 7, { tamItem: 5.2 });
    const yy = lista("KUMITE", KUMITE_ITENS, X0 + 147, y, 41, 7);

    y = yy + 1.5;
  }

  doc.addImage(imagens.legenda, "PNG", X0 + W / 2 - 22, y, 44, 5.8);
  y += 7;

  const obs = [`OBS: Nota da prova teórica: ${d.teorica || "-"}`, d.extra].filter(Boolean).join("   |   ");

  F.celula(obs, X0 + 2, y, 186, 4.5, { tam: 7, neg: true });
  F.celula("", X0 + 2, y + 4.5, 186, 4.5);

  return yb + hBaixo;
}

export async function baixarFichas({ exame, data, clube = "", atletas, arquivo }) {
  await carregarScript(JSPDF);

  if (!imagens) {
    const [logo, legenda] = await Promise.all([carregarImagem("img/fbki.png"), carregarImagem("img/legenda.png")]);

    imagens = { logo, legenda };
  }

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const F = ferramentas(doc);

  let ocupadas = 0;

  atletas.forEach((a, i) => {
    const modelo = modeloDe(a.graduacao);
    const dan = !!MODELOS[modelo.id].dan;

    if (i > 0 && (dan || ocupadas >= 2)) {
      doc.addPage();
      ocupadas = 0;
    }

    const y = ocupadas === 0 ? 6 : 152;

    ocupadas = dan ? 2 : ocupadas + 1;

    ficha(doc, F, y, {
      ...a,
      clube: a.clube ?? clube,
      data,
      modelo,
      idade: a.idade != null ? String(a.idade) : "",
      teorica: a.teorica != null ? fmtNota(a.teorica) : "",
      media: a.media != null ? (typeof a.media === "string" ? a.media : fmtNota(a.media)) : (a.situacao === "faltou" ? "AUSENTE" : ""),
      notas: {
        kihon: a.notas.kihon != null ? fmtNota(a.notas.kihon) : "",
        kata: a.notas.kata != null ? fmtNota(a.notas.kata) : "",
        kumite: a.notas.kumite != null ? fmtNota(a.notas.kumite) : "",
        kihon_por: a.notas.kihon_por || "",
        kata_por: a.notas.kata_por || "",
        kumite_por: a.notas.kumite_por || ""
      }
    });
  });

  await salvarPDF(doc, `${nomeArquivo(arquivo || `Fichas - ${exame}`)}.pdf`);
}
