import { q, body, fail, requireUser, publicUser } from "./_lib.js";
import { review } from "./_phones.js";

// Dados do CRM de cada empresa usuária. Cada conta só acessa o que é dela.
const LEAD_FIELDS = ["name", "niche", "city", "state", "address", "phone", "whatsapp", "email", "website", "instagram", "facebook", "rating", "reviews", "maps_url", "source", "source_id"];
const EDITABLE = ["stage", "value", "score", "message", "is_client", "client_since", "next_action", "phone", "whatsapp", "email", "address", "website", "instagram"];
const STAGES = ["novo", "contatado", "negociando", "proposta", "ganho", "perdido"];

export default async function handler(req, res) {
  const u = await requireUser(req, res); if (!u) return;
  try {
    if (req.method === "GET") {
      const [leads, acts] = await Promise.all([
        q("select * from leads where user_id = $1 order by created_at desc limit 5000", [u.id]),
        q("select * from activities where user_id = $1 order by created_at desc limit 3000", [u.id])
      ]);
      return res.json({ user: publicUser(u), leads, acts, alerts: review(leads) });
    }
    const b = body(req);

    if (b.action === "saveLeads") {
      const rows = (b.leads || []).slice(0, 200);
      const saved = [];
      for (const r of rows) {
        const vals = LEAD_FIELDS.map(k => r[k] === "" || r[k] === undefined ? null : r[k]);
        const [row] = await q(`insert into leads (user_id, ${LEAD_FIELDS.join(", ")}) values ($1, ${LEAD_FIELDS.map((_, i) => "$" + (i + 2)).join(", ")})
          on conflict (user_id, source, source_id) do nothing returning *`, [u.id, ...vals]);
        if (row) saved.push(row);
      }
      return res.json({ leads: saved });
    }

    if (b.action === "updateLead") {
      const patch = Object.entries(b.patch || {}).filter(([k]) => EDITABLE.includes(k));
      if (b.patch?.stage && !STAGES.includes(b.patch.stage)) return fail(res, 400, "Etapa inválida.");
      if (!patch.length) return fail(res, 400, "Nada para atualizar.");
      const sets = patch.map(([k], i) => `${k} = $${i + 3}`).join(", ");
      const [row] = await q(`update leads set ${sets}, updated_at = now() where id = $1 and user_id = $2 returning *`,
        [b.id, u.id, ...patch.map(([, v]) => v === "" ? null : v)]);
      if (!row) return fail(res, 404, "Empresa não encontrada.");
      return res.json({ lead: row });
    }

    if (b.action === "deleteLead") {
      await q("delete from leads where id = $1 and user_id = $2", [b.id, u.id]);
      return res.json({ ok: true });
    }

    if (b.action === "addAct") {
      const [own] = await q("select id from leads where id = $1 and user_id = $2", [b.lead_id, u.id]);
      if (!own) return fail(res, 404, "Empresa não encontrada.");
      const [row] = await q("insert into activities (user_id, lead_id, type, content, amount) values ($1, $2, $3, $4, $5) returning *",
        [u.id, b.lead_id, String(b.type || "nota").slice(0, 20), String(b.content || "").slice(0, 4000), b.amount ?? null]);
      return res.json({ act: row });
    }

    if (b.action === "saveSettings") {
      const [row] = await q("update users set company = $2, offer = $3, tone = $4, name = coalesce(nullif($5, ''), name) where id = $1 returning *",
        [u.id, String(b.company || "").slice(0, 120), String(b.offer || "").slice(0, 2000), String(b.tone || "profissional e amigável").slice(0, 40), String(b.name || "").slice(0, 120)]);
      return res.json({ user: publicUser(row) });
    }

    if (b.action === "deleteAccount") { // LGPD: o usuário pode apagar a conta e todos os dados
      await q("delete from users where id = $1", [u.id]);
      return res.json({ ok: true });
    }

    fail(res, 400, "Ação inválida.");
  } catch (e) { fail(res, 500, e.message); }
}
