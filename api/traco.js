// Traço Vivo: vídeo com IA a partir de um desenho. Por enquanto é só o teste do dono, com trava de gasto.
//
// Variáveis na Vercel:
//   RUNWAYML_API_SECRET   chave da Runway (dev.runwayml.com). Sem ela, nada é gerado nem cobrado.
import { q, body, fail } from "./_lib.js";
import { isOwner } from "./veiga.js";

const ORIGINS = ["https://www.veigasoftwares.com.br", "https://veigasoftwares.com.br"];
const TESTES = 3;            // máximo de vídeos do teste: 11 créditos cada (5 s em 480p + imagem inicial)
const MODELO = { model: "grok_imagine_1_5_lite", duration: 5, ratio: "auto_480p" };
const REGRA = "Keep the original hand-made look: same paper, same strokes, same colors, same characters. Do not make it realistic, do not add text or new characters. Fixed camera. Motion: ";

let pronta = null;
const tabela = () => (pronta ??= q(`create table if not exists tv_testes (
  id uuid primary key default gen_random_uuid(), tarefa text, estado text not null default 'criando', criado timestamptz not null default now())`).catch((e) => { pronta = null; throw e; }));
const runway = (caminho, dados) => fetch("https://api.dev.runwayml.com/v1/" + caminho, {
  method: dados ? "POST" : "GET", signal: AbortSignal.timeout(25000),
  headers: { authorization: "Bearer " + process.env.RUNWAYML_API_SECRET, "X-Runway-Version": "2024-11-06", "content-type": "application/json" },
  body: dados ? JSON.stringify(dados) : undefined
});
const usados = async () => Number((await q("select count(*)::int as n from tv_testes where estado <> 'falhou'"))[0].n);

export default async function handler(req, res) {
  if (ORIGINS.includes(req.headers.origin)) res.setHeader("Access-Control-Allow-Origin", req.headers.origin);
  res.setHeader("Vary", "Origin"); res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS"); res.setHeader("Access-Control-Allow-Headers", "content-type, authorization"); res.setHeader("Access-Control-Max-Age", "86400");
    return res.status(204).end();
  }
  try {
    if (req.method !== "POST") return fail(res, 405, "Método inválido.");
    if (!isOwner(req)) return fail(res, 401, "Entre com a senha do painel.");
    const b = body(req); await tabela();
    if (b.action === "estado") return res.json({ ligada: !!process.env.RUNWAYML_API_SECRET, usados: await usados(), limite: TESTES });
    if (!process.env.RUNWAYML_API_SECRET) return fail(res, 503, "Falta a chave da Runway na Vercel (RUNWAYML_API_SECRET). Nada foi gasto.");

    if (b.action === "criar") {
      const img = String(b.imagem || ""), texto = String(b.movimento || "").trim().slice(0, 600);
      if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(img) || img.length > 3_000_000) return fail(res, 400, "Envie uma foto JPG ou PNG do desenho.");
      if (texto.length < 3) return fail(res, 400, "Escreva o que deve se mexer.");
      const [t] = await q("insert into tv_testes (estado) select 'criando' where (select count(*) from tv_testes where estado <> 'falhou') < $1 returning id", [TESTES]);
      if (!t) return fail(res, 402, `Os ${TESTES} vídeos do teste já foram usados.`);
      let r;
      try { r = await runway("image_to_video", { ...MODELO, promptImage: img, promptText: REGRA + texto }); }
      catch { return fail(res, 504, "A Runway demorou para responder. Como o vídeo pode ter sido cobrado, este teste conta como usado."); }
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.id) {
        await q("update tv_testes set estado = 'falhou' where id = $1", [t.id]); console.error("traco", r.status, JSON.stringify(d).slice(0, 400));
        return fail(res, 502, r.status === 401 ? "A Runway recusou a chave. Confira se copiou inteira. Nada foi gasto." : /credit/i.test(JSON.stringify(d)) ? "Os créditos da Runway acabaram." : r.status === 429 ? "A Runway atingiu o limite de pedidos. Tente mais tarde." : "A Runway recusou este pedido. Tente outro desenho ou outro texto.");
      }
      await q("update tv_testes set tarefa = $2, estado = 'fazendo' where id = $1", [t.id, d.id]);
      return res.json({ id: t.id });
    }
    if (b.action === "ver") {
      if (!/^[0-9a-f-]{36}$/i.test(String(b.id))) return fail(res, 400, "Vídeo inválido.");
      const [t] = await q("select tarefa from tv_testes where id = $1", [b.id]);
      if (!t?.tarefa) return fail(res, 404, "Vídeo não encontrado.");
      const r = await runway("tasks/" + encodeURIComponent(t.tarefa)); if (!r.ok) return fail(res, 502, "A Runway não respondeu agora.");
      const d = await r.json();
      if (d.status === "SUCCEEDED") { await q("update tv_testes set estado = 'pronto' where id = $1", [b.id]); return res.json({ pronto: true, video: d.output?.[0] }); }
      if (["FAILED", "CANCELLED"].includes(d.status)) { await q("update tv_testes set estado = 'falhou' where id = $1", [b.id]); return res.json({ falhou: true }); }
      return res.json({ fazendo: true });
    }
    return fail(res, 400, "Ação inválida.");
  } catch (e) { console.error("traco", e); return fail(res, 500, "Erro no servidor. Tente de novo."); }
}
