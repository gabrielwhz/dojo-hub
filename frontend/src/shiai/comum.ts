// @ts-nocheck
// Funções de apoio do Shiai Manager original (sem DOM), usadas pelas súmulas e pela mesa.
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const cmpNome = (a, b) => String(a || "").trim().localeCompare(String(b || "").trim(), "pt-BR", { sensitivity: "base" });
export const norm = s => String(s || "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const SEXO = { M: "Masculino", F: "Feminino", X: "Misto" };
export const MOD = { kata: "Kata", kumite: "Kumitê" };
export const FASES_COMP = { inscricoes: "Inscrições abertas", andamento: "Em andamento", finalizada: "Finalizada" };
export function iniciais(t) {
  return String(t || "?").trim().split(/\s+/).filter(w => w.length > 2 || /^\p{Lu}/u.test(w)).slice(0, 2).map(w => w[0]).join("").toUpperCase() || "?";
}
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export function fmtDatas(arr) {
  const ds = (arr || []).filter(Boolean).map(s => {
    const [y, m, d] = s.split("-").map(Number);

    return {
      y,
      m,
      d,
      s
    };
  })
    .sort((a, b) => a.s.localeCompare(b.s));

  if (!ds.length) {
    return "Data a definir";
  }

  const lista = xs => xs.length === 1 ? xs[0] : xs.slice(0, -1).join(", ") + " e " + xs[xs.length - 1];
  const mesmoMes = ds.every(x => x.y === ds[0].y && x.m === ds[0].m);

  if (mesmoMes) {
    return `${lista(ds.map(x => x.d))} de ${MESES[ds[0].m - 1]} de ${ds[0].y}`;
  }

  const mesmoAno = ds.every(x => x.y === ds[0].y);

  if (mesmoAno) {
    return `${lista(ds.map(x => `${x.d} de ${MESES[x.m - 1]}`))} de ${ds[0].y}`;
  }

  return lista(ds.map(x => `${x.d}/${String(x.m).padStart(2, "0")}/${x.y}`));
}

export function quando(iso) {
  const d = new Date(iso), s = (Date.now() - d) / 1000;

  if (s < 60) {
    return "agora";
  }

  if (s < 3600) {
    return `há ${Math.floor(s / 60)} min`;
  }

  if (s < 86400) {
    return `há ${Math.floor(s / 3600)} h`;
  }

  return d.toLocaleDateString("pt-BR");
}

export function faixaIdade(c) {
  const a = c.idade_min, b = c.idade_max;

  if (a != null && b != null) {
    return a === b ? `${a} anos` : `${a} a ${b} anos`;
  }

  if (a != null) {
    return `${a} anos ou mais`;
  }

  if (b != null) {
    return `até ${b} anos`;
  }

  return "Idade livre";
}

export function catCompativel(c, idade, sexo) {
  if (sexo && c.sexo !== "X" && c.sexo !== sexo) {
    return false;
  }

  if (idade !== "" && idade != null && !isNaN(idade)) {
    if (c.idade_min != null && idade < c.idade_min) {
      return false;
    }

    if (c.idade_max != null && idade > c.idade_max) {
      return false;
    }
  }

  return true;
}

export function nomeCategoria(c) {
  return c.pcd && !/pcd/i.test(c.nome) ? `${c.nome} (PCD)` : c.nome;
}

export function atribuirCodigos(lista, usados = []) {
  let max = Math.max(0, ...usados, ...lista.map(c => c.codigo || 0));

  return lista.map(c => ({ ...c, codigo: c.codigo != null ? c.codigo : ++max }));
}

