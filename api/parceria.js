import { limpaChamadas } from "./_chamada.js";
import crypto from "node:crypto";
import { q, body, fail, signToken, verifyToken, hashPassword, checkPassword, sendMail } from "./_lib.js";
import { allow, visitor, isOwner, blocked, schema as veigaSchema } from "./veiga.js";
import { free } from "./search.js";
import { findCustomers, mailKey, docKey, phoneKey } from "./_parceria.js";

// Programa de parceria da Veiga Softwares: cadastro do parceiro, indicações, varredor de pagamentos e comissões.
// Páginas em veigasoftwares.com.br/parceiros e /indicado; o dono acompanha em /painel.
const ORIGINS = ["https://www.veigasoftwares.com.br", "https://veigasoftwares.com.br"];
const RATE = 25;           // % de cada pagamento do cliente indicado
const WINDOW_DAYS = 90;    // prazo para a indicação virar cliente
const HOLD_DAYS = 7;       // espera depois do pagamento do cliente (prazo de desistência)
const TERMS = "2026-12-23";
const OWNER_MAIL = "vitor_veiga@yahoo.com.br";
// Só softwares pagos e com cobrança funcionando: o varredor confere o pagamento sozinho.
const PRODUCTS = {
  "Real Condominimo": { key: "condominimo", url: "https://www.realcondominimo.com.br/api/parceria" },
  "FX": { key: "fx", url: "https://fx-kyhj.vercel.app/api/parceria" },
  "Client Prospect": { key: "client-prospect" }
};
// Busca de clientes para o parceiro. Muitos parceiros chamando pouco cada um: dá quantidade sem virar spam.
const NICHES = {
  "Real Condominimo": ["Condomínio", "Administradora de condomínios"],
  "FX": ["Vidraçaria"],
  "Client Prospect": ["Agência de marketing", "Contabilidade", "Seguros", "Gráfica rápida", "Confecção", "Software"]
};
const LEAD = { perSearch: 20, open: 60, daily: 20, messages: 2, searches: 12, keepDays: 7, retryDays: 3 };
const PIX = ["celular", "email", "cpf", "cnpj", "aleatoria"];
const text = (v, n) => String(v ?? "").trim().slice(0, n);
const isMail = (v) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v);
const isId = (v) => /^[0-9a-f-]{36}$/i.test(String(v || ""));
const sha = (t) => crypto.createHash("sha256").update(t).digest("hex");

let ready = null;
function schema() {
  return (ready ??= (async () => {
    await veigaSchema();
    await q(`create table if not exists pa_partners (
      id uuid primary key default gen_random_uuid(), code text unique not null, name text not null, email text unique not null, whatsapp text not null,
      city text, pass_hash text not null, pix_type text, pix_key text, pix_name text, pix_changed timestamptz, active boolean not null default true,
      terms text not null, created_at timestamptz not null default now())`);
    await q(`create table if not exists pa_refs (
      id uuid primary key default gen_random_uuid(), partner_id uuid not null references pa_partners on delete cascade, product text not null,
      company text not null, contact text, whatsapp text, email text, doc text, note text, origin text not null default 'parceiro',
      status text not null default 'indicada', reason text, customer_ref text, customer_name text,
      created_at timestamptz not null default now(), matched_at timestamptz)`);
    // Um cliente só pode estar ligado a uma indicação
    await q("create unique index if not exists pa_refs_customer on pa_refs (product, customer_ref) where status = 'cliente'");
    await q(`create table if not exists pa_commissions (
      id uuid primary key default gen_random_uuid(), ref_id uuid not null references pa_refs, partner_id uuid not null references pa_partners,
      product text not null, payment_ref text not null, paid_cents integer not null, currency text not null default 'brl', cents integer not null,
      status text not null default 'aberta', note text, paid_at timestamptz not null, settled_at timestamptz, created_at timestamptz not null default now(),
      unique (product, payment_ref))`);
    // Empresas achadas pela busca: cada uma fica com um parceiro só
    await q(`create table if not exists pa_leads (
      id uuid primary key default gen_random_uuid(), partner_id uuid not null references pa_partners on delete cascade, product text not null,
      name text not null, niche text, city text, state text, address text, phone text, whatsapp text, email text, website text,
      source text not null, source_id text not null, contact_key text not null, status text not null default 'novo', contacts integer not null default 0,
      first_contact timestamptz, last_contact timestamptz, created_at timestamptz not null default now(), unique (product, source, source_id), unique (product, contact_key))`);
    await q("create index if not exists pa_leads_partner on pa_leads (partner_id, created_at)");
    await q("create table if not exists pa_scans (product text primary key, at timestamptz not null default now(), ok boolean not null, error text)");
  })().catch(e => { ready = null; throw e; }));
}

/* ---------- pergunta assinada aos outros softwares ---------- */
// A chave nasce do segredo do banco, que só este servidor conhece. Os outros conferem com a parte pública.
function signingKey() {
  const secret = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  const seed = Buffer.from(crypto.hkdfSync("sha256", secret, "veiga", "parceria", 32));
  return crypto.createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]), format: "der", type: "pkcs8" });
}
const publicKey = () => crypto.createPublicKey(signingKey()).export({ format: "der", type: "spki" }).toString("base64");

async function ask(product, contacts) {
  const p = PRODUCTS[product];
  if (!p.url) return { matches: await own(contacts) };
  const payload = JSON.stringify({ para: p.key, at: Date.now(), contacts });
  const r = await fetch(p.url, { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(25000),
    body: JSON.stringify({ payload, signature: crypto.sign(null, Buffer.from(payload), signingKey()).toString("base64") }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(text(d.message || d.error, 160) || `o sistema respondeu com erro ${r.status}`);
  if (!Array.isArray(d.matches)) throw new Error("resposta inesperada do sistema");
  return d;
}
// Client Prospect: os clientes estão neste mesmo banco
async function own(contacts) {
  const users = await q("select id, email, name, company, stripe_customer, created_at from users");
  const found = findCustomers(contacts, users.map(u => ({ ref: u.id, name: u.company || u.name, since: u.created_at, emails: [u.email], phones: [], stripe: u.stripe_customer })));
  return Promise.all(found.map(async m => ({ id: m.id, by: m.by, self: m.self, customer: { ref: m.customer.ref, name: m.customer.name || "", since: m.customer.since },
    payments: m.customer.stripe ? (await q("select id, cents, currency, paid_at, refunded from cp_payments where customer = $1 order by paid_at", [m.customer.stripe]))
      .map(x => ({ ref: x.id, cents: Number(x.cents), currency: x.currency, paid_at: x.paid_at, refunded: x.refunded })) : [] })));
}

/* ---------- varredor ---------- */
const DAY = 864e5;
async function scanProduct(product) {
  const refs = await q(`select r.*, p.email as partner_email, p.whatsapp as partner_phone from pa_refs r join pa_partners p on p.id = r.partner_id
    where r.product = $1 and p.active and (r.status in ('cliente', 'conferir') or (r.status = 'indicada' and r.created_at > now() - $2 * interval '1 day'))
    order by r.created_at`, [product, WINDOW_DAYS]);
  let created = 0;
  const taken = new Set(refs.filter(r => r.status === "cliente").map(r => String(r.customer_ref)));
  for (let i = 0; i < refs.length; i += 300) {
    const slice = refs.slice(i, i + 300);
    const { matches } = await ask(product, slice.map(r => ({ id: r.id, ref: r.status === "cliente" ? r.customer_ref : null, name: r.company, email: r.email, phone: r.whatsapp, doc: r.doc,
      partner: { email: r.partner_email, phone: r.partner_phone } })));
    for (const r of slice) { // na ordem em que foram indicadas: quem indicou primeiro leva
      const mine = matches.filter(m => m.id === r.id);
      if (!mine.length) continue;
      if (r.status === "cliente") { for (const m of mine) created += await commissions(r, m.payments); continue; }
      if (r.status === "conferir") continue; // espera o dono decidir
      const m = mine.find(x => !taken.has(String(x.customer?.ref)));
      if (!m) {
        // Contato igual ao de um cliente que já é de outra indicação. Nome só parecido não recusa ninguém.
        if (mine[0].by !== "nome") await setRef(r.id, "recusada", "Esta empresa já é cliente por outra indicação.", null);
        continue;
      }
      const paidBefore = (m.payments || []).some(x => new Date(x.paid_at) < new Date(r.created_at));
      if (paidBefore && m.by !== "nome") { await setRef(r.id, "recusada", "Esta empresa já era cliente antes da indicação.", m.customer); continue; }
      const doubt = m.self ? "O contato do cliente é igual ao do próprio parceiro."
        : m.by === "nome" ? "Só o nome é parecido. O e-mail, o telefone e o CNPJ não batem."
        : mine.length > 1 ? "Encontrei mais de um cliente com esse contato."
        : new Date(m.customer.since) < new Date(new Date(r.created_at) - DAY) ? "A conta já existia antes da indicação, mas ainda não tinha pago." : "";
      // Nome parecido sem nenhum pagamento não merece alerta ainda
      if (doubt && m.by === "nome" && !(m.payments || []).length) continue;
      if (doubt) { await setRef(r.id, "conferir", doubt, m.customer); created++; continue; }
      if (!(await bind(r.id, m.customer))) continue;
      taken.add(String(m.customer.ref));
      created += await commissions(r, m.payments);
    }
  }
  return created;
}
const setRef = (id, status, reason, customer) => q(`update pa_refs set status = $2, reason = $3, customer_ref = $4, customer_name = $5, matched_at = now() where id = $1`,
  [id, status, reason, customer?.ref ?? null, text(customer?.name, 160) || null]);
async function bind(id, customer) {
  try { await setRef(id, "cliente", null, customer); return true; }
  catch (e) { if (e.code === "23505" || /pa_refs_customer/.test(e.message)) return false; throw e; }
}
async function commissions(ref, payments) {
  let n = 0;
  for (const p of payments || []) {
    const cents = Math.trunc(Number(p.cents)), when = new Date(p.paid_at);
    if (!p.ref || isNaN(when)) continue;
    if (p.refunded) { // devolvido: some da lista de pagar; se o Pix já foi, vira aviso
      await q(`update pa_commissions set status = 'cancelada', note = 'O cliente recebeu o dinheiro de volta.' where product = $1 and payment_ref = $2 and status = 'aberta'`, [ref.product, String(p.ref)]);
      const r = await q(`update pa_commissions set note = 'O cliente recebeu o dinheiro de volta depois do Pix. Desconte no próximo.' where product = $1 and payment_ref = $2 and status = 'paga' and note is null returning id`, [ref.product, String(p.ref)]);
      n += r.length; continue;
    }
    if (!(cents > 0) || when < new Date(ref.created_at)) continue;
    const r = await q(`insert into pa_commissions (ref_id, partner_id, product, payment_ref, paid_cents, currency, cents, paid_at)
      values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict (product, payment_ref) do nothing returning id`,
      [ref.id, ref.partner_id, ref.product, String(p.ref), cents, String(p.currency || "brl").toLowerCase(), Math.floor(cents * RATE / 100), when.toISOString()]);
    n += r.length;
  }
  return n;
}
async function scan(minutes) {
  const [last] = await q("select count(*)::int as n from pa_scans where at > now() - $1 * interval '1 minute'", [minutes]);
  const auto = Object.keys(PRODUCTS);
  if (last.n >= auto.length) return;
  const news = await Promise.all(auto.map(async p => {
    let n = 0, error = null;
    try { n = await scanProduct(p); } catch (e) { error = e.name === "TimeoutError" ? "demorou demais para responder" : text(e.message, 200); console.error("varredor", p, e.message); }
    await q(`insert into pa_scans (product, at, ok, error) values ($1, now(), $2, $3) on conflict (product) do update set at = now(), ok = excluded.ok, error = excluded.error`, [p, !error, error]);
    return n;
  }));
  const total = news.reduce((a, b) => a + b, 0);
  if (total) await sendMail(OWNER_MAIL, `Parceria: ${total} aviso(s) novo(s) no painel`,
    `<p>O varredor encontrou ${total} novidade(s) nas indicações.</p><p><a href="https://www.veigasoftwares.com.br/painel">Abrir o painel</a>, na parte Parcerias.</p>`).catch(() => {});
}

/* ---------- parceiro ---------- */
const partnerToken = (p) => signToken(`parceiro:${p.id}:${sha(p.pass_hash).slice(0, 16)}`, 30);
async function requirePartner(req, res) {
  let sub = ""; try { sub = String(verifyToken((req.headers.authorization || "").replace(/^Bearer\s+/i, "")) || ""); } catch {}
  const [kind, id, h] = sub.split(":");
  const p = kind === "parceiro" && isId(id) ? (await q("select * from pa_partners where id = $1", [id]))[0] : null;
  if (!p || sha(p.pass_hash).slice(0, 16) !== h) return fail(res, 401, "Entre de novo com o seu e-mail e senha.");
  if (!p.active) return fail(res, 403, "Seu cadastro está pausado. Fale com a Veiga Softwares.");
  return p;
}
function readPix(b) {
  const type = PIX.includes(b.pix_type) ? b.pix_type : null, key = text(b.pix_key, 140), name = text(b.pix_name, 120);
  if (!type || !key) return { error: "Escolha o tipo e escreva a sua chave Pix." };
  const d = key.replace(/\D/g, "");
  const ok = type === "email" ? isMail(key) : type === "cpf" ? d.length === 11 : type === "cnpj" ? !!docKey(key) && docKey(key).length === 14 : type === "celular" ? !!phoneKey(key) : /^[0-9a-f-]{32,36}$/i.test(key);
  if (!ok) return { error: "A chave Pix não combina com o tipo escolhido. Confira." };
  if (name.length < 3) return { error: "Escreva o nome de quem recebe o Pix." };
  return { type, key: type === "cpf" ? d : type === "celular" ? "+55" + (d.length >= 12 && d.startsWith("55") ? d.slice(2) : d) : key, name };
}
function readRef(b) {
  const r = { product: b.product, company: text(b.company, 120), contact: text(b.contact, 80), whatsapp: text(b.whatsapp, 30), email: mailKey(text(b.email, 120)), doc: text(b.doc, 24), note: text(b.note, 400) };
  if (!PRODUCTS[r.product]) return { error: "Escolha o software." };
  if (r.company.length < 2) return { error: "Escreva o nome da empresa ou do cliente." };
  if (r.email && !isMail(r.email)) return { error: "Confira o e-mail." };
  if (r.whatsapp && !phoneKey(r.whatsapp)) return { error: "Escreva o WhatsApp com DDD." };
  if (r.doc && !docKey(r.doc)) return { error: "Confira o CNPJ: são 14 caracteres." };
  if (!r.email && !r.whatsapp) return { error: "Escreva o WhatsApp ou o e-mail do cliente. É assim que o sistema descobre que foi você." };
  return { r };
}
async function saveRef(partner, r, origin) {
  const mail = mailKey(partner.email), phone = phoneKey(partner.whatsapp);
  if ((r.email && r.email === mail) || (r.whatsapp && phoneKey(r.whatsapp) === phone)) return "Não vale indicar você mesmo. Coloque o contato do cliente.";
  const old = await q(`select partner_id, email, whatsapp, doc from pa_refs where product = $1 and (status in ('cliente', 'conferir') or (status = 'indicada' and created_at > now() - $2 * interval '1 day'))`, [r.product, WINDOW_DAYS]);
  const same = old.find(o => (r.email && o.email === r.email) || (r.whatsapp && phoneKey(o.whatsapp) === phoneKey(r.whatsapp)) || (r.doc && docKey(o.doc) === docKey(r.doc)));
  if (same) return same.partner_id === partner.id ? "Você já indicou este cliente para este software." : "Este cliente já foi indicado para este software.";
  await q(`insert into pa_refs (partner_id, product, company, contact, whatsapp, email, doc, note, origin) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [partner.id, r.product, r.company, r.contact || null, r.whatsapp || null, r.email || null, r.doc || null, r.note || null, origin]);
  return null;
}
async function newCode(name) {
  const base = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/\s+/)[0].replace(/[^a-z]/g, "").slice(0, 12) || "parceiro";
  for (;;) { const c = base + crypto.randomInt(100, 10000); if (!(await q("select 1 as x from pa_partners where code = $1", [c])).length) return c; }
}
// Conta quem recebeu a primeira mensagem hoje
async function calledToday(id) {
  const [r] = await q("select count(*)::int as n from pa_leads where partner_id = $1 and (first_contact at time zone 'America/Recife')::date = (now() at time zone 'America/Recife')::date", [id]);
  return r.n;
}
async function reserve(p, product, r) {
  const phone = String(r.phone || "").split(";")[0].trim(), key = phoneKey(r.whatsapp) || phoneKey(phone) || mailKey(r.email);
  if (!key || await blocked(r.whatsapp, r.email)) return 0;
  // Fora: quem pediu para não ser chamado, quem o dono já está atendendo e quem já foi indicado
  const [busy] = await q("select 1 as x from vs_prospects where (stage = 'parar' or (product = $1 and contacts > 0)) and ((source = $2 and source_id = $3) or (whatsapp <> '' and whatsapp = $4)) limit 1", [product, r.source, String(r.source_id), r.whatsapp || ""]);
  if (busy) return 0;
  const refs = await q("select email, whatsapp, doc from pa_refs where product = $1 and status <> 'recusada'", [product]);
  if (refs.some(o => phoneKey(o.whatsapp) === key || (o.email && o.email === key) || (r.source === "receita" && docKey(o.doc) === String(r.source_id)))) return 0;
  const rows = await q(`insert into pa_leads (partner_id, product, name, niche, city, state, address, phone, whatsapp, email, website, source, source_id, contact_key)
    values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) on conflict do nothing returning id`,
    [p.id, product, text(r.name, 160), r.niche, r.city, r.state, text(r.address, 300), phone, r.whatsapp || "", mailKey(r.email), text(r.website, 300), r.source, String(r.source_id), key]);
  return rows.length;
}
const RULES = { rate: RATE, window: WINDOW_DAYS, hold: HOLD_DAYS };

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
    if (!["GET", "POST"].includes(req.method)) return fail(res, 405, "Método inválido.");
    const b = req.method === "POST" ? body(req) : {}, url = new URL(req.url, "http://x").searchParams;
    if (req.method === "GET" && url.has("chave")) return res.json({ key: publicKey() });
    await schema();
    // Todo dia, sozinho (vercel.json). Pode ser chamado por qualquer um: não mostra nada e respeita o intervalo.
    if (req.method === "GET" && /^vercel-cron\//.test(String(req.headers["user-agent"] || ""))) { await limpaChamadas().catch(e => console.error("csl", e.message)); await scan(20); return res.json({ ok: true }); }

    /* ---------- público ---------- */
    if (req.method === "GET" && url.has("codigo")) {
      const [p] = await q("select name from pa_partners where code = $1 and active", [text(url.get("codigo"), 30).toLowerCase()]);
      return p ? res.json({ name: p.name.split(/\s+/)[0], products: Object.keys(PRODUCTS) }) : fail(res, 404, "Este link de parceiro não existe mais.");
    }
    if (b.action === "cadastrar") {
      const name = text(b.name, 80), email = mailKey(text(b.email, 120)), whatsapp = text(b.whatsapp, 30);
      if (name.split(/\s+/).length < 2) return fail(res, 400, "Escreva seu nome e sobrenome.");
      if (!isMail(email)) return fail(res, 400, "Confira o seu e-mail.");
      if (!phoneKey(whatsapp)) return fail(res, 400, "Escreva o seu WhatsApp com DDD.");
      if (String(b.password || "").length < 8) return fail(res, 400, "A senha precisa ter pelo menos 8 caracteres.");
      if (b.terms !== true) return fail(res, 400, "Para participar, é preciso aceitar as regras e ter 18 anos ou mais.");
      if (!(await allow("pc:" + visitor(req), 6, 60))) return fail(res, 429, "Muitos cadastros. Tente mais tarde.");
      if ((await q("select 1 as x from pa_partners where email = $1", [email])).length) return fail(res, 409, "Este e-mail já é de um parceiro. Use a opção Entrar.");
      const [p] = await q(`insert into pa_partners (code, name, email, whatsapp, city, pass_hash, terms) values ($1, $2, $3, $4, $5, $6, $7) on conflict (email) do nothing returning *`,
        [await newCode(name), name, email, whatsapp, text(b.city, 80) || null, hashPassword(String(b.password)), TERMS]);
      return p ? res.json({ token: partnerToken(p) }) : fail(res, 409, "Este e-mail já é de um parceiro. Use a opção Entrar.");
    }
    if (b.action === "entrar") {
      const email = mailKey(text(b.email, 120));
      if (!(await allow("pe:" + visitor(req), 10, 15)) || !(await allow("pm:" + sha(email).slice(0, 24), 15, 15))) return fail(res, 429, "Muitas tentativas. Espere 15 minutos.");
      const [p] = await q("select * from pa_partners where email = $1", [email]);
      if (!p || !checkPassword(String(b.password || ""), p.pass_hash)) return fail(res, 401, "E-mail ou senha incorretos.");
      return res.json({ token: partnerToken(p) });
    }
    if (b.action === "viraCliente") { // formulário do link do parceiro, preenchido pelo próprio cliente
      const [p] = await q("select * from pa_partners where code = $1 and active", [text(b.code, 30).toLowerCase()]);
      if (!p) return fail(res, 404, "Este link de parceiro não existe mais.");
      const { r, error } = readRef(b); if (error) return fail(res, 400, error);
      if (b.consent !== true) return fail(res, 400, "Precisamos da sua autorização para continuar.");
      if (!(await allow("pl:" + visitor(req), 6, 60))) return fail(res, 429, "Muitos envios. Tente mais tarde.");
      await saveRef(p, r, "link"); // se já estava indicado, segue igual: o cliente só quer usar o software
      return res.json({ ok: true });
    }

    /* ---------- dono ---------- */
    if (isOwner(req)) return await owner(req, res, b);

    /* ---------- parceiro logado ---------- */
    const p = await requirePartner(req, res); if (!p) return;
    if (req.method === "GET") {
      const [refs, comm, leads, today] = await Promise.all([
        q("select id, product, company, origin, status, reason, created_at from pa_refs where partner_id = $1 order by created_at desc limit 1000", [p.id]),
        q("select id, ref_id, product, cents, currency, status, paid_at, settled_at from pa_commissions where partner_id = $1 order by paid_at desc limit 2000", [p.id]),
        q(`select id, product, name, niche, city, state, address, phone, whatsapp, email, website, status, contacts, last_contact, created_at from pa_leads
          where partner_id = $1 and (status <> 'novo' or created_at > now() - $2 * interval '1 day') order by created_at desc, id limit 1000`, [p.id, LEAD.keepDays]),
        calledToday(p.id)
      ]);
      return res.json({ leads, search: { ...LEAD, today, niches: NICHES }, rules: RULES, products: Object.keys(PRODUCTS), refs, commissions: comm,
        me: { code: p.code, name: p.name, email: p.email, whatsapp: p.whatsapp, city: p.city, pix_type: p.pix_type, pix_key: p.pix_key, pix_name: p.pix_name } });
    }
    if (b.action === "indicar") {
      const { r, error } = readRef(b); if (error) return fail(res, 400, error);
      if (b.consent !== true) return fail(res, 400, "Confirme que a pessoa sabe que você passou o contato dela.");
      if (!(await allow("pi:" + p.id, 40, 1440))) return fail(res, 429, "Você já fez 40 indicações hoje. Continue amanhã.");
      const no = await saveRef(p, r, "parceiro");
      return no ? fail(res, 409, no) : res.json({ ok: true });
    }
    if (b.action === "buscarClientes") {
      const city = text(b.city, 80), state = text(b.state, 2).toUpperCase();
      if (!NICHES[b.product]?.includes(b.niche)) return fail(res, 400, "Escolha o software e o tipo de cliente.");
      if (city.length < 2 || !/^[A-Z]{2}$/.test(state)) return fail(res, 400, "Escreva a cidade e escolha o estado.");
      await q("delete from pa_leads where status = 'novo' and created_at < now() - $1 * interval '1 day'", [LEAD.keepDays]); // não chamou: volta para a fila de todos
      const [o] = await q("select count(*)::int as n from pa_leads where partner_id = $1 and status = 'novo'", [p.id]);
      if (o.n >= LEAD.open) return fail(res, 409, `Você ainda tem ${o.n} empresas para chamar. Chame essas primeiro.`);
      if (!(await allow("pb:" + p.id, LEAD.searches, 1440))) return fail(res, 429, `Você já fez ${LEAD.searches} buscas hoje. Continue amanhã.`);
      if (!(await allow("pb:todos", 300, 1440))) return fail(res, 429, "A busca está muito usada hoje. Tente amanhã.");
      const taken = await q("select source_id from pa_leads where product = $1 and source = 'receita' union select source_id from vs_prospects where product = $1 and source = 'receita'", [b.product]);
      let found; try { found = await free(b.niche, city, state, 60, new Set(taken.map(x => x.source_id))); } catch (e) { return fail(res, 502, e.message); }
      const max = Math.min(LEAD.perSearch, LEAD.open - o.n); let saved = 0;
      for (const r of found) { if (saved >= max) break; saved += await reserve(p, b.product, r); }
      return res.json({ found: found.length, saved });
    }
    if (b.action === "chamei") {
      const [l] = await q("select status, contacts, whatsapp, email from pa_leads where id = $1 and partner_id = $2", [isId(b.id) ? b.id : null, p.id]);
      if (!l) return fail(res, 404, "Esta empresa não está mais na sua lista.");
      if (await blocked(l.whatsapp, l.email)) { // pediu a outra pessoa para não ser chamada
        await q("update pa_leads set status = 'parar' where id = $1", [b.id]); return fail(res, 409, "Esta empresa pediu para não ser chamada.");
      }
      if (["naoquer", "parar"].includes(l.status)) return fail(res, 409, "Esta empresa não quer contato.");
      if (["novo", "chamado"].includes(l.status)) {
        if (l.contacts >= LEAD.messages) return fail(res, 409, `Esta empresa já recebeu ${LEAD.messages} mensagens sem responder.`);
        if (!l.contacts && await calledToday(p.id) >= LEAD.daily) return fail(res, 429, `Você já chamou ${LEAD.daily} empresas novas hoje. Continue amanhã, para o WhatsApp não bloquear o seu número.`);
      }
      await q(`update pa_leads set contacts = contacts + 1, first_contact = coalesce(first_contact, now()), last_contact = now(), status = case when status = 'novo' then 'chamado' else status end where id = $1`, [b.id]);
      return res.json({ ok: true });
    }
    if (b.action === "naoChamei") {
      await q(`update pa_leads set contacts = greatest(contacts - 1, 0), first_contact = case when contacts <= 1 then null else first_contact end,
        status = case when contacts <= 1 and status = 'chamado' then 'novo' else status end where id = $1 and partner_id = $2 and last_contact > now() - interval '1 hour'`, [isId(b.id) ? b.id : null, p.id]);
      return res.json({ ok: true });
    }
    if (b.action === "resposta") {
      if (!["respondeu", "naoquer", "parar", "errado"].includes(b.status)) return fail(res, 400, "Resposta inválida.");
      const [l] = await q("update pa_leads set status = $3 where id = $1 and partner_id = $2 and status <> 'indicado' returning *", [isId(b.id) ? b.id : null, p.id, b.status]);
      if (!l) return fail(res, 404, "Esta empresa não está mais na sua lista.");
      // Pediu para não ser chamada: vale para todos os parceiros e para o painel da Veiga
      if (b.status === "parar") await q(`insert into vs_prospects (product, name, city, state, phone, whatsapp, email, source, source_id, stage) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'parar')
        on conflict (product, source, source_id) do update set stage = 'parar', next_action = null`, [l.product, l.name, l.city, l.state, l.phone, l.whatsapp, l.email, l.source, l.source_id]);
      return res.json({ ok: true });
    }
    if (b.action === "leadIndicar") { // demonstrou interesse: vira indicação, com CNPJ quando veio da Receita
      const [l] = await q("select * from pa_leads where id = $1 and partner_id = $2 and contacts > 0 and status in ('chamado', 'respondeu')", [isId(b.id) ? b.id : null, p.id]);
      if (!l) return fail(res, 404, "Chame a empresa antes de indicar.");
      if (b.consent !== true) return fail(res, 400, "Confirme que a empresa demonstrou interesse.");
      const { r, error } = readRef({ product: l.product, company: l.name, whatsapp: l.whatsapp || l.phone, email: l.email, doc: l.source === "receita" ? l.source_id : "", note: "Veio da busca de clientes." });
      if (error) return fail(res, 400, error);
      const no = await saveRef(p, r, "busca");
      if (no && !/^Você já indicou/.test(no)) return fail(res, 409, no);
      await q("update pa_leads set status = 'indicado' where id = $1", [l.id]);
      return res.json({ ok: true });
    }
    if (b.action === "pix") {
      const x = readPix(b); if (x.error) return fail(res, 400, x.error);
      // Quem troca a chave precisa da senha: protege o dinheiro se alguém pegar o celular
      if (!(await allow("px:" + p.id, 10, 60))) return fail(res, 429, "Muitas tentativas. Tente mais tarde.");
      if (!checkPassword(String(b.password || ""), p.pass_hash)) return fail(res, 401, "Senha incorreta. A chave Pix não foi alterada.");
      await q("update pa_partners set pix_type = $2, pix_key = $3, pix_name = $4, pix_changed = now() where id = $1", [p.id, x.type, x.key, x.name]);
      return res.json({ ok: true });
    }
    if (b.action === "senha") {
      if (!(await allow("px:" + p.id, 10, 60))) return fail(res, 429, "Muitas tentativas. Tente mais tarde.");
      if (!checkPassword(String(b.password || ""), p.pass_hash)) return fail(res, 400, "A senha atual está incorreta.");
      if (String(b.nova || "").length < 8) return fail(res, 400, "A senha nova precisa ter pelo menos 8 caracteres.");
      const [n] = await q("update pa_partners set pass_hash = $2 where id = $1 returning *", [p.id, hashPassword(String(b.nova))]);
      return res.json({ token: partnerToken(n) });
    }
    fail(res, 400, "Ação inválida.");
  } catch (e) {
    console.error("parceria:", e.message);
    if (!res.headersSent) fail(res, 500, "Erro no servidor. Tente de novo em instantes.");
  }
}

async function owner(req, res, b) {
  if (req.method === "GET") {
    const [partners, refs, comm, scans, work] = await Promise.all([
      q("select id, code, name, email, whatsapp, city, pix_type, pix_key, pix_name, pix_changed, active, created_at from pa_partners order by created_at desc"),
      q("select * from pa_refs order by created_at desc limit 5000"),
      q("select * from pa_commissions order by paid_at desc limit 5000"),
      q("select product, at, ok, error from pa_scans order by product"),
      q("select partner_id, count(*) filter (where contacts > 0)::int as called, count(*) filter (where status in ('respondeu', 'indicado'))::int as answered, max(last_contact) as last from pa_leads group by partner_id")
    ]);
    return res.json({ rules: RULES, products: Object.keys(PRODUCTS), partners, refs, commissions: comm, scans, work });
  }
  if (b.action === "varrer") { await scan(0); return res.json({ ok: true }); }
  if (b.action === "pagas" || b.action === "desfazer") {
    const ids = (Array.isArray(b.ids) ? b.ids : []).filter(isId).slice(0, 500);
    if (!ids.length) return fail(res, 400, "Nenhuma comissão escolhida.");
    const r = b.action === "pagas"
      ? await q(`update pa_commissions set status = 'paga', settled_at = now() where id = any($1::uuid[]) and status = 'aberta' and paid_at <= now() - $2 * interval '1 day' returning id`, [ids, HOLD_DAYS])
      : await q("update pa_commissions set status = 'aberta', settled_at = null where id = any($1::uuid[]) and status = 'paga' returning id", [ids]);
    return res.json({ ok: true, total: r.length });
  }
  if (b.action === "cancelar") {
    await q("update pa_commissions set status = 'cancelada', note = $2 where id = $1 and status = 'aberta'", [b.id, text(b.note, 200) || "Cancelada pela Veiga Softwares."]);
    return res.json({ ok: true });
  }
  if (b.action === "decidir") { // indicações em dúvida
    const [r] = await q("select * from pa_refs where id = $1 and status = 'conferir'", [b.id]);
    if (!r) return fail(res, 404, "Indicação não encontrada.");
    if (b.sim === true) {
      if (!(await bind(r.id, { ref: r.customer_ref, name: r.customer_name }))) return fail(res, 409, "Este cliente já está ligado a outra indicação.");
      let aviso = ""; try { await scanProduct(r.product); } catch { aviso = "Confirmado. Os pagamentos entram na próxima varredura."; }
      return res.json({ ok: true, aviso });
    }
    await setRef(r.id, "recusada", "A conferência mostrou que não é o cliente indicado.", null);
    return res.json({ ok: true });
  }
  if (b.action === "parceiroAtivo") { await q("update pa_partners set active = $2 where id = $1", [b.id, b.active === true]); return res.json({ ok: true }); }
  if (b.action === "novaSenha") {
    const nova = crypto.randomBytes(6).toString("base64url");
    const r = await q("update pa_partners set pass_hash = $2 where id = $1 returning id", [b.id, hashPassword(nova)]);
    return r.length ? res.json({ senha: nova }) : fail(res, 404, "Parceiro não encontrado.");
  }
  if (b.action === "apagarIndicacao") { // LGPD; com comissão registrada, fica como comprovante
    const r = await q("delete from pa_refs where id = $1 and not exists (select 1 from pa_commissions c where c.ref_id = pa_refs.id) returning id", [b.id]);
    return r.length ? res.json({ ok: true }) : fail(res, 409, "Esta indicação já tem comissão e fica guardada como comprovante.");
  }
  fail(res, 400, "Ação inválida.");
}
