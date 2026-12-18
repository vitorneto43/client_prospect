/* Client Prospect — aplicativo (login, prospecção, CRM, clientes, painel) */
(async () => {
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const brl = n => (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
  const fmtDate = d => d ? new Date(d).toLocaleDateString("pt-BR") : "—";
  const todayISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const toast = (t, ms = 3000) => { const e = $("#toast"); e.textContent = t; e.hidden = false; clearTimeout(e._t); e._t = setTimeout(() => e.hidden = true, ms); };

  const STAGES = [["novo", "Novo"], ["contatado", "Contatado"], ["negociando", "Negociando"], ["proposta", "Proposta enviada"], ["ganho", "Ganho"], ["perdido", "Perdido"]];
  const STAGE_NAME = Object.fromEntries(STAGES);
  const ACT = { nota: "Anotação", ligacao: "Ligação", whatsapp: "WhatsApp", email: "E-mail", reuniao: "Reunião", venda: "Venda", etapa: "Mudança de etapa", cliente: "Virou cliente" };
  const UFS = "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ");

  /* ---------- configuração e Supabase ---------- */
  let cfg = {};
  try { cfg = await (await fetch("/api/config")).json(); } catch {}
  if (!cfg.supabaseUrl || !window.supabase) {
    $("#auth").hidden = false;
    showAuthMsg("O app ainda não está configurado: cadastre SUPABASE_URL e SUPABASE_ANON_KEY na Vercel (veja o README).", true);
    return;
  }
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
  const S = { user: null, session: null, leads: [], acts: [], settings: {}, results: [], recovering: /type=recovery/.test(location.hash) };

  async function api(path, payload) {
    const { data } = await sb.auth.getSession();
    const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + (data.session?.access_token || "") }, body: JSON.stringify(payload) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Erro " + r.status);
    return j;
  }

  /* ---------- acesso: login, cadastro, esqueci, nova senha ---------- */
  function showAuthMsg(t, bad = false) { const m = $("#auth-msg"); m.textContent = t; m.className = "msg" + (bad ? " bad" : " ok"); m.hidden = !t; }
  function authView(v) {
    $("#auth").hidden = false; $("#app").hidden = true;
    $$("#auth form").forEach(f => f.hidden = f.dataset.view !== v);
    showAuthMsg("");
  }
  const busy = (btn, on, label) => { btn.disabled = on; if (label) { btn.dataset.l ??= btn.textContent; btn.textContent = on ? label : btn.dataset.l; } };

  $("#f-login").onsubmit = async e => {
    e.preventDefault(); const b = e.submitter; busy(b, true, "Entrando…");
    const { error } = await sb.auth.signInWithPassword({ email: $("#l-email").value.trim(), password: $("#l-pass").value });
    busy(b, false, "x");
    if (error) showAuthMsg(error.message.includes("Invalid") ? "E-mail ou senha incorretos." : error.message.includes("confirm") ? "Confirme seu e-mail antes de entrar (veja sua caixa de entrada)." : error.message, true);
  };
  $("#f-signup").onsubmit = async e => {
    e.preventDefault(); const b = e.submitter; busy(b, true, "Criando…");
    const { data, error } = await sb.auth.signUp({ email: $("#s-email").value.trim(), password: $("#s-pass").value,
      options: { data: { name: $("#s-name").value.trim(), company: $("#s-company").value.trim() }, emailRedirectTo: location.origin + "/app" } });
    busy(b, false, "x");
    if (error) return showAuthMsg(error.message.includes("registered") ? "Este e-mail já tem conta. Entre ou recupere a senha." : error.message, true);
    if (!data.session) showAuthMsg("Conta criada! Enviamos um link de confirmação para o seu e-mail.");
  };
  $("#f-forgot").onsubmit = async e => {
    e.preventDefault(); const b = e.submitter; busy(b, true, "Enviando…");
    const { error } = await sb.auth.resetPasswordForEmail($("#r-email").value.trim(), { redirectTo: location.origin + "/app" });
    busy(b, false, "x");
    showAuthMsg(error ? error.message : "Se o e-mail tiver conta, você vai receber o link em instantes. Confira também o spam.", !!error);
  };
  $("#f-reset").onsubmit = async e => {
    e.preventDefault(); const b = e.submitter; busy(b, true, "Salvando…");
    const { error } = await sb.auth.updateUser({ password: $("#n-pass").value });
    busy(b, false, "x");
    if (error) return showAuthMsg(error.message, true);
    S.recovering = false; toast("Senha alterada!"); location.hash = "#painel"; start();
  };
  $("#logout").onclick = async () => { await sb.auth.signOut(); location.hash = "#login"; };

  sb.auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY") { S.recovering = true; authView("nova-senha"); return; }
    if (event === "SIGNED_IN" && !S.user && !S.recovering) { S.session = session; start(); }
    if (event === "SIGNED_OUT") { S.user = null; S.leads = []; S.acts = []; authView("login"); }
  });

  /* ---------- rotas ---------- */
  const AUTH_VIEWS = ["login", "cadastro", "esqueci"];
  function route() {
    const h = location.hash.replace("#", "") || "painel";
    if (S.recovering) return authView("nova-senha");
    if (!S.user) return authView(AUTH_VIEWS.includes(h) ? h : "login");
    const v = ["painel", "prospectar", "crm", "clientes", "config"].includes(h) ? h : "painel";
    $("#auth").hidden = true; $("#app").hidden = false;
    $$("[data-page]").forEach(s => s.hidden = s.dataset.page !== v);
    $$("#nav a").forEach(a => a.classList.toggle("on", a.dataset.v === v));
    ({ painel: renderDash, crm: renderBoard, clientes: renderClients, config: renderConfig, prospectar: () => {} })[v]();
    window.scrollTo(0, 0);
  }
  addEventListener("hashchange", route);

  let starting = null;
  function start() { return starting ??= doStart().finally(() => starting = null); }
  async function doStart() {
    const { data } = await sb.auth.getSession();
    if (!data.session) return route();
    if (S.user) return route();
    S.user = data.session.user;
    $("#me-name").textContent = S.user.user_metadata?.name || S.user.email;
    await loadAll();
    if (AUTH_VIEWS.includes(location.hash.replace("#", "")) || !location.hash || /access_token/.test(location.hash)) history.replaceState(null, "", "#painel");
    route();
  }

  async function loadAll() {
    const [l, a, s] = await Promise.all([
      sb.from("leads").select("*").order("created_at", { ascending: false }).limit(5000),
      sb.from("activities").select("*").order("created_at", { ascending: false }).limit(3000),
      sb.from("settings").select("*").maybeSingle()
    ]);
    if (l.error) toast("Erro ao carregar dados: " + l.error.message + " (o banco foi criado com o schema.sql?)", 8000);
    S.leads = l.data || []; S.acts = a.data || [];
    S.settings = s.data || {};
    if (!s.data) { // primeira vez: cria as configurações com o nome da empresa do cadastro
      S.settings = { user_id: S.user.id, company: S.user.user_metadata?.company || "", offer: "", tone: "profissional e amigável" };
      await sb.from("settings").upsert(S.settings);
    }
  }

  /* ---------- painel ---------- */
  function salesOf(id) { return S.acts.filter(a => a.lead_id === id && a.type === "venda").reduce((s, a) => s + (Number(a.amount) || 0), 0); }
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

    const counts = STAGES.map(([k, n]) => [n, L.filter(l => l.stage === k).length]);
    const mx = Math.max(1, ...counts.map(c => c[1]));
    $("#funnel").innerHTML = counts.map(([n, c]) => `<div class="bar"><span>${n}</span><i style="width:${c / mx * 100}%"></i><b>${c}</b></div>`).join("");

    const byNiche = {};
    L.filter(l => l.is_client || salesOf(l.id)).forEach(l => { byNiche[l.niche || "Sem nicho"] = (byNiche[l.niche || "Sem nicho"] || 0) + (salesOf(l.id) || 0); });
    const top = Object.entries(byNiche).sort((a, b) => b[1] - a[1]).slice(0, 6); const m2 = Math.max(1, ...top.map(t => t[1]));
    $("#niches-chart").innerHTML = top.length ? top.map(([n, v]) => `<div class="bar"><span title="${esc(n)}">${esc(n.length > 16 ? n.slice(0, 15) + "…" : n)}</span><i style="width:${v / m2 * 100}%"></i><b>${v ? brl(v) : "—"}</b></div>`).join("") : `<div class="empty">Quando você registrar vendas, os nichos campeões aparecem aqui.</div>`;

    const next = L.filter(l => l.next_action && !["ganho", "perdido"].includes(l.stage)).sort((a, b) => a.next_action.localeCompare(b.next_action)).slice(0, 6);
    $("#next-actions").innerHTML = next.length ? next.map(l => `<button class="item" data-open="${l.id}"><span><strong>${esc(l.name)}</strong><br><small>${STAGE_NAME[l.stage]}</small></span><small${l.next_action <= todayISO() ? ' style="color:var(--bad);font-weight:700"' : ""}>${fmtDate(l.next_action + "T12:00")}</small></button>`).join("") : `<div class="empty">Defina a próxima ação nas fichas do CRM para não esquecer nenhum retorno.</div>`;

    const byId = Object.fromEntries(L.map(l => [l.id, l]));
    const rec = S.acts.slice(0, 8);
    $("#recent").innerHTML = rec.length ? rec.map(a => `<button class="item" data-open="${a.lead_id}"><span><strong>${esc(ACT[a.type] || a.type)}</strong> · ${esc(byId[a.lead_id]?.name || "")}<br><small>${esc((a.content || "").slice(0, 80))}${a.amount ? " · " + brl(a.amount) : ""}</small></span><small>${fmtDate(a.created_at)}</small></button>`).join("") : `<div class="empty">Nenhuma atividade ainda.</div>`;
  }
  document.addEventListener("click", e => { const b = e.target.closest("[data-open]"); if (b) openLead(b.dataset.open); });

  /* ---------- prospecção ---------- */
  $("#q-uf").innerHTML = `<option value="">—</option>` + UFS.map(u => `<option>${u}</option>`).join("");
  $("#niche-list").innerHTML = NICHES.map(([n]) => `<option value="${esc(n)}">`).join("");
  const groups = [...new Set(NICHES.map(n => n[1]))];
  $("#niche-groups").innerHTML = groups.map(g => `<button class="chip" type="button" data-g="${esc(g)}">${esc(g)} (${NICHES.filter(n => n[1] === g).length})</button>`).join("");
  $("#niche-groups").onclick = e => {
    const g = e.target.closest("[data-g]")?.dataset.g; if (!g) return;
    $("#niche-list").innerHTML = NICHES.filter(n => n[1] === g).map(([n]) => `<option value="${esc(n)}">`).join("");
    $("#q-niche").value = ""; $("#q-niche").focus();
    toast(`Mostrando os nichos de ${g}. Toque no campo Nicho para ver a lista.`);
  };
  $("#q-niche").addEventListener("blur", () => setTimeout(() => $("#niche-list").innerHTML = NICHES.map(([n]) => `<option value="${esc(n)}">`).join(""), 300));
  try { const last = JSON.parse(localStorage.getItem("cp_last") || "{}"); if (last.city) { $("#q-city").value = last.city; $("#q-uf").value = last.uf || ""; } } catch {}

  function searchMsg(t, bad = false) { const m = $("#search-msg"); m.textContent = t; m.className = "msg" + (bad ? " bad" : ""); m.hidden = !t; }
  $("#f-search").onsubmit = async e => {
    e.preventDefault();
    const niche = $("#q-niche").value.trim(), city = $("#q-city").value.trim(), state = $("#q-uf").value;
    try { localStorage.setItem("cp_last", JSON.stringify({ city, uf: state })); } catch {}
    busy($("#b-search"), true, "Buscando…"); searchMsg(`Procurando "${niche}" em ${city}…`);
    try {
      const r = await api("/api/search", { niche, city, state, limit: +$("#q-limit").value, source: $("#q-source").value });
      const saved = new Set(S.leads.map(l => l.source + "|" + l.source_id));
      S.results = r.results.map(x => ({ ...x, _saved: saved.has(x.source + "|" + x.source_id), _sel: !saved.has(x.source + "|" + x.source_id) }));
      searchMsg(S.results.length ? "" : "Nenhuma empresa encontrada. Tente um nicho mais amplo ou outra fonte.");
      renderResults(r.source);
    } catch (err) { searchMsg(err.message, true); }
    busy($("#b-search"), false, "x");
  };

  function renderResults(source) {
    $("#results-card").hidden = !S.results.length;
    $("#res-count").textContent = `${S.results.length} empresas encontradas${source ? " · fonte: " + (source === "google" ? "Google" : "OpenStreetMap") : ""}`;
    $("#res-table tbody").innerHTML = S.results.map((r, i) => `<tr>
      <td><input type="checkbox" data-i="${i}" ${r._sel ? "checked" : ""} ${r._saved ? "disabled title='Já está no CRM'" : ""} aria-label="Selecionar ${esc(r.name)}"></td>
      <td><strong>${esc(r.name)}</strong><small>${esc(r.category || r.niche)}${r._saved ? " · <span class='ok'>já no CRM</span>" : ""}</small>${r.website ? `<small><a href="${esc(r.website)}" target="_blank" rel="noreferrer">site</a></small>` : ""}</td>
      <td>${r.phone ? `<a href="tel:${esc(r.phone.replace(/[^\d+]/g, ""))}">${esc(r.phone)}</a>` : "—"}</td>
      <td>${r.whatsapp ? `<a class="wa" href="https://wa.me/${esc(r.whatsapp)}" target="_blank" rel="noreferrer">WhatsApp</a>` : "—"}</td>
      <td>${r.email ? esc(r.email) : (r._enriching ? "buscando…" : "—")}</td>
      <td><small>${esc(r.address || "—")}</small></td>
      <td>${r.rating ? `${esc(r.rating)} ★<small>${esc(r.reviews || 0)} aval.</small>` : "—"}</td></tr>`).join("");
    const sel = S.results.filter(r => r._sel && !r._saved).length;
    $("#b-save").textContent = `Salvar ${sel} no CRM`; $("#b-save").disabled = !sel;
    $("#chk-all").checked = sel && sel === S.results.filter(r => !r._saved).length;
  }
  $("#res-table").addEventListener("change", e => { const i = e.target.dataset.i; if (i != null) { S.results[i]._sel = e.target.checked; renderResults(); } });
  $("#chk-all").onchange = e => { S.results.forEach(r => { if (!r._saved) r._sel = e.target.checked; }); renderResults(); };

  $("#b-enrich").onclick = async () => {
    const todo = S.results.filter(r => r.website && (!r.email || !r.whatsapp));
    if (!todo.length) return toast("Nenhuma empresa com site para completar.");
    busy($("#b-enrich"), true, `Visitando ${todo.length} sites…`);
    let done = 0;
    const work = async r => {
      r._enriching = true;
      try { const x = await api("/api/enrich", { url: r.website }); r.email ||= x.email; r.whatsapp ||= x.whatsapp; r.instagram ||= x.instagram; r.facebook ||= x.facebook; } catch {}
      r._enriching = false; done++; $("#b-enrich").textContent = `Visitando sites… ${done}/${todo.length}`; renderResults();
    };
    const queue = [...todo]; await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) await work(queue.shift()); }));
    busy($("#b-enrich"), false, "x");
    toast(`Pronto: ${todo.filter(r => r.email).length} e-mails e ${todo.filter(r => r.whatsapp).length} WhatsApps encontrados.`);
  };

  $("#b-save").onclick = async () => {
    const rows = S.results.filter(r => r._sel && !r._saved).map(r => ({
      user_id: S.user.id, name: r.name, niche: r.niche, city: r.city, state: r.state, address: r.address, phone: r.phone, whatsapp: r.whatsapp,
      email: r.email, website: r.website, instagram: r.instagram || null, facebook: r.facebook || null, rating: r.rating, reviews: r.reviews,
      maps_url: r.maps_url, source: r.source, source_id: r.source_id
    }));
    busy($("#b-save"), true, "Salvando…");
    const { data, error } = await sb.from("leads").upsert(rows, { onConflict: "user_id,source,source_id", ignoreDuplicates: true }).select();
    busy($("#b-save"), false);
    if (error) return toast("Erro ao salvar: " + error.message, 6000);
    S.leads = [...(data || []), ...S.leads];
    S.results.forEach(r => { if (r._sel) { r._saved = true; r._sel = false; } });
    renderResults(); toast(`${data?.length || 0} empresas salvas no CRM.`);
  };

  /* ---------- Excel ---------- */
  function excel(rows, name) {
    if (!window.XLSX) return toast("A planilha ainda está carregando, tente de novo.");
    if (!rows.length) return toast("Nada para exportar.");
    const ws = XLSX.utils.json_to_sheet(rows); const wb = XLSX.utils.book_new();
    ws["!cols"] = Object.keys(rows[0]).map(k => ({ wch: Math.min(45, Math.max(10, k.length + 2, ...rows.slice(0, 200).map(r => String(r[k] ?? "").length))) }));
    XLSX.utils.book_append_sheet(wb, ws, "Empresas"); XLSX.writeFile(wb, `${name}-${todayISO()}.xlsx`);
  }
  const leadRow = l => ({ Empresa: l.name, Nicho: l.niche, Cidade: l.city, UF: l.state, Endereço: l.address, Telefone: l.phone, WhatsApp: l.whatsapp, "E-mail": l.email, Site: l.website, Instagram: l.instagram, "Nota Google": l.rating, Avaliações: l.reviews, ...(l.stage ? { Etapa: STAGE_NAME[l.stage], "Nota IA": l.ai_score, Cliente: l.is_client ? "Sim" : "Não", "Total vendido": salesOf(l.id) } : {}), Mapa: l.maps_url });
  $("#b-xls-res").onclick = () => excel(S.results.map(leadRow), "prospeccao-" + ($("#q-niche").value || "empresas").toLowerCase().replace(/\s+/g, "-"));
  $("#b-xls-crm").onclick = () => excel(filteredLeads().map(leadRow), "crm");
  $("#b-xls-cli").onclick = () => excel(S.leads.filter(l => l.is_client).map(leadRow), "clientes");

  /* ---------- CRM (quadro) ---------- */
  const filteredLeads = () => { const q = $("#crm-q").value.trim().toLowerCase(); return q ? S.leads.filter(l => [l.name, l.niche, l.city, l.email, l.phone].join(" ").toLowerCase().includes(q)) : S.leads; };
  $("#crm-q").oninput = () => renderBoard();
  function renderBoard() {
    const L = filteredLeads();
    $("#board").innerHTML = STAGES.map(([k, n]) => {
      const items = L.filter(l => l.stage === k);
      const sum = items.reduce((s, l) => s + (Number(l.value) || 0), 0);
      return `<div class="col" data-stage="${k}"><h3>${n} <span>${items.length}${sum ? " · " + brl(sum) : ""}</span></h3>
        ${items.slice(0, 200).map(l => `<button class="cardlead" draggable="true" data-id="${l.id}"><strong>${esc(l.name)}</strong>
          <small>${esc(l.niche || "")}${l.city ? " · " + esc(l.city) : ""}</small>
          <span class="meta">${l.ai_score != null ? `<span class="score">IA ${l.ai_score}</span>` : ""}${l.whatsapp ? `<small class="ok">WhatsApp</small>` : ""}${l.email ? "<small>e-mail</small>" : ""}${l.is_client ? `<small class="ok">cliente</small>` : ""}${l.value ? `<small>${brl(l.value)}</small>` : ""}</span></button>`).join("")}
        ${items.length > 200 ? `<div class="empty">+${items.length - 200} — use a busca</div>` : ""}${!items.length ? `<div class="empty">Vazio</div>` : ""}</div>`;
    }).join("");
  }
  const board = $("#board");
  board.addEventListener("click", e => { const c = e.target.closest(".cardlead"); if (c) openLead(c.dataset.id); });
  board.addEventListener("dragstart", e => { const c = e.target.closest(".cardlead"); if (c) e.dataTransfer.setData("text/plain", c.dataset.id); });
  board.addEventListener("dragover", e => { const col = e.target.closest(".col"); if (col) { e.preventDefault(); col.classList.add("over"); } });
  board.addEventListener("dragleave", e => e.target.closest(".col")?.classList.remove("over"));
  board.addEventListener("drop", async e => { const col = e.target.closest(".col"); if (!col) return; e.preventDefault(); col.classList.remove("over"); await setStage(e.dataTransfer.getData("text/plain"), col.dataset.stage); renderBoard(); });

  async function updateLead(id, patch) {
    const { data, error } = await sb.from("leads").update(patch).eq("id", id).select().single();
    if (error) { toast("Erro: " + error.message, 5000); return null; }
    S.leads = S.leads.map(l => l.id === id ? data : l); return data;
  }
  async function addAct(lead_id, type, content, amount = null) {
    const { data, error } = await sb.from("activities").insert({ user_id: S.user.id, lead_id, type, content, amount }).select().single();
    if (error) { toast("Erro: " + error.message, 5000); return null; }
    S.acts.unshift(data); return data;
  }
  async function setStage(id, stage) {
    const l = S.leads.find(x => x.id === id); if (!l || l.stage === stage) return;
    if (await updateLead(id, { stage })) await addAct(id, "etapa", `${STAGE_NAME[l.stage]} → ${STAGE_NAME[stage]}`);
  }

  /* ---------- ficha da empresa ---------- */
  let openId = null;
  function closeDrawer() { $("#drawer").hidden = true; openId = null; if (!$("[data-page=crm]").hidden) renderBoard(); if (!$("[data-page=painel]").hidden) renderDash(); if (!$("[data-page=clientes]").hidden) renderClients(); }
  $("#drawer").addEventListener("click", e => { if (e.target.closest("[data-close]")) closeDrawer(); });
  addEventListener("keydown", e => { if (e.key === "Escape" && openId) closeDrawer(); });

  function openLead(id) { openId = id; $("#drawer").hidden = false; renderLead(); }
  function renderLead() {
    const l = S.leads.find(x => x.id === openId); if (!l) return closeDrawer();
    $("#d-name").textContent = l.name;
    $("#d-sub").textContent = [l.niche, l.city && (l.city + (l.state ? "/" + l.state : "")), l.is_client ? "Cliente desde " + fmtDate(l.client_since) : STAGE_NAME[l.stage]].filter(Boolean).join(" · ");
    const msg = l.ai_message || "";
    const wa = l.whatsapp ? `https://wa.me/${l.whatsapp}${msg ? "?text=" + encodeURIComponent(msg) : ""}` : "";
    const subj = /^Assunto:\s*(.+)$/m.exec(msg)?.[1] || "";
    const mail = l.email ? `mailto:${l.email}?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(msg.replace(/^Assunto:.*\n+/m, ""))}` : "";
    const acts = S.acts.filter(a => a.lead_id === l.id);
    const total = salesOf(l.id);
    $("#d-body").innerHTML = `
      <div class="d-actions">
        ${wa ? `<a class="btn sm pri" data-contact="whatsapp" href="${esc(wa)}" target="_blank" rel="noreferrer">WhatsApp</a>` : ""}
        ${l.phone ? `<a class="btn sm" data-contact="ligacao" href="tel:${esc(l.phone.replace(/[^\d+]/g, ""))}">Ligar</a>` : ""}
        ${mail ? `<a class="btn sm" data-contact="email" href="${esc(mail)}">E-mail</a>` : ""}
        ${l.website ? `<a class="btn sm" href="${esc(l.website)}" target="_blank" rel="noreferrer">Site</a>` : ""}
        ${l.maps_url ? `<a class="btn sm" href="${esc(l.maps_url)}" target="_blank" rel="noreferrer">Mapa</a>` : ""}
      </div>
      <div class="card" style="margin:0">
        <div style="display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap">
          <strong>${l.is_client ? "✓ Cliente da sua empresa" + (total ? " · " + brl(total) + " vendidos" : "") : "Transformar em cliente"}</strong>
          ${l.is_client ? `<button class="btn sm ghost" id="d-unclient">Remover dos clientes</button>` : `<button class="btn sm client-btn" id="d-client">Adicionar aos meus clientes</button>`}
        </div>
      </div>
      <div class="search" style="gap:10px">
        <label style="flex:2 1 160px">Etapa<select id="d-stage">${STAGES.map(([k, n]) => `<option value="${k}" ${k === l.stage ? "selected" : ""}>${n}</option>`).join("")}</select></label>
        <label style="flex:1 1 120px">Valor estimado (R$)<input id="d-value" type="number" min="0" step="1" value="${esc(l.value || "")}"></label>
        <label style="flex:1 1 140px">Próxima ação<input id="d-next" type="date" value="${esc(l.next_action || "")}"></label>
      </div>
      <div class="card" style="margin:0">
        <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px">
          <h2 style="margin:0">Abordagem com IA ${l.ai_score != null ? `<span class="score">nota ${l.ai_score}</span>` : ""}</h2>
          <span class="row"><button class="btn sm pri" id="d-ai-wa">Mensagem WhatsApp</button><button class="btn sm" id="d-ai-mail">E-mail</button></span>
        </div>
        ${l.ai_summary ? `<p class="muted" style="margin:0 0 8px">${esc(l.ai_summary)}</p>` : `<p class="muted" style="margin:0 0 8px">A IA analisa a empresa e escreve a primeira mensagem para o seu produto${S.settings.offer ? "" : ". Antes, descreva o que você vende em <a href='#config'>Configurações</a>"}.</p>`}
        ${msg ? `<textarea id="d-msg">${esc(msg)}</textarea><div class="row" style="margin-top:8px"><button class="btn sm" id="d-copy">Copiar</button><button class="btn sm" id="d-savemsg">Salvar edição</button></div>` : ""}
      </div>
      <dl class="facts">
        <dt>Telefone</dt><dd>${esc(l.phone || "—")}</dd><dt>WhatsApp</dt><dd>${esc(l.whatsapp || "—")}</dd>
        <dt>E-mail</dt><dd>${esc(l.email || "—")}</dd><dt>Endereço</dt><dd>${esc(l.address || "—")}</dd>
        <dt>Instagram</dt><dd>${l.instagram ? `<a href="${esc(l.instagram)}" target="_blank" rel="noreferrer">${esc(l.instagram.replace(/^https?:\/\//, ""))}</a>` : "—"}</dd>
        <dt>Google</dt><dd>${l.rating ? `${esc(l.rating)} ★ (${esc(l.reviews || 0)} avaliações)` : "—"}</dd>
      </dl>
      <button class="btn sm ghost" id="d-edit">Editar contatos</button>
      <form class="card" id="d-act" style="margin:0;display:grid;gap:10px">
        <h2 style="margin:0">Registrar contato ou venda</h2>
        <div class="search" style="gap:10px">
          <label style="flex:1 1 140px">Tipo<select id="a-type">${["nota", "ligacao", "whatsapp", "email", "reuniao", "venda"].map(t => `<option value="${t}">${ACT[t]}</option>`).join("")}</select></label>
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
        await updateLead(id, patch); toast("Venda registrada! A empresa agora está nos seus clientes.");
      } else if (l.stage === "novo") await updateLead(id, { stage: "contatado" });
      renderLead();
    };
    $$("[data-contact]").forEach(a => a.addEventListener("click", async () => {
      const t = a.dataset.contact;
      await addAct(id, t, t === "whatsapp" && l.ai_message ? "Mensagem enviada: " + l.ai_message.slice(0, 140) : "Contato iniciado pelo app");
      if (l.stage === "novo") await updateLead(id, { stage: "contatado" });
      setTimeout(renderLead, 300);
    }));
    const client = $("#d-client"), unclient = $("#d-unclient");
    if (client) client.onclick = async () => { await updateLead(id, { is_client: true, client_since: new Date().toISOString(), stage: "ganho" }); await addAct(id, "cliente", "Adicionada aos clientes"); toast("Empresa adicionada aos seus clientes!"); renderLead(); };
    if (unclient) unclient.onclick = async () => { await updateLead(id, { is_client: false, client_since: null }); renderLead(); };
    const ai = async channel => {
      if (!S.settings.offer) { toast("Primeiro descreva o que você vende em Configurações."); location.hash = "#config"; closeDrawer(); return; }
      const b = channel === "email" ? $("#d-ai-mail") : $("#d-ai-wa"); busy(b, true, "Pensando…");
      try {
        const r = await api("/api/ai", { lead: l, company: S.settings.company, offer: S.settings.offer, tone: S.settings.tone, channel });
        await updateLead(id, { ai_score: r.score, ai_summary: r.summary, ai_message: r.message });
        if (r.warning) toast(r.warning, 5000); else if (!r.ai) toast("Sem chave de IA configurada: usei o modelo padrão.", 4000);
      } catch (e) { toast(e.message, 5000); }
      renderLead();
    };
    $("#d-ai-wa").onclick = () => ai("whatsapp"); $("#d-ai-mail").onclick = () => ai("email");
    if ($("#d-copy")) $("#d-copy").onclick = async () => { try { await navigator.clipboard.writeText($("#d-msg").value); toast("Mensagem copiada."); } catch { toast("Não consegui copiar; selecione o texto e copie."); } };
    if ($("#d-savemsg")) $("#d-savemsg").onclick = async () => { await updateLead(id, { ai_message: $("#d-msg").value }); toast("Mensagem salva."); renderLead(); };
    $("#d-edit").onclick = () => {
      const f = ["phone:Telefone", "whatsapp:WhatsApp (só números, com 55)", "email:E-mail", "address:Endereço", "website:Site", "instagram:Instagram"];
      $("#d-edit").outerHTML = `<form class="card form" id="d-editf" style="margin:0">${f.map(x => { const [k, n] = x.split(":"); return `<label>${n}<input name="${k}" value="${esc(l[k] || "")}"></label>`; }).join("")}<button class="btn pri" type="submit">Salvar contatos</button></form>`;
      $("#d-editf").onsubmit = async e => { e.preventDefault(); const p = Object.fromEntries(new FormData(e.target)); if (p.whatsapp) p.whatsapp = p.whatsapp.replace(/\D/g, ""); await updateLead(id, p); toast("Contatos salvos."); renderLead(); };
    };
    $("#d-del").onclick = async e => {
      if (!e.target.dataset.sure) { e.target.dataset.sure = 1; e.target.textContent = "Clique de novo para excluir de vez"; return; }
      const { error } = await sb.from("leads").delete().eq("id", id);
      if (error) return toast(error.message);
      S.leads = S.leads.filter(x => x.id !== id); S.acts = S.acts.filter(a => a.lead_id !== id); toast("Empresa excluída."); closeDrawer();
    };
  }

  /* ---------- clientes ---------- */
  function renderClients() {
    const C = S.leads.filter(l => l.is_client).sort((a, b) => (b.client_since || "").localeCompare(a.client_since || ""));
    $("#cli-table tbody").innerHTML = C.length ? C.map(l => `<tr data-open="${l.id}" style="cursor:pointer"><td><strong>${esc(l.name)}</strong></td><td>${esc(l.niche || "—")}</td><td>${esc(l.city || "—")}</td>
      <td>${l.whatsapp ? `<span class="ok">WhatsApp</span> ` : ""}${esc(l.phone || l.email || "")}</td><td>${fmtDate(l.client_since)}</td><td><strong>${brl(salesOf(l.id))}</strong></td></tr>`).join("")
      : `<tr><td colspan="6"><div class="empty">Quando uma empresa comprar, abra a ficha dela no CRM e toque em "Adicionar aos meus clientes".</div></td></tr>`;
  }

  /* ---------- configurações ---------- */
  function renderConfig() { $("#c-company").value = S.settings.company || ""; $("#c-offer").value = S.settings.offer || ""; $("#c-tone").value = S.settings.tone || "profissional e amigável"; }
  $("#f-config").onsubmit = async e => {
    e.preventDefault();
    const row = { user_id: S.user.id, company: $("#c-company").value.trim(), offer: $("#c-offer").value.trim(), tone: $("#c-tone").value, updated_at: new Date().toISOString() };
    const { error } = await sb.from("settings").upsert(row);
    if (error) return toast("Erro: " + error.message);
    S.settings = row; toast("Configurações salvas.");
  };

  /* ---------- início ---------- */
  if (S.recovering) authView("nova-senha"); else await start();
})();
