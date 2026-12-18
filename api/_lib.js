// Funções comuns do servidor
export function body(req) {
  if (!req.body) return {};
  return typeof req.body === "string" ? JSON.parse(req.body) : req.body;
}

// Confere se quem chama está logado (token do Supabase). Evita que estranhos gastem suas APIs.
export async function requireUser(req, res) {
  const auth = req.headers.authorization || "";
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_ANON_KEY;
  if (!url || !key) { res.status(500).json({ error: "Servidor sem SUPABASE_URL/SUPABASE_ANON_KEY configurados." }); return null; }
  if (!auth.startsWith("Bearer ")) { res.status(401).json({ error: "Faça login novamente." }); return null; }
  const r = await fetch(url.replace(/\/$/, "") + "/auth/v1/user", { headers: { Authorization: auth, apikey: key } });
  if (!r.ok) { res.status(401).json({ error: "Sessão expirada. Faça login novamente." }); return null; }
  return r.json();
}

// Telefone brasileiro: deixa só dígitos com 55 e descobre se é celular (provável WhatsApp)
export function phoneInfo(raw) {
  if (!raw) return { phone: "", whatsapp: "" };
  let d = String(raw).replace(/\D/g, "");
  if (d.startsWith("0")) d = d.replace(/^0+/, "");
  if (!d.startsWith("55") && (d.length === 10 || d.length === 11)) d = "55" + d;
  const local = d.startsWith("55") ? d.slice(4) : d;
  const mobile = local.length === 9 && local[0] === "9";
  return { phone: String(raw).trim(), whatsapp: mobile ? d : "" };
}

export async function fetchWithTimeout(url, opts = {}, ms = 8000) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
  try { return await fetch(url, { ...opts, signal: c.signal }); } finally { clearTimeout(t); }
}
