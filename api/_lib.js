// Funções comuns do servidor: banco (Neon Postgres grátis), login, e-mail e utilidades.
import { neon } from "@neondatabase/serverless";
import crypto from "node:crypto";

/* ---------- banco ---------- */
let _sql = null, _ready = null;
function client() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) throw new Error("Banco não configurado: conecte o Neon na Vercel (Storage → Neon). Isso cria a variável DATABASE_URL.");
  return (_sql ??= neon(url));
}
// Executa SQL com parâmetros ($1, $2...) e devolve as linhas
export async function q(text, params = []) {
  const sql = client();
  await ensureSchema(sql);
  return typeof sql.query === "function" ? sql.query(text, params) : sql(text, params);
}
// Cria as tabelas na primeira vez (não precisa rodar nada à mão)
function ensureSchema(sql) {
  const run = (t) => (typeof sql.query === "function" ? sql.query(t, []) : sql(t, []));
  return (_ready ??= (async () => {
    await run(`create table if not exists users (
      id uuid primary key default gen_random_uuid(), email text unique not null, name text, company text,
      pass_hash text not null, plan text not null default 'free', plan_until timestamptz, stripe_customer text,
      offer text, tone text default 'profissional e amigável', reset_hash text, reset_expires timestamptz,
      created_at timestamptz not null default now())`);
    await run(`create table if not exists leads (
      id uuid primary key default gen_random_uuid(), user_id uuid not null references users on delete cascade,
      name text not null, niche text, city text, state text, address text, phone text, whatsapp text, email text,
      website text, instagram text, facebook text, rating numeric, reviews integer, maps_url text, source text, source_id text,
      stage text not null default 'novo', value numeric default 0, score integer, message text,
      is_client boolean not null default false, client_since timestamptz, next_action date,
      created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
      unique (user_id, source, source_id))`);
    await run(`create index if not exists leads_user on leads (user_id, created_at desc)`);
    await run(`create table if not exists activities (
      id uuid primary key default gen_random_uuid(), user_id uuid not null references users on delete cascade,
      lead_id uuid not null references leads on delete cascade, type text not null, content text, amount numeric,
      created_at timestamptz not null default now())`);
    await run(`create index if not exists acts_user on activities (user_id, created_at desc)`);
    await run(`create table if not exists usage (user_id uuid references users on delete cascade, month text, count integer not null default 0, primary key (user_id, month))`);
    // Pagamentos confirmados pelo Stripe (usados para calcular a comissão dos parceiros)
    await run(`create table if not exists cp_payments (
      id text primary key, customer text not null, cents integer not null, currency text not null, paid_at timestamptz not null default now(), refunded boolean not null default false)`);
  })().catch(e => { _ready = null; throw e; }));
}

/* ---------- requisição e resposta ---------- */
export function body(req) {
  if (!req.body) return {};
  return typeof req.body === "string" ? JSON.parse(req.body) : req.body;
}
export function fail(res, status, error) { res.status(status).json({ error }); return null; }

/* ---------- senhas e sessão (sem serviços pagos) ---------- */
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(pw, salt, 64);
  return "s1$" + salt.toString("hex") + "$" + h.toString("hex");
}
export function checkPassword(pw, stored) {
  const [, salt, h] = String(stored).split("$");
  if (!salt || !h) return false;
  const got = crypto.scryptSync(pw, Buffer.from(salt, "hex"), 64);
  return crypto.timingSafeEqual(got, Buffer.from(h, "hex"));
}
// Segredo dos logins: usa JWT_SECRET se existir; senão, deriva um segredo do endereço do banco (que já é secreto).
function secret() {
  const s = (process.env.JWT_SECRET || "").trim();
  if (s.length >= 24) return s;
  const db = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (db) return crypto.createHash("sha256").update("client-prospect-jwt:" + db).digest("hex");
  throw new Error("Banco não configurado: conecte o Neon na Vercel (Storage → Neon).");
}
const b64 = (b) => Buffer.from(b).toString("base64url");
export function signToken(userId, days = 30) {
  const head = b64(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const pay = b64(JSON.stringify({ sub: userId, exp: Math.floor(Date.now() / 1000) + days * 86400 }));
  const sig = crypto.createHmac("sha256", secret()).update(head + "." + pay).digest("base64url");
  return `${head}.${pay}.${sig}`;
}
export function verifyToken(token) {
  const [head, pay, sig] = String(token || "").split(".");
  if (!head || !pay || !sig) return null;
  const good = crypto.createHmac("sha256", secret()).update(head + "." + pay).digest("base64url");
  if (good.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(good), Buffer.from(sig))) return null;
  const p = JSON.parse(Buffer.from(pay, "base64url").toString());
  return p.exp > Date.now() / 1000 ? p.sub : null;
}
export async function requireUser(req, res) {
  try {
    const id = verifyToken((req.headers.authorization || "").replace(/^Bearer\s+/i, ""));
    if (!id) return fail(res, 401, "Sessão expirada. Faça login novamente.");
    const [u] = await q("select * from users where id = $1", [id]);
    if (!u) return fail(res, 401, "Conta não encontrada. Faça login novamente.");
    return u;
  } catch (e) { return fail(res, 500, e.message); }
}
export function publicUser(u) {
  return { id: u.id, email: u.email, name: u.name, company: u.company, plan: effectivePlan(u), plan_until: u.plan_until, offer: u.offer, tone: u.tone };
}

/* ---------- planos ---------- */
export const PLANS = { free: { name: "Grátis", limit: 50 }, pro: { name: "Pro", limit: 2000 }, empresa: { name: "Empresa", limit: 10000 } };
export function effectivePlan(u) {
  if (u.plan !== "free" && u.plan_until && new Date(u.plan_until) < new Date()) return "free";
  return PLANS[u.plan] ? u.plan : "free";
}
export const monthKey = () => new Date().toISOString().slice(0, 7);
export async function usageOf(userId) {
  const [r] = await q("select count from usage where user_id = $1 and month = $2", [userId, monthKey()]);
  return r ? Number(r.count) : 0;
}
export async function addUsage(userId, n) {
  await q(`insert into usage (user_id, month, count) values ($1, $2, $3)
    on conflict (user_id, month) do update set count = usage.count + excluded.count`, [userId, monthKey(), n]);
}

/* ---------- e-mail grátis (Brevo: 300 e-mails/dia no plano gratuito) ---------- */
export async function sendMail(to, subject, html, sender = "Client Prospect") {
  const key = process.env.BREVO_API_KEY, from = process.env.MAIL_FROM;
  if (!key || !from) throw new Error("Envio de e-mail não configurado (BREVO_API_KEY e MAIL_FROM).");
  const r = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST", headers: { "api-key": key, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ sender: { email: from, name: sender }, to: [{ email: to }], subject, htmlContent: html })
  });
  if (!r.ok) throw new Error("Falha ao enviar e-mail (" + r.status + ").");
}

/* ---------- utilidades ---------- */
// Telefone brasileiro: descobre se é celular (provável WhatsApp) e monta o número com 55
export function phoneInfo(raw) {
  if (!raw) return { phone: "", whatsapp: "" };
  // pode vir mais de um número ("81 3463-1111; 81 99457-5222"): mostra o primeiro e usa o celular como WhatsApp
  const nums = String(raw).split(/[;,/]|\s{2,}/).map(x => x.trim()).filter(Boolean);
  let whatsapp = "";
  for (const n of nums) {
    let d = n.replace(/\D/g, "").replace(/^0+/, "");
    if (!d.startsWith("55") && (d.length === 10 || d.length === 11)) d = "55" + d;
    const local = d.startsWith("55") ? d.slice(4) : d;
    if (local.length === 9 && local[0] === "9") { whatsapp = d; break; }
  }
  return { phone: nums[0] || "", whatsapp };
}
export async function fetchWithTimeout(url, opts = {}, ms = 8000) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
  try { return await fetch(url, { ...opts, signal: c.signal }); } finally { clearTimeout(t); }
}
export function siteUrl(req) {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/$/, "");
  const host = req.headers["x-forwarded-host"] || req.headers.host || "localhost";
  return (host.startsWith("localhost") ? "http://" : "https://") + host;
}

// Instagram/Facebook podem vir como "@perfil", "perfil" ou URL completa: devolve sempre a URL
export function socialUrl(v, site) {
  if (!v) return "";
  let x = String(v).trim().split(/[;\s]/)[0];
  if (/^https?:\/\//i.test(x)) return x.replace(/\/$/, "");
  x = x.replace(/^@/, "").replace(/^(www\.)?(instagram|facebook)\.com\//i, "").replace(/\/$/, "");
  return x ? `https://${site}.com/${x}` : "";
}
