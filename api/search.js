import { body, requireUser, phoneInfo, fetchWithTimeout, usageOf, addUsage, PLANS, effectivePlan, socialUrl } from "./_lib.js";
import { plain, dddOf, dddOk, split } from "./_phones.js";

// Busca empresas por nicho e cidade.
// Padrão: OpenStreetMap + CNPJ público da Receita Federal, via Minha Receita (100% grátis). Opcional: Google Places, se houver GOOGLE_PLACES_API_KEY.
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
    const month = baseMonth();
    const results = useGoogle ? await google(niche, city, state, max) : await free(niche, city, state, max);
    if (results.length) await addUsage(user.id, results.length);
    res.json({ source: useGoogle ? "google" : "free", base: useGoogle ? "" : await month, results, usage: { used: used + results.length, limit: cap } });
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
  [/confec[cç]|roupa.*f[aá]brica|f[aá]brica.*roupa/, ['craft=dressmaker', 'craft=tailor', 'industrial=clothing', 'industrial=textile']],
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

async function osm(niche, city, state, max) {
  const t0 = Date.now(); // a função da Vercel tem 60 s no total
  let place;
  try {
    const g = await fetchWithTimeout("https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=br&q=" +
      encodeURIComponent(`${city}${state ? ", " + state : ""}, Brasil`), { headers: UA }, 9000);
    // "São Paulo" também é estado: a caixa do estado traria empresas de outras cidades
    const found = await g.json();
    place = found.find(x => /^(city|town|village|municipality)$/.test(x.addresstype)) || found.find(x => x.addresstype !== "state" && x.addresstype !== "country");
  } catch { throw new Error("O serviço de mapas demorou para encontrar a cidade. Tente de novo."); }
  if (!place) throw new Error("Cidade não encontrada. Confira o nome e a UF.");
  const [s, n, w, e] = place.boundingbox.map(Number);
  const bbox = `${s},${w},${n},${e}`;
  const low = niche.toLowerCase();
  const tags = [...new Set(TAGS.filter(([rx]) => rx.test(low)).flatMap(([, t]) => t))];
  const words = low.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w\s]/g, " ").split(/\s+/).filter(x => x.length > 3 && !/^(loja|empresa|servico|escola|clinica|centro)$/.test(x)).slice(0, 2);
  // "Confecção" precisa achar "Confecções": usa só o começo da palavra, sem o "ç"
  const rx = words.map(t => /^confecc/.test(t) ? "confec" : t.slice(0, Math.max(4, t.length - 1))).join("|");
  const parts = tags.map(t => { const [k, v] = t.split("="); return `nwr["${k}"="${v}"]["name"](${bbox});`; });
  if (rx) for (const k of ["shop", "amenity", "office", "craft", "healthcare", ...(/confec/.test(rx) ? ["industrial", "man_made"] : [])]) parts.push(`nwr["${k}"]["name"~"${rx}",i](${bbox});`);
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
    if (t["addr:city"] && plain(t["addr:city"]) !== plain(city)) continue; // a área do mapa pega um pedaço das cidades vizinhas
    const ph = phoneInfo(split(t.phone || t["contact:phone"] || t["contact:mobile"] || t.mobile).filter(n => dddOk(n, city, state)).join("; "));
    const wa = t["contact:whatsapp"] && dddOk(t["contact:whatsapp"], city, state) ? phoneInfo(t["contact:whatsapp"]).whatsapp || String(t["contact:whatsapp"]).replace(/\D/g, "") : ph.whatsapp;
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

/* ---------- Receita Federal (dados públicos de CNPJ, pela API aberta minhareceita.org) ---------- */
// Nicho -> atividade principal (CNAE). Só entram empresas ativas, com telefone e que não são pessoa física (empresário individual/MEI).
const CNAES = [
  [/confec[cç]|fac[cç][aã]o|f[aá]brica.*roupa|uniforme|fardamento/, [1412601, 1412602, 1412603, 1411801, 1413401]], [/atacad.*roupa|roupa.*atacad/, [4642701]],
  [/roupa|moda|lingerie/, [4781400]], [/cal[cç]ado|sapataria/, [4782201]], [/administradora de cond|administra[cç][aã]o de cond/, [6822600]], [/condom[ií]nio|s[ií]ndico/, [8112500]],
  [/imobili[aá]ria|corretor de im/, [6821801, 6821802]], [/contabil|contador/, [6920601]], [/advoca|advogad/, [6911701]], [/marketing|publicidade/, [7311400, 7319003, 7319004]],
  [/construtora/, [4120400]], [/engenharia/, [7112000]], [/arquitet/, [7111100]], [/seguros/, [6622300]], [/software|\bti\b|tecnologia/, [6201501, 6202300, 6204000]],
  [/restaurante/, [5611201]], [/pizzaria|lanchonete|hamburgueria/, [5611203]], [/padaria/, [4721102, 1091102]], [/supermercado/, [4711302]], [/mercearia/, [4712100]],
  [/farm[aá]cia/, [4771701]], [/pet ?shop/, [4789004]], [/veterin/, [7500100]], [/odonto|dentista|ortodont/, [8630504]], [/cl[ií]nica m[eé]dica|m[eé]dic/, [8630503]],
  [/academia|crossfit/, [9313100]], [/barbearia|sal[aã]o|cabeleire/, [9602501]], [/est[eé]tica(?! auto)/, [9602502]], [/[oó]tica/, [4774100]], [/papelaria/, [4761003]], [/gr[aá]fica/, [1813099]],
  [/hotel/, [5510801]], [/ag[eê]ncia de viagens|turismo/, [7911200]], [/idiomas/, [8593700]], [/profissionalizante/, [8599604]], [/faculdade/, [8531700, 8532500]], [/autoescola/, [8599601]],
  [/escola particular|^escola$|col[eé]gio/, [8512100, 8513900, 8520100]], [/oficina mec|mec[aâ]nica/, [4520001]], [/autope[cç]as/, [4530703]], [/vidra[cç]aria|vidros/, [4743100]],
  [/f[aá]brica de m[oó]veis/, [3101200]], [/^(loja de )?m[oó]veis/, [4754701]], [/transportadora/, [4930202]], [/material.*constru|materiais.*constru/, [4744099]], [/lavanderia/, [9601701]],
];
const title = t => String(t || "").toLowerCase().replace(/(^|[\s.\-/&(])([a-zà-ú])/g, (_, a, b) => a + b.toUpperCase()).replace(/\bLtda\b/g, "LTDA").replace(/ (De|Da|Do|Das|Dos|E) (?=\S)/g, m => m.toLowerCase());

async function cityCode(city, state) {
  const uf = String(state || "").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(uf)) return null;
  for (const [url, id] of [[`https://servicodados.ibge.gov.br/api/v1/localidades/estados/${uf}/municipios`, "id"], [`https://brasilapi.com.br/api/ibge/municipios/v1/${uf}`, "codigo_ibge"]]) {
    try {
      const r = await fetchWithTimeout(url, { headers: UA }, 7000); if (!r.ok) continue;
      const m = (await r.json()).find(x => plain(x.nome) === plain(city)); return m ? String(m[id]) : null;
    } catch {}
  }
  return null;
}
// O cadastro antigo guarda celular sem o nono dígito: 8191316066 -> (81) 99131-6066
function cnpjPhone(raw) {
  const d = String(raw || "").replace(/\D/g, "").replace(/^0+/, "");
  if (d.length < 10 || d.length > 11 || /^(\d)\1+$/.test(d.slice(2))) return "";
  const n = d.length === 10 && /[6-9]/.test(d[2]) ? "9" + d.slice(2) : d.slice(2);
  return `(${d.slice(0, 2)}) ${n.slice(0, -4)}-${n.slice(-4)}`;
}
async function receita(niche, city, state, max, skip) {
  const codes = (CNAES.find(([rx]) => rx.test(niche.toLowerCase())) || [])[1];
  if (!codes) return null;
  const t0 = Date.now(), left = () => 40000 - (Date.now() - t0);
  const mun = await cityCode(city, state);
  if (!mun) return null;
  const base = `https://minhareceita.org/?municipio=${mun}&cnae_fiscal=${codes.join(",")}&limit=1000`;
  const all = []; let cursor = "", out = [];
  for (let page = 0; page < 6 && out.length < max && left() > 3000; page++) {
    let j;
    try { j = await receitaPage(base + (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""), left); }
    catch (e) { if (out.length) break; throw e; }
    all.push(...(j.data || []));
    out = pick(all, niche, city, state, max, skip);
    cursor = j.cursor; if (!cursor) break;
  }
  return out;
}
// Escolhe as empresas com telefone confiável. Ficam de fora: DDD de outra região e telefone repetido em empresas de donos diferentes (contador)
export function pick(all, niche, city, state, max, skip = new Set()) {
  const nums = c => [...new Set([c.ddd_telefone_1, c.ddd_telefone_2].map(cnpjPhone).filter(Boolean))];
  const users = new Map(), ddds = {}; let total = 0;
  for (const c of all) for (const n of nums(c)) {
    if (!users.has(n)) users.set(n, []);
    users.get(n).push(c); ddds[dddOf(n)] = (ddds[dddOf(n)] || 0) + 1; total++;
  }
  const owners = c => (c.qsa || []).map(s => plain(s.nome_socio)).filter(Boolean);
  const same = (a, b) => a.cnpj.slice(0, 8) === b.cnpj.slice(0, 8) || owners(a).some(o => owners(b).includes(o));
  // com muitas empresas na amostra, o DDD raro também é de fora (ex.: Santos numa busca em Campinas)
  const local = n => dddOk(n, city, state) && (total < 50 || ddds[dddOf(n)] / total >= 0.05);
  const good = (c, n) => local(n) && users.get(n).every(o => same(c, o));
  const year = c => Number(String(c.data_inicio_atividade || "").slice(0, 4)) || 0, recent = new Date().getFullYear() - 6;
  const out = [], phones = new Set();
  // cadastro mais novo primeiro: telefone antigo costuma já ser de outra pessoa
  for (const c of [...all].sort((a, b) => (year(b) >= recent) - (year(a) >= recent))) {
    if (c.situacao_cadastral !== 2 || c.codigo_natureza_juridica === 2135 || c.opcao_pelo_mei === true || skip.has(c.cnpj)) continue;
    const phone = nums(c).filter(n => good(c, n)).join("; ");
    if (!phone || phones.has(phone)) continue; phones.add(phone);
    const ph = phoneInfo(phone);
    out.push({
      source: "receita", source_id: c.cnpj, name: title(c.nome_fantasia || c.razao_social), niche, city, state,
      address: title([[c.descricao_tipo_de_logradouro, c.logradouro].filter(Boolean).join(" "), c.numero, c.bairro, c.municipio].filter(Boolean).join(", ")),
      phone: ph.phone, whatsapp: ph.whatsapp, email: "", website: "", instagram: "", facebook: "", rating: null, reviews: null,
      maps_url: "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(`${c.nome_fantasia || c.razao_social} ${city} ${state}`), category: c.cnae_fiscal_descricao || ""
    });
    if (out.length >= max) break;
  }
  return out;
}
// Mês da base da Receita ("2026-12"), para avisar se ficar defasada
export async function baseMonth() {
  try { const r = await fetchWithTimeout("https://minhareceita.org/updated", { headers: UA }, 5000); const m = (await r.json()).message; return /^\d{4}-\d{2}/.test(m) ? m.slice(0, 7) : ""; }
  catch { return ""; }
}
// Busca grande vira tarefa em segundo plano (202): espera o tempo que a API pedir
async function receitaPage(url, left) {
  let r = await fetchWithTimeout(url, { headers: UA }, Math.min(25000, left()));
  while (r.status === 202) {
    const { job } = await r.json(), wait = Math.max(1, Math.min(10, Number(r.headers.get("retry-after")) || 2)) * 1000;
    if (!job || left() < wait + 3000) throw new Error("A base da Receita demorou para responder.");
    await new Promise(k => setTimeout(k, wait));
    r = await fetchWithTimeout("https://minhareceita.org/?job=" + encodeURIComponent(job), { headers: UA }, Math.min(25000, left()));
  }
  if (!r.ok) throw new Error("A base da Receita respondeu " + r.status + ".");
  return r.json();
}

// Junta as duas fontes grátis: se uma cair, a outra responde. "skip" = CNPJs que já estão na lista
export async function free(niche, city, state, max, skip = new Set()) {
  const map = osm(niche, city, state, max).then(v => ({ v }), e => ({ e }));
  const reg = await receita(niche, city, state, max, skip).then(v => ({ v }), e => ({ e }));
  const m = reg.v?.length ? await Promise.race([map, new Promise(k => setTimeout(() => k({ v: [] }), 8000))]) : await map;
  if (!m.v && !reg.v) throw m.e;
  const seen = new Set(), out = [];
  const usable = r => r.whatsapp ? 2 : r.phone || r.email || r.website ? 1 : 0;
  for (const r of [...(m.v || []), ...(reg.v || [])].sort((a, b) => usable(b) - usable(a))) {
    const keys = [plain(r.name), r.phone && r.phone.replace(/\D/g, "").slice(-8)].filter(Boolean);
    if (keys.some(k => seen.has(k))) continue; keys.forEach(k => seen.add(k)); out.push(r);
    if (out.length >= max) break;
  }
  return out;
}
