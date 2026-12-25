import crypto from "node:crypto";
import { q } from "./_lib.js";
import { pagamento as doTraco } from "./_traco.js";

// Webhook do Stripe: ativa, renova e cancela os planos automaticamente.
// No Stripe: Developers → Webhooks → endpoint https://SEU-SITE/api/stripe com os eventos
// checkout.session.completed, checkout.session.async_payment_succeeded, invoice.paid, customer.subscription.deleted e charge.refunded.
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return res.status(500).send("STRIPE_WEBHOOK_SECRET não configurado");
  const raw = await readRaw(req);
  if (!validSignature(raw, req.headers["stripe-signature"], secret)) return res.status(400).send("Assinatura inválida");
  const ev = JSON.parse(raw);
  const o = ev.data?.object || {};
  try {
    if (await doTraco(ev.type, o)) return res.json({ received: true });
    if (await doAnt(ev.type, o)) return res.json({ received: true });
    if (ev.type === "checkout.session.completed" && o.client_reference_id) {
      const plan = planOf(o);
      if (plan) await q("update users set plan = $2, plan_until = now() + interval '35 days', stripe_customer = coalesce($3, stripe_customer) where id = $1",
        [o.client_reference_id, plan, o.customer || null]);
      await payment(plan && o.payment_status === "paid" && o.invoice, o.customer, o.amount_total, o.currency);
    } else if (ev.type === "invoice.paid" && o.customer) {
      await q("update users set plan_until = now() + interval '35 days' where stripe_customer = $1 and plan <> 'free'", [o.customer]);
      await payment(o.id, o.customer, o.amount_paid, o.currency);
    } else if (ev.type === "charge.refunded" && o.invoice && o.refunded) {
      await q("update cp_payments set refunded = true where id = $1", [o.invoice]);
    } else if (ev.type === "customer.subscription.deleted" && o.customer) {
      await q("update users set plan = 'free', plan_until = null where stripe_customer = $1", [o.customer]);
    }
    res.json({ received: true });
  } catch (e) { res.status(500).send(e.message); }
}

// Assinaturas do ANT: o link de pagamento leva client_reference_id = ant_<conta>. Devolve true quando o aviso é do ANT.
async function doAnt(type, o) {
  const id = String(o.client_reference_id || "").match(/^ant_([0-9a-f-]{36})$/)?.[1];
  if (type === "checkout.session.completed") {
    if (!id) return false;
    const plan = { ant_pro: "pro", ant_enterprise: "enterprise" }[o.metadata?.plan] || (o.currency === "brl" ? { 6000: "pro", 40000: "enterprise" }[o.amount_total] : null);
    if (!plan || o.payment_status !== "paid") { console.error("ant pagamento sem plano", o.id, o.amount_total, o.payment_status); return true; }
    await q("update ant_users set plan = $2, plan_until = now() + interval '35 days', stripe_customer = $3, stripe_sub = $4, dono = null where id = $1", [id, plan, o.customer || null, o.subscription || null]);
    return true;
  }
  const sub = type === "invoice.paid" ? o.subscription || o.parent?.subscription_details?.subscription : type === "customer.subscription.deleted" ? o.id : null;
  if (!sub) return false;
  try {
    const r = await q(type === "invoice.paid" ? "update ant_users set plan_until = now() + interval '35 days' where stripe_sub = $1 returning id" : "update ant_users set plan = 'teste', plan_until = null, stripe_sub = null where stripe_sub = $1 returning id", [String(sub.id || sub)]);
    return r.length > 0;
  } catch (e) { if (/ant_users|stripe_sub/.test(e.message)) return false; throw e; } // o ANT ainda não criou a tabela
}

// Guarda o pagamento uma vez só: a fatura é a mesma nos dois avisos do Stripe
async function payment(invoice, customer, cents, currency) {
  if (!invoice || !customer || !(cents > 0)) return;
  await q("insert into cp_payments (id, customer, cents, currency) values ($1, $2, $3, $4) on conflict (id) do nothing", [invoice, customer, cents, currency || "brl"]);
}

// Descobre o plano: metadado "plan" no link de pagamento, ou o ID do link configurado na Vercel
function planOf(s) {
  if (["pro", "empresa"].includes(s.metadata?.plan)) return s.metadata.plan;
  if (s.payment_link && s.payment_link === process.env.STRIPE_PLINK_PRO_ID) return "pro";
  if (s.payment_link && s.payment_link === process.env.STRIPE_PLINK_EMPRESA_ID) return "empresa";
  return null;
}
function validSignature(raw, header, secret) {
  const parts = Object.fromEntries(String(header || "").split(",").map(p => p.split("=")));
  if (!parts.t || !parts.v1) return false;
  if (Math.abs(Date.now() / 1000 - Number(parts.t)) > 600) return false; // no máximo 10 minutos
  const expected = crypto.createHmac("sha256", secret).update(`${parts.t}.${raw}`).digest("hex");
  return expected.length === parts.v1.length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(parts.v1));
}
// Lê o corpo cru (sem tocar em req.body, que a Vercel transformaria em objeto e quebraria a assinatura)
async function readRaw(req) {
  const chunks = []; for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks).toString("utf8");
}
