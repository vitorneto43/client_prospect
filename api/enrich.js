import { body, requireUser, phoneInfo, fetchWithTimeout } from "./_lib.js";

// Visita o site da empresa e procura e-mail, WhatsApp, Instagram e Facebook.
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST" });
  const user = await requireUser(req, res); if (!user) return;
  try { res.json(await readSite(body(req).url)); }
  catch (e) { res.status(400).json({ error: e.message }); }
}

export async function readSite(url) {
  if (!url) throw new Error("Sem site.");
  if (!/^https?:\/\//i.test(url)) url = "https://" + url;
  let u; try { u = new URL(url); } catch { throw new Error("Site inválido."); }
  if (!/^https?:$/.test(u.protocol) || /^(localhost|127\.|10\.|192\.168\.|169\.254\.)/.test(u.hostname)) throw new Error("Site inválido.");

  const found = { emails: new Set(), whatsapp: "", instagram: "", facebook: "" };
  const pages = [u.href, new URL("/contato", u).href, new URL("/contact", u).href, new URL("/fale-conosco", u).href];
  for (const p of pages) {
    try {
      const r = await fetchWithTimeout(p, { headers: { "User-Agent": "Mozilla/5.0 (compatible; ClientProspect/1.0)" }, redirect: "follow" }, 6000);
      if (!r.ok || !(r.headers.get("content-type") || "").includes("html")) continue;
      const html = (await r.text()).slice(0, 600000);
      scan(html, found);
      if (found.emails.size && found.whatsapp) break;
    } catch {}
  }
  return { email: [...found.emails][0] || "", emails: [...found.emails].slice(0, 5), whatsapp: found.whatsapp, instagram: found.instagram, facebook: found.facebook };
}

function scan(html, f) {
  const text = html.replace(/&#64;|&#x40;|\[at\]|\(at\)/gi, "@");
  for (const m of text.matchAll(/mailto:([^"'?\s>]+)/gi)) add(decodeURIComponent(m[1]));
  for (const m of text.matchAll(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)) add(m[0]);
  function add(e) {
    e = e.toLowerCase().replace(/[.,;]+$/, "");
    if (/\.(png|jpe?g|gif|svg|webp|css|js)$/.test(e) || /example|sentry|wixpress|domain\.com|seuemail|email@/.test(e)) return;
    f.emails.add(e);
  }
  if (!f.whatsapp) {
    const w = text.match(/(?:wa\.me\/|api\.whatsapp\.com\/send\/?\?phone=|whatsapp\.com\/send\?phone=)(\+?\d{10,13})/i);
    if (w) f.whatsapp = phoneInfo(w[1]).whatsapp || w[1].replace(/\D/g, "");
  }
  if (!f.instagram) { const i = text.match(/https?:\/\/(?:www\.)?instagram\.com\/([A-Za-z0-9_.]{2,30})/i); if (i && !/^(p|reel|explore|accounts)$/i.test(i[1])) f.instagram = "https://instagram.com/" + i[1]; }
  if (!f.facebook) { const b = text.match(/https?:\/\/(?:www\.)?facebook\.com\/([A-Za-z0-9.\-]{2,60})/i); if (b && !/^(sharer|tr|plugins|dialog)$/i.test(b[1])) f.facebook = "https://facebook.com/" + b[1]; }
}
