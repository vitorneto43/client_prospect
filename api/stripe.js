import crypto from "node:crypto";
import { q } from "./_lib.js";

// Webhook do Stripe: ativa, renova e cancela os planos automaticamente.
// No Stripe: Developers → Webhooks → endpoint https://SEU-SITE/api/stripe com os eventos
// checkout.session.completed, invoice.paid e customer.subscription.deleted.
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return res.status(500).send("STRIPE_WEBHOOK_SECRET não configurado");
  const raw = await readRaw(req);
  if (!validSignature(raw, req.headers["stripe-signature"], secret)) return res.status(400).send("Assinatura inválida");
  const ev = JSON.parse(raw);
  const o = ev.data?.object || {};
  try {
    if (ev.type === "checkout.session.completed" && o.client_reference_id) {
      const plan = planOf(o);
      if (plan) await q("update users set plan = $2, plan_until = now() + interval '35 days', stripe_customer = coalesce($3, stripe_customer) where id = $1",
        [o.client_reference_id, plan, o.customer || null]);
    } else if (ev.type === "invoice.paid" && o.customer) {
      await q("update users set plan_until = now() + interval '35 days' where stripe_customer = $1 and plan <> 'free'", [o.customer]);
    } else if (ev.type === "customer.subscription.deleted" && o.customer) {
      await q("update users set plan = 'free', plan_until = null where stripe_customer = $1", [o.customer]);
    }
    res.json({ received: true });
  } catch (e) { res.status(500).send(e.message); }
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
