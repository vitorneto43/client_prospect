// Topo da Busca: compara o site de uma empresa com o que as pessoas pesquisam no Google, dá uma nota
// e diz o que corrigir. Página: veigasoftwares.com.br/topo-da-busca/
import crypto from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import { q, body, fail } from "./_lib.js";

const ORIGINS = ["https://www.veigasoftwares.com.br", "https://veigasoftwares.com.br"];
const PER_DAY = 15, ALL_DAY = 600;
const UA = "Mozilla/5.0 (compatible; TopoDaBusca/1.0; +https://www.veigasoftwares.com.br/topo-da-busca/)";
export const norm = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const clean = (s, n) => String(s ?? "").replace(/[<>"\n\r\t]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export default async function handler(req, res) {
  if (ORIGINS.includes(req.headers.origin)) { res.setHeader("Access-Control-Allow-Origin", req.headers.origin); res.setHeader("Vary", "Origin"); }
  res.setHeader("Access-Control-Allow-Headers", "content-type");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return fail(res, 405, "Use POST.");
  try {
    res.status(200).json(await analyze(body(req), req));
  } catch (e) {
    fail(res, e.status || 500, e.status ? e.message : "Não consegui terminar a análise. Tente de novo em um minuto.");
  }
}
const oops = (status, message) => Object.assign(new Error(message), { status });

/** A análise completa. Também é usada pelo ANT (api/ant.js). */
export async function analyze(b, req) {
  const biz = clean(b.negocio, 50), typed = clean(b.cidade, 50), site = clean(b.site, 200);
  if (biz.length < 3) throw oops(400, "Escreva o tipo de negócio, por exemplo: dentista.");
  const services = clean(b.servicos, 200).split(/[,;]/).map((x) => x.trim()).filter((x) => x.length >= 3).slice(0, 5);
  const site0 = parseSite(site), brandName = isBrand(biz, site0?.hostname, typed), terms = termsOf(biz, services, brandName);
  if (!terms.length) throw oops(400, `“${biz}” é o nome da empresa. Em “O que a empresa faz”, escreva o tipo de negócio, como “dentista” ou “sistema para condomínio”.`);
  if (!services.length && VAGUE.test(norm(biz))) throw oops(400, `“${biz}” é amplo demais. Diga o que você vende, como “loja de roupas”, ou preencha os serviços.`);
  let url = null;
  if (site) { url = parseSite(site); if (!url) throw oops(400, "Esse endereço de site não parece certo. Exemplo: www.suaempresa.com.br"); }
  if (!(await allowed(req))) throw oops(429, "Limite de análises de hoje atingido. Tente de novo amanhã.");
  const city = typed ? await cityName(typed) : "";
  const [found, data] = await Promise.all([searches(terms, city), url ? readSite(url, terms) : null]);
  if (!found.length) throw oops(422, `Não achei pesquisas para “${biz}”. Tente um nome mais simples, como “dentista” ou “oficina mecânica”.`);
  return report({ biz, city, found, site: data, terms });
}

/* ---------- limite por dia (guarda só um código do IP, que muda todo dia) ---------- */
let ready;
const table = () => (ready ??= (async () => {
  await q("create table if not exists topo_uso (chave text, dia date, n integer not null default 0, primary key (chave, dia))");
  await q("create table if not exists topo_buscas (chave text primary key, lista jsonb not null, em timestamptz not null default now())");
})().catch((e) => { ready = null; throw e; }));
async function allowed(req) {
  const ip = String(req.headers["x-real-ip"] || req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  const day = new Date().toISOString().slice(0, 10);
  const key = crypto.createHash("sha256").update(`topo:${day}:${ip}:${process.env.DATABASE_URL || ""}`).digest("hex").slice(0, 24);
  await table();
  const add = async (k) => Number((await q("insert into topo_uso (chave, dia, n) values ($1, $2, 1) on conflict (chave, dia) do update set n = topo_uso.n + 1 returning n", [k, day]))[0].n);
  if ((await add(key)) > PER_DAY) return false;
  return (await add("todos")) <= ALL_DAY;
}

/* ---------- o que as pessoas pesquisam (sugestões do próprio Google) ---------- */
// Quem pesquisa isto não quer contratar a empresa
const NOT_CLIENT = /\b(salario|vagas?|emprego|curso|faculdade|estagio|concurso|desenho|png|logo|frases?|significado|cnpj|cbo|cnae|piso salarial|gratis|gratuit[oa]s?|sus|publico|jogo|filme|novela|fantasia|letra|download|instagram|facebook|tiktok|em ingles|como ser|quanto ganha|como se tornar|o que faz|o que e|prompts?|ia|chatgpt|contribu\w+|exemplos?|pdf|tcc|resumo|historia|livres?|como fazer|passo a passo|sozinho|caseir[oa]|meme|musica|mei|codigo|jogos|avaliacoes sobre|livros?|trabalhar|abrir|montar|franquias?|como criar|dentro de \d+)\b/;
const PLACES = "sao paulo|sp|rio de janeiro|rj|belo horizonte|bh|mg|brasilia|df|salvador|ba|fortaleza|ce|recife|pe|curitiba|pr|porto alegre|rs|manaus|am|goiania|go|belem|campinas|florianopolis|sc|natal|rn|joao pessoa|pb|maceio|al|aracaju|teresina|sao luis|vitoria|cuiaba|campo grande|guarulhos|osasco|santos|sorocaba|ribeirao preto|uberlandia|joinville|londrina|niteroi|sao goncalo|duque de caxias|nova iguacu|santo andre|sao bernardo|portugal|lisboa".split("|");
// "pdf" e "grátis" atrapalham um dentista, mas são o cliente de um conversor de PDF
function notClient(n, term, city) {
  let t = n;
  for (const w of norm(term).split(/\s+/)) t = t.replace(new RegExp(`\\b${w.replace(/[^a-z0-9]/g, "")}s?\\b`, "g"), " ");
  if (!city) t = t.replace(/\b(gratis|gratuit[oa]s?|download|online|pdf)\b/g, " ");
  return NOT_CLIENT.test(t);
}
const has = (text, w) => new RegExp(`(^|[^a-z0-9])${w.replace(/[^a-z0-9 ]/g, "")}([^a-z0-9]|$)`).test(text);

async function suggest(text) {
  const r = await fetch(`https://suggestqueries.google.com/complete/search?client=firefox&hl=pt-BR&gl=br&ie=utf8&oe=utf8&q=${encodeURIComponent(text)}`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error("sugestões " + r.status);
  const d = await r.json();
  return Array.isArray(d?.[1]) ? d[1].map(String) : [];
}

// Nome solto demais: o Google completaria com qualquer assunto
const VAGUE = /^(lojas?|empresas?|servicos?|comercio|vendas?|consultoria|autonomo|negocios?|produtos?|online|internet|digital)$/;
// Quem faz software não quer "softwares para arquitetura" (quem procura isso quer um programa pronto). O cliente dele procura assim:
const TECH = /^(softwares?|sistemas?|aplicativos?|apps?|sites?|tecnologia|ti|programacao|programador|desenvolvedor(a|es)?|(empresa|fabrica|construtora|criacao|desenvolvimento|criador|desenvolvedor)a? (de |em )?(softwares?|sistemas?|aplicativos?|apps?|sites?|tecnologia|ti|web).*)$/;
const TECH_TERMS = ["software sob medida", "empresa de software", "desenvolvimento de sistemas", "empresa que cria aplicativo", "criação de aplicativos", "criação de sites", "sistema para empresa"];
const NOT_TECH = /\b(abertos?|multiplataforma|fatec|linguagens?|programas?|java|python|wordpress|wix|canva|android studio|figma|do zero|online|analise|tecnologo|engenharia|no code|operaciona\w+|informacao|mais usad\w+|ficha|contrato|template|ads|senac|senai|uninter|estacio|unopar|anhanguera|ead|notas?|bacharel\w*|grade|disciplina|livro|apostila|carreira|google|microsoft|iphone)\b/;

// "Softwares" solto vira o que o cliente procura
const LOOSE = [[/^(softwares?|sistemas?|programas?|tecnologia|ti|programacao)$/, ["software sob medida", "empresa de software", "desenvolvimento de sistemas"]], [/^(aplicativos?|apps?)$/, ["empresa que cria aplicativo", "criação de aplicativos"]], [/^(sites?|web ?sites?)$/, ["criação de sites"]]];

/** A pessoa escreveu o nome da empresa no lugar do ramo? ("Veiga Softwares" em veigasoftwares.com.br) */
export function isBrand(biz, host, city = "") {
  const b = norm(biz).replace(/[^a-z0-9]/g, ""), h = norm(host).replace(/^www\./, "").split(".")[0].replace(/[^a-z0-9]/g, "");
  if (!h || b.length < 4 || (city && words(city).some((w) => words(biz).includes(w)))) return false;
  return h === b || (words(biz).length > 1 && h.includes(b));
}

/** Os serviços que vão ser pesquisados. O primeiro é o principal. */
export function termsOf(biz, services = [], brandName = false) {
  const n = norm(biz), named = brandName || /^\S+ (softwares?|sistemas|tecnologia|apps)$/.test(n) && !TECH.test(n);
  const tech = named ? /(software|sistemas|tecnologia|apps?)\b|softwares/.test(n) : TECH.test(n);
  const wide = services.flatMap((t) => LOOSE.find(([re]) => re.test(norm(t)))?.[1] ?? [t]);
  const list = tech ? (wide.length ? wide : TECH_TERMS) : [...(named ? [] : [biz]), ...wide], seen = new Set();
  const out = list.filter((t) => { const k = norm(t); return seen.has(k) ? false : seen.add(k); }).slice(0, 7);
  return Object.assign(out, { tech });
}

// Escreve a cidade com os acentos certos (lista oficial do IBGE). Sem resposta, fica como a pessoa digitou.
let cities;
async function cityName(typed) {
  cities ??= fetch("https://servicodados.ibge.gov.br/api/v1/localidades/municipios?view=nivelado", { signal: AbortSignal.timeout(5000) })
    .then((r) => r.json()).then((l) => new Map(l.map((m) => [norm(m["municipio-nome"]), m["municipio-nome"]])));
  try { return (await cities).get(norm(typed)) ?? typed; } catch { cities = undefined; return typed; }
}

async function searches(terms, city) {
  const key = norm(`v8|${terms.join("|")}|${city}`);
  const [old] = await q("select lista from topo_buscas where chave = $1 and em > now() - interval '7 days'", [key]);
  if (old) return old.lista;
  const [biz, ...more] = terms;
  const seeds = !city
    ? terms.flatMap((t) => [[t, 8], [`${t} `, 7], [`melhor ${t}`, 5], [`quanto custa ${t}`, 5], [`${t} para `, 5]])
    : terms.tech
    ? terms.flatMap((t) => [[t, 6], [`${t} ${city}`, 7], [`quanto custa ${t}`, 5]])
    : [[`${biz} ${city}`, 10], [`${biz} em ${city} `, 8], [`${biz} preço ${city}`, 7], [`${biz} 24 horas ${city}`, 6], [`${biz} aberto`, 6], [`${biz} sábado`, 5], [`${biz} perto de mim`, 6], [`melhor ${biz} ${city}`, 5], [`${biz} para `, 4], [`quanto custa ${biz}`, 4], [biz, 4],
      ...more.flatMap((t) => [[t, 6], [`${t} ${city}`, 7], [`quanto custa ${t}`, 5]])];
  const lists = await Promise.allSettled(seeds.map(([s]) => suggest(s)));
  if (lists.every((l) => l.status === "rejected")) throw oops(503, "O Google não respondeu agora. Tente de novo em alguns minutos.");
  const out = rank(terms, city, seeds.map(([, w], i) => [lists[i].value ?? [], w]));
  if (out.length) await q("insert into topo_buscas (chave, lista) values ($1, $2) on conflict (chave) do update set lista = excluded.lista, em = now()", [key, JSON.stringify(out)]);
  return out;
}

const STOP = new Set("de da do das dos em no na nos nas para por com sem o a os as e ou que um uma ao".split(" "));
export const words = (s) => norm(s).split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w));
const stem = (word) => { const w = word.length > 5 ? word.replace(/s$/, "") : word; return /^\d+$/.test(w) || w.length < 5 ? w : w.slice(0, Math.max(4, w.length - 2)); };

/** O serviço de que a busca fala: todas as palavras dele aparecem inteiras ("softwaresul" não é "software"). */
export function termIn(text, terms) {
  const n = norm(text);
  return terms.filter((t) => words(t).every((w) => new RegExp(`\\b${stem(w)}[a-z]{0,3}\\b`).test(n))).sort((a, b) => words(b).length - words(a).length)[0];
}

/** Junta as listas, tira o que não é cliente ou é de outra cidade e põe na frente o que o Google mais sugere. */
export function rank(terms, city, lists) {
  const c = norm(city), points = new Map();
  for (const [list, weight] of lists) list.forEach((s, i) => {
    const text = clean(s.replace(/[\/|]/g, " "), 80).toLowerCase(), n = norm(text), term = termIn(text, terms);
    if (!term || notClient(n, term, city) || (terms.tech && NOT_TECH.test(n))) return;
    if (PLACES.some((p) => p !== c && !has(c, p) && has(n.replace(c, " "), p))) return;
    const id = words(n).sort().join(" "), old = points.get(id);
    points.set(id, { text: old?.text ?? text, term, p: (old?.p ?? 0) + weight * (1 - i / 14) });
  });
  const all = [...points.values()].sort((a, b) => b.p - a.p), kept = [], perKind = {};
  for (const s of all) {
    const { kind } = intent(s.text, s.term, city), k = kind === "principal" ? "principal:" + s.term : kind;
    // "lilo oficina mecânica recife", "a oficina premium recife": nome de um concorrente, não uma busca pelo serviço
    if (!city && /^(mapa|horario|casa|contato)$/.test(kind)) continue;
    if (kind === "lugar" && !norm(s.text).startsWith(norm(s.term))) continue;
    perKind[k] = (perKind[k] ?? 0) + 1;
    if (perKind[k] <= (kind === "detalhe" ? 4 : kind === "principal" ? 3 : 5)) kept.push({ text: s.text, term: s.term });
    if (kept.length === 18) break;
  }
  return kept;
}

// Palavras que não mudam o serviço procurado: "empresa de software sob medida" = "software sob medida"
const SAME = new Set("empresa empresas desenvolvimento desenvolver contratar cria criar criacao fazer faz servico servicos profissional profissionais".split(" "));
const PLANS = /\b(unimed|bradesco|amil|sulamerica|sul america|hapvida|odontoprev|uniodonto|cassi|geap|convenio|plano|porto seguro|notredame|intermedica|golden cross|camed|saude caixa)\b/;
/** O que a pessoa quer quando digita isso. "rest" é o que sobra além do negócio e da cidade. */
export function intent(text, biz, city) {
  const n = norm(text), skip = new Set([...words(biz).map(stem), ...words(city).map(stem)]);
  const rest = text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w && !STOP.has(norm(w)) && !skip.has(stem(norm(w))) && !SAME.has(norm(w))), r = norm(rest.join(" "));
  if (/perto de mim|proxim|aqui perto|perto daqui/.test(n)) return { kind: "mapa", rest };
  if (/\b(preco|precos|valor|valores|custa|custo|barat\w+|popular|promocao|orcamento|tabela)\b/.test(n)) return { kind: "preco", rest };
  if (/\b(24|24h|abert\w+|sabado|domingo|feriado|plantao|urgencia|emergencia|noite|hoje|agora|horario)\b/.test(n)) return { kind: "horario", rest };
  if (PLANS.test(n)) return { kind: "convenio", rest: rest.filter((w) => PLANS.test(norm(w)) || norm(w) === "saude") };
  if (/\b(melhor|melhores|indicacao|avaliacoes|reclame|bom|boa indicacao)\b/.test(n)) return { kind: "confianca", rest };
  if (/\b(domicilio|delivery|em casa|a domicilio)\b/.test(n)) return { kind: "casa", rest };
  if (/\b(telefone|whatsapp|contato|endereco)\b/.test(n)) return { kind: "contato", rest };
  if (!r) return { kind: "principal", rest };
  return { kind: city && words(city).every((w) => words(n).includes(w)) ? "lugar" : "detalhe", rest };
}

/* ---------- leitura do site ---------- */
export function parseSite(v) {
  try {
    const u = new URL(/^https?:\/\//i.test(v) ? v : "https://" + v);
    if (!/^https?:$/.test(u.protocol) || u.port || u.username || !u.hostname.includes(".") || net.isIP(u.hostname.replace(/[[\]]/g, ""))) return null;
    u.hash = ""; return u;
  } catch { return null; }
}
export function privateIp(ip) {
  if (net.isIPv6(ip)) { const x = ip.toLowerCase(); return !/^[23]/.test(x); }
  const [a, b] = ip.split(".").map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && (b === 168 || b === 0)) || (a === 198 && (b === 18 || b === 19));
}
async function publicHost(host) {
  const ips = await dns.lookup(host, { all: true }).catch(() => []);
  return ips.length > 0 && ips.every((x) => !privateIp(x.address));
}
/** Abre um endereço da internet. Cada redirecionamento é conferido: nunca entra em rede interna. */
async function open(url, ms = 9000) {
  const t0 = Date.now(), signal = AbortSignal.timeout(ms);
  let u = new URL(url);
  for (let i = 0; i < 5; i++) {
    if (!parseSite(u.href) || !(await publicHost(u.hostname))) return null;
    const r = await fetch(u, { redirect: "manual", headers: { "User-Agent": UA, "Accept-Language": "pt-BR,pt" }, signal });
    const to = r.status >= 300 && r.status < 400 && r.headers.get("location");
    if (to) { await r.body?.cancel(); u = new URL(to, u); continue; }
    const parts = []; let size = 0;
    for await (const c of r.body ?? []) { parts.push(c); size += c.length; if (size > 1_500_000) break; }
    const buf = Buffer.concat(parts), type = r.headers.get("content-type") ?? "";
    const latin = /iso-8859-1|windows-1252/i.test(type + buf.subarray(0, 2000).toString("latin1"));
    return { url: u.href, status: r.status, type, ms: Date.now() - t0, text: new TextDecoder(latin ? "windows-1252" : "utf-8").decode(buf), robots: r.headers.get("x-robots-tag") ?? "" };
  }
  return null;
}
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ccedil: "ç", atilde: "ã", otilde: "õ", aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", acirc: "â", ecirc: "ê", ocirc: "ô", agrave: "à" };
const decode = (s) => s.replace(/&#x([0-9a-f]{1,6});/gi, (m, h) => { try { return String.fromCodePoint(parseInt(h, 16)); } catch { return " "; } }).replace(/&#(\d{1,7});/g, (m, d) => { try { return String.fromCodePoint(+d); } catch { return " "; } }).replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? " ");
const plain = (h) => decode(h.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
const tagAttr = (tag, name) => { const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i")); return m ? decode(m[2] ?? m[3] ?? m[4] ?? "").trim() : null; };

export function parsePage(url, html) {
  const metas = html.match(/<meta\b[^>]*>/gi) ?? [];
  const meta = (n) => { const t = metas.find((m) => (tagAttr(m, "name") ?? tagAttr(m, "property") ?? "").toLowerCase() === n); return t ? tagAttr(t, "content") ?? "" : ""; };
  const ld = (html.match(/<script[^>]+ld\+json[^>]*>[\s\S]*?<\/script>/gi) ?? []).join(" ");
  const bodyHtml = html.replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, " ").replace(/<head\b[\s\S]*?<\/head>/i, " ").replace(/<!--[\s\S]*?-->/g, " ");
  const h = (n) => [...bodyHtml.matchAll(new RegExp(`<h${n}\\b[^>]*>([\\s\\S]*?)</h${n}>`, "gi"))].map((m) => plain(m[1])).filter(Boolean);
  const imgs = bodyHtml.match(/<img\b[^>]*>/gi) ?? [];
  const links = [...bodyHtml.matchAll(/<a\b[^>]*>/gi)].map((m) => tagAttr(m[0], "href")).filter(Boolean);
  return {
    url, title: plain(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? ""), desc: meta("description"), name: meta("og:site_name"),
    noindex: /noindex/i.test(meta("robots") + meta("googlebot")), viewport: !!meta("viewport"),
    h1: h(1), h2: h(2), text: plain(bodyHtml).slice(0, 60000), imgs: imgs.length, noAlt: imgs.filter((i) => tagAttr(i, "alt") === null).length,
    links, local: /"@type"\s*:\s*(\[[^\]]*)?"[^"]*(LocalBusiness|Dentist|Store|Restaurant|Clinic|Physician|LegalService|Attorney|AutoRepair|BeautySalon|HairSalon|Medical\w+|RealEstateAgent|Plumber|Electrician|Bakery|Hotel|VeterinaryCare|HealthClub|ProfessionalService|HomeAndConstructionBusiness)/i.test(ld),
    ficha: /"@type"\s*:\s*"(SoftwareApplication|WebApplication|MobileApplication|Product|Organization|VideoGame|WebSite|LocalBusiness|ProfessionalService)"/i.test(ld),
  };
}

async function readSite(url, terms = []) {
  let home = await open(url.href).catch(() => null);
  if (!home && url.protocol === "https:") home = await open(url.href.replace("https:", "http:")).catch(() => null);
  if (!home) throw oops(422, "Não consegui abrir esse site. Confira o endereço. Se ele estiver certo, o site pode estar fora do ar, e aí o Google também não entra.");
  if ([401, 403, 429, 503].includes(home.status)) throw oops(422, `O site não deixou a nossa análise entrar (erro ${home.status}). Isso não quer dizer que o Google também não entra. Deixe o campo do site vazio para ver as pesquisas.`);
  if (home.status >= 400) throw oops(422, `O site respondeu com erro ${home.status}. Com esse erro o Google não consegue mostrar a página.`);
  const base = new URL(home.url), root = parsePage(home.url, home.text);
  root.noindex ||= /noindex/i.test(home.robots);
  const seen = new Set([base.href.replace(/\/$/, "")]), next = [];
  for (const l of root.links) {
    try {
      const u = new URL(l, base); u.hash = ""; u.search = "";
      const k = u.href.replace(/\/$/, "");
      if (u.hostname.replace(/^www\./, "") !== base.hostname.replace(/^www\./, "") || seen.has(k) || !/^https?:$/.test(u.protocol) || /\.(pdf|jpe?g|png|webp|gif|zip|docx?|xlsx?|mp4)$/i.test(u.pathname) || /(^|\/)(login|entrar|carrinho|cart|checkout|minha-conta|admin|wp-admin|politica[^/]*|privac[^/]*|termos[^/]*)(\/|$)/i.test(u.pathname)) continue;
      seen.add(k); next.push(u.href);
    } catch { /* link quebrado */ }
  }
  const keys = [...new Set(terms.flatMap(words).filter((w) => !SAME.has(w)).map(stem)), "prec", "plano", "servic", "quanto"];
  const rank = (u) => { const p = norm(decodeURI(new URL(u).pathname)); return keys.filter((k) => p.includes(k)).length; };
  next.sort((a, b) => rank(b) - rank(a));
  // Respeita o robots.txt: o que o site fecha para buscadores não é lido nem entra na nota
  const robots = await open(base.origin + "/robots.txt", 5000).catch(() => null);
  const rtxt = robots?.status === 200 && !/<html/i.test(robots.text) ? robots.text : "", shut = blocksAll(rtxt);
  const next2 = shut ? next : next.filter((u) => allowedPath(rtxt, new URL(u).pathname));
  const [map, ...more] = await Promise.all([
    open(base.origin + "/sitemap.xml", 5000).catch(() => null),
    ...next2.slice(0, 24).map((u) => open(u, 7000).catch(() => null)),
  ]);
  return {
    host: base.hostname, https: base.protocol === "https:", ms: home.ms, blocked: shut,
    sitemap: /^\s*sitemap\s*:/im.test(rtxt) || (map?.status === 200 && /<(urlset|sitemapindex)/i.test(map.text)),
    pages: [root, ...more.filter((p) => p?.status === 200 && /html/i.test(p.type)).map((p) => parsePage(p.url, p.text))],
  };
}
function robotRules(txt) {
  let agents = [], open = false; const rules = {};
  for (const line of txt.split(/\r?\n/)) {
    const m = line.replace(/#.*/, "").match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i); if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2];
    if (k === "user-agent") { if (!open) agents = []; agents.push(v.toLowerCase()); open = true; rules[v.toLowerCase()] ??= []; }
    else if (k === "allow" || k === "disallow") { open = false; for (const a of agents) rules[a].push([k, v]); }
  }
  return rules.googlebot ?? rules["*"] ?? [];
}
/** Vale a regra mais longa que combina, como o Google faz */
export function allowedPath(txt, path) {
  let best = ["allow", ""];
  for (const [k, v] of robotRules(txt)) {
    if (!v || !new RegExp("^" + v.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")).test(path)) continue;
    if (v.length > best[1].length || (v.length === best[1].length && k === "allow")) best = [k, v];
  }
  return best[0] === "allow";
}
/** robots.txt que fecha o site inteiro para o Google */
export function blocksAll(txt) {
  const r = robotRules(txt);
  return r.some(([k, v]) => k === "disallow" && v === "/") && !r.some(([k, v]) => k === "allow" && v === "/");
}

/* ---------- nota e recomendações ---------- */
const SYN = { prec: "(prec|valor|r\\$)", valo: "(prec|valor|r\\$)", cust: "(prec|valor|custa)", aber: "(abert|atendimento|horario|funcionamento)", "24h": "24" };
const covers = (text, list) => { const n = " " + norm(text); return list.length > 0 && list.every((w) => { const s = stem(w); const x = SYN[s] ?? SYN[s.slice(0, 4)]; return new RegExp(`[^a-z0-9]${x ?? s + (w.length < 5 ? "s?(?![a-z0-9])" : "")}`).test(n); }); };

/** Uma página do site responde essa pesquisa? "pronto" = no título ou no H1; "fraco" = só no meio do texto. */
export function coverage(text, biz, city, pages) {
  const core = words(text).filter((w) => !SAME.has(w)), want = (core.length ? core : words(text)).filter((w) => !/^(mim|perto|melhor|melhores|agora|hoje|proximo|proxima|gratis|gratuit\w+|online|app|site)$/.test(w));
  if (pages.some((p) => covers(`${p.title} ${p.h1.join(" ")}`, want))) return "pronto";
  if (pages.some((p) => covers(`${p.title} ${p.h1.join(" ")} ${p.h2.join(" ")} ${p.text}`, want))) return "fraco";
  return "falta";
}
const IN = (city) => !city ? "" : (/^rio de janeiro$/i.test(norm(city)) ? "no " : /^(bahia|serra)$/.test(norm(city)) ? "na " : "em ") + city.replace(/(^|\s)([a-zà-ú])(?=[a-zà-ú]{2})/g, (m, a, b) => (/\s(d[aeo]s?)$/i.test(m) ? m : a + b.toUpperCase())).replace(/ (De|Da|Do|Das|Dos) /g, (m) => m.toLowerCase());

const FIX = {
  principal: (x) => ({ t: "Diga na página inicial o que você é e onde fica", w: "É a pesquisa mais importante. O Google precisa ler o serviço e a cidade logo no título.", s: ["Troque o título da página inicial pelo de baixo.", "Escreva a mesma ideia no título grande (H1) da página.", "Mostre endereço, telefone e bairros atendidos em texto, não só dentro de imagem."], title: `${x.B} ${x.em} | ${x.name}`, desc: `${x.B} ${x.em}. Veja serviços, endereço e horários e marque pelo WhatsApp.` }),
  servico: (x) => ({ t: `Tenha uma página só para “${x.b}”`, w: "É assim que o cliente procura esse serviço. O nome dele precisa estar no título de uma página.", s: ["Explique o que você entrega, para quem e em quanto tempo.", "Mostre trabalhos feitos, com foto ou link, e um valor “a partir de”.", "Termine com o botão do WhatsApp."], title: `${x.B} ${x.em} | ${x.name}`, desc: `${x.B} ${x.em}: veja trabalhos feitos, prazos e valores e peça seu orçamento pelo WhatsApp.` }),
  preco: (x) => ({ t: "Crie uma página de preços", w: "Quem pesquisa preço está perto de comprar e clica em quem mostra valor.", s: ["Faça uma tabela com seus serviços e o valor de cada um, ou “a partir de”.", "Diga as formas de pagamento e o que está incluído.", "Ponha o botão do WhatsApp logo depois da tabela."], title: `${x.B} ${x.em}: preços e valores | ${x.name}`, desc: `Quanto custa ${x.b} ${x.em}: tabela com os valores, formas de pagamento e orçamento pelo WhatsApp.` }),
  horario: (x) => ({ t: "Mostre o horário de atendimento, com sábado e urgência", w: "Quem pesquisa isso precisa de atendimento agora.", s: ["Crie uma parte só de horários, com cada dia da semana escrito.", "Coloque o mesmo horário no Perfil da Empresa no Google. É dele que sai o “aberto agora”.", "Só escreva 24 horas, sábado ou plantão se você atende mesmo. Se não atende, deixe esta de lado."], title: `${x.B} ${x.em}: horários e atendimento | ${x.name}`, desc: `Horários de ${x.b} ${x.em}, dia por dia. Veja se está aberto e chame no WhatsApp.` }),
  convenio: (x) => ({ t: "Liste os convênios e planos que você aceita", w: "A pessoa já decidiu contratar e só quer saber quem aceita o plano dela.", s: [`Escreva em texto o nome de cada plano aceito${x.list ? `. As pessoas procuram por: ${x.list}` : ""}.`, "Explique como marcar usando o plano.", "Coloque só os planos que você aceita de verdade."], title: `${x.B} ${x.em}: convênios aceitos | ${x.name}`, desc: `Planos e convênios aceitos por ${x.name} ${x.em}. Confira o seu e marque pelo WhatsApp.` }),
  mapa: (x) => ({ t: "Complete seu Perfil da Empresa no Google", w: "Para “perto de mim”, o Google mostra o mapa. Quem manda aqui é o perfil, não o site.", s: ["Entre em google.com/business e confirme que a empresa é sua.", `Escolha a categoria certa (${x.B}) e coloque endereço, horário e fotos reais.`, "Peça avaliação aos clientes atendidos e responda todas. Nunca compre avaliação."], title: "", desc: "" }),
  confianca: (x) => ({ t: "Mostre por que confiar em você", w: "Quem pesquisa “melhor” está comparando empresas.", s: ["Mostre avaliações reais, com link para o perfil no Google.", "Coloque fotos da equipe, do lugar e de trabalhos feitos.", "Diga há quantos anos atende e os registros profissionais."], title: "", desc: "" }),
  casa: (x) => ({ t: "Crie uma página do atendimento em casa", w: "É uma pesquisa específica, com menos concorrência.", s: ["Diga quais bairros atende e quanto custa ir até lá.", "Explique o que dá para fazer em casa.", "Crie só se você oferece isso."], title: `${x.B} a domicílio ${x.em} | ${x.name}`, desc: `${x.B} a domicílio ${x.em}: bairros atendidos, valores e agendamento pelo WhatsApp.` }),
  contato: (x) => ({ t: "Deixe o contato fácil de achar", w: "A pessoa quer falar com você agora.", s: ["Coloque telefone e WhatsApp no topo de todas as páginas, em texto que dá para tocar.", "Escreva o endereço completo no rodapé."], title: "", desc: "" }),
  lugar: (x) => ({ t: "Use os bairros e serviços que as pessoas digitam", w: `Junto com “${x.b} ${x.city}”, as pessoas escrevem: ${x.list}.`, s: ["Se é um bairro que você atende, escreva o nome dele na página inicial e na de contato, junto do endereço.", "Se é um serviço que você faz, crie uma página só para ele, com o que é, preço e fotos.", "Não crie uma página igual para cada bairro: o Google trata como spam. O que não tem a ver com você, ignore."], title: "", desc: "" }),
  detalhe: (x) => ({ t: `Responda a quem procura “${x.text}”`, w: `Além de ${x.b}, a pessoa quer “${x.rest}”.`, s: ["Se você oferece isso, crie uma página só para o assunto, com o que é, preço e fotos.", "Ponha no título da página as palavras que a pessoa digitou e a sua cidade.", "Se não tem a ver com você, ignore."], title: `${cap(x.text)} ${x.em} | ${x.name}`, desc: "" }),
};

/** Nome da empresa: o pedaço do título que combina com o endereço do site */
export function brandOf(title, host) {
  const h = norm(host).replace(/^www\./, "").split(".")[0].replace(/[^a-z0-9]/g, "");
  return String(title ?? "").split(/\s*[|•·–—:]\s*|\s-\s/).find((x) => { const n = norm(x).replace(/[^a-z0-9]/g, ""); return n.length > 2 && (h.includes(n) || n.includes(h)); }) ?? "";
}

const FILLER = /^(precos?|valor|valores|quanto|custa|custo|barat\w+|popular|promocao|orcamento|tabela|melhor|melhores|indicacao|bom|site|app|aplicativo|ferramentas?|software|sistema|programa|conversor|gratis|gratuit\w+|online|brasil)$/;
export function report({ biz, city, found, site, terms = termsOf(biz) }) {
  const pages = site?.pages ?? [], em = IN(city), brand = pages[0]?.name || brandOf(pages[0]?.title, site?.host) || "Nome da empresa";
  const all = pages.map((p) => `${p.title} ${p.h1.join(" ")} ${p.h2.join(" ")} ${p.text}`).join(" ");
  const list = found.map(({ text, term }, i) => {
    const it = intent(text, term, city);
    // Assunto a mais ("para crianças", "de mobilidade urbana"): só vale se o site mostra que a empresa trabalha com isso
    const extra = it.rest.map(norm).filter((w) => !FILLER.test(w));
    if (site && /^(detalhe|preco|confianca)$/.test(it.kind) && extra.length && !covers(all, extra)) return null;
    const kind = it.kind === "principal" && (terms.tech || term !== terms[0]) ? "servico" : it.kind;
    const status = kind === "mapa" ? "mapa" : !site ? "sem-site" : coverage(text, biz, city, pages);
    return { text, term, kind, rest: it.rest.join(" "), status, order: i };
  }).filter(Boolean);
  const groups = new Map();
  for (const s of list) {
    if (s.status === "pronto") continue;
    const k = s.kind === "detalhe" ? "detalhe:" + s.text : s.kind === "servico" ? "servico:" + words(s.term).filter((w) => !SAME.has(w)).map(stem).join(" ") : s.kind;
    groups.set(k, [...(groups.get(k) ?? []), s]);
  }
  const fixes = [...groups].map(([k, g]) => {
    const kind = k.split(":")[0], b = g[0].term.toLowerCase();
    const f = FIX[kind]({ B: cap(b), b, em, name: clean(brand, 40), city: em.replace(/^\S+ /, ""), text: g[0].text, rest: g[0].rest, list: [...new Set(g.map((s) => s.rest).filter(Boolean))].join(", ") });
    const value = { principal: 100, servico: 40, preco: 30, horario: 28, mapa: 26, convenio: 22, casa: 14, contato: 14, confianca: 10, lugar: 18, detalhe: 0 }[kind] + 20 - g[0].order;
    const tidy = (t) => t.replace(/\s+/g, " ").replace(/ ([:,.|])/g, (m, c) => (c === "|" ? m : c)).trim();
    if (!city) {
      if (kind === "principal") Object.assign(f, { t: "Diga no título da página inicial o que o produto faz", w: "É a pesquisa mais importante. O Google precisa ler isso logo no título.", s: ["Troque o título da página inicial pelo de baixo.", "Escreva a mesma ideia no título grande (H1).", "Logo abaixo, diga para quem é e coloque o botão de começar."], desc: `${cap(b)}: conheça as funções, veja os planos e comece agora.` });
      if (kind === "servico") Object.assign(f, { s: ["Diga em uma frase o que a pessoa consegue fazer ali.", "Mostre as funções, com imagem da tela, e responda às dúvidas comuns.", "Termine com o botão de começar ou testar."], desc: `${cap(b)}: veja como funciona, o que está incluído e comece agora.` });
      if (kind === "preco") { f.s[2] = "Ponha o botão de começar logo depois da tabela."; f.desc = `Quanto custa: veja os planos de ${b}, o que cada um inclui e como começar.`; }
      f.s = f.s.map((x) => x.replace(" e a sua cidade", ""));
    }
    return { titulo: f.t, porque: f.w, passos: f.s, novoTitulo: tidy(f.title), novaDescricao: tidy(f.desc), buscas: g.map((s) => s.text), v: value };
  }).sort((a, z) => z.v - a.v).map(({ v, ...f }) => f);

  const checks = site ? technical(site, city) : [];
  const judged = list.filter((s) => ["pronto", "fraco", "falta"].includes(s.status));
  const cover = judged.length ? judged.reduce((a, s) => a + (s.status === "pronto" ? 1 : s.status === "fraco" ? 0.4 : 0), 0) / judged.length : 0;
  const max = checks.reduce((a, c) => a + c.peso, 0), got = checks.reduce((a, c) => a + (c.ok ? c.peso : 0), 0);
  let score = site ? Math.round(55 * cover + 45 * (got / max)) : null;
  if (site && (site.blocked || pages[0].noindex)) score = Math.min(score, 10);
  return {
    negocio: cap(biz), cidade: em.replace(/^\S+ /, ""), site: site?.host ?? null, paginasLidas: pages.length, nota: score,
    buscas: list.map(({ text, status }) => ({ texto: text, status })), recomendacoes: fixes, tecnico: checks.map(({ peso, ...c }) => c).sort((a, z) => a.ok - z.ok),
  };
}

function technical(site, city) {
  const h = site.pages[0], every = site.pages, all = every.map((p) => `${p.title} ${p.text}`).join(" ");
  const c = (peso, ok, nome, dica) => ({ peso, ok: !!ok, nome, dica: ok ? "" : dica });
  const imgs = every.reduce((a, p) => a + p.imgs, 0), noAlt = every.reduce((a, p) => a + p.noAlt, 0);
  const titles = every.map((p) => norm(p.title)), links = every.flatMap((p) => p.links).join(" ");
  return [
    c(12, !site.blocked && !h.noindex, "O Google pode mostrar o site", site.blocked ? "O arquivo robots.txt está proibindo o Google de entrar. É o primeiro conserto: tire o “Disallow: /”." : "A página inicial tem uma ordem “noindex”, que esconde o site do Google. Tire isso primeiro."),
    c(8, h.text.length >= 400, "O texto da página aparece para o Google", "Achei quase nenhum texto na página inicial. Ela pode ser só imagem ou montada por programa. Escreva os serviços em texto."),
    c(6, h.title.length >= 15 && h.title.length <= 70, "Título com tamanho bom", h.title ? `O título atual é “${h.title.slice(0, 90)}” (${h.title.length} letras). Deixe entre 15 e 65${city ? ", com serviço e cidade" : ", dizendo o que o produto faz"}.` : "A página inicial não tem título. É o texto azul que aparece no Google."),
    c(4, h.desc.length >= 50 && h.desc.length <= 180, "Descrição que convida ao clique", h.desc ? `A descrição tem ${h.desc.length} letras. Deixe entre 70 e 155, com um motivo para clicar.` : "Falta a descrição, o texto cinza que aparece embaixo do título no Google."),
    c(4, h.h1.length >= 1, "Título grande na página (H1)", "A página inicial não tem um título principal (H1). Coloque um, com serviço e cidade."),
    ...(!city ? [] : [c(5, covers(all, words(city)), "A cidade está escrita no site", `Não achei “${city}” no texto. Sem isso o Google não sabe onde você atende.`)]),
    c(5, every.length > 1, "Tem mais de uma página", "Só achei uma página. Com uma página só, você aparece em poucas pesquisas. Crie uma por serviço principal."),
    c(3, new Set(titles).size === titles.length, "Cada página tem título próprio", "Há páginas com o mesmo título. O Google não sabe qual mostrar. Dê um nome diferente a cada uma."),
    c(5, h.viewport, "Funciona no celular", "O site não está preparado para celular, e o Google olha primeiro a versão de celular."),
    c(4, site.ms < 2500, "Abre rápido", `A página demorou ${(site.ms / 1000).toFixed(1).replace(".", ",")} segundos para responder. Diminua as fotos ou troque a hospedagem.`),
    c(4, site.https, "Endereço seguro (cadeado)", "O site abre sem o cadeado (https). Ative o certificado na hospedagem, quase sempre é grátis."),
    c(3, site.sitemap, "Mapa do site para o Google", "Não achei o sitemap.xml. Crie e envie pelo Google Search Console, que é grátis."),
    !city ? c(3, h.ficha, "Ficha do produto no código", "Falta o dado estruturado que diz ao Google o que é o produto. Peça para quem cuida do site colocar “SoftwareApplication”, “Product” ou “Organization”.")
    : c(3, h.local, "Ficha da empresa no código", "Falta o dado estruturado de empresa local (nome, endereço, telefone e horário). Peça para quem cuida do site colocar “LocalBusiness”."),
    ...(!city ? [] : [c(3, /wa\.me|whatsapp|tel:/i.test(links), "WhatsApp ou telefone com um toque", "Não achei botão de WhatsApp nem telefone para tocar. O cliente chega e vai embora.")]),
    c(2, !imgs || noAlt / imgs <= 0.3, "Fotos com descrição", `${noAlt} de ${imgs} fotos estão sem descrição. Escreva o que aparece em cada uma.`),
  ];
}
