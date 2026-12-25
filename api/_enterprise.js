// O que só o Enterprise tem: equipe com vários logins, marca da empresa nos relatórios e resumo automático toda manhã.
import crypto from "node:crypto";
import { q, fail, signToken, verifyToken, sendMail } from "./_lib.js";
import { allow } from "./veiga.js";
import { cut, hoje, PROSPECT, FX } from "./_trabalho.js";

export const EQUIPE = 10; // pessoas, contando com quem paga
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* ---------- cofre: os acessos do resumo ficam cifrados no banco ---------- */
const chave = () => crypto.createHash("sha256").update("ant-cofre:" + (process.env.JWT_SECRET || process.env.DATABASE_URL || process.env.POSTGRES_URL)).digest();
export function trancar(o) { const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", chave(), iv), d = Buffer.concat([c.update(JSON.stringify(o)), c.final()]); return Buffer.concat([iv, c.getAuthTag(), d]).toString("base64"); }
export function abrirCofre(s) { try { const b = Buffer.from(s, "base64"), d = crypto.createDecipheriv("aes-256-gcm", chave(), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()])); } catch { return null; } }

export function limparMarca(m) {
  const nome = cut(m?.nome, 80), cor = /^#[0-9a-f]{6}$/i.test(m?.cor || "") ? m.cor : "", logo = typeof m?.logo === "string" && m.logo.length < 220000 && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(m.logo) ? m.logo : "";
  return { nome, cor, logo };
}

/** Ações do Enterprise. Devolve true se a ação era daqui. */
export async function enterprise(b, eu, res, { home, publico, plano }) {
  const A = ["equipe", "convidar", "aceitar", "tirar", "sair-equipe", "marca", "resumo"]; if (!A.includes(b.action)) return false;
  const ok = (x = {}) => (res.status(200).json(x), true), nao = (s, t) => (fail(res, s, t), true), tem = plano(eu) === "enterprise", dono = tem && !eu.base;
  try {
    if (b.action === "aceitar") {
      let s = null; try { s = verifyToken(b.convite); } catch {} const [tipo, id, email] = String(s || "").split("|");
      if (tipo !== "convite") return nao(400, "Este convite venceu. Peça outro a quem convidou você.");
      if (email !== eu.email) return nao(403, `Este convite é para ${email}. Entre com esse e-mail.`);
      if (id === eu.id) return nao(400, "Este convite é seu mesmo.");
      if (eu.plan !== "teste" && plano({ ...eu, base: null }) !== "teste") return nao(409, "Você já paga um plano. Cancele o seu antes de entrar na equipe.");
      const [d] = await q("select * from ant_users where id = $1", [id]); if (!d || plano(d) !== "enterprise") return nao(409, "O plano Enterprise desta equipe não está ativo.");
      // A contagem e a entrada acontecem juntas, para o limite valer mesmo com dois aceitando ao mesmo tempo
      const [r] = await q("update ant_users set dono = $2 where id = $1 and (select count(*) from ant_users where dono = $2 and id <> $1) < $3 returning *", [eu.id, id, EQUIPE - 1]);
      if (!r) return nao(409, `A equipe já tem ${EQUIPE} pessoas.`); r.base = d; return ok({ eu: publico(r), equipe: d.name });
    }
    if (b.action === "sair-equipe") { const [r] = await q("update ant_users set dono = null, resumo = null where id = $1 returning *", [eu.id]); return ok({ eu: publico(r) }); }
    if (!tem) return nao(402, "Isto faz parte do plano Enterprise.");
    if (b.action === "resumo") {
      if (!b.ligar) { const [r] = await q("update ant_users set resumo = null where id = $1 returning *", [eu.id]); r.base = eu.base; return ok({ eu: publico(r) }); }
      const t = Object.fromEntries(["clientprospect", "fx"].filter((k) => /^[\w.-]{20,3000}$/.test(b.tokens?.[k] || "")).map((k) => [k, b.tokens[k]]));
      if (!Object.keys(t).length) return nao(400, "Adicione antes o conector FX ou o Client Prospect.");
      const [r] = await q("update ant_users set resumo = $2 where id = $1 returning *", [eu.id, trancar(t)]); r.base = eu.base; return ok({ eu: publico(r) });
    }
    if (!dono) return nao(403, "Só quem assina o Enterprise mexe nisto.");
    if (b.action === "marca") { const [r] = await q("update ant_users set marca = $2 where id = $1 returning *", [eu.id, JSON.stringify(limparMarca(b.marca))]); return ok({ eu: publico(r) }); }
    if (b.action === "equipe") return ok({ pessoas: await q("select id, name as nome, email from ant_users where dono = $1 order by name", [eu.id]), limite: EQUIPE });
    if (b.action === "tirar") { await q("update ant_users set dono = null, resumo = null where id = $1 and dono = $2", [String(b.id), eu.id]); return ok({ pessoas: await q("select id, name as nome, email from ant_users where dono = $1 order by name", [eu.id]), limite: EQUIPE }); }
    const email = cut(b.email, 160).toLowerCase(); if (!/^[^@\s|]+@[^@\s|]+\.[^@\s|]+$/.test(email) || email === eu.email) return nao(400, "Escreva o e-mail da pessoa.");
    const [{ n }] = await q("select count(*)::int as n from ant_users where dono = $1", [eu.id]); if (n >= EQUIPE - 1) return nao(409, `A equipe já tem ${EQUIPE} pessoas. Tire alguém para convidar outra.`);
    if (!(await allow("ant-convite:" + eu.id, 20, 1440)) || !(await allow("ant-convite:" + email, 3, 1440))) return nao(429, "Muitos convites hoje. Tente amanhã.");
    const link = `${home}#convite=${signToken(`convite|${eu.id}|${email}`, 7)}`;
    await sendMail(email, `${eu.name} convidou você para a equipe no ANT`, `<p>Olá!</p><p><b>${esc(eu.name)}</b> (${esc(eu.email)}) convidou você para usar o ANT Enterprise.</p><p>Entre ou crie a sua conta com este e-mail:</p><p><a href="${esc(link)}" style="background:#A63A1B;color:#fff;padding:12px 18px;border-radius:12px;text-decoration:none;font-weight:bold">Entrar na equipe</a></p><p>O convite vale por 7 dias. As suas conversas continuam só suas. Se você não conhece esta pessoa, ignore este e-mail.</p>`, "ANT");
    return ok({ enviado: email });
  } catch (e) { console.error("ant enterprise", e.message); return nao(503, "Não consegui fazer isto agora. Tente de novo em um minuto."); }
}

/* ---------- resumo da manhã: só dados dos softwares, sem IA e sem invenção ---------- */
const lista = (t, l) => (l.length ? `<h3 style="margin:22px 0 6px">${esc(t)}</h3><ul style="margin:0;padding-left:20px">${l.map((x) => `<li style="margin:4px 0">${esc(x)}</li>`).join("")}</ul>` : "");
export async function montarResumo(t) {
  let h = ""; const parou = [];
  if (t.fx) try {
    const d = await FX.run.fx_meu_dia({}, { fx: t.fx });
    h += lista("Agenda dos próximos 7 dias", d.agenda_7_dias.slice(0, 10).map((e) => `${e.quando}: ${e.o_que}${e.cliente ? ", " + e.cliente : ""}`)) + lista("Contas vencidas", d.contas_vencidas.slice(0, 10).map((e) => `${e.valor} ${e.tipo}, venceu em ${e.venceu}: ${e.descricao}, ${e.obra}`)) + lista("Obras travadas", d.obras_travadas.map((o) => `${o.obra}: ${o.motivo}`)) + lista("Material acabando", d.material_acabando.map((m) => `${m.material}: tem ${m.tem}, mínimo ${m.minimo}`));
  } catch { parou.push("FX"); }
  if (t.clientprospect) try {
    const [u] = await q("select * from users where id = $1", [verifyToken(t.clientprospect)]); if (!u) throw new Error("conta");
    const d = await PROSPECT.run.prospect_quem_chamar({}, { user: u });
    h += lista("Clientes para chamar hoje", d.retornos_ate_hoje.map((r) => `${r.nome}, marcado para ${r.marcado}`)) + lista("Conversas paradas", d.parados_sem_retorno.map((r) => `${r.nome}, há ${r.dias_parado} dias em ${r.etapa}`));
  } catch { parou.push("Client Prospect"); }
  return { html: h, parou };
}
export async function resumos({ home, plano, comDono }) {
  const fim = Date.now() + 45000, dia = hoje(); let n = 0;
  for (const u of await q("select * from ant_users where resumo is not null and (resumo_dia is null or resumo_dia < $1::date) order by resumo_dia nulls first limit 200", [dia])) {
    if (Date.now() > fim) break; await comDono(u); if (plano(u) !== "enterprise") continue;
    // Marca o dia antes de enviar: se rodar duas vezes, ninguém recebe repetido
    if (!(await q("update ant_users set resumo_dia = $2 where id = $1 and (resumo_dia is null or resumo_dia < $2::date) returning id", [u.id, dia])).length) continue;
    try {
      const r = await montarResumo(abrirCofre(u.resumo) || {}); if (!r.html && !r.parou.length) r.html = "<p>Nada urgente nos seus softwares hoje. Bom trabalho!</p>";
      await sendMail(u.email, `O seu dia, ${dia.split("-").reverse().slice(0, 2).join("/")}`, `<div style="font:16px/1.5 system-ui,sans-serif;color:#17301D;max-width:560px"><p>Bom dia, ${esc(u.name.split(" ")[0])}!</p>${r.html}${r.parou.length ? `<p style="margin-top:22px">O acesso ao ${esc(r.parou.join(" e ao "))} venceu ou não respondeu. Abra o ANT, adicione o conector de novo e ligue o resumo outra vez.</p>` : ""}<p style="margin-top:26px"><a href="${esc(home)}" style="background:#A63A1B;color:#fff;padding:12px 18px;border-radius:12px;text-decoration:none;font-weight:bold">Resolver com o ANT</a></p><p style="color:#4A5F45;font-size:14px">Para parar de receber, abra o ANT, toque em Conta e desligue o resumo da manhã.</p></div>`, "ANT"); n++;
    } catch (e) { console.error("ant resumo", e.message); }
  }
  return n;
}
