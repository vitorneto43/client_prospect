import { body, requireUser, phoneInfo, fetchWithTimeout, usageOf, addUsage, PLANS, effectivePlan } from "./_lib.js";

// Busca empresas por nicho e cidade.
// Padrão: OpenStreetMap (100% grátis). Opcional: Google Places, se houver GOOGLE_PLACES_API_KEY.
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST" });
  const user = await requireUser(req, res); if (!user) return;
  const { niche = "", city = "", state = "", limit = 60, source = "auto" } = body(req);
  if (!niche.trim() || !city.trim()) return res.status(400).json({ error: "Informe o nicho e a cidade." });
  const plan = effectivePlan(user), cap = PLANS[plan].limit;
  const used = await usageOf(user.id).catch(() => 0);
  if (used >= cap) return res.status(402).json({ error: `Você usou as ${cap} empresas do plano ${PLANS[plan].name} neste mês. Mude de plano para continuar.`, upgrade: true });
  const max = Math.max(1, Math.min(Number(limit) || 60, 60, cap - used));
  try {
    const useGoogle = (source === "google" || source === "auto") && !!process.env.GOOGLE_PLACES_API_KEY;
    const results = useGoogle ? await google(niche, city, state, max) : await osm(niche, city, state, max);
    if (results.length) await addUsage(user.id, results.length);
    res.json({ source: useGoogle ? "google" : "osm", results, usage: { used: used + results.length, limit: cap } });
  } catch (e) {
    res.status(502).json({ error: e.message || "Falha na busca." });
  }
}

async function google(niche, city, state, max) {
  const key = process.env.GOOGLE_PLACES_API_KEY;
  if (!key) throw new Error("A busca Google não está configurada (GOOGLE_PLACES_API_KEY).");
  const fields = ["places.id", "places.displayName", "places.formattedAddress", "places.nationalPhoneNumber",
    "places.internationalPhoneNumber", "places.websiteUri", "places.rating", "places.userRatingCount",
    "places.googleMapsUri", "places.primaryTypeDisplayName", "places.businessStatus", "nextPageToken"].join(",");
  const out = []; let pageToken;
  for (let page = 0; page < 3 && out.length < max; page++) {
    const r = await fetchWithTimeout("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": fields },
      body: JSON.stringify({ textQuery: `${niche} em ${city}${state ? " " + state : ""}`, languageCode: "pt-BR", regionCode: "BR", pageSize: 20, ...(pageToken ? { pageToken } : {}) })
    }, 15000);
    const j = await r.json();
    if (!r.ok) throw new Error("Google: " + (j.error?.message || r.status));
    for (const p of j.places || []) {
      if (p.businessStatus && p.businessStatus !== "OPERATIONAL") continue;
      const ph = phoneInfo(p.nationalPhoneNumber || p.internationalPhoneNumber);
      out.push({
        source: "google", source_id: p.id, name: p.displayName?.text || "", niche, city, state,
        address: p.formattedAddress || "", phone: ph.phone, whatsapp: ph.whatsapp, email: "",
        website: p.websiteUri || "", rating: p.rating ?? null, reviews: p.userRatingCount ?? null,
        maps_url: p.googleMapsUri || "", category: p.primaryTypeDisplayName?.text || ""
      });
    }
    pageToken = j.nextPageToken; if (!pageToken) break;
    await new Promise(r => setTimeout(r, 1500)); // o Google pede um intervalo antes da próxima página
  }
  return out.slice(0, max);
}

async function osm(niche, city, state, max) {
  const UA = { "User-Agent": "ClientProspect/1.0 (contato: suporte do app)" };
  const g = await fetchWithTimeout("https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=br&q=" +
    encodeURIComponent(`${city}${state ? ", " + state : ""}, Brasil`), { headers: UA }, 10000);
  const place = (await g.json())[0];
  if (!place) throw new Error("Cidade não encontrada.");
  const [s, n, w, e] = place.boundingbox.map(Number);
  const term = niche.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w\s]/g, "").trim().split(/\s+/).filter(x => x.length > 2).slice(0, 3);
  const rx = term.map(t => t.slice(0, Math.max(4, t.length - 1))).join("|") || niche;
  const bbox = `${s},${w},${n},${e}`;
  const q = `[out:json][timeout:25];(nwr["name"~"${rx}",i](${bbox});nwr["shop"~"${rx}",i](${bbox});nwr["amenity"~"${rx}",i](${bbox});nwr["craft"~"${rx}",i](${bbox});nwr["office"~"${rx}",i](${bbox}););out center tags ${max * 2};`;
  const r = await fetchWithTimeout("https://overpass-api.de/api/interpreter", { method: "POST", headers: { ...UA, "Content-Type": "application/x-www-form-urlencoded" }, body: "data=" + encodeURIComponent(q) }, 30000);
  if (!r.ok) throw new Error("OpenStreetMap ocupado, tente de novo em instantes.");
  const j = await r.json();
  const seen = new Set(); const out = [];
  for (const el of j.elements || []) {
    const t = el.tags || {}; if (!t.name || seen.has(t.name)) continue; seen.add(t.name);
    const ph = phoneInfo(t.phone || t["contact:phone"] || t["contact:mobile"]);
    const wa = t["contact:whatsapp"] ? phoneInfo(t["contact:whatsapp"]).whatsapp || String(t["contact:whatsapp"]).replace(/\D/g, "") : ph.whatsapp;
    const addr = [t["addr:street"], t["addr:housenumber"], t["addr:suburb"], t["addr:city"] || city].filter(Boolean).join(", ");
    out.push({
      source: "osm", source_id: el.type + "/" + el.id, name: t.name, niche, city, state, address: addr,
      phone: ph.phone, whatsapp: wa, email: t.email || t["contact:email"] || "", website: t.website || t["contact:website"] || "",
      instagram: t["contact:instagram"] || "", facebook: t["contact:facebook"] || "", rating: null, reviews: null,
      maps_url: `https://www.openstreetmap.org/${el.type}/${el.id}`, category: t.shop || t.amenity || t.craft || t.office || ""
    });
    if (out.length >= max) break;
  }
  return out;
}
