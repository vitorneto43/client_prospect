// Confere se o telefone combina com a empresa. No CNPJ muita empresa deixa o telefone do contador (às vezes de outro estado).
export const plain = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const DDDS = { AC: [68], AL: [82], AP: [96], AM: [92, 97], BA: [71, 73, 74, 75, 77], CE: [85, 88], DF: [61], ES: [27, 28], GO: [61, 62, 64], MA: [98, 99],
  MT: [65, 66], MS: [67], MG: [31, 32, 33, 34, 35, 37, 38], PA: [91, 93, 94], PB: [83], PR: [41, 42, 43, 44, 45, 46], PE: [81, 87], PI: [86, 89],
  RJ: [21, 22, 24], RN: [84], RS: [51, 53, 54, 55], RO: [69], RR: [95], SC: [42, 47, 48, 49], SP: [11, 12, 13, 14, 15, 16, 17, 18, 19], SE: [79], TO: [63] };
const CAPITALS = { "SP sao paulo": 11, "RJ rio de janeiro": 21, "MG belo horizonte": 31, "ES vitoria": 27, "PR curitiba": 41, "SC florianopolis": 48, "RS porto alegre": 51,
  "BA salvador": 71, "PE recife": 81, "CE fortaleza": 85, "MA sao luis": 98, "PI teresina": 86, "PA belem": 91, "AM manaus": 92, "GO goiania": 62, "MT cuiaba": 65 };

// Só os números com DDD: 0800, 4003 e parecidos valem para o Brasil inteiro e devolvem ""
export function dddOf(raw) {
  let d = String(raw || "").replace(/\D/g, "");
  if (/^0?(800|300|500|900)/.test(d)) return "";
  d = d.replace(/^0+/, "");
  if (d.length >= 12 && d.startsWith("55")) d = d.slice(2);
  return d.length === 10 || d.length === 11 ? d.slice(0, 2) : "";
}
export const split = raw => String(raw || "").split(/[;,/]|\s{2,}/).map(x => x.trim()).filter(Boolean);
export function dddOk(raw, city, state) {
  const ddd = Number(dddOf(raw)), uf = String(state || "").trim().toUpperCase();
  if (!ddd || !DDDS[uf]) return true; // sem informação para dizer que está errado
  const cap = CAPITALS[uf + " " + plain(city)];
  return cap ? ddd === cap : DDDS[uf].includes(ddd);
}
export const tail = raw => { const d = String(raw || "").replace(/\D/g, ""); return d.length >= 10 ? dddOf(d) + d.slice(-8) : ""; };

// Contatos já salvos: devolve { id: motivo } dos que não devem ser chamados sem conferir antes
export function review(rows) {
  const names = new Map(), out = {};
  const nums = r => [...new Set([...split(r.phone), r.whatsapp].map(tail).filter(Boolean))];
  for (const r of rows) for (const n of nums(r)) (names.get(n) || names.set(n, new Set()).get(n)).add(plain(r.name));
  for (const r of rows) {
    if (r.source === "manual") continue; // foi o próprio usuário que digitou
    const all = [...split(r.phone), r.whatsapp].filter(Boolean);
    const bad = all.find(n => !dddOk(n, r.city, r.state));
    if (bad) out[r.id] = `O telefone é do DDD ${dddOf(bad)}, que não é de ${r.city}. Pode ser do contador ou de outra empresa.`;
    else if (nums(r).some(n => names.get(n).size > 1)) out[r.id] = "Este telefone aparece em mais de uma empresa da lista. Pode ser do contador.";
  }
  return out;
}
