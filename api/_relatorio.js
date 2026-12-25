// Relatórios do ANT: mapa, gráficos, prós e contras e apresentação, no mesmo formato para todos os softwares.
// Os números saem dos dados do software e são calculados aqui, nunca pelo modelo de IA.
import { q } from "./_lib.js";
import { cut, tool, str, plain, brl, br, hoje, fx, obra, rot, ETAPA_FX } from "./_trabalho.js";

const num = (description) => ({ type: "number", description });
const n0 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const mediana = (l) => { const s = l.filter((x) => x > 0).sort((a, b) => a - b); if (!s.length) return 0; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const maiusc = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const usd = (v) => "US$ " + Math.round(n0(v)).toLocaleString("pt-BR");
const pct = (v) => Math.round(Math.abs(v) * 100) + "%";
const VISTO = { pronto: true, aviso: "O relatório apareceu na tela, com botões para ver, apresentar e salvar em PDF. Conte em até 3 frases o que ele mostra de mais importante, usando só os números daqui." };

/* ================= Search to Sold ================= */
const STS = () => (process.env.STS_URL || "https://www.searchtosold.net").replace(/\/+$/, "");
async function sts(ctx, path, body, method = "POST") {
  let r;
  try { r = await fetch(STS() + path, { method: body ? method : "GET", redirect: "error", headers: { cookie: "sts_session=" + ctx.imoveis, "content-type": "application/json" }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(25000) }); }
  catch { throw new Error("O Search to Sold não respondeu agora."); }
  const d = await r.json().catch(() => null);
  if (r.status === 401) { ctx.vencido?.("imoveis"); throw Object.assign(new Error("O acesso ao Search to Sold venceu. A pessoa precisa adicionar o conector de novo."), { nada: true }); }
  if (r.status === 402) throw Object.assign(new Error(d?.code === "pro_limit" ? "As pesquisas deste mês no Search to Sold acabaram." : "As 3 pesquisas grátis do Search to Sold acabaram. O plano Pro custa US$ 5 por mês."), { nada: true });
  if (!r.ok || !d) throw new Error("O Search to Sold não respondeu agora.");
  return d;
}
export async function stsEntrar(email, password) {
  let r; try { r = await fetch(STS() + "/api/auth/login", { method: "POST", redirect: "error", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }), signal: AbortSignal.timeout(20000) }); } catch { return { erro: "O Search to Sold não respondeu agora. Tente de novo em um minuto.", status: 503 }; }
  const c = (r.headers.getSetCookie?.() || []).map((x) => x.match(/^sts_session=([\w.-]+)/)?.[1]).find(Boolean);
  return r.ok && c ? { token: c } : { erro: r.status === 401 ? "E-mail ou senha incorretos." : "O Search to Sold não respondeu agora. Tente de novo em um minuto.", status: r.status === 401 ? 401 : 503 };
}
const TIPO = { apartment: "Apartamento", house: "Casa", land: "Terreno", commercial: "Comercial", farm: "Fazenda", other: "Imóvel" };
const CAMBIO = { USD: 1, EUR: 1.08, GBP: 1.27, BRL: .18, AED: .27, CAD: .73, AUD: .66, CHF: 1.13, MXN: .055, ARS: .001, CLP: .0011, COP: .00025, UYU: .025, JPY: .0067, CNY: .14, INR: .012, ZAR: .055 };
const dinheiro = (v, m) => `${m} ${Math.round(n0(v)).toLocaleString("pt-BR")}`;
const km = (a, b) => { const r = (d) => (d * Math.PI) / 180, h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };

/** pesquisas: [{ query, place, near, items: [imóvel] }] */
export function relatorioImoveis(pesquisas) {
  const vistos = new Map();
  for (const p of pesquisas) for (const x of p.items || []) {
    if (vistos.has(x.id) || !(Number(x.price) > 0)) continue;
    const us = Number(x.price) * (CAMBIO[x.currency] || 0), area = Number(x.area) > 0 ? Number(x.area) : 0;
    vistos.set(x.id, { ...x, us, area, m2: area >= 10 && us ? us / area : 0, km: p.near && x.lat ? km(p.near, x) : null, onde: [x.city, x.country].filter(Boolean).join(", "), nome: cut(x.title, 70) || TIPO[x.type] || "Imóvel" });
  }
  const todos = [...vistos.values()]; if (!todos.length) return null;
  const grupos = new Map(); for (const x of todos) { const k = plain(x.onde); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(x); }
  for (const g of grupos.values()) {
    const mp = mediana(g.map((x) => x.us)), mm = mediana(g.map((x) => x.m2)), com = g.filter((x) => x.m2).length, ma = mediana(g.map((x) => x.area));
    for (const x of g) {
      const pros = [], contras = []; let nota = 0; const c = x.city || "a região";
      if (x.m2 && com >= 3) {
        const d = x.m2 / mm - 1;
        if (d <= -.55) { contras.push(`Preço por m² ${pct(d)} abaixo da mediana: confira se o anúncio está certo`); nota -= 1; }
        else if (d <= -.08) { pros.push(`Preço por m² ${pct(d)} abaixo da mediana de ${com} anúncios em ${c}`); nota += 2 + Math.min(-d * 4, 2); }
        else if (d >= .08) { contras.push(`Preço por m² ${pct(d)} acima da mediana de ${com} anúncios em ${c}`); nota -= 1 + Math.min(d * 2, 2); }
      } else if (g.length >= 3 && x.us && mp) {
        const d = x.us / mp - 1; if (d <= -.1) { pros.push(`Preço total ${pct(d)} abaixo da mediana de ${g.length} anúncios em ${c}`); nota += 1; } else if (d >= .1) { contras.push(`Preço total ${pct(d)} acima da mediana de ${g.length} anúncios em ${c}`); nota -= 1; }
      }
      if (x.area && ma && g.filter((y) => y.area).length >= 3 && x.area >= ma * 1.2) { pros.push(`Maior que a maioria: ${Math.round(x.area)} m²`); nota += .7; }
      if (Number(x.bedrooms) >= 3) { pros.push(`${x.bedrooms} quartos`); nota += .3; }
      if (x.km != null && x.km <= 3) { pros.push(`Perto do ponto pesquisado: cerca de ${x.km < 1 ? "1" : Math.round(x.km)} km`); nota += .6; }
      else if (x.km != null && x.km >= 15) { contras.push(`Longe do ponto pesquisado: cerca de ${Math.round(x.km)} km`); nota -= .6; }
      const fotos = Number(x.photos ?? x.images?.length ?? 0);
      if (fotos >= 5) pros.push(`${fotos} fotos no anúncio`); else if (fotos === 1) { contras.push("Só uma foto no anúncio"); nota -= .3; }
      if (!x.area) { contras.push("O anúncio não informa a área"); nota -= .5; }
      if (x.bedrooms == null && ["apartment", "house"].includes(x.type)) { contras.push("O anúncio não informa os quartos"); nota -= .3; }
      Object.assign(x, { pros, contras, nota });
    }
  }
  const melhores = [...todos].sort((a, b) => b.nota - a.nota), curto = (x) => cut(x.nome, 34);
  const porCidade = [...grupos.values()].map((g) => ({ nome: g[0].onde, valor: Math.round(mediana(g.map((x) => x.m2))), n: g.filter((x) => x.m2).length })).filter((x) => x.valor && x.n >= 2).sort((a, b) => a.valor - b.valor);
  const link = (x) => `${STS()}/property/${encodeURIComponent(x.id)}`;
  return {
    titulo: "Mapa das suas pesquisas de imóveis", subtitulo: [...new Set(pesquisas.map((p) => cut(p.place || p.query, 60)).filter(Boolean))].slice(0, 6).join("; "), data: hoje(), fonte: "Search to Sold",
    secoes: [
      { tipo: "numeros", titulo: "Resumo", itens: [{ rotulo: "Imóveis comparados", valor: String(todos.length) }, { rotulo: "Lugares", valor: String(grupos.size) }, { rotulo: "Menor preço", valor: usd(Math.min(...todos.filter((x) => x.us).map((x) => x.us))) }, { rotulo: "Preço mediano", valor: usd(mediana(todos.map((x) => x.us))) }] },
      { tipo: "mapa", titulo: "Onde eles ficam", pontos: todos.filter((x) => Number.isFinite(x.lat) && Number.isFinite(x.lng) && (x.lat || x.lng)).slice(0, 80).map((x) => ({ lat: x.lat, lng: x.lng, nome: x.nome, texto: `${dinheiro(x.price, x.currency)}${x.area ? `, ${Math.round(x.area)} m²` : ""}`, link: link(x), forte: melhores.indexOf(x) < 3 })), nota: `Em destaque, os 3 com mais pontos a favor.${todos.some((x) => x.contactsLocked) ? " Na conta grátis, o ponto no mapa é aproximado, em cerca de 1 km." : ""}` },
      { tipo: "proscontras", titulo: "Prós e contras", itens: melhores.slice(0, 8).map((x) => ({ nome: x.nome, linha: [dinheiro(x.price, x.currency), x.area && `${Math.round(x.area)} m²`, x.bedrooms != null && `${x.bedrooms} quartos`, x.onde].filter(Boolean).join(", "), foto: /^https:\/\//.test(x.photo || "") ? x.photo : "", link: link(x), pros: x.pros.slice(0, 5), contras: x.contras.slice(0, 5) })) },
      { tipo: "barras", titulo: "Preço de cada imóvel, em dólar", itens: [...todos].filter((x) => x.us).sort((a, b) => a.us - b.us).slice(0, 12).map((x) => ({ nome: curto(x), valor: Math.round(x.us), texto: usd(x.us) })) },
      { tipo: "barras", titulo: "Preço por m², em dólar", itens: [...todos].filter((x) => x.m2).sort((a, b) => a.m2 - b.m2).slice(0, 12).map((x) => ({ nome: curto(x), valor: Math.round(x.m2), texto: usd(x.m2) })) },
      porCidade.length > 1 && { tipo: "barras", titulo: "Preço mediano por m² em cada lugar", itens: porCidade.map((x) => ({ nome: x.nome, valor: x.valor, texto: `${usd(x.valor)} (${x.n} imóveis)` })) },
      { tipo: "texto", titulo: "Antes de decidir", texto: "Os preços são os pedidos nos anúncios, não os de venda. A conversão para dólar usa cotação aproximada. A comparação vale só entre os imóveis deste relatório. Visite, confira a documentação e os impostos do país com um profissional antes de fechar negócio." }
    ].filter((s) => s && (s.tipo === "texto" || (s.itens || s.pontos).length))
  };
}
const resumoImoveis = (r) => ({ ...VISTO, comparados: r.secoes[0].itens, melhores: r.secoes.find((s) => s.tipo === "proscontras")?.itens.slice(0, 3).map((x) => ({ nome: x.nome, detalhes: x.linha, pros: x.pros, contras: x.contras })) });

export const IMOVEIS = {
  nome: "Search to Sold", resumo: "Junta as suas pesquisas de imóveis num mapa com gráficos, prós e contras e apresentação.", entrar: true,
  tools: [
    tool("imoveis_relatorio", "Junta as pesquisas de imóveis salvas num relatório com mapa, gráficos, prós e contras e apresentação.", { filtro: str("Só pesquisas deste lugar. Vazio junta todas") }),
    tool("imoveis_pesquisas", "Lista as pesquisas de imóveis que a pessoa salvou."),
    tool("imoveis_buscar", "Faz UMA pesquisa nova de imóveis à venda e já mostra o relatório dela. Gasta 1 pesquisa da conta da pessoa: use só quando ela pedir para procurar.", { lugar: str("Cidade e país, como Lisboa, Portugal"), tipo: { type: "string", enum: Object.keys(TIPO) }, preco_maximo: num("Preço máximo"), moeda: { type: "string", enum: Object.keys(CAMBIO) }, quartos: { type: "integer", description: "Mínimo de quartos" } }, ["lugar"])
  ],
  run: {
    async imoveis_pesquisas(_, ctx) {
      const d = await sts(ctx, "/api/saved"); if (!d.keep) return ligar(ctx);
      return { total: d.searches.length, pesquisas: d.searches.map((s) => ({ quando: br(s.at), busca: s.query, lugar: s.place, imoveis: s.items.length })) };
    },
    async imoveis_relatorio({ filtro }, ctx) {
      const d = await sts(ctx, "/api/saved"); if (!d.keep) return ligar(ctx);
      const f = plain(filtro), ps = d.searches.filter((s) => !f || [s.query, s.place, ...s.items.map((i) => i.city)].some((v) => plain(v).includes(f))), r = relatorioImoveis(ps);
      if (!r) return { erro: d.searches.length ? "Nenhuma pesquisa salva combina com isso, ou os imóveis já saíram do ar." : "Ainda não há pesquisas salvas. Elas são guardadas a partir de agora, a cada busca no Search to Sold." };
      ctx.mostrar({ tipo: "relatorio", relatorio: r }); return resumoImoveis(r);
    },
    async imoveis_buscar(a, ctx) {
      const d = await sts(ctx, "/api/search", { query: cut(a.lugar, 200), type: a.tipo || "", maxPrice: a.preco_maximo || "", currency: a.moeda || "USD", minBedrooms: a.quartos || "" });
      if (d.unknownPlace) return { erro: "O Search to Sold não reconheceu esse lugar. Nenhuma pesquisa foi gasta. Peça a cidade e o país." };
      const perto = d.results?.filter((x) => !x.similar) || [], r = relatorioImoveis([{ query: a.lugar, place: d.place, near: null, items: (perto.length ? perto : d.results || []).map((x) => ({ ...x, photo: x.images?.length ? `${STS()}/api/img/${x.id}/0` : "" })) }]);
      if (!r) return { aviso: `Nenhum imóvel encontrado agora.${d.collecting ? " O robô está procurando mais nesse lugar. Tente de novo em um minuto, sem gastar outra pesquisa." : ""}` };
      if (!perto.length) r.subtitulo += ", resultados nos arredores";
      ctx.mostrar({ tipo: "relatorio", relatorio: r }); return resumoImoveis(r);
    }
  },
  fazer: { async imoveis_guardar(_, ctx) { await sts(ctx, "/api/saved", { keep: true }); return "Pronto: as próximas pesquisas no Search to Sold ficam guardadas"; } }
};
function ligar(ctx) {
  ctx.confirmar({ titulo: "Guardar as minhas pesquisas no Search to Sold", linhas: ["Hoje elas não são guardadas, por privacidade", "Com isso ligado, as próximas viram mapa e relatório", "Dá para desligar e apagar quando quiser, em Your data"], botao: "Guardar daqui para a frente", acao: "imoveis_guardar", dados: {} });
  return { aviso: "O Search to Sold só guarda pesquisas de quem liga essa opção, e as antigas não existem mais. Um cartão para ligar apareceu. Ofereça também fazer uma pesquisa agora: diga que ela gasta 1 da conta." };
}

/* ================= FX: relatório da obra ================= */
const SIT = { planned: "em aberto", paid: "pago", cancelled: "cancelado" };
export function relatorioObra(d, f, paraCliente) {
  const w = d.work, s = f.summary, dt = (v) => (v ? br(v) : ""), abertas = d.tasks.filter((t) => !["resolved", "cancelled"].includes(t.status));
  const etapas = [...d.stageHistory].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  const fim = w.flow_stage === "completed" ? etapas.filter((e) => e.to_stage === "completed").at(-1)?.created_at : null, ini = etapas[0]?.created_at || w.sale_date;
  const fases = etapas.map((e, i) => ({ nome: maiusc(ETAPA_FX[e.to_stage] || e.to_stage), dias: Math.max(0, Math.round((new Date(etapas[i + 1]?.created_at || fim || Date.now()) - new Date(e.created_at)) / 864e5)), data: dt(e.created_at), fim: e.to_stage === "completed" }));
  const dias = ini ? Math.max(0, Math.round((new Date(fim || Date.now()) - new Date(ini)) / 864e5)) : null;
  const contrato = n0(s.contract_value), custo = n0(s.total_cost_committed), recebido = n0(s.revenue_received), previsto = n0(s.expected_cost), falta = n0(s.receivable_balance), compras = n0(s.purchase_cost_committed), outros = n0(s.other_cost_committed), sobra = n0(s.projected_result);
  const prazo = w.scheduled_date || w.planned_date, check = d.checklist, feito = check.filter((c) => c.completed).length;
  const pros = [], contras = [];
  if (!paraCliente) {
    if (contrato) (sobra >= 0 ? pros : contras).push(`${sobra >= 0 ? "Sobrou" : "Faltou"} ${brl(Math.abs(sobra))}, ${pct(sobra / contrato)} do valor contratado`);
    if (previsto) { const x = custo / previsto - 1; if (x > .02) contras.push(`Custo ${pct(x)} acima do previsto`); else if (x < -.02) pros.push(`Custo ${pct(x)} abaixo do previsto`); else pros.push("Custo dentro do previsto"); }
    if (falta > 0) contras.push(`Falta receber ${brl(falta)}`); else if (contrato) pros.push("Tudo recebido");
    if (n0(s.overdue_entries)) contras.push(`${s.overdue_entries} ${Number(s.overdue_entries) === 1 ? "conta vencida" : "contas vencidas"}, somando ${brl(s.overdue_amount)}`);
  }
  if (abertas.length) contras.push(`${abertas.length} ${abertas.length === 1 ? "pendência aberta" : "pendências abertas"}`); else pros.push("Nenhuma pendência aberta");
  if (check.length && feito === check.length) pros.push("Checklist completo");
  const longa = fases.filter((x) => !x.fim).sort((a, b) => b.dias - a.dias)[0]; if (!paraCliente && longa?.dias >= 7 && fases.length > 2) contras.push(`Etapa mais demorada: ${longa.nome}, ${longa.dias} dias`);
  return {
    titulo: `${paraCliente ? "Relatório de entrega" : "Relatório da obra"}: ${cut(w.name, 100)}`, subtitulo: [w.client_name, w.address].filter(Boolean).join(", "), data: hoje(), fonte: "FX", interno: !paraCliente,
    secoes: [
      { tipo: "numeros", titulo: "Resumo", itens: [{ rotulo: "Etapa", valor: maiusc(ETAPA_FX[w.flow_stage] || w.flow_stage) }, dias != null && { rotulo: fim ? "Duração" : "Dias até agora", valor: `${dias} ${dias === 1 ? "dia" : "dias"}` }, ...(paraCliente ? [{ rotulo: "Serviços", valor: String(d.services.length) }, prazo && { rotulo: "Data da instalação", valor: dt(prazo) }] : [{ rotulo: "Valor contratado", valor: brl(contrato) }, { rotulo: "Resultado previsto", valor: brl(sobra) }])].filter(Boolean) },
      !paraCliente && { tipo: "barras", titulo: "Dinheiro da obra", itens: [["Contratado", contrato], ["Recebido", recebido], previsto && ["Custo previsto", previsto], ["Custo real", custo]].filter(Boolean).map(([nome, valor]) => ({ nome, valor, texto: brl(valor) })) },
      !paraCliente && custo > 0 && { tipo: "barras", titulo: "Para onde foi o custo", itens: [["Compras de material", compras], ["Outras despesas", outros]].filter(([, v]) => v > 0).map(([nome, valor]) => ({ nome, valor, texto: `${brl(valor)} (${pct(valor / custo)})` })) },
      { tipo: "barras", titulo: "Quanto durou cada etapa", itens: fases.filter((x) => !x.fim).map((x) => ({ nome: x.nome, valor: x.dias, texto: `${x.dias} ${x.dias === 1 ? "dia" : "dias"}` })) },
      { tipo: "tabela", titulo: "Serviços", cab: ["Serviço", "Ambiente"], itens: d.services.slice(0, 40).map((x) => [x.service_type || "", x.environment || ""]) },
      { tipo: "tabela", titulo: "Especificações técnicas", cab: ["Item", "Valor"], itens: d.specs.filter((x) => x.field_value ?? x.value).map((x) => [x.field_label, String(x.field_value ?? x.value)]) },
      !paraCliente && { tipo: "proscontras", titulo: "O que foi bem e o que melhorar", itens: [{ nome: rot(w), linha: "", pros, contras }] },
      abertas.length > 0 && { tipo: "tabela", titulo: paraCliente ? "O que ainda falta" : "Pendências abertas", cab: paraCliente ? ["O que fazer", "Prazo"] : ["O que fazer", "Responsável", "Prazo"], itens: abertas.slice(0, 20).map((t) => (paraCliente ? [t.title, dt(t.due_date)] : [t.title, t.responsible_name || "", dt(t.due_date)])) },
      !paraCliente && { tipo: "tabela", titulo: "Contas", cab: ["Descrição", "Valor", "Situação"], itens: f.entries.slice(0, 40).map((e) => [`${e.entry_type === "revenue" ? "Receber" : "Pagar"}: ${e.description}`, brl(e.amount), SIT[e.status] || e.status]) }
    ].filter((s) => s && s.itens.length)
  };
}
export const FX_REL = {
  tools: [tool("fx_relatorio", "Gera o relatório de uma obra, encerrada ou não, com gráficos e apresentação. A versão interna mostra custo e lucro. A versão cliente não mostra dinheiro.", { obra: str("Número, nome da obra ou cliente"), para: { type: "string", enum: ["interno", "cliente"], description: "Padrão interno. Use cliente se for para entregar ou mostrar ao cliente" } }, ["obra"])],
  run: {
    async fx_relatorio({ obra: n, para }, ctx) {
      const w = await obra(ctx, n), [d, f] = await Promise.all([fx(ctx, "/work-central/" + w.id), fx(ctx, "/work-finance/works/" + w.id)]), r = relatorioObra({ ...d, work: { ...w, ...d.work } }, f, para === "cliente");
      ctx.mostrar({ tipo: "relatorio", relatorio: r });
      return { ...VISTO, versao: para === "cliente" ? "cliente, sem custos" : "interna, com custos: não é para enviar ao cliente", resumo: r.secoes[0].itens, analise: r.secoes.find((s) => s.tipo === "proscontras")?.itens[0] };
    }
  }
};

/* ================= Client Prospect: relatório de vendas ================= */
export const PROSPECT_REL = {
  tools: [tool("prospect_relatorio", "Gera o relatório de vendas do CRM, com gráficos do funil, dos tipos de empresa e das vendas por mês, e apresentação.", {})],
  run: {
    async prospect_relatorio(_, ctx) {
      const u = ctx.user.id, [f, tipos, meses, cont] = await Promise.all([
        q("select stage, count(*)::int as n, coalesce(sum(value), 0) as v from leads where user_id = $1 group by stage", [u]),
        q("select coalesce(nullif(niche, ''), 'Sem tipo') as nome, count(*)::int as n, count(*) filter (where stage = 'ganho')::int as g from leads where user_id = $1 group by 1 order by n desc limit 8", [u]),
        q("select to_char(created_at at time zone 'America/Recife', 'YYYY-MM') as mes, sum(amount) as v, count(*)::int as n from activities where user_id = $1 and type = 'venda' and amount > 0 and created_at > now() - interval '12 months' group by 1 order by 1", [u]),
        q("select count(*) filter (where stage = 'novo')::int as novos, count(*) filter (where next_action < $2::date and stage not in ('ganho', 'perdido'))::int as atrasados, count(*) filter (where stage in ('contatado', 'negociando', 'proposta') and next_action is null)::int as sem_data from leads where user_id = $1", [u, hoje()])
      ]);
      const de = (s) => f.find((x) => x.stage === s) || { n: 0, v: 0 }, total = f.reduce((s, x) => s + x.n, 0); if (!total) return { erro: "Ainda não há empresas salvas no Client Prospect." };
      const g = de("ganho").n, p = de("perdido").n, aberto = ["contatado", "negociando", "proposta"].reduce((s, e) => s + n0(de(e).v), 0), c = cont[0], pros = [], contras = [];
      if (g + p >= 5) (g / (g + p) >= .3 ? pros : contras).push(`De ${g + p} negócios decididos, você ganhou ${g} (${pct(g / (g + p))})`);
      if (aberto) pros.push(`${brl(aberto)} em negócios abertos`);
      if (c.novos) contras.push(`${c.novos} ${c.novos === 1 ? "empresa salva" : "empresas salvas"} sem nenhum contato`);
      if (c.atrasados) contras.push(`${c.atrasados} ${c.atrasados === 1 ? "retorno atrasado" : "retornos atrasados"}`); else pros.push("Nenhum retorno atrasado");
      if (c.sem_data) contras.push(`${c.sem_data} ${c.sem_data === 1 ? "conversa aberta" : "conversas abertas"} sem data de retorno`);
      const NOME = { novo: "Novo", contatado: "Contatado", negociando: "Negociando", proposta: "Proposta", ganho: "Ganho", perdido: "Perdido" };
      const r = { titulo: "Relatório de vendas", subtitulo: cut(ctx.user.company, 100), data: hoje(), fonte: "Client Prospect", secoes: [
        { tipo: "numeros", titulo: "Resumo", itens: [{ rotulo: "Empresas salvas", valor: String(total) }, { rotulo: "Clientes ganhos", valor: String(g) }, { rotulo: "Em negociação", valor: brl(aberto) }, { rotulo: "Vendido em 12 meses", valor: brl(meses.reduce((s, m) => s + n0(m.v), 0)) }] },
        { tipo: "barras", titulo: "Funil de vendas", itens: Object.keys(NOME).map((e) => ({ nome: NOME[e], valor: de(e).n, texto: `${de(e).n}${n0(de(e).v) ? `, ${brl(de(e).v)}` : ""}` })) },
        { tipo: "barras", titulo: "Vendas por mês", itens: meses.map((m) => ({ nome: m.mes.split("-").reverse().join("/"), valor: n0(m.v), texto: brl(m.v) })) },
        { tipo: "barras", titulo: "Tipos de empresa", itens: tipos.map((t) => ({ nome: cut(t.nome, 34), valor: t.n, texto: `${t.n}, ${t.g} ${t.g === 1 ? "ganha" : "ganhas"}` })) },
        { tipo: "proscontras", titulo: "O que vai bem e onde agir", itens: [{ nome: "Suas vendas", linha: "", pros, contras }] }
      ].filter((s) => s.itens.length) };
      ctx.mostrar({ tipo: "relatorio", relatorio: r }); return { ...VISTO, resumo: r.secoes[0].itens, analise: r.secoes.at(-1).itens[0] };
    }
  }
};

/* ================= para qualquer dado que a pessoa trouxer ================= */
const lista = (properties, required) => ({ type: "array", items: { type: "object", properties, required } });
export const LIVRE = {
  tools: [tool("relatorio_criar", "Monta relatório com gráficos e apresentação a partir de dados que a pessoa escreveu ou que uma pesquisa trouxe. Nunca invente número. Se os dados estão num conector, use a ferramenta de relatório dele.",
    { titulo: str("Título"), subtitulo: str("Subtítulo"), resumo: lista({ rotulo: str("O que é"), valor: str("Valor") }, ["rotulo", "valor"]), graficos: lista({ titulo: str("O que o gráfico mostra"), unidade: { type: "string", enum: ["numero", "reais", "porcento"] }, itens: lista({ nome: str("Nome da barra"), valor: num("Valor") }, ["nome", "valor"]) }, ["titulo", "itens"]), comparacao: lista({ nome: str("Opção"), pros: { type: "array", items: { type: "string" } }, contras: { type: "array", items: { type: "string" } } }, ["nome", "pros", "contras"]), textos: lista({ titulo: str("Título da parte"), texto: str("Parágrafo curto") }, ["titulo", "texto"]) }, ["titulo"])],
  run: {
    async relatorio_criar(a, ctx) {
      const arr = (v, n) => (Array.isArray(v) ? v.slice(0, n).filter(Boolean) : []), txt = (v) => String(v ?? "").trim().slice(0, 1500);
      const fmt = { reais: brl, porcento: (v) => `${v.toLocaleString("pt-BR")}%`, numero: (v) => v.toLocaleString("pt-BR") };
      const secoes = [
        { tipo: "numeros", titulo: "Resumo", itens: arr(a.resumo, 8).map((x) => ({ rotulo: cut(x.rotulo, 60), valor: cut(x.valor, 40) })) },
        ...arr(a.graficos, 6).map((g) => ({ tipo: "barras", titulo: cut(g.titulo, 100), itens: arr(g.itens, 20).filter((i) => Number.isFinite(Number(i.valor))).map((i) => ({ nome: cut(i.nome, 40), valor: Number(i.valor), texto: (fmt[g.unidade] || fmt.numero)(Number(i.valor)) })) })),
        { tipo: "proscontras", titulo: "Prós e contras", itens: arr(a.comparacao, 10).map((x) => ({ nome: cut(x.nome, 100), linha: "", pros: arr(x.pros, 6).map((y) => cut(y, 200)), contras: arr(x.contras, 6).map((y) => cut(y, 200)) })) },
        ...arr(a.textos, 8).map((t) => ({ tipo: "texto", titulo: cut(t.titulo, 100), texto: txt(t.texto) }))
      ].filter((s) => (s.tipo === "texto" ? s.texto : s.itens.length));
      if (secoes.length && ctx.fontes?.length) secoes.push({ tipo: "fontes", titulo: "Páginas consultadas", itens: ctx.fontes });
      if (!secoes.length) return { erro: "Faltam os dados. Peça os números à pessoa." };
      ctx.mostrar({ tipo: "relatorio", relatorio: { titulo: cut(a.titulo, 120), subtitulo: cut(a.subtitulo, 160), data: hoje(), fonte: "", secoes } }); return VISTO;
    }
  }
};
