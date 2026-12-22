import { body, requireUser, phoneInfo, fetchWithTimeout, usageOf, addUsage, PLANS, effectivePlan, socialUrl } from "./_lib.js";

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

// Mapa de nichos para as etiquetas do OpenStreetMap (bem mais rápido e preciso que buscar só pelo nome)
const TAGS = [
  [/odonto|dentista|ortodont/, ['amenity=dentist', 'healthcare=dentist']],
  [/veterin/, ['amenity=veterinary']], [/pet ?shop|ra[cç][aã]o/, ['shop=pet']],
  [/farm[aá]cia/, ['amenity=pharmacy']], [/[oó]tica|oftalmo/, ['shop=optician']],
  [/fisioterap/, ['healthcare=physiotherapist']], [/psic[oó]log/, ['healthcare=psychotherapist', 'healthcare=psychologist']],
  [/laborat[oó]rio/, ['healthcare=laboratory']], [/cl[ií]nica|m[eé]dic|cardio|gineco|pediatr|ortoped|dermato/, ['amenity=clinic', 'amenity=doctors', 'healthcare=clinic', 'healthcare=doctor']],
  [/barbearia/, ['shop=hairdresser']], [/sal[aã]o|cabeleire/, ['shop=hairdresser']], [/est[eé]tica|beleza|sobrancelha|c[ií]lios|depila|esmalt|unha/, ['shop=beauty']],
  [/tatuagem|piercing/, ['shop=tattoo']], [/cosm[eé]tico/, ['shop=cosmetics']], [/perfumaria/, ['shop=perfumery']], [/massag|spa\b/, ['shop=massage', 'leisure=spa']],
  [/academia|crossfit|pilates|muscula|yoga/, ['leisure=fitness_centre']], [/dan[cç]a/, ['amenity=dancing_school']],
  [/pizzaria/, ['cuisine=pizza']], [/hamburgueria|lanchonete|food truck/, ['amenity=fast_food']], [/japon[eê]s|sushi/, ['cuisine=japanese', 'cuisine=sushi']],
  [/churrascaria/, ['cuisine=barbecue', 'cuisine=steak_house']], [/restaurante|marmit|buffet|delivery/, ['amenity=restaurant']],
  [/padaria/, ['shop=bakery']], [/confeitaria|doceria/, ['shop=confectionery', 'shop=pastry']], [/cafeteria/, ['amenity=cafe']],
  [/sorveteria|a[cç]a[ií]/, ['amenity=ice_cream']], [/\bbar\b|pub|adega/, ['amenity=bar', 'amenity=pub']], [/bebidas/, ['shop=alcohol', 'shop=beverages']],
  [/supermercado/, ['shop=supermarket']], [/mercearia|emp[oó]rio|conveni/, ['shop=convenience']], [/hortifruti/, ['shop=greengrocer']], [/a[cç]ougue/, ['shop=butcher']], [/peixaria/, ['shop=seafood']],
  [/roupas|moda|lingerie|brech[oó]/, ['shop=clothes', 'shop=boutique', 'shop=second_hand']], [/cal[cç]ados|sapataria/, ['shop=shoes']], [/joalheria|relojoaria|relojoeiro/, ['shop=jewelry', 'shop=watches']],
  [/presentes/, ['shop=gift']], [/papelaria|gr[aá]fica r[aá]pida/, ['shop=stationery', 'shop=copyshop']], [/livraria/, ['shop=books']], [/brinquedos/, ['shop=toys']],
  [/eletr[oô]nicos/, ['shop=electronics']], [/celular/, ['shop=mobile_phone']], [/inform[aá]tica/, ['shop=computer']], [/m[oó]veis|colch[aã]o/, ['shop=furniture', 'shop=bed']],
  [/decora[cç][aã]o|ilumina[cç][aã]o|cortina/, ['shop=interior_decoration', 'shop=lighting', 'shop=curtain']], [/floricultura/, ['shop=florist']],
  [/constru[cç][aã]o|tintas|pisos/, ['shop=hardware', 'shop=doityourself', 'shop=paint', 'shop=flooring']], [/vidra[cç]aria|vidros/, ['shop=glaziery', 'craft=glaziery']],
  [/marmoraria/, ['craft=stonemason']], [/instrumentos musicais/, ['shop=musical_instrument']], [/bicicleta/, ['shop=bicycle']], [/esportiv/, ['shop=sports']],
  [/oficina mec|auto el[eé]trica|funilaria|mec[aâ]nic/, ['shop=car_repair']], [/autope[cç]as/, ['shop=car_parts']], [/concession[aá]ria|carros usados/, ['shop=car']],
  [/pneus|borracharia/, ['shop=tyres']], [/lava-r[aá]pido|est[eé]tica automotiva/, ['amenity=car_wash']], [/autoescola/, ['amenity=driving_school']],
  [/motos/, ['shop=motorcycle']], [/locadora de ve/, ['amenity=car_rental']], [/combust[ií]vel|posto/, ['amenity=fuel']],
  [/hotel/, ['tourism=hotel']], [/pousada/, ['tourism=guest_house']], [/hostel/, ['tourism=hostel']], [/ag[eê]ncia de viagens|turismo/, ['shop=travel_agency']],
  [/imobili[aá]ria|corretor de im/, ['office=estate_agent']], [/advocacia|advogad/, ['office=lawyer']], [/contabilidade|contador/, ['office=accountant']],
  [/seguros/, ['office=insurance']], [/arquitet/, ['office=architect']], [/engenharia/, ['office=engineer']], [/construtora/, ['office=construction_company', 'craft=builder']],
  [/marketing|publicidade/, ['office=advertising_agency']], [/\bti\b|software|tecnologia/, ['office=it']], [/coworking/, ['amenity=coworking_space']],
  [/idiomas/, ['amenity=language_school']], [/escola de m[uú]sica/, ['amenity=music_school']], [/creche/, ['amenity=kindergarten']],
  [/faculdade/, ['amenity=university', 'amenity=college']], [/escola|col[eé]gio|curso/, ['amenity=school', 'amenity=college']],
  [/lavanderia/, ['shop=laundry', 'shop=dry_cleaning']], [/chaveiro/, ['shop=locksmith', 'craft=key_cutter']], [/costureira/, ['craft=tailor', 'shop=tailor']],
  [/eletricista/, ['craft=electrician']], [/encanador/, ['craft=plumber']], [/marcenaria/, ['craft=carpenter']], [/serralheria/, ['craft=metal_construction']],
  [/igreja/, ['amenity=place_of_worship']], [/funer[aá]ria/, ['shop=funeral_directors']], [/estacionamento/, ['amenity=parking']], [/fot[oó]graf/, ['craft=photographer', 'shop=photo']],
];
const MIRRORS = ["https://maps.mail.ru/osm/tools/overpass/api/interpreter", "https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter"];
const UA = { "User-Agent": "ClientProspect/1.0 (+https://clientprospect.vercel.app)" };

export async function osm(niche, city, state, max) {
  const t0 = Date.now(); // a função da Vercel tem 60 s no total
  let place;
  try {
    const g = await fetchWithTimeout("https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=br&q=" +
      encodeURIComponent(`${city}${state ? ", " + state : ""}, Brasil`), { headers: UA }, 9000);
    place = (await g.json())[0];
  } catch { throw new Error("O serviço de mapas demorou para encontrar a cidade. Tente de novo."); }
  if (!place) throw new Error("Cidade não encontrada. Confira o nome e a UF.");
  const [s, n, w, e] = place.boundingbox.map(Number);
  const bbox = `${s},${w},${n},${e}`;
  const low = niche.toLowerCase();
  const tags = [...new Set(TAGS.filter(([rx]) => rx.test(low)).flatMap(([, t]) => t))];
  const words = low.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w\s]/g, " ").split(/\s+/).filter(x => x.length > 3 && !/^(loja|empresa|servico|escola|clinica|centro)$/.test(x)).slice(0, 2);
  const rx = words.map(t => t.slice(0, Math.max(4, t.length - 1))).join("|");
  const parts = tags.map(t => { const [k, v] = t.split("="); return `nwr["${k}"="${v}"]["name"](${bbox});`; });
  if (rx) for (const k of ["shop", "amenity", "office", "craft", "healthcare"]) parts.push(`nwr["${k}"]["name"~"${rx}",i](${bbox});`);
  if (!parts.length) throw new Error("Não consegui interpretar esse nicho. Tente um nome mais comum, como \"Restaurante\" ou \"Clínica\".");
  const q = `[out:json][timeout:22];(${parts.join("")});out center tags ${Math.min(max * 3, 200)};`;

  let j = null, lastErr = "";
  for (const url of MIRRORS) {
    const left = 55000 - (Date.now() - t0);
    if (left < 8000) break;
    try {
      const r = await fetchWithTimeout(url, { method: "POST", headers: { ...UA, "Content-Type": "application/x-www-form-urlencoded" }, body: "data=" + encodeURIComponent(q) }, Math.min(24000, left));
      if (r.ok) { const txt = await r.text(); if (txt.trim().startsWith("{")) { j = JSON.parse(txt); break; } lastErr = "servidor com erro"; continue; }
      lastErr = "status " + r.status;
    } catch (err) { lastErr = err.name === "AbortError" ? "demorou demais" : err.message; }
  }
  if (!j) throw new Error("Os servidores de mapas gratuitos estão ocupados agora (" + lastErr + "). Tente de novo em 1 minuto ou com uma quantidade menor.");

  const seen = new Set(); const out = [];
  const els = (j.elements || []).filter(el => el.tags?.name).sort((a, b) => rank(b.tags) - rank(a.tags)); // quem tem telefone primeiro
  for (const el of els) {
    const t = el.tags; const key = t.name.toLowerCase(); if (seen.has(key)) continue; seen.add(key);
    const ph = phoneInfo(t.phone || t["contact:phone"] || t["contact:mobile"] || t.mobile);
    const wa = t["contact:whatsapp"] ? phoneInfo(t["contact:whatsapp"]).whatsapp || String(t["contact:whatsapp"]).replace(/\D/g, "") : ph.whatsapp;
    const addr = [t["addr:street"], t["addr:housenumber"], t["addr:suburb"], t["addr:city"] || city].filter(Boolean).join(", ");
    out.push({
      source: "osm", source_id: el.type + "/" + el.id, name: t.name, niche, city, state, address: addr,
      phone: ph.phone, whatsapp: wa, email: t.email || t["contact:email"] || "", website: t.website || t["contact:website"] || "",
      instagram: socialUrl(t["contact:instagram"] || t.instagram, "instagram"), facebook: socialUrl(t["contact:facebook"] || t.facebook, "facebook"), rating: null, reviews: null,
      maps_url: `https://www.openstreetmap.org/${el.type}/${el.id}`, category: t.shop || t.amenity || t.healthcare || t.office || t.craft || t.tourism || t.leisure || ""
    });
    if (out.length >= max) break;
  }
  return out;
}
const rank = t => (t["contact:instagram"] ? 1 : 0) + (t.phone || t["contact:phone"] ? 2 : 0) + (t.website || t["contact:website"] ? 1 : 0) + (t.email || t["contact:email"] ? 1 : 0);
