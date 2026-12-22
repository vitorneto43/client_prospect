/* Client Prospect — aplicativo (login, prospecção, CRM, clientes, painel, plano) */
(async () => {
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const brl = n => (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
  const fmtDate = d => d ? new Date(d).toLocaleDateString("pt-BR") : "—";
  const dateOnly = d => d ? String(d).slice(0, 10) : "";
  const todayISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const toast = (t, ms = 3200) => { const e = $("#toast"); e.textContent = t; e.hidden = false; clearTimeout(e._t); e._t = setTimeout(() => e.hidden = true, ms); };
  const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} } };

  const STAGES = [["novo", "Novo"], ["contatado", "Contatado"], ["negociando", "Negociando"], ["proposta", "Proposta enviada"], ["ganho", "Ganho"], ["perdido", "Perdido"]];
  const STAGE_NAME = Object.fromEntries(STAGES);
  const ACT = { nota: "Anotação", ligacao: "Ligação", whatsapp: "WhatsApp", email: "E-mail", instagram: "Instagram", reuniao: "Reunião", venda: "Venda", etapa: "Mudança de etapa", cliente: "Virou cliente" };
  const UFS = "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ");
  const PLANS = [
    { id: "free", name: "Grátis", price: "R$ 0", items: ["50 empresas por mês", "CRM, painel e Excel", "Mensagens sugeridas"] },
    { id: "pro", name: "Pro", price: "R$ 97", items: ["2.000 empresas por mês", "Busca de e-mail e WhatsApp nos sites", "Suporte por WhatsApp"] },
    { id: "empresa", name: "Empresa", price: "R$ 297", items: ["10.000 empresas por mês", "Tudo do Pro", "Suporte prioritário"] }
  ];

  let cfg = {};
  try { cfg = await (await fetch("/api/config")).json(); } catch {}
  const S = { token: store.get("cp_token"), user: null, usage: null, leads: [], acts: [], alerts: {}, results: [], variant: 0 };

  async function api(path, payload, method = payload ? "POST" : "GET") {
    const r = await fetch(path, { method, headers: { "Content-Type": "application/json", ...(S.token ? { Authorization: "Bearer " + S.token } : {}) }, body: payload ? JSON.stringify(payload) : undefined });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 && S.user) { logout(); throw new Error(j.error || "Sessão expirada."); }
    if (!r.ok) { const e = new Error(j.error || "Erro " + r.status); e.upgrade = j.upgrade; throw e; }
    return j;
  }
  const busy = (btn, on, label) => { if (!btn) return; btn.disabled = on; if (label) { btn.dataset.l ??= btn.textContent; btn.textContent = on ? label : btn.dataset.l; } };

  /* ---------- acesso ---------- */
  function showAuthMsg(t, bad = false) { const m = $("#auth-msg"); m.textContent = t; m.className = "msg" + (bad ? " bad" : " ok"); m.hidden = !t; }
  function authView(v) { $("#auth").hidden = false; $("#app").hidden = true; $$("#auth form").forEach(f => f.hidden = f.dataset.view !== v); showAuthMsg(""); }
  function signedIn(j) { S.token = j.token; store.set("cp_token", j.token); S.user = j.user; history.replaceState(null, "", "#painel"); start(); }
  function logout() { S.token = null; S.user = null; S.leads = []; S.acts = []; store.set("cp_token", null); history.replaceState(null, "", "#login"); route(); }

  $("#f-login").onsubmit = async e => {
    e.preventDefault(); const b = e.submitter; busy(b, true, "Entrando…");
    try { signedIn(await api("/api/auth", { action: "login", email: $("#l-email").value, password: $("#l-pass").value })); }
    catch (err) { showAuthMsg(err.message, true); } finally { busy(b, false, "x"); }
  };
  $("#f-signup").onsubmit = async e => {
    e.preventDefault(); const b = e.submitter; busy(b, true, "Criando…");
    try { signedIn(await api("/api/auth", { action: "signup", name: $("#s-name").value, company: $("#s-company").value, email: $("#s-email").value, password: $("#s-pass").value })); toast("Conta criada! Bem-vindo ao Client Prospect."); }
    catch (err) { showAuthMsg(err.message, true); } finally { busy(b, false, "x"); }
  };
  $("#f-forgot").onsubmit = async e => {
    e.preventDefault(); const b = e.submitter; busy(b, true, "Enviando…");
    try { await api("/api/auth", { action: "forgot", email: $("#r-email").value }); showAuthMsg("Se o e-mail tiver conta, o link chega em instantes. Confira também o spam."); }
    catch (err) { showAuthMsg(err.message, true); } finally { busy(b, false, "x"); }
  };
  $("#f-reset").onsubmit = async e => {
    e.preventDefault(); const b = e.submitter; busy(b, true, "Salvando…");
    const t = new URLSearchParams(location.hash.split("?")[1] || "").get("t");
    try { signedIn(await api("/api/auth", { action: "reset", token: t, password: $("#n-pass").value })); toast("Senha alterada!"); }
    catch (err) { showAuthMsg(err.message, true); } finally { busy(b, false, "x"); }
  };
  $("#logout").onclick = logout;

  /* ---------- rotas ---------- */
  const AUTH_VIEWS = ["login", "cadastro", "esqueci"], PAGES = ["painel", "prospectar", "crm", "clientes", "plano", "config"];
  function route() {
    const h = location.hash.replace("#", "").split("?")[0] || "painel";
    if (h === "nova-senha") return authView("nova-senha");
    if (!S.user) return authView(AUTH_VIEWS.includes(h) ? h : "login");
    const v = PAGES.includes(h) ? h : "painel";
    $("#auth").hidden = true; $("#app").hidden = false;
    $$("[data-page]").forEach(s => s.hidden = s.dataset.page !== v);
    $$("#nav a").forEach(a => a.classList.toggle("on", a.dataset.v === v));
    ({ painel: renderDash, crm: renderBoard, clientes: renderClients, config: renderConfig, plano: renderPlan, prospectar: () => {} })[v]();
    window.scrollTo(0, 0);
  }
  addEventListener("hashchange", route);

  async function start() {
    if (!S.token || location.hash.startsWith("#nova-senha")) return route();
    try {
      const [d, me] = await Promise.all([api("/api/data"), api("/api/auth")]);
      S.user = d.user; S.leads = d.leads; S.acts = d.acts; S.alerts = d.alerts || {}; S.usage = me.usage;
    } catch (e) {
      if (!S.user) { store.set("cp_token", null); S.token = null; authView("login"); showAuthMsg(e.message, true); return; }
    }
    $("#me-name").textContent = S.user.name || S.user.email;
    showUsage();
    if (!location.hash || AUTH_VIEWS.includes(location.hash.slice(1))) history.replaceState(null, "", "#painel");
    route();
  }
  function showUsage() { if (S.usage) $("#me-usage").textContent = `${S.usage.used}/${S.usage.limit} empresas no mês`; }

const igHandle = u => { const m = /instagram\.com\/([^/?#]+)/i.exec(u || ""); return m ? "@" + m[1] : (u || ""); };
  /* ---------- painel ---------- */
  const salesOf = id => S.acts.filter(a => a.lead_id === id && a.type === "venda").reduce((s, a) => s + (Number(a.amount) || 0), 0);
  function renderDash() {
    const L = S.leads, total = L.length;
    const contacted = L.filter(l => l.stage !== "novo").length;
    const nego = L.filter(l => ["negociando", "proposta"].includes(l.stage)).length;
    const clients = L.filter(l => l.is_client).length;
    const sales = S.acts.filter(a => a.type === "venda").reduce((s, a) => s + (Number(a.amount) || 0), 0);
    const conv = contacted ? Math.round(clients / contacted * 100) : 0;
    $("#kpis").innerHTML = [["Empresas no CRM", total], ["Contatadas", contacted], ["Em negociação", nego], ["Clientes", clients], ["Conversão", conv + "%"], ["Vendas", brl(sales), "hl"]]
      .map(([k, v, c]) => `<div class="kpi ${c || ""}"><span>${k}</span><strong>${esc(v)}</strong></div>`).join("");
    $("#dash-sub").textContent = total ? `${clients} cliente${clients === 1 ? "" : "s"} conquistado${clients === 1 ? "" : "s"} de ${total} empresas prospectadas.` : "Comece buscando empresas em Prospectar.";
    const counts = STAGES.map(([k, n]) => [n, L.filter(l => l.stage === k).length]); const mx = Math.max(1, ...counts.map(c => c[1]));
    $("#funnel").innerHTML = counts.map(([n, c]) => `<div class="bar"><span>${n}</span><i style="width:${c / mx * 100}%"></i><b>${c}</b></div>`).join("");
    const byNiche = {};
    L.filter(l => l.is_client).forEach(l => { const k = l.niche || "Sem nicho"; byNiche[k] = (byNiche[k] || 0) + salesOf(l.id); });
    const top = Object.entries(byNiche).sort((a, b) => b[1] - a[1]).slice(0, 6); const m2 = Math.max(1, ...top.map(t => t[1]));
    $("#niches-chart").innerHTML = top.length ? top.map(([n, v]) => `<div class="bar"><span title="${esc(n)}">${esc(n.length > 16 ? n.slice(0, 15) + "…" : n)}</span><i style="width:${v / m2 * 100}%"></i><b>${v ? brl(v) : "—"}</b></div>`).join("") : `<div class="empty">Quando você registrar vendas, os nichos campeões aparecem aqui.</div>`;
    const next = L.filter(l => l.next_action && !["ganho", "perdido"].includes(l.stage)).sort((a, b) => dateOnly(a.next_action).localeCompare(dateOnly(b.next_action))).slice(0, 6);
    $("#next-actions").innerHTML = next.length ? next.map(l => `<button class="item" data-open="${l.id}"><span><strong>${esc(l.name)}</strong><br><small>${STAGE_NAME[l.stage]}</small></span><small${dateOnly(l.next_action) <= todayISO() ? ' style="color:var(--bad);font-weight:700"' : ""}>${fmtDate(dateOnly(l.next_action) + "T12:00")}</small></button>`).join("") : `<div class="empty">Defina a próxima ação nas fichas do CRM para não esquecer nenhum retorno.</div>`;
    const byId = Object.fromEntries(L.map(l => [l.id, l]));
    const rec = S.acts.slice(0, 8);
    $("#recent").innerHTML = rec.length ? rec.map(a => `<button class="item" data-open="${a.lead_id}"><span><strong>${esc(ACT[a.type] || a.type)}</strong> · ${esc(byId[a.lead_id]?.name || "")}<br><small>${esc((a.content || "").slice(0, 80))}${a.amount ? " · " + brl(a.amount) : ""}</small></span><small>${fmtDate(a.created_at)}</small></button>`).join("") : `<div class="empty">Nenhuma atividade ainda.</div>`;
  }
  document.addEventListener("click", e => { const b = e.target.closest("[data-open]"); if (b) openLead(b.dataset.open); });

  /* ---------- prospecção ---------- */
  const allNiches = () => NICHES.map(([n]) => `<option value="${esc(n)}">`).join("");
  $("#q-uf").innerHTML = `<option value="">—</option>` + UFS.map(u => `<option>${u}</option>`).join("");
  $("#niche-list").innerHTML = allNiches();
  const groups = [...new Set(NICHES.map(n => n[1]))];
  $("#niche-groups").innerHTML = groups.map(g => `<button class="chip" type="button" data-g="${esc(g)}">${esc(g)} (${NICHES.filter(n => n[1] === g).length})</button>`).join("");
  $("#niche-groups").onclick = e => {
    const g = e.target.closest("[data-g]")?.dataset.g; if (!g) return;
    $("#niche-list").innerHTML = NICHES.filter(n => n[1] === g).map(([n]) => `<option value="${esc(n)}">`).join("");
    $("#q-niche").value = ""; $("#q-niche").focus(); toast(`Nichos de ${g}: toque no campo Nicho para ver a lista.`);
  };
  $("#q-niche").addEventListener("blur", () => setTimeout(() => $("#niche-list").innerHTML = allNiches(), 300));
  try { const last = JSON.parse(store.get("cp_last") || "{}"); if (last.city) { $("#q-city").value = last.city; $("#q-uf").value = last.uf || ""; } } catch {}

  function searchMsg(t, bad = false, html = false) { const m = $("#search-msg"); m[html ? "innerHTML" : "textContent"] = t; m.className = "msg" + (bad ? " bad" : ""); m.hidden = !t; }
  $("#f-search").onsubmit = async e => {
    e.preventDefault();
    const niche = $("#q-niche").value.trim(), city = $("#q-city").value.trim(), state = $("#q-uf").value;
    store.set("cp_last", JSON.stringify({ city, uf: state }));
    busy($("#b-search"), true, "Buscando…"); searchMsg(`Procurando "${niche}" em ${city}…`);
    try {
      const r = await api("/api/search", { niche, city, state, limit: +$("#q-limit").value, source: $("#q-source").value });
      const saved = new Set(S.leads.map(l => l.source + "|" + l.source_id));
      S.results = r.results.map(x => ({ ...x, _saved: saved.has(x.source + "|" + x.source_id), _sel: !saved.has(x.source + "|" + x.source_id) }));
      if (r.usage) { S.usage = r.usage; showUsage(); }
      searchMsg(S.results.length ? "" : "Nenhuma empresa encontrada. Tente um nicho mais amplo (ex.: \"Clínica\" em vez de \"Clínica de reabilitação\") ou uma cidade vizinha.");
      $("#res-count").dataset.base = r.base || "";
      renderResults(r.source);
    } catch (err) { err.upgrade ? searchMsg(esc(err.message) + ' <a href="#plano">Ver planos</a>', true, true) : searchMsg(err.message, true); }
    busy($("#b-search"), false, "x");
  };
  function renderResults(source) {
    $("#results-card").hidden = !S.results.length;
    if (source) $("#res-count").dataset.src = source;
    const src = $("#res-count").dataset.src;
    $("#res-count").textContent = `${S.results.length} empresas encontradas${src ? " · fonte: " + (src === "google" ? "Google" : "OpenStreetMap e Receita Federal") : ""}`;
    const base = $("#res-count").dataset.base, [by, bm] = (base || "").split("-").map(Number), old = base && (new Date().getFullYear() - by) * 12 + new Date().getMonth() + 1 - bm > 2;
    $("#res-note").textContent = src === "google" ? "" : (base ? `Base da Receita: ${String(bm).padStart(2, "0")}/${by}${old ? " (defasada)" : ""}. ` : "") + "O telefone do CNPJ é informado pela própria empresa e pode ter mudado. Confirme o nome antes de oferecer.";
    $("#res-table tbody").innerHTML = S.results.map((r, i) => `<tr>
      <td><input type="checkbox" data-i="${i}" ${r._sel ? "checked" : ""} ${r._saved ? "disabled title='Já está no CRM'" : ""} aria-label="Selecionar ${esc(r.name)}"></td>
      <td><strong>${esc(r.name)}</strong><small>${esc(r.category || r.niche)}${r._saved ? " · <span class='ok'>já no CRM</span>" : ""}</small>${r.website ? `<small><a href="${esc(r.website)}" target="_blank" rel="noreferrer">site</a></small>` : ""}</td>
      <td>${r.phone ? `<a href="tel:${esc(r.phone.replace(/[^\d+]/g, ""))}">${esc(r.phone)}</a>` : "—"}</td>
      <td>${r.whatsapp ? `<a class="wa" href="https://wa.me/${esc(r.whatsapp)}" target="_blank" rel="noreferrer">WhatsApp</a>` : "—"}</td>
      <td>${r.email ? esc(r.email) : (r._enriching ? "buscando…" : "—")}</td>
      <td>${r.instagram ? `<a class="ig" href="${esc(r.instagram)}" target="_blank" rel="noreferrer">${esc(igHandle(r.instagram))}</a>` : (r._enriching ? "buscando…" : "—")}</td>
      <td><small>${esc(r.address || "—")}</small></td>
      <td>${r.rating ? `${esc(r.rating)} ★<small>${esc(r.reviews || 0)} aval.</small>` : "—"}</td></tr>`).join("");
    const sel = S.results.filter(r => r._sel && !r._saved).length;
    $("#b-save").textContent = `Salvar ${sel} no CRM`; $("#b-save").disabled = !sel;
    $("#chk-all").checked = !!sel && sel === S.results.filter(r => !r._saved).length;
  }
  $("#res-table").addEventListener("change", e => { const i = e.target.dataset.i; if (i != null) { S.results[i]._sel = e.target.checked; renderResults(); } });
  $("#chk-all").onchange = e => { S.results.forEach(r => { if (!r._saved) r._sel = e.target.checked; }); renderResults(); };

  $("#b-enrich").onclick = async () => {
    const todo = S.results.filter(r => r.website && (!r.email || !r.whatsapp || !r.instagram));
    if (!todo.length) return toast("Nenhuma empresa com site para completar.");
    busy($("#b-enrich"), true, `Visitando ${todo.length} sites…`);
    let done = 0;
    const work = async r => {
      r._enriching = true;
      try { const x = await api("/api/enrich", { url: r.website }); r.email ||= x.email; r.whatsapp ||= x.whatsapp; r.instagram ||= x.instagram; r.facebook ||= x.facebook; } catch {}
      r._enriching = false; done++; $("#b-enrich").textContent = `Buscando contatos… ${done}/${todo.length}`; renderResults();
    };
    const queue = [...todo]; await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) await work(queue.shift()); }));
    busy($("#b-enrich"), false, "x");
    toast(`Pronto: ${todo.filter(r => r.email).length} e-mails, ${todo.filter(r => r.whatsapp).length} WhatsApps e ${todo.filter(r => r.instagram).length} Instagrams encontrados.`);
  };

  $("#b-save").onclick = async () => {
    const rows = S.results.filter(r => r._sel && !r._saved).map(({ _sel, _saved, _enriching, category, ...r }) => r);
    busy($("#b-save"), true, "Salvando…");
    try {
      const { leads } = await api("/api/data", { action: "saveLeads", leads: rows });
      // já calcula a nota de potencial e a mensagem sugerida de cada empresa
      for (const l of leads) { const p = { score: Assistant.score(l), message: Assistant.message(l, S.user, "whatsapp") }; Object.assign(l, p); api("/api/data", { action: "updateLead", id: l.id, patch: p }).catch(() => {}); }
      S.leads = [...leads, ...S.leads];
      S.results.forEach(r => { if (r._sel) { r._saved = true; r._sel = false; } });
      renderResults(); toast(`${leads.length} empresas salvas no CRM.`);
    } catch (err) { toast("Erro ao salvar: " + err.message, 6000); busy($("#b-save"), false); }
  };

  /* ---------- Excel ---------- */
  function excel(rows, name) {
    if (!window.XLSX) return toast("A planilha ainda está carregando, tente de novo.");
    if (!rows.length) return toast("Nada para exportar.");
    const ws = XLSX.utils.json_to_sheet(rows); const wb = XLSX.utils.book_new();
    ws["!cols"] = Object.keys(rows[0]).map(k => ({ wch: Math.min(45, Math.max(10, k.length + 2, ...rows.slice(0, 200).map(r => String(r[k] ?? "").length))) }));
    XLSX.utils.book_append_sheet(wb, ws, "Empresas"); XLSX.writeFile(wb, `${name}-${todayISO()}.xlsx`);
  }
  const leadRow = l => ({ Empresa: l.name, Nicho: l.niche, Cidade: l.city, UF: l.state, Endereço: l.address, Telefone: l.phone, WhatsApp: l.whatsapp, "E-mail": l.email, Site: l.website, Instagram: l.instagram, "Nota Google": l.rating, Avaliações: l.reviews,
    ...(l.stage ? { Etapa: STAGE_NAME[l.stage], "Nota de potencial": l.score, Cliente: l.is_client ? "Sim" : "Não", "Total vendido": salesOf(l.id) } : {}), Mapa: l.maps_url });
  $("#b-xls-res").onclick = () => excel(S.results.map(leadRow), "prospeccao-" + ($("#q-niche").value || "empresas").toLowerCase().replace(/\s+/g, "-"));
  $("#b-xls-crm").onclick = () => excel(filteredLeads().map(leadRow), "crm");
  $("#b-xls-cli").onclick = () => excel(S.leads.filter(l => l.is_client).map(leadRow), "clientes");

  /* ---------- CRM (quadro) ---------- */
  const filteredLeads = () => { const q = $("#crm-q").value.trim().toLowerCase(); return q ? S.leads.filter(l => [l.name, l.niche, l.city, l.email, l.phone].join(" ").toLowerCase().includes(q)) : S.leads; };
  $("#crm-q").oninput = () => renderBoard();
  function renderBoard() {
    const L = filteredLeads();
    $("#board").innerHTML = STAGES.map(([k, n]) => {
      const items = L.filter(l => l.stage === k); const sum = items.reduce((s, l) => s + (Number(l.value) || 0), 0);
      return `<div class="col" data-stage="${k}"><h3>${n} <span>${items.length}${sum ? " · " + brl(sum) : ""}</span></h3>
        ${items.slice(0, 200).map(l => `<button class="cardlead" draggable="true" data-id="${l.id}"><strong>${esc(l.name)}</strong>
          <small>${esc(l.niche || "")}${l.city ? " · " + esc(l.city) : ""}</small>
          <span class="meta">${S.alerts[l.id] ? `<small style="color:var(--bad)">⚠️ conferir telefone</small>` : ""}${l.score != null ? `<span class="score">${l.score}</span>` : ""}${l.whatsapp ? `<small class="ok">WhatsApp</small>` : ""}${l.email ? "<small>e-mail</small>" : ""}${l.instagram ? `<small class="igt">Instagram</small>` : ""}${l.is_client ? `<small class="ok">cliente</small>` : ""}${Number(l.value) ? `<small>${brl(l.value)}</small>` : ""}</span></button>`).join("")}
        ${items.length > 200 ? `<div class="empty">+${items.length - 200}: use a busca</div>` : ""}${!items.length ? `<div class="empty">Vazio</div>` : ""}</div>`;
    }).join("");
  }
  const board = $("#board");
  board.addEventListener("click", e => { const c = e.target.closest(".cardlead"); if (c) openLead(c.dataset.id); });
  board.addEventListener("dragstart", e => { const c = e.target.closest(".cardlead"); if (c) e.dataTransfer.setData("text/plain", c.dataset.id); });
  board.addEventListener("dragover", e => { const col = e.target.closest(".col"); if (col) { e.preventDefault(); col.classList.add("over"); } });
  board.addEventListener("dragleave", e => e.target.closest(".col")?.classList.remove("over"));
  board.addEventListener("drop", async e => { const col = e.target.closest(".col"); if (!col) return; e.preventDefault(); col.classList.remove("over"); await setStage(e.dataTransfer.getData("text/plain"), col.dataset.stage); renderBoard(); });

  async function updateLead(id, patch) {
    try { const { lead } = await api("/api/data", { action: "updateLead", id, patch }); S.leads = S.leads.map(l => l.id === id ? lead : l); return lead; }
    catch (e) { toast("Erro: " + e.message, 5000); return null; }
  }
  async function addAct(lead_id, type, content, amount = null) {
    try { const { act } = await api("/api/data", { action: "addAct", lead_id, type, content, amount }); S.acts.unshift(act); return act; }
    catch (e) { toast("Erro: " + e.message, 5000); return null; }
  }
  async function setStage(id, stage) {
    const l = S.leads.find(x => x.id === id); if (!l || l.stage === stage) return;
    if (await updateLead(id, { stage })) await addAct(id, "etapa", `${STAGE_NAME[l.stage]} → ${STAGE_NAME[stage]}`);
  }

  /* ---------- ficha da empresa ---------- */
  let openId = null;
  function closeDrawer() { $("#drawer").hidden = true; openId = null; const v = location.hash.slice(1); if (v === "crm") renderBoard(); else if (v === "clientes") renderClients(); else if (v === "painel" || !v) renderDash(); }
  $("#drawer").addEventListener("click", e => { if (e.target.closest("[data-close]")) closeDrawer(); });
  addEventListener("keydown", e => { if (e.key === "Escape" && openId) closeDrawer(); });
  function openLead(id) { openId = id; S.variant = 0; $("#drawer").hidden = false; renderLead(); }

  function renderLead() {
    const l = S.leads.find(x => x.id === openId); if (!l) return closeDrawer();
    $("#d-name").textContent = l.name;
    $("#d-sub").textContent = [l.niche, l.city && (l.city + (l.state ? "/" + l.state : "")), l.is_client ? "Cliente desde " + fmtDate(l.client_since) : STAGE_NAME[l.stage]].filter(Boolean).join(" · ");
    const msg = l.message || "";
    const waMsg = msg.startsWith("Assunto:") ? "" : msg;
    const wa = l.whatsapp ? `https://wa.me/${l.whatsapp}${waMsg ? "?text=" + encodeURIComponent(waMsg) : ""}` : "";
    const subj = /^Assunto:\s*(.+)$/m.exec(msg)?.[1] || "";
    const mail = l.email ? `mailto:${l.email}?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(msg.replace(/^Assunto:.*\n+/m, ""))}` : "";
    const acts = S.acts.filter(a => a.lead_id === l.id); const total = salesOf(l.id);
    $("#d-body").innerHTML = `
      <div class="d-actions">
        ${wa ? `<a class="btn sm pri" data-contact="whatsapp" href="${esc(wa)}" target="_blank" rel="noreferrer">WhatsApp</a>` : ""}
        ${l.phone ? `<a class="btn sm" data-contact="ligacao" href="tel:${esc(l.phone.replace(/[^\d+]/g, ""))}">Ligar</a>` : ""}
        ${mail ? `<a class="btn sm" data-contact="email" href="${esc(mail)}">E-mail</a>` : ""}
        ${l.instagram ? `<a class="btn sm ig-btn" data-contact="instagram" href="${esc(l.instagram)}" target="_blank" rel="noreferrer">Instagram</a>` : ""}
        ${l.website ? `<a class="btn sm" href="${esc(l.website)}" target="_blank" rel="noreferrer">Site</a>` : ""}
        ${l.maps_url ? `<a class="btn sm" href="${esc(l.maps_url)}" target="_blank" rel="noreferrer">Mapa</a>` : ""}
      </div>
      ${S.alerts[l.id] ? `<p class="msg bad" style="margin:0">⚠️ ${esc(S.alerts[l.id])} Confira antes de chamar.</p>` : ""}
      <div class="card" style="margin:0"><div style="display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap">
        <strong>${l.is_client ? "✓ Cliente da sua empresa" + (total ? " · " + brl(total) + " vendidos" : "") : "Fechou negócio?"}</strong>
        ${l.is_client ? `<button class="btn sm ghost" id="d-unclient">Remover dos clientes</button>` : `<button class="btn sm client-btn" id="d-client">Adicionar aos meus clientes</button>`}
      </div></div>
      <div class="search" style="gap:10px">
        <label style="flex:2 1 160px">Etapa<select id="d-stage">${STAGES.map(([k, n]) => `<option value="${k}" ${k === l.stage ? "selected" : ""}>${n}</option>`).join("")}</select></label>
        <label style="flex:1 1 120px">Valor estimado (R$)<input id="d-value" type="number" min="0" step="1" value="${esc(Number(l.value) || "")}"></label>
        <label style="flex:1 1 140px">Próxima ação<input id="d-next" type="date" value="${esc(dateOnly(l.next_action))}"></label>
      </div>
      <div class="card" style="margin:0">
        <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px">
          <h2 style="margin:0">Mensagem sugerida <span class="score">potencial ${l.score ?? Assistant.score(l)}</span></h2>
          <span class="row"><button class="btn sm" id="d-gen-wa">WhatsApp</button><button class="btn sm" id="d-gen-mail">E-mail</button><button class="btn sm ghost" id="d-gen-next">Outra versão</button></span>
        </div>
        <p class="muted" style="margin:0 0 8px;font-size:14px">${esc(Assistant.summary(l))}${S.user.offer ? "" : ' · <a href="#config">Descreva o que você vende</a> para mensagens melhores'}</p>
        <textarea id="d-msg" placeholder="Toque em WhatsApp ou E-mail para gerar uma mensagem.">${esc(msg)}</textarea>
        <div class="row" style="margin-top:8px"><button class="btn sm" id="d-copy">Copiar</button><button class="btn sm" id="d-savemsg">Salvar edição</button></div>
        <p class="muted" style="margin:8px 0 0;font-size:13px">Revise antes de enviar. Envie pelo seu WhatsApp ou e-mail, uma empresa por vez.</p>
      </div>
      <dl class="facts">
        <dt>Telefone</dt><dd>${esc(l.phone || "—")}</dd><dt>WhatsApp</dt><dd>${esc(l.whatsapp || "—")}</dd>
        <dt>E-mail</dt><dd>${esc(l.email || "—")}</dd><dt>Endereço</dt><dd>${esc(l.address || "—")}</dd>
        <dt>Instagram</dt><dd>${l.instagram ? `<a href="${esc(l.instagram)}" target="_blank" rel="noreferrer">${esc(igHandle(l.instagram))}</a>` : "—"}</dd>
        <dt>Avaliações</dt><dd>${l.rating ? `${esc(l.rating)} ★ (${esc(l.reviews || 0)})` : "—"}</dd>
      </dl>
      <button class="btn sm ghost" id="d-edit" style="justify-self:start">Editar contatos</button>
      <form class="card" id="d-act" style="margin:0;display:grid;gap:10px">
        <h2 style="margin:0">Registrar contato ou venda</h2>
        <div class="search" style="gap:10px">
          <label style="flex:1 1 140px">Tipo<select id="a-type">${["nota", "ligacao", "whatsapp", "instagram", "email", "reuniao", "venda"].map(t => `<option value="${t}">${ACT[t]}</option>`).join("")}</select></label>
          <label style="flex:1 1 120px" id="a-amount-l" hidden>Valor da venda (R$)<input id="a-amount" type="number" min="0" step="0.01"></label>
        </div>
        <textarea id="a-text" placeholder="O que foi conversado? Próximos passos?" style="min-height:80px"></textarea>
        <button class="btn pri" type="submit">Registrar</button>
      </form>
      <div><h2 style="font-size:17px;margin-bottom:10px">Histórico</h2><div class="timeline">${acts.length ? acts.map(a => `<div class="tl ${a.type === "venda" ? "venda" : ""}"><strong>${esc(ACT[a.type] || a.type)}${a.amount ? " · " + brl(a.amount) : ""}</strong>${a.content ? `<div>${esc(a.content)}</div>` : ""}<small>${new Date(a.created_at).toLocaleString("pt-BR")}</small></div>`).join("") : `<div class="empty">Nenhum registro ainda.</div>`}</div></div>
      <button class="btn sm ghost" id="d-del" style="color:var(--bad);justify-self:start">Excluir empresa</button>`;
    bindLead(l);
  }

  function bindLead(l) {
    const id = l.id;
    $("#d-stage").onchange = async e => { await setStage(id, e.target.value); renderLead(); };
    $("#d-value").onchange = e => updateLead(id, { value: Number(e.target.value) || 0 });
    $("#d-next").onchange = e => updateLead(id, { next_action: e.target.value || null });
    $("#a-type").onchange = e => $("#a-amount-l").hidden = e.target.value !== "venda";
    $("#d-act").onsubmit = async e => {
      e.preventDefault();
      const type = $("#a-type").value, amount = type === "venda" ? Number($("#a-amount").value) || 0 : null, text = $("#a-text").value.trim();
      if (type === "venda" && !amount) return toast("Informe o valor da venda.");
      if (!text && type !== "venda") return toast("Escreva o que aconteceu.");
      await addAct(id, type, text, amount);
      if (type === "venda") {
        const patch = { stage: "ganho" }; if (!l.is_client) { patch.is_client = true; patch.client_since = new Date().toISOString(); }
        await updateLead(id, patch); toast("Venda registrada! A empresa está nos seus clientes.");
      } else if (l.stage === "novo") await updateLead(id, { stage: "contatado" });
      renderLead();
    };
    $$("[data-contact]").forEach(a => a.addEventListener("click", async () => {
      const t = a.dataset.contact;
      await addAct(id, t, t === "whatsapp" && l.message ? "Mensagem enviada: " + l.message.slice(0, 140) : "Contato iniciado pelo app");
      if (l.stage === "novo") await updateLead(id, { stage: "contatado" });
      setTimeout(renderLead, 300);
    }));
    $("#d-client")?.addEventListener("click", async () => { await updateLead(id, { is_client: true, client_since: new Date().toISOString(), stage: "ganho" }); await addAct(id, "cliente", "Adicionada aos clientes"); toast("Empresa adicionada aos seus clientes!"); renderLead(); });
    $("#d-unclient")?.addEventListener("click", async () => { await updateLead(id, { is_client: false, client_since: null }); renderLead(); });
    let channel = (l.message || "").startsWith("Assunto:") ? "email" : "whatsapp";
    const gen = async () => { const m = Assistant.message(l, S.user, channel, S.variant); await updateLead(id, { message: m, score: Assistant.score(l) }); renderLead(); };
    $("#d-gen-wa").onclick = () => { channel = "whatsapp"; S.variant = 0; gen(); };
    $("#d-gen-mail").onclick = () => { channel = "email"; S.variant = 0; gen(); };
    $("#d-gen-next").onclick = () => { S.variant++; gen(); };
    $("#d-copy").onclick = async () => { try { await navigator.clipboard.writeText($("#d-msg").value); toast("Mensagem copiada."); } catch { toast("Não consegui copiar; selecione o texto e copie."); } };
    $("#d-savemsg").onclick = async () => { await updateLead(id, { message: $("#d-msg").value }); toast("Mensagem salva."); renderLead(); };
    $("#d-edit").onclick = () => {
      const f = [["phone", "Telefone"], ["whatsapp", "WhatsApp (só números, com 55)"], ["email", "E-mail"], ["address", "Endereço"], ["website", "Site"], ["instagram", "Instagram"]];
      $("#d-edit").outerHTML = `<form class="card form" id="d-editf" style="margin:0">${f.map(([k, n]) => `<label>${n}<input name="${k}" value="${esc(l[k] || "")}"></label>`).join("")}<button class="btn pri" type="submit">Salvar contatos</button></form>`;
      $("#d-editf").onsubmit = async e => { e.preventDefault(); const p = Object.fromEntries(new FormData(e.target)); if (p.whatsapp) p.whatsapp = p.whatsapp.replace(/\D/g, ""); await updateLead(id, p); toast("Contatos salvos."); renderLead(); };
    };
    $("#d-del").onclick = async e => {
      if (!e.target.dataset.sure) { e.target.dataset.sure = 1; e.target.textContent = "Clique de novo para excluir de vez"; return; }
      try { await api("/api/data", { action: "deleteLead", id }); } catch (err) { return toast(err.message); }
      S.leads = S.leads.filter(x => x.id !== id); S.acts = S.acts.filter(a => a.lead_id !== id); toast("Empresa excluída."); closeDrawer();
    };
  }

  /* ---------- clientes ---------- */
  function renderClients() {
    const C = S.leads.filter(l => l.is_client).sort((a, b) => String(b.client_since || "").localeCompare(String(a.client_since || "")));
    $("#cli-table tbody").innerHTML = C.length ? C.map(l => `<tr data-open="${l.id}" style="cursor:pointer"><td><strong>${esc(l.name)}</strong></td><td>${esc(l.niche || "—")}</td><td>${esc(l.city || "—")}</td>
      <td>${l.whatsapp ? `<span class="ok">WhatsApp</span> ` : ""}${esc(l.phone || l.email || "")}</td><td>${fmtDate(l.client_since)}</td><td><strong>${brl(salesOf(l.id))}</strong></td></tr>`).join("")
      : `<tr><td colspan="6"><div class="empty">Quando uma empresa comprar, abra a ficha dela no CRM e toque em "Adicionar aos meus clientes".</div></td></tr>`;
  }

  /* ---------- plano ---------- */
  function renderPlan() {
    const cur = S.user.plan || "free", u = S.usage || { used: 0, limit: 50 };
    $("#plan-sub").textContent = `Você está no plano ${PLANS.find(p => p.id === cur)?.name}${S.user.plan_until && cur !== "free" ? ", válido até " + fmtDate(S.user.plan_until) : ""}.`;
    $("#use-label").textContent = `${u.used} de ${u.limit}`; $("#use-bar").style.width = Math.min(100, u.used / u.limit * 100) + "%"; $("#use-pct").textContent = Math.round(u.used / u.limit * 100) + "%";
    const link = id => { const base = cfg.stripe?.[id]; if (!base) return ""; try { const url = new URL(base); url.searchParams.set("client_reference_id", S.user.id); url.searchParams.set("prefilled_email", S.user.email); return url.href; } catch { return ""; } };
    $("#plans").innerHTML = PLANS.map(p => `<div class="plan ${p.id === cur ? "cur" : ""}"><h3>${p.name}</h3><div class="price">${p.price}${p.id !== "free" ? " <small>/mês</small>" : ""}</div><ul>${p.items.map(i => `<li>${i}</li>`).join("")}</ul>
      ${p.id === cur ? `<span class="btn" aria-disabled="true">Seu plano atual</span>` : p.id === "free" ? (cfg.stripe?.portal ? `<a class="btn ghost" href="${esc(cfg.stripe.portal)}" target="_blank" rel="noreferrer">Cancelar assinatura</a>` : "") : link(p.id) ? `<a class="btn pri" href="${esc(link(p.id))}" target="_blank" rel="noreferrer">Assinar ${p.name}</a>` : `<span class="muted" style="font-size:14px">Pagamento ainda não configurado.</span>`}</div>`).join("");
  }

  /* ---------- configurações ---------- */
  function renderConfig() { $("#c-company").value = S.user.company || ""; $("#c-offer").value = S.user.offer || ""; $("#c-tone").value = S.user.tone || "profissional e amigável"; }
  $("#f-config").onsubmit = async e => {
    e.preventDefault();
    try { const { user } = await api("/api/data", { action: "saveSettings", company: $("#c-company").value.trim(), offer: $("#c-offer").value.trim(), tone: $("#c-tone").value }); S.user = user; toast("Configurações salvas."); }
    catch (err) { toast("Erro: " + err.message); }
  };
  $("#b-delacc").onclick = async e => {
    if (!e.target.dataset.sure) { e.target.dataset.sure = 1; e.target.textContent = "Tem certeza? Clique de novo para apagar tudo"; return; }
    try { await api("/api/data", { action: "deleteAccount" }); toast("Conta excluída."); logout(); } catch (err) { toast(err.message); }
  };

  /* ---------- início ---------- */
  await start();
})();
