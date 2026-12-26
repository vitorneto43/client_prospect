import crypto from "node:crypto";
import { q, body, fail, signToken, verifyToken, phoneInfo } from "./_lib.js";
import { free, baseMonth } from "./search.js";
import { review } from "./_phones.js";
import { readSite } from "./enrich.js";
import { chamada } from "./_chamada.js";

// Veiguinha Vendedor: recebe os interessados do chat de veigasoftwares.com.br e alimenta o painel de vendas.
// Fica neste projeto só para aproveitar o banco grátis; as tabelas (vs_*) são separadas das do Client Prospect.
//
// Variáveis na Vercel:
//   PAINEL_SENHA    senha do painel (mínimo 10 caracteres). Sem ela, o painel fica fechado.
const ORIGINS = ["https://www.veigasoftwares.com.br", "https://veigasoftwares.com.br"];
const OWNER = "painel-veiga";
const PRODUCTS = ["Autonomia", "Macaco", "Aiba", "ANT", "Traço Vivo", "Topo da Busca", "Doom", "Search to Sold", "Photo to Talk", "Lixo na Hora", "Real Condominimo", "Óculos Guia", "Client Prospect", "Foto em 3D",
  "PV Ambiental", "Ainulon", "ATS Inteligente", "Vision Market", "We Love PDF", "FX", "Empreenda!", "Software sob medida"];
const STAGES = ["novo", "conversando", "vendido", "perdido"];
const EVENTS = ["abriu", "interesse", "link"];
const VISITS = ["visita", "clique", "video"];
const HOME = "Página inicial";
const POSTS = { "ainulon": "Ainulon", "client-prospect": "Client Prospect", "empreenda": "Empreenda!", "real-condominimo": "Real Condominimo",
  "search-to-sold": "Search to Sold", "sob-medida": "Software sob medida", "we-love-pdf": "We Love PDF" };
const BOTS = /bot|crawl|spider|slurp|preview|headless|lighthouse|facebookexternalhit|whatsapp\/|curl|python|wget|monitor/i;
// Clientes que o Veiguinha procura. "parar" = pediu para não ser chamado (vale para todos os softwares)
const PSTAGES = ["novo", "enviado", "respondeu", "negociando", "ganho", "perdido", "parar"];
const DAILY = 30;          // primeiros contatos por dia: protege o seu número de bloqueio e evita spam
const MAX_CONTACTS = 3;    // no máximo 3 mensagens sem resposta para a mesma empresa

let ready = null;
export function schema() {
  return (ready ??= (async () => {
    await q(`create table if not exists vs_leads (
      id uuid primary key default gen_random_uuid(), sid text, name text not null, email text, whatsapp text,
      product text not null, note text, stage text not null default 'novo', created_at timestamptz not null default now())`);
    await q(`create table if not exists vs_events (
      sid text not null, type text not null, product text not null default '', created_at timestamptz not null default now(),
      primary key (sid, type, product))`);
    await q(`create table if not exists vs_sales (
      id uuid primary key default gen_random_uuid(), lead_id uuid references vs_leads on delete set null,
      product text not null, customer text, amount numeric not null, currency text not null default 'brl',
      sold_at timestamptz not null default now())`);
    await q(`create table if not exists vs_prospects (
      id uuid primary key default gen_random_uuid(), product text not null, name text not null, niche text, city text, state text, address text,
      phone text, whatsapp text, email text, website text, instagram text, source text not null, source_id text not null,
      stage text not null default 'novo', contacts integer not null default 0, first_contact timestamptz, last_contact timestamptz,
      next_action date, note text, checked boolean not null default false, created_at timestamptz not null default now(),
      unique (product, source, source_id))`);
    await q("alter table vs_sales add column if not exists prospect_id uuid references vs_prospects on delete set null");
    await q(`create table if not exists vs_visits (
      day date not null, who text not null, action text not null, item text not null, source text not null, device text not null,
      at timestamptz not null default now(), primary key (day, who, action, item))`);
    await q(`create table if not exists vs_limits (key text primary key, count integer not null, until timestamptz not null)`);
  })().catch(e => { ready = null; throw e; }));
}

// Contador com prazo: devolve true enquanto estiver dentro do limite
export async function allow(key, max, minutes) {
  const [r] = await q(`insert into vs_limits (key, count, until) values ($1, 1, now() + $2 * interval '1 minute')
    on conflict (key) do update set count = case when vs_limits.until < now() then 1 else vs_limits.count + 1 end,
      until = case when vs_limits.until < now() then excluded.until else vs_limits.until end returning count`, [key, minutes]);
  return Number(r.count) <= max;
}
// O endereço do visitante nunca é guardado: só um código embaralhado que muda todo dia
export function visitor(req) {
  const ip = req.headers["x-real-ip"] || String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "?";
  const salt = process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
  return crypto.createHash("sha256").update(ip + salt + new Date().toISOString().slice(0, 10)).digest("hex").slice(0, 24);
}
// Visitas: um código por pessoa por dia. No dia seguinte ele muda, então ninguém é seguido de um dia para o outro
const recife = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Recife" });
function dayCode(req, day) {
  const ip = req.headers["x-real-ip"] || String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "?";
  const salt = process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
  return crypto.createHash("sha256").update(["visita", ip, req.headers["user-agent"] || "", salt, day].join("|")).digest("hex").slice(0, 24);
}
function sourceOf(ref, tag, ua) {
  const h = (String(tag || "") + " " + String(ref || "")).toLowerCase();
  const list = [["instagram", "Instagram"], ["whatsapp", "WhatsApp"], ["wa.me", "WhatsApp"], ["facebook", "Facebook"], ["fb.", "Facebook"], ["youtu", "YouTube"], ["tiktok", "TikTok"],
    ["linkedin", "LinkedIn"], ["lnkd.in", "LinkedIn"], ["ainulon", "Ainulon"], ["mail", "E-mail"], ["google", "Google"], ["bing.", "Bing"], ["twitter", "X"]];
  if (/^\s*(t\.co|x\.com)$/.test(h)) return "X";
  if (!h.trim()) return /instagram/i.test(ua) ? "Instagram" : /FBAN|FBAV/.test(ua) ? "Facebook" : "Link direto";
  if (!tag && /(^|\s)(www\.)?veigasoftwares\.com\.br$/.test(h)) return "Link direto";
  return list.find(([k]) => h.includes(k))?.[1] || "Outros sites";
}
async function visits() {
  const day = recife(), from = "$1::date - 29";
  const [days, sources, devices, items, [chat], [first]] = await Promise.all([
    q(`select to_char(day, 'YYYY-MM-DD') as day, count(distinct who)::int as total from vs_visits where day >= ${from} group by day order by day`, [day]),
    q(`select source as name, count(*)::int as total from (select distinct on (day, who) source from vs_visits where day >= ${from} order by day, who, at) f group by source order by 2 desc`, [day]),
    q(`select device as name, count(*)::int as total from (select distinct on (day, who) device from vs_visits where day >= ${from} order by day, who, at) f group by device order by 2 desc`, [day]),
    q(`select action, item, count(*)::int as total from vs_visits where day >= ${from} group by action, item`, [day]),
    q(`select count(distinct sid)::int as total from vs_events where type = 'abriu' and (created_at at time zone 'America/Recife')::date >= ${from}`, [day]),
    q("select to_char(min(day), 'YYYY-MM-DD') as day from vs_visits")
  ]);
  return { today: day, since: first.day, days, sources, devices, items, chat: chat.total };
}
const text = (v, n) => String(v ?? "").trim().slice(0, n);
const sha = (t) => crypto.createHash("sha256").update(t).digest();

export default async function handler(req, res) {
  const origin = req.headers.origin;
  if (ORIGINS.includes(origin)) res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Vary", "Origin");
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "content-type, authorization");
    res.setHeader("Access-Control-Max-Age", "86400");
    return res.status(204).end();
  }
  try {
    const b = req.method === "POST" ? body(req) : {};
    if (!["GET", "POST"].includes(req.method)) return fail(res, 405, "Método inválido.");
    if (b.action === "csl") return await chamada(b, res, visitor(req), allow);
    await schema();

    /* ---------- público: chat do site ---------- */
    if (b.action === "evento") {
      const sid = text(b.sid, 40), product = PRODUCTS.includes(b.product) ? b.product : "";
      if (!/^[\w-]{8,40}$/.test(sid) || !EVENTS.includes(b.type)) return fail(res, 400, "Evento inválido.");
      if (!(await allow("ev:" + visitor(req), 120, 60))) return fail(res, 429, "Muitas mensagens. Tente mais tarde.");
      await q("insert into vs_events (sid, type, product) values ($1, $2, $3) on conflict do nothing", [sid, b.type, product]);
      return res.json({ ok: true });
    }
    if (b.action === "visita") {
      const ua = String(req.headers["user-agent"] || ""), post = POSTS[text(b.post, 40)];
      const item = b.type === "visita" ? (b.post ? post : HOME) : PRODUCTS.includes(b.product) ? b.product : null;
      if (!VISITS.includes(b.type) || !item) return fail(res, 400, "Visita inválida.");
      if (!ua || BOTS.test(ua) || !ORIGINS.includes(origin)) return res.json({ ok: true }); // robôs não contam
      const day = recife(), who = dayCode(req, day);
      if (!(await allow("vi:" + visitor(req), 300, 60))) return res.json({ ok: true });
      const device = /ipad|tablet/i.test(ua) || (/android/i.test(ua) && !/mobile/i.test(ua)) ? "Tablet" : /mobi|iphone|android/i.test(ua) ? "Celular" : "Computador";
      await q("insert into vs_visits (day, who, action, item, source, device) values ($1, $2, $3, $4, $5, $6) on conflict do nothing",
        [day, who, b.type, item, sourceOf(text(b.ref, 120), text(b.tag, 60), ua), device]);
      return res.json({ ok: true });
    }
    if (b.action === "interessado") {
      const name = text(b.name, 80), contact = text(b.contact, 120), digits = contact.replace(/\D/g, "");
      const isMail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact), isPhone = !isMail && digits.length >= 10 && digits.length <= 15;
      if (name.length < 2) return fail(res, 400, "Escreva o seu nome.");
      if (!isMail && !isPhone) return fail(res, 400, "Escreva um e-mail ou um WhatsApp com DDD.");
      if (!PRODUCTS.includes(b.product)) return fail(res, 400, "Software inválido.");
      if (b.consent !== true) return fail(res, 400, "Precisamos da sua autorização para entrar em contato.");
      if (!(await allow("ld:" + visitor(req), 8, 60))) return fail(res, 429, "Muitos cadastros. Tente mais tarde.");
      const phone = isPhone ? (digits.length <= 11 ? "55" + digits : digits) : null;
      await q("insert into vs_leads (sid, name, email, whatsapp, product, note) values ($1, $2, $3, $4, $5, $6)",
        [text(b.sid, 40), name, isMail ? contact.toLowerCase() : null, phone, b.product, text(b.note, 600) || null]);
      return res.json({ ok: true });
    }

    /* ---------- painel: só o dono ---------- */
    if (b.action === "entrar") {
      const pass = process.env.PAINEL_SENHA || "";
      if (pass.length < 10) return fail(res, 503, "Painel ainda não ativado: crie a variável PAINEL_SENHA na Vercel (mínimo 10 caracteres) e faça Redeploy.");
      if (!(await allow("pw:" + visitor(req), 8, 15)) || !(await allow("pw:todos", 60, 15))) return fail(res, 429, "Muitas tentativas. Espere 15 minutos.");
      if (!crypto.timingSafeEqual(sha(String(b.password || "")), sha(pass))) return fail(res, 401, "Senha incorreta.");
      return res.json({ token: signToken(OWNER + ":" + sha(pass).toString("hex").slice(0, 16), 7) });
    }
    if (!isOwner(req)) return fail(res, 401, "Entre no painel novamente.");

    if (req.method === "GET") {
      const [leads, events, sales, prospects, [today], visitas] = await Promise.all([
        q("select id, name, email, whatsapp, product, note, stage, created_at from vs_leads order by created_at desc limit 2000"),
        q("select type, product, count(distinct sid)::int as total from vs_events group by type, product"),
        q("select id, lead_id, prospect_id, product, customer, amount::float8 as amount, currency, sold_at from vs_sales order by sold_at desc limit 5000"),
        q(`select id, product, name, niche, city, state, address, phone, whatsapp, email, website, instagram, source, stage, contacts, last_contact,
          to_char(next_action, 'YYYY-MM-DD') as next_action, note, checked, created_at from vs_prospects order by created_at desc limit 5000`),
        q(TODAY),
        visits()
      ]);
      const alerts = review(prospects);
      for (const p of prospects) p.alert = alerts[p.id] || "";
      return res.json({ visits: visitas, leads, events, sales, prospects, today: Number(today.total), daily: DAILY, maxContacts: MAX_CONTACTS, products: PRODUCTS });
    }

    /* ---------- procurar clientes ---------- */
    if (b.action === "buscar") {
      const niche = text(b.niche, 80), city = text(b.city, 80), state = text(b.state, 2).toUpperCase();
      if (!PRODUCTS.includes(b.product) || !niche || !city) return fail(res, 400, "Escolha o software, o tipo de cliente e a cidade.");
      const have = await q("select source_id from vs_prospects where product = $1 and source = 'receita'", [b.product]);
      let found; const month = baseMonth();
      try { found = await free(niche, city, state, 60, new Set(have.map(x => x.source_id))); } catch (e) { return fail(res, 502, e.message); }
      const useful = found.filter(r => r.phone || r.whatsapp || r.email || r.website);
      let saved = 0;
      for (const r of useful) saved += await addProspect(b.product, r);
      return res.json({ found: found.length, useful: useful.length, saved, base: await month });
    }
    if (b.action === "adicionar") {
      const name = text(b.name, 120), contact = text(b.contact, 120), isMail = contact.includes("@"), ph = phoneInfo(contact), digits = contact.replace(/\D/g, "");
      if (!PRODUCTS.includes(b.product) || name.length < 2) return fail(res, 400, "Escreva o nome do cliente.");
      if (isMail ? !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact) : digits.length < 10) return fail(res, 400, "Escreva um telefone com DDD ou um e-mail.");
      const n = await addProspect(b.product, { name, city: text(b.city, 80), phone: isMail ? "" : ph.phone, whatsapp: isMail ? "" : ph.whatsapp, email: isMail ? contact.toLowerCase() : "",
        source: "manual", source_id: isMail ? contact.toLowerCase() : digits });
      return n ? res.json({ ok: true }) : fail(res, 409, "Este contato já está na lista ou pediu para não ser chamado.");
    }
    if (b.action === "contatos") { // procura WhatsApp e e-mail no site da própria empresa
      const [p] = await q("select id, website, whatsapp, email, instagram from vs_prospects where id = $1", [b.id]);
      if (!p) return fail(res, 404, "Cliente não encontrado.");
      let f = {}; try { f = await readSite(p.website); } catch {}
      const wa = p.whatsapp || f.whatsapp || "", em = p.email || f.email || "";
      if (await blocked(wa, em)) await q("update vs_prospects set stage = 'parar', checked = true where id = $1", [p.id]);
      else await q("update vs_prospects set whatsapp = $2, email = $3, instagram = $4, checked = true where id = $1", [p.id, wa, em, p.instagram || f.instagram || ""]);
      return res.json({ ok: true });
    }
    if (b.action === "contatei") {
      const [p] = await q("select contacts, stage from vs_prospects where id = $1", [b.id]);
      if (!p) return fail(res, 404, "Cliente não encontrado.");
      if (p.stage === "parar") return fail(res, 409, "Este cliente pediu para não ser chamado.");
      const talking = ["respondeu", "negociando", "ganho"].includes(p.stage);
      if (!talking && p.contacts >= MAX_CONTACTS) return fail(res, 409, "Este cliente já recebeu " + MAX_CONTACTS + " mensagens sem responder.");
      if (p.contacts === 0) { const [t] = await q(TODAY); if (Number(t.total) >= DAILY) return fail(res, 429, `Limite de ${DAILY} clientes novos por dia. Continue amanhã.`); }
      await q(`update vs_prospects set contacts = contacts + 1, first_contact = coalesce(first_contact, now()), last_contact = now(),
        stage = case when stage in ('novo', 'perdido') then 'enviado' else stage end, next_action = (now() at time zone 'America/Recife')::date + $2::int where id = $1`, [b.id, p.contacts === 0 ? 3 : 7]);
      return res.json({ ok: true });
    }
    if (b.action === "naoEnviei") {
      await q(`update vs_prospects set contacts = greatest(contacts - 1, 0), stage = case when contacts <= 1 and stage = 'enviado' then 'novo' else stage end,
        first_contact = case when contacts <= 1 then null else first_contact end, next_action = null where id = $1`, [b.id]);
      return res.json({ ok: true });
    }
    if (b.action === "cliente") {
      if (!PSTAGES.includes(b.stage)) return fail(res, 400, "Etapa inválida.");
      const [p] = await q("update vs_prospects set stage = $2, note = $3, next_action = case when $2 in ('ganho', 'perdido', 'parar') then null else next_action end where id = $1 returning whatsapp, email",
        [b.id, b.stage, text(b.note, 1000)]);
      if (p && b.stage === "parar") await q("update vs_prospects set stage = 'parar', next_action = null where stage <> 'ganho' and ((whatsapp <> '' and whatsapp = $1) or (email <> '' and email = $2))", [p.whatsapp || "", p.email || ""]);
      return res.json({ ok: true });
    }
    if (b.action === "apagarCliente") { await q("delete from vs_prospects where id = $1 and stage <> 'parar'", [b.id]); return res.json({ ok: true }); }
    if (b.action === "etapa") {
      if (!STAGES.includes(b.stage)) return fail(res, 400, "Etapa inválida.");
      await q("update vs_leads set stage = $2 where id = $1", [b.id, b.stage]);
      return res.json({ ok: true });
    }
    if (b.action === "venda") { // toda venda é registrada à mão; valor 0 = cliente ganho num software sem cobrança
      const amount = Number(b.amount), currency = ["brl", "usd", "eur"].includes(b.currency) ? b.currency : "brl";
      if (!PRODUCTS.includes(b.product)) return fail(res, 400, "Escolha o software.");
      if (!(amount >= 0 && amount < 1e7)) return fail(res, 400, "Escreva o valor da venda.");
      let lead = null, prospect = null;
      if (b.prospect_id) {
        [prospect] = await q("update vs_prospects set stage = 'ganho', next_action = null where id = $1 returning id, name", [b.prospect_id]);
        if (!prospect) return fail(res, 404, "Cliente não encontrado.");
      }
      if (b.lead_id) {
        [lead] = await q("update vs_leads set stage = 'vendido' where id = $1 returning id, name", [b.lead_id]);
        if (!lead) return fail(res, 404, "Interessado não encontrado.");
      }
      await q("insert into vs_sales (lead_id, product, customer, amount, currency, prospect_id) values ($1, $2, $3, $4, $5, $6)",
        [lead?.id || null, b.product, text(b.customer, 80) || lead?.name || prospect?.name || null, amount, currency, prospect?.id || null]);
      return res.json({ ok: true });
    }
    if (b.action === "apagarVenda") { await q("delete from vs_sales where id = $1", [b.id]); return res.json({ ok: true }); }
    if (b.action === "apagarInteressado") { await q("delete from vs_leads where id = $1", [b.id]); return res.json({ ok: true }); } // LGPD
    fail(res, 400, "Ação inválida.");
  } catch (e) {
    console.error("veiga:", e.message);
    fail(res, 500, "Erro no servidor. Tente de novo em instantes.");
  }
}

// Trocar a PAINEL_SENHA derruba os acessos antigos
export function isOwner(req) {
  const pass = process.env.PAINEL_SENHA || "";
  if (pass.length < 10) return false;
  try { return verifyToken((req.headers.authorization || "").replace(/^Bearer\s+/i, "")) === OWNER + ":" + sha(pass).toString("hex").slice(0, 16); }
  catch { return false; }
}

const TODAY = "select count(*)::int as total from vs_prospects where (first_contact at time zone 'America/Recife')::date = (now() at time zone 'America/Recife')::date";
export async function blocked(wa, em) {
  const [r] = await q("select 1 as x from vs_prospects where stage = 'parar' and ((whatsapp <> '' and whatsapp = $1) or (email <> '' and email = $2)) limit 1", [wa || "", em || ""]);
  return !!r;
}
async function addProspect(product, r) {
  if (await blocked(r.whatsapp, r.email)) return 0;
  const [off] = await q("select 1 as x from vs_prospects where stage = 'parar' and source = $1 and source_id = $2 limit 1", [r.source, r.source_id]);
  if (off) return 0;
  const cols = ["name", "niche", "city", "state", "address", "phone", "whatsapp", "email", "website", "instagram", "source", "source_id"];
  const rows = await q(`insert into vs_prospects (product, ${cols.join(", ")}) values ($1, ${cols.map((_, i) => "$" + (i + 2)).join(", ")})
    on conflict do nothing returning id`, [product, ...cols.map(c => text(r[c], 300))]);
  return rows.length;
}
