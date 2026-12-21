import crypto from "node:crypto";
import { q, body, fail, signToken, verifyToken, fetchWithTimeout } from "./_lib.js";

// Veiguinha Vendedor: recebe os interessados do chat de veigasoftwares.com.br e alimenta o painel de vendas.
// Fica neste projeto só para aproveitar o banco grátis; as tabelas (vs_*) são separadas das do Client Prospect.
//
// Variáveis na Vercel:
//   PAINEL_SENHA    senha do painel (mínimo 10 caracteres). Sem ela, o painel fica fechado.
//   STRIPE_LEITURA  opcional: "Search to Sold=rk_live_..., Client Prospect=rk_live_..."
//                   chaves RESTRITAS do Stripe, só com leitura em Charges.
const ORIGINS = ["https://www.veigasoftwares.com.br", "https://veigasoftwares.com.br"];
const OWNER = "painel-veiga";
const PRODUCTS = ["Doom", "Search to Sold", "Photo to Talk", "Lixo na Hora", "Real Condominimo", "Óculos Guia", "Client Prospect", "Foto em 3D",
  "PV Ambiental", "Ainulon", "ATS Inteligente", "Vision Market", "We Love PDF", "FX", "Empreenda!", "Software sob medida"];
const STAGES = ["novo", "conversando", "vendido", "perdido"];
const EVENTS = ["abriu", "interesse", "link"];
const DAYS = [7, 30, 90, 365];

let ready = null;
function schema() {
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
    await q(`create table if not exists vs_limits (key text primary key, count integer not null, until timestamptz not null)`);
  })().catch(e => { ready = null; throw e; }));
}

// Contador com prazo: devolve true enquanto estiver dentro do limite
async function allow(key, max, minutes) {
  const [r] = await q(`insert into vs_limits (key, count, until) values ($1, 1, now() + $2 * interval '1 minute')
    on conflict (key) do update set count = case when vs_limits.until < now() then 1 else vs_limits.count + 1 end,
      until = case when vs_limits.until < now() then excluded.until else vs_limits.until end returning count`, [key, minutes]);
  return Number(r.count) <= max;
}
// O endereço do visitante nunca é guardado: só um código embaralhado que muda todo dia
function visitor(req) {
  const ip = req.headers["x-real-ip"] || String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "?";
  const salt = process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
  return crypto.createHash("sha256").update(ip + salt + new Date().toISOString().slice(0, 10)).digest("hex").slice(0, 24);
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
    await schema();

    /* ---------- público: chat do site ---------- */
    if (b.action === "evento") {
      const sid = text(b.sid, 40), product = PRODUCTS.includes(b.product) ? b.product : "";
      if (!/^[\w-]{8,40}$/.test(sid) || !EVENTS.includes(b.type)) return fail(res, 400, "Evento inválido.");
      if (!(await allow("ev:" + visitor(req), 120, 60))) return fail(res, 429, "Muitas mensagens. Tente mais tarde.");
      await q("insert into vs_events (sid, type, product) values ($1, $2, $3) on conflict do nothing", [sid, b.type, product]);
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
      const wanted = Number(req.query?.dias), days = DAYS.includes(wanted) ? wanted : 30;
      const since = new Date(Date.now() - days * 86400e3).toISOString();
      const [leads, events, manual, stripe] = await Promise.all([
        q("select id, name, email, whatsapp, product, note, stage, created_at from vs_leads order by created_at desc limit 2000"),
        q(`select type, product, count(distinct sid)::int as total from vs_events where created_at >= $1 group by type, product`, [since]),
        q("select id, lead_id, product, customer, amount::float8 as amount, currency, sold_at from vs_sales where sold_at >= $1 order by sold_at desc limit 2000", [since]),
        stripeSales(since)
      ]);
      const byMail = new Map();
      for (const l of leads) if (l.email) (byMail.get(l.email) || byMail.set(l.email, []).get(l.email)).push(l);
      const fromBot = (s) => (byMail.get((s.email || "").toLowerCase()) || []).some(l => l.product === s.product && new Date(l.created_at) <= new Date(s.sold_at));
      const sales = [
        ...manual.map(s => ({ ...s, source: "manual", bot: !!s.lead_id })),
        ...stripe.sales.map(s => ({ ...s, source: "stripe", bot: fromBot(s) }))
      ].sort((x, y) => new Date(y.sold_at) - new Date(x.sold_at));
      return res.json({ days, since, leads: leads.filter(l => new Date(l.created_at) >= new Date(since)), events, sales, stripe: stripe.status, products: PRODUCTS });
    }
    if (b.action === "etapa") {
      if (!STAGES.includes(b.stage)) return fail(res, 400, "Etapa inválida.");
      await q("update vs_leads set stage = $2 where id = $1", [b.id, b.stage]);
      return res.json({ ok: true });
    }
    if (b.action === "venda") { // venda fora do Stripe (Pix, Mercado Pago, dinheiro)
      const amount = Number(b.amount), currency = ["brl", "usd", "eur"].includes(b.currency) ? b.currency : "brl";
      if (!PRODUCTS.includes(b.product)) return fail(res, 400, "Escolha o software.");
      if (!(amount > 0 && amount < 1e7)) return fail(res, 400, "Escreva o valor da venda.");
      let lead = null;
      if (b.lead_id) {
        [lead] = await q("update vs_leads set stage = 'vendido' where id = $1 returning id, name", [b.lead_id]);
        if (!lead) return fail(res, 404, "Interessado não encontrado.");
      }
      await q("insert into vs_sales (lead_id, product, customer, amount, currency) values ($1, $2, $3, $4, $5)",
        [lead?.id || null, b.product, text(b.customer, 80) || lead?.name || null, amount, currency]);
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
function isOwner(req) {
  const pass = process.env.PAINEL_SENHA || "";
  if (pass.length < 10) return false;
  try { return verifyToken((req.headers.authorization || "").replace(/^Bearer\s+/i, "")) === OWNER + ":" + sha(pass).toString("hex").slice(0, 16); }
  catch { return false; }
}

// Pagamentos reais de cada conta do Stripe (somente leitura)
async function stripeSales(since) {
  const accounts = (process.env.STRIPE_LEITURA || "").split(",").map(x => x.trim()).filter(Boolean).map(x => {
    const i = x.indexOf("="); return { product: x.slice(0, i).trim(), key: x.slice(i + 1).trim() };
  });
  const out = await Promise.all(accounts.map(async ({ product, key }) => {
    if (!PRODUCTS.includes(product)) return { status: { product: product.startsWith("rk_") || product.startsWith("sk_") ? "?" : product || "?", ok: false, error: "nome do software não reconhecido" }, sales: [] };
    if (!/^rk_live_/.test(key)) return { status: { product, ok: false, error: "use uma chave restrita de produção (rk_live_...)" }, sales: [] };
    const sales = []; let after = "";
    try {
      for (let page = 0; page < 10; page++) {
        const u = `https://api.stripe.com/v1/charges?limit=100&created[gte]=${Math.floor(new Date(since) / 1000)}${after ? "&starting_after=" + after : ""}`;
        const r = await fetchWithTimeout(u, { headers: { authorization: "Bearer " + key } }, 8000);
        if (!r.ok) throw new Error(r.status === 401 ? "chave inválida" : r.status === 403 ? "a chave precisa de leitura em Charges" : "Stripe respondeu " + r.status);
        const d = await r.json();
        for (const c of d.data) {
          const net = c.amount_captured - c.amount_refunded;
          if (!c.livemode || !c.paid || net <= 0) continue;
          sales.push({ id: c.id, product, customer: c.billing_details?.name || null, email: c.billing_details?.email || c.receipt_email || null,
            amount: net / 100, currency: c.currency, sold_at: new Date(c.created * 1000).toISOString() });
        }
        if (!d.has_more) return { status: { product, ok: true }, sales };
        after = d.data[d.data.length - 1].id;
      }
      return { status: { product, ok: true, partial: true }, sales };
    } catch (e) { return { status: { product, ok: false, error: e.name === "AbortError" ? "Stripe demorou a responder" : e.message }, sales }; }
  }));
  return { status: out.map(o => o.status), sales: out.flatMap(o => o.sales) };
}
