// Chamada de vídeo do CSL: só apresenta um celular ao outro. O vídeo e a conversa vão direto entre os dois e não passam aqui.
// Quando a ligação direta não fecha, só o texto passa por aqui. Todo recado chega cifrado com uma chave que está no link e não vem para o servidor.
// Opcional, para redes em que a ligação direta não fecha: CSL_TURN_ID e CSL_TURN_TOKEN (Cloudflare Realtime TURN).
import { q, fail } from "./_lib.js";
let ready = null;
const schema = () => (ready ??= (async () => {
  await q("create table if not exists vs_limits (key text primary key, count integer not null, until timestamptz not null)");
  await q("create table if not exists csl_recados (id bigserial primary key, sala text not null, eu text not null, para text, corpo text not null, at timestamptz not null default now())");
  await q("create index if not exists csl_recados_sala on csl_recados (sala, id)");
})().catch(e => { ready = null; throw e; }));

let turn = null;
async function servidores() {
  const ice = [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }], { CSL_TURN_ID: id, CSL_TURN_TOKEN: tk } = process.env;
  if (!id || !tk) return ice;
  if (!turn || turn.ate < Date.now()) {
    try {
      const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(id.trim())}/credentials/generate-ice-servers`, { method: "POST", signal: AbortSignal.timeout(4000),
        headers: { authorization: `Bearer ${tk.trim()}`, "content-type": "application/json" }, body: JSON.stringify({ ttl: 21600 }) });
      if (!r.ok) throw new Error("TURN " + r.status);
      turn = { l: [].concat((await r.json()).iceServers), ate: Date.now() + 3600e3 };
    } catch (e) { console.error("csl", e.message); return ice; }
  }
  return turn.l;
}
export async function chamada(b, res, quem, allow) {
  if (!/^[a-z0-9]{12,20}$/.test(b.sala || "") || !/^[a-z0-9]{8,16}$/.test(b.eu || "")) return fail(res, 400, "Chamada inválida.");
  await schema();
  if (b.op === "entra") {
    if (!(await allow("csl:" + quem, 80, 60))) return fail(res, 429, "Muitas chamadas seguidas. Espere um pouco.");
    await q("delete from csl_recados where at < now() - interval '30 minutes'");
    const [r] = await q("select coalesce(max(id), 0)::text as id from csl_recados");
    return res.json({ id: r.id, ice: await servidores() });
  }
  if (b.op === "manda") {
    const corpo = JSON.stringify(b.corpo ?? null); if (corpo.length > 24000) return fail(res, 400, "Recado grande demais.");
    const [n] = await q("select count(*)::int as n from csl_recados where sala = $1", [b.sala]); if (n.n >= 300) return fail(res, 429, "Muitos recados.");
    await q("insert into csl_recados (sala, eu, para, corpo) values ($1, $2, $3, $4)", [b.sala, b.eu, /^[a-z0-9]{8,16}$/.test(b.para || "") ? b.para : null, corpo]);
    return res.json({ ok: true });
  }
  if (b.op === "ouve") {
    if (!/^\d{1,18}$/.test(String(b.de))) return fail(res, 400, "Chamada inválida.");
    const l = await q("select id::text, eu, corpo from csl_recados where sala = $1 and id > $2::bigint and eu <> $3 and (para is null or para = $3) order by id limit 20", [b.sala, String(b.de), b.eu]);
    return res.json({ l: l.map(x => ({ id: x.id, eu: x.eu, corpo: JSON.parse(x.corpo) })) });
  }
  if (b.op === "limpa") { // apaga o que este lado já recebeu
    if (!/^\d{1,18}$/.test(String(b.de))) return fail(res, 400, "Chamada inválida.");
    await q("delete from csl_recados where sala = $1 and id <= $2::bigint and eu <> $3", [b.sala, String(b.de), b.eu]); return res.json({ ok: true });
  }
  return fail(res, 400, "Chamada inválida.");
}
// Chamadas em que ninguém entrou: apagadas todo dia pela tarefa diária
export async function limpaChamadas() { await schema(); await q("delete from csl_recados where at < now() - interval '30 minutes'"); }
