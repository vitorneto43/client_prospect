import crypto from "node:crypto";
import { q, body, fail, hashPassword, checkPassword, signToken, requireUser, publicUser, sendMail, siteUrl, usageOf, PLANS, effectivePlan } from "./_lib.js";

// Login próprio: cadastro, entrar, esqueci minha senha, nova senha e "quem sou eu".
export default async function handler(req, res) {
  try {
    if (req.method === "GET") { // quem sou eu
      const u = await requireUser(req, res); if (!u) return;
      const used = await usageOf(u.id);
      return res.json({ user: publicUser(u), usage: { used, limit: PLANS[effectivePlan(u)].limit } });
    }
    const b = body(req);
    const email = String(b.email || "").trim().toLowerCase();
    const sha = (t) => crypto.createHash("sha256").update(t).digest("hex");

    if (b.action === "signup") {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail(res, 400, "E-mail inválido.");
      if (String(b.password || "").length < 6) return fail(res, 400, "A senha precisa ter pelo menos 6 caracteres.");
      const [exists] = await q("select id from users where email = $1", [email]);
      if (exists) return fail(res, 409, "Este e-mail já tem conta. Entre ou recupere a senha.");
      const [u] = await q("insert into users (email, name, company, pass_hash) values ($1, $2, $3, $4) returning *",
        [email, String(b.name || "").trim().slice(0, 120), String(b.company || "").trim().slice(0, 120), hashPassword(b.password)]);
      return res.json({ token: signToken(u.id), user: publicUser(u) });
    }

    if (b.action === "login") {
      const [u] = await q("select * from users where email = $1", [email]);
      if (!u || !checkPassword(String(b.password || ""), u.pass_hash)) {
        await new Promise(r => setTimeout(r, 600)); // atrasa tentativas de adivinhar senha
        return fail(res, 401, "E-mail ou senha incorretos.");
      }
      return res.json({ token: signToken(u.id), user: publicUser(u) });
    }

    if (b.action === "forgot") {
      const [u] = await q("select id from users where email = $1", [email]);
      if (u) {
        const token = crypto.randomBytes(32).toString("hex");
        await q("update users set reset_hash = $1, reset_expires = now() + interval '1 hour' where id = $2", [sha(token), u.id]);
        const link = `${siteUrl(req)}/app#nova-senha?t=${token}`;
        await sendMail(email, "Crie sua nova senha — Client Prospect",
          `<p>Olá!</p><p>Recebemos um pedido para trocar a senha da sua conta no Client Prospect.</p>
           <p><a href="${link}" style="background:#3b3bf5;color:#fff;padding:12px 18px;border-radius:10px;text-decoration:none;font-weight:bold">Criar nova senha</a></p>
           <p>O link vale por 1 hora. Se não foi você, ignore este e-mail.</p>`);
      }
      return res.json({ ok: true }); // mesma resposta exista ou não a conta
    }

    if (b.action === "reset") {
      if (String(b.password || "").length < 6) return fail(res, 400, "A senha precisa ter pelo menos 6 caracteres.");
      const [u] = await q("select * from users where reset_hash = $1 and reset_expires > now()", [sha(String(b.token || ""))]);
      if (!u) return fail(res, 400, "Link inválido ou vencido. Peça um novo em \"Esqueci minha senha\".");
      await q("update users set pass_hash = $1, reset_hash = null, reset_expires = null where id = $2", [hashPassword(b.password), u.id]);
      return res.json({ token: signToken(u.id), user: publicUser(u) });
    }

    fail(res, 400, "Ação inválida.");
  } catch (e) { fail(res, 500, e.message); }
}
