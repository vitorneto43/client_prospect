// O trabalho do ANT dentro dos softwares.
// Regra de ouro: consultar é livre; tudo o que grava vira um cartão, e só acontece quando a pessoa toca no botão.
import { q, usageOf, addUsage, PLANS, effectivePlan, phoneInfo } from "./_lib.js";
import { free } from "./search.js";

export const cut = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
export const tool = (name, description, properties, required = []) => ({ type: "function", function: { name, description, parameters: { type: "object", properties, required } } });
export const str = (description) => ({ type: "string", description });
const num = (description) => ({ type: "number", description });
export const plain = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
export const brl = (n) => Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\u00a0/g, " ");
export const hoje = (mais = 0) => new Date(Date.now() - 3 * 3600e3 + mais * 864e5).toISOString().slice(0, 10); // dia em Recife
const dia = (v) => (v instanceof Date ? v.toISOString() : String(v || "")).slice(0, 10);
export const br = (v) => dia(v).split("-").reverse().join("/");
const data = (v, campo) => { const s = String(v || "").trim(); if (!s) return null; if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s)) || new Date(s).toISOString().slice(0, 10) !== s) throw new Error(`${campo}: use uma data no formato AAAA-MM-DD.`); return s; };
const ESPERA = { cartao: "Um cartão apareceu na tela. NADA foi gravado ainda: só acontece quando a pessoa tocar no botão do cartão. Diga isso em uma frase curta e não repita os dados." };

/** Acha um registro pelo nome que a pessoa usou. Na dúvida, devolve as opções em vez de adivinhar. */
export function achar(lista, busca, campos, rotulo, oque) {
  const b = plain(busca); if (!b) throw new Error(`Diga qual ${oque}.`);
  const val = (x) => campos.map((c) => plain(x[c])).filter(Boolean);
  let r = lista.filter((x) => val(x).includes(b));
  if (!r.length) r = lista.filter((x) => val(x).some((v) => v.includes(b)));
  if (!r.length) { const ps = b.split(/\s+/).filter((p) => p.length > 1); r = lista.filter((x) => { const t = val(x).join(" "); return ps.length && ps.every((p) => t.includes(p)); }); }
  if (r.length === 1) return r[0];
  if (!r.length) throw new Error(`Não achei ${oque} com "${cut(busca, 60)}". Pergunte à pessoa o nome certo.`);
  throw new Error(`Achei mais de um resultado para "${cut(busca, 60)}": ${r.slice(0, 6).map(rotulo).join("; ")}. Pergunte qual é.`);
}

/* ================= para todo mundo, sem conector ================= */
export const SEMPRE = {
  tools: [
    tool("orcamento_criar", "Monta um orçamento bonito, com contas certas, pronto para salvar em PDF. Use quando a pessoa pedir orçamento ou proposta de preço. NUNCA invente item, quantidade ou preço: se faltar, pergunte antes.",
      { empresa: str("Nome da empresa de quem vende, se a pessoa disse"), cliente: str("Nome do cliente"), titulo: str("Do que é, como Box de banheiro"),
        itens: { type: "array", items: { type: "object", properties: { descricao: str("O item ou serviço"), quantidade: num("Quantidade"), unidade: str("un, m², m, hora"), preco: num("Preço de cada unidade em reais, dito pela pessoa") }, required: ["descricao", "quantidade", "preco"] } },
        desconto: num("Desconto em reais, se houver"), validade_dias: { type: "integer", description: "Só se a pessoa disse" }, pagamento: str("Condição de pagamento, se a pessoa disse"), prazo: str("Prazo de entrega, se a pessoa disse"), observacoes: str("Observações") }, ["cliente", "itens"]),
    tool("whatsapp_preparar", "Deixa uma mensagem pronta para a pessoa abrir no WhatsApp e enviar ela mesma. Use uma vez para cada destinatário, com texto próprio para ele. O número sai sozinho dos clientes salvos nos conectores.",
      { para: str("Nome da empresa ou do cliente"), texto: str("A mensagem completa, curta e educada"), numero: str("Só se a própria pessoa escreveu o número na conversa") }, ["para", "texto"]),
    tool("email_preparar", "Deixa um e-mail pronto, com assunto e texto, para a pessoa abrir no e-mail dela e enviar ela mesma. O endereço sai sozinho dos clientes salvos nos conectores.",
      { para: str("Nome da empresa ou do cliente"), assunto: str("Assunto curto"), texto: str("O e-mail completo"), endereco: str("Só se a própria pessoa escreveu o e-mail na conversa") }, ["assunto", "texto"])
  ],
  run: {
    async orcamento_criar(a, ctx) {
      const cent = (n) => Math.round(Number(n) * 100);
      const itens = (Array.isArray(a.itens) ? a.itens : []).slice(0, 60).map((i) => ({ descricao: cut(i.descricao, 160), quantidade: Number(i.quantidade), unidade: cut(i.unidade || "un", 10), preco: cent(i.preco) / 100 }));
      if (!itens.length || itens.some((i) => !i.descricao || !(i.quantidade > 0) || !(i.preco >= 0))) return { erro: "Falta descrição, quantidade ou preço de algum item. Pergunte à pessoa." };
      for (const i of itens) i.total = Math.round(i.quantidade * i.preco * 100) / 100;
      const soma = itens.reduce((s, i) => s + cent(i.total), 0), desconto = Math.max(0, cent(a.desconto || 0));
      if (desconto > soma) return { erro: "O desconto é maior que o total." };
      const v = Math.trunc(Number(a.validade_dias) || 0);
      const o = { empresa: cut(a.empresa || ctx.marca?.nome, 100), cliente: cut(a.cliente, 120), titulo: cut(a.titulo, 120), itens, subtotal: soma / 100, desconto: desconto / 100, total: (soma - desconto) / 100, data: hoje(), validade: v > 0 && v <= 365 ? hoje(v) : "", pagamento: cut(a.pagamento, 200), prazo: cut(a.prazo, 200), observacoes: cut(a.observacoes, 600) };
      ctx.mostrar({ tipo: "orcamento", orcamento: o });
      return { pronto: true, total: brl(o.total), aviso: "O orçamento apareceu na tela, com botão para salvar em PDF. Diga só o total e não repita os itens." };
    },
    async email_preparar({ para, assunto, texto, endereco }, ctx) {
      const t = String(texto || "").trim().slice(0, 6000), a = cut(assunto, 160); if (!t || !a) return { erro: "Falta o assunto ou o texto." };
      let nome = cut(para, 120), e = cut(endereco, 160).toLowerCase();
      // endereço só vale se a pessoa escreveu ou se está salvo: o modelo não pode inventar
      if (e) { if (!/^[^@\s?&]+@[^@\s?&]+\.[^@\s?&]+$/.test(e) || !ctx.dito.toLowerCase().includes(e)) return { erro: "Esse e-mail não foi escrito pela pessoa. Peça o endereço a ela." }; }
      else if (nome && (ctx.user || ctx.fx)) {
        const g = []; if (ctx.user) g.push(...await q("select name, email from leads where user_id = $1", [ctx.user.id])); if (ctx.fx) g.push(...(await fx(ctx, "/clients")).map((x) => ({ name: x.name, email: x.email })));
        try { const c = achar(g, nome, ["name"], (x) => x.name, "o cliente"); nome = c.name; e = /^[^@\s?&]+@[^@\s?&]+$/.test(c.email || "") ? c.email : ""; } catch (x) { if (/mais de um/.test(x.message)) throw x; }
      }
      ctx.mostrar({ tipo: "email", nome, email: e, titulo: a, texto: t });
      return { pronto: true, aviso: `O e-mail apareceu num cartão com o botão para abrir no e-mail da pessoa.${e ? "" : " Não há endereço salvo: ela preenche ao abrir."} Quem envia é ela. Não repita o texto.` };
    },
    async whatsapp_preparar({ para, texto, numero }, ctx) {
      const t = String(texto || "").trim().slice(0, 1500); if (!t) return { erro: "Falta o texto." };
      const d = String(numero || "").replace(/\D/g, ""); let nome = cut(para, 120), zap = "", lead = null;
      if (d) {
        // o número só vale se a pessoa escreveu: o modelo não pode inventar telefone
        if (d.length < 10 || !ctx.dito.replace(/\D/g, "").includes(d.replace(/^55(?=\d{10})/, ""))) return { erro: "Esse número não foi escrito pela pessoa. Peça o número a ela." };
        zap = d.length <= 11 ? "55" + d : d;
      } else {
        const gente = [];
        if (ctx.user) gente.push(...(await q("select id, name, whatsapp, phone from leads where user_id = $1", [ctx.user.id])).map((x) => ({ ...x, lead: true })));
        if (ctx.fx) gente.push(...(await fx(ctx, "/clients")).map((x) => ({ name: x.name, phone: x.phone })));
        if (!gente.length) return { erro: "Não há clientes salvos nos conectores ligados. Peça o número à pessoa." };
        const c = achar(gente, para, ["name"], (x) => x.name, "o cliente");
        nome = c.name; zap = c.whatsapp || phoneInfo(c.phone).whatsapp; if (c.lead) lead = c.id;
        if (!zap) return { erro: `${c.name} não tem celular salvo${c.phone ? `, só o telefone ${c.phone}` : ""}.` };
      }
      ctx.mostrar({ tipo: "zap", nome, numero: zap, texto: t, ...(lead ? { bilhete: ctx.bilhete("prospect_contato", { id: lead, texto: t }) } : {}) });
      return { pronto: true, para: nome, aviso: "A mensagem apareceu num cartão com o botão do WhatsApp. Quem envia é a pessoa. Não repita o texto." };
    }
  }
};

/* ================= Client Prospect ================= */
const ETAPAS = ["novo", "contatado", "negociando", "proposta", "ganho", "perdido"];
const CAMPOS = ["name", "niche", "city", "state", "address", "phone", "whatsapp", "email", "website", "instagram", "facebook", "rating", "reviews", "maps_url", "source", "source_id"];
const mudar = (id, u) => ["update leads set stage = coalesce($3, stage), value = coalesce($4, value), next_action = coalesce($5::date, next_action), is_client = is_client or $3 = 'ganho', client_since = case when $3 = 'ganho' then coalesce(client_since, now()) else client_since end, updated_at = now() where id = $1 and user_id = $2 returning name, stage", [id, u]];

export const PROSPECT = {
  nome: "Client Prospect", resumo: "Acha empresas, salva no seu CRM, muda etapas, marca retornos e diz quem chamar hoje.", entrar: true,
  tools: [
    tool("prospect_buscar", "Busca empresas novas por tipo e cidade, já tirando as que a pessoa tem salvas. Mostra sozinho um botão para salvar todas no CRM. Cada empresa trazida gasta 1 do limite mensal da conta.",
      { tipo: str("Tipo de empresa, como clínica odontológica"), cidade: str("Cidade"), uf: str("Sigla do estado"), quantidade: { type: "integer", description: "De 1 a 20. Padrão 10" } }, ["tipo", "cidade", "uf"]),
    tool("prospect_meus_clientes", "Consulta as empresas salvas no CRM, com etapa, valor e próximo retorno.", { etapa: { type: "string", enum: ETAPAS }, busca: str("Parte do nome") }),
    tool("prospect_quem_chamar", "Diz quem a pessoa deve chamar hoje: retornos marcados e vencidos, propostas e conversas paradas, e o resumo do funil."),
    tool("prospect_atualizar", "Prepara a mudança de uma empresa do CRM: etapa, valor, data do próximo retorno ou anotação. Mostra um cartão para a pessoa aprovar.",
      { empresa: str("Nome da empresa salva"), etapa: { type: "string", enum: ETAPAS }, valor: num("Valor do negócio em reais"), retorno: str("Data do próximo retorno, AAAA-MM-DD"), anotacao: str("O que aconteceu") }, ["empresa"])
  ],
  run: {
    async prospect_buscar({ tipo, cidade, uf, quantidade }, ctx) {
      const u = ctx.user, lim = PLANS[effectivePlan(u)].limit, left = lim - await usageOf(u.id);
      if (left <= 0) return { erro: `As ${lim} empresas do plano deste mês no Client Prospect já foram usadas.` };
      const tem = new Set((await q("select source || ':' || source_id as k from leads where user_id = $1", [u.id])).map((x) => x.k));
      const cnpj = new Set([...tem].filter((k) => k.startsWith("receita:")).map((k) => k.slice(8)));
      const quer = Math.max(1, Math.min(Math.trunc(Number(quantidade)) || 10, 20, left));
      const list = (await free(cut(tipo, 60), cut(cidade, 60), cut(uf, 2).toUpperCase(), Math.min(quer + 10, 30), cnpj)).filter((x) => !tem.has(`${x.source}:${x.source_id}`)).slice(0, quer);
      if (!list.length) return { empresas: [], aviso: "Nenhuma empresa nova. Sugira outra cidade ou outro tipo." };
      await addUsage(u.id, list.length);
      ctx.confirmar({ titulo: `Salvar ${list.length} ${list.length === 1 ? "empresa" : "empresas"} no Client Prospect`, linhas: list.map((x) => x.name), botao: list.length === 1 ? "Salvar empresa" : "Salvar todas", acao: "prospect_salvar", dados: list.map((x) => Object.fromEntries(CAMPOS.map((k) => [k, typeof x[k] === "string" ? x[k].slice(0, 240) : x[k] ?? null]))) });
      return { restam_no_mes: left - list.length, aviso: "Um cartão para salvar todas já apareceu. Nada foi salvo ainda.", empresas: list.map((x) => ({ nome: x.name, telefone: x.phone || "", whatsapp: x.whatsapp || "", email: x.email || "", site: x.website || "", endereco: cut(x.address, 100) })) };
    },
    async prospect_meus_clientes({ etapa, busca }, { user }) {
      const rows = await q("select name, niche, city, stage, value, whatsapp, phone, next_action from leads where user_id = $1 and ($2::text is null or stage = $2) and ($3::text is null or name ilike '%' || $3 || '%') order by updated_at desc limit 40", [user.id, ETAPAS.includes(etapa) ? etapa : null, cut(busca, 80) || null]);
      return { mostrados: rows.length, empresas: rows.map((r) => ({ nome: r.name, tipo: r.niche, cidade: r.city, etapa: r.stage, valor: Number(r.value) ? brl(r.value) : "", contato: r.whatsapp ? "tem WhatsApp" : r.phone ? "só telefone" : "sem telefone", retorno: r.next_action ? br(r.next_action) : "" })) };
    },
    async prospect_quem_chamar(_, { user }) {
      const abertas = "stage not in ('ganho', 'perdido')";
      const [marcados, parados, novos, funil] = await Promise.all([
        q(`select name, stage, next_action, value from leads where user_id = $1 and ${abertas} and next_action <= $2::date order by next_action limit 15`, [user.id, hoje()]),
        q(`select name, stage, updated_at, value from leads where user_id = $1 and stage in ('contatado', 'negociando', 'proposta') and (next_action is null) and updated_at < now() - interval '4 days' order by (stage = 'proposta') desc, value desc nulls last, updated_at limit 10`, [user.id]),
        q("select name, city from leads where user_id = $1 and stage = 'novo' and whatsapp is not null order by created_at desc limit 5", [user.id]),
        q("select stage, count(*)::int as n, coalesce(sum(value), 0) as v from leads where user_id = $1 group by stage", [user.id])
      ]);
      return { retornos_ate_hoje: marcados.map((r) => ({ nome: r.name, etapa: r.stage, marcado: br(r.next_action), valor: brl(r.value) })), parados_sem_retorno: parados.map((r) => ({ nome: r.name, etapa: r.stage, dias_parado: Math.floor((Date.now() - new Date(r.updated_at)) / 864e5), valor: brl(r.value) })), novos_com_whatsapp: novos.map((r) => ({ nome: r.name, cidade: r.city })), funil: funil.map((r) => ({ etapa: r.stage, empresas: r.n, valor: brl(r.v) })) };
    },
    async prospect_atualizar(a, ctx) {
      const l = achar(await q("select id, name, stage, value, next_action from leads where user_id = $1", [ctx.user.id]), a.empresa, ["name"], (x) => x.name, "a empresa");
      const d = { id: l.id, etapa: ETAPAS.includes(a.etapa) && a.etapa !== l.stage ? a.etapa : null, de: l.stage, valor: Number(a.valor) >= 0 && a.valor != null ? Math.round(Number(a.valor) * 100) / 100 : null, retorno: data(a.retorno, "Retorno"), nota: cut(a.anotacao, 1000) || null };
      const linhas = [d.etapa && `Etapa: ${l.stage} → ${d.etapa}`, d.valor != null && `Valor: ${brl(d.valor)}`, d.retorno && `Retorno: ${br(d.retorno)}`, d.nota && `Anotação: ${d.nota}`].filter(Boolean);
      if (!linhas.length) return { aviso: `${l.name} já está assim. Nada para mudar.` };
      ctx.confirmar({ titulo: `Atualizar ${l.name}`, linhas, botao: "Salvar", acao: "prospect_mudar", dados: d }); return ESPERA;
    }
  },
  fazer: {
    async prospect_salvar(rows, { user }) {
      let n = 0;
      for (const r of rows.slice(0, 20)) n += (await q(`insert into leads (user_id, ${CAMPOS.join(", ")}) values ($1, ${CAMPOS.map((_, i) => "$" + (i + 2)).join(", ")}) on conflict (user_id, source, source_id) do nothing returning id`, [user.id, ...CAMPOS.map((k) => (r[k] === "" ? null : r[k]))])).length;
      return n === 1 ? "1 empresa salva no Client Prospect" : `${n} empresas salvas no Client Prospect`;
    },
    async prospect_mudar(d, { user }) {
      const [t, p] = mudar(d.id, user.id), [l] = await q(t, [...p, d.etapa, d.valor, d.retorno]);
      if (!l) throw Object.assign(new Error("Essa empresa não está mais no seu CRM."), { nada: true });
      if (d.etapa) await q("insert into activities (user_id, lead_id, type, content) values ($1, $2, 'etapa', $3)", [user.id, d.id, `${d.de} → ${d.etapa} (pelo ANT)`]);
      if (d.nota) await q("insert into activities (user_id, lead_id, type, content) values ($1, $2, 'nota', $3)", [user.id, d.id, d.nota]);
      return `${l.name} atualizada`;
    },
    // A pessoa abriu o WhatsApp: registra o contato e tira a empresa de "novo"
    async prospect_contato(d, { user }) {
      const [l] = await q("update leads set stage = case when stage = 'novo' then 'contatado' else stage end, message = $3, updated_at = now() where id = $1 and user_id = $2 returning name", [d.id, user.id, d.texto]);
      if (!l) throw Object.assign(new Error("Essa empresa não está mais no seu CRM."), { nada: true });
      await q("insert into activities (user_id, lead_id, type, content) values ($1, $2, 'whatsapp', $3)", [user.id, d.id, "Conversa aberta pelo ANT: " + d.texto.slice(0, 140)]);
      return `Contato com ${l.name} registrado no CRM`;
    }
  }
};

/* ================= FX: usa a própria API do FX, com o login e as permissões da pessoa ================= */
const FX_API = () => (process.env.FX_API_URL || "https://fx-kyhj.vercel.app").replace(/\/+$/, "").replace(/\/api$/, "") + "/api";
export async function fx(ctx, path, body, method = "POST") {
  let r;
  try { r = await fetch(FX_API() + path, { method: body ? method : "GET", headers: { authorization: "Bearer " + ctx.fx, "content-type": "application/json" }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(20000) }); }
  catch { throw new Error(body ? "O FX demorou para responder. Confira no FX se foi salvo antes de tentar de novo." : "O FX não respondeu agora."); }
  const d = await r.json().catch(() => null);
  if (r.status === 401) { ctx.vencido?.("fx"); throw Object.assign(new Error("O acesso ao FX venceu. A pessoa precisa adicionar o conector FX de novo."), { nada: true }); }
  if (!r.ok) throw Object.assign(new Error(cut(d?.message, 200) || "O FX não respondeu agora."), { nada: r.status < 500 });
  return d;
}
export async function fxEntrar(email, password) {
  let r; try { r = await fetch(FX_API() + "/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password, app: "ant" }), signal: AbortSignal.timeout(20000) }); } catch { return { erro: "O FX não respondeu agora. Tente de novo em um minuto.", status: 503 }; }
  const d = await r.json().catch(() => ({}));
  return r.ok && d.token ? { token: d.token } : { erro: r.status === 401 ? "E-mail ou senha incorretos." : "O FX não respondeu agora. Tente de novo em um minuto.", status: r.status === 401 ? 401 : 503 };
}
export const ETAPA_FX = { new_work: "obra nova", purchases: "compras", scheduling: "agendamento", execution: "execução", completed: "concluída" };
const TIPOS_FX = { medicao: ["survey", "Medição"], instalacao: ["installation", "Instalação"], manutencao: ["maintenance", "Manutenção"], retorno: ["return", "Retorno"], entrega: ["delivery", "Entrega"], outro: ["other", "Compromisso"] };
const quando = (v) => new Date(v).toLocaleString("pt-BR", { timeZone: "America/Recife", weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const obras = async (ctx) => (ctx.obras ??= await fx(ctx, "/work-central"));
export const obra = async (ctx, nome) => achar(await obras(ctx), nome, ["work_number", "name", "client_name"], (w) => `${w.work_number} ${w.name}${w.client_name ? " de " + w.client_name : ""}`, "a obra");
export const rot = (w) => `${w.name}${w.client_name ? ", de " + w.client_name : ""}`;

export const FX = {
  nome: "FX", resumo: "Cuida da vidraçaria: abre obras, agenda instalações, lança contas e mostra o que está atrasado.", entrar: true,
  tools: [
    tool("fx_meu_dia", "O que precisa de atenção na vidraçaria: agenda dos próximos 7 dias, contas vencidas, obras travadas ou no prejuízo e material acabando."),
    tool("fx_obras", "Lista as obras com cliente, etapa e datas.", { busca: str("Parte do nome da obra ou do cliente"), etapa: { type: "string", enum: Object.keys(ETAPA_FX) } }),
    tool("fx_obra", "Detalhes de uma obra: serviços, pendências, materiais e dinheiro.", { obra: str("Número, nome da obra ou cliente") }, ["obra"]),
    tool("fx_estoque", "Consulta o estoque.", { busca: str("Parte do nome do material"), acabando: { type: "boolean", description: "Só o que está no mínimo ou abaixo" } }),
    tool("fx_abrir_obra", "Prepara a abertura de uma obra. Se o cliente ainda não existe no FX, ele é cadastrado junto. Mostra um cartão para aprovar.", { cliente: str("Nome do cliente"), telefone: str("Telefone, se a pessoa disse"), obra: str("Nome da obra, como Box do banheiro"), valor: num("Valor fechado em reais, se a pessoa disse"), endereco: str("Endereço"), previsao: str("Data prevista, AAAA-MM-DD") }, ["cliente", "obra"]),
    tool("fx_agendar", "Prepara um compromisso na agenda de uma obra. Mostra um cartão para aprovar.", { obra: str("Obra ou cliente"), tipo: { type: "string", enum: Object.keys(TIPOS_FX) }, data: str("AAAA-MM-DD"), hora: str("HH:MM"), duracao_horas: num("Padrão 2"), observacao: str("Observação") }, ["obra", "tipo", "data", "hora"]),
    tool("fx_lancar_conta", "Prepara uma conta a receber ou a pagar de uma obra. Mostra um cartão para aprovar.", { obra: str("Obra ou cliente"), tipo: { type: "string", enum: ["receber", "pagar"] }, descricao: str("Do que é"), valor: num("Valor em reais, dito pela pessoa"), vencimento: str("AAAA-MM-DD"), ja_pago: { type: "boolean" } }, ["obra", "tipo", "descricao", "valor"]),
    tool("fx_criar_pendencia", "Prepara uma pendência para alguém resolver numa obra. Mostra um cartão para aprovar.", { obra: str("Obra ou cliente"), titulo: str("O que fazer"), responsavel: str("Nome de quem faz"), prazo: str("AAAA-MM-DD"), urgente: { type: "boolean" } }, ["obra", "titulo"])
  ],
  run: {
    async fx_meu_dia(_, ctx) {
      const [ag, fin, est] = await Promise.all([fx(ctx, `/work-schedule/overview?from=${hoje()}&to=${hoje(7)}`), fx(ctx, "/work-finance/dashboard"), fx(ctx, "/products")]);
      return {
        agenda_7_dias: ag.events.filter((e) => e.status !== "cancelled").slice(0, 20).map((e) => ({ quando: quando(e.start_at), o_que: e.title, obra: e.work_name, cliente: e.client_name, confirmado: e.client_confirmed ? "sim" : "não" })),
        contas_vencidas: fin.overdue.slice(0, 15).map((e) => ({ tipo: e.entry_type === "revenue" ? "a receber" : "a pagar", valor: brl(e.amount), venceu: br(e.due_at), descricao: e.description, obra: e.work_name, cliente: e.client_name })),
        obras_no_prejuizo: fin.works.filter((w) => Number(w.projected_result) < 0).slice(0, 8).map((w) => ({ obra: w.work_name || w.name, resultado_previsto: brl(w.projected_result) })),
        obras_travadas: ag.readiness.filter((r) => r.readiness_status !== "ready" && r.flow_stage !== "completed").slice(0, 10).map((r) => ({ obra: r.work_name, cliente: r.client_name, motivo: r.waiting_reason || (r.readiness_status === "purchase_pending" ? "compra pendente" : "falta material") })),
        material_acabando: est.filter((p) => p.low_stock).slice(0, 15).map((p) => ({ material: p.name, tem: `${Number(p.quantity)} ${p.unit}`, minimo: Number(p.minimum_stock) })),
        a_receber_total: brl(fin.summary?.receivable)
      };
    },
    async fx_obras({ busca, etapa }, ctx) {
      const b = plain(busca), r = (await obras(ctx)).filter((w) => (!etapa || w.flow_stage === etapa) && (!b || [w.name, w.client_name, w.work_number].some((v) => plain(v).includes(b))));
      return { total: r.length, obras: r.slice(0, 30).map((w) => ({ numero: w.work_number, obra: w.name, cliente: w.client_name, etapa: ETAPA_FX[w.flow_stage] || w.flow_stage, data: br(w.scheduled_date || w.planned_date), pendencias: w.open_task_count, valor: brl(w.contracted_value) })) };
    },
    async fx_obra({ obra: n }, ctx) {
      const w = await obra(ctx, n), [d, f] = await Promise.all([fx(ctx, "/work-central/" + w.id), fx(ctx, "/work-finance/works/" + w.id)]);
      return { obra: rot(w), etapa: ETAPA_FX[w.flow_stage] || w.flow_stage, endereco: w.address, servicos: d.services.slice(0, 15).map((s) => [s.service_type, s.environment].filter(Boolean).join(", ")), pendencias: d.tasks.filter((t) => !["resolved", "cancelled"].includes(t.status)).slice(0, 15).map((t) => ({ o_que: t.title, quem: t.responsible_name, prazo: br(t.due_date) })), dinheiro: { contratado: brl(f.summary.contract_value), recebido: brl(f.summary.revenue_received), falta_receber: brl(f.summary.receivable_balance), custo: brl(f.summary.total_cost_committed), resultado_previsto: brl(f.summary.projected_result) }, contas: f.entries.slice(0, 20).map((e) => ({ tipo: e.entry_type === "revenue" ? "receber" : "pagar", descricao: e.description, valor: brl(e.amount), vence: br(e.due_at), situacao: { planned: "em aberto", paid: "pago", cancelled: "cancelado" }[e.status] || e.status })) };
    },
    async fx_estoque({ busca, acabando }, ctx) {
      const b = plain(busca), r = (await fx(ctx, "/products")).filter((p) => (!acabando || p.low_stock) && (!b || plain(p.name).includes(b)));
      return { total: r.length, materiais: r.slice(0, 40).map((p) => ({ material: p.name, tem: `${Number(p.quantity)} ${p.unit}`, minimo: Number(p.minimum_stock), custo_medio: brl(p.average_cost) })) };
    },
    async fx_abrir_obra(a, ctx) {
      const nome = cut(a.cliente, 160), b = plain(nome); if (!b || !cut(a.obra, 180)) return { erro: "Falta o nome do cliente ou da obra." };
      const iguais = (await fx(ctx, "/clients")).filter((c) => plain(c.name) === b); if (iguais.length > 1) return { erro: `Há ${iguais.length} clientes chamados ${nome} no FX. Abra essa obra pelo FX para escolher o certo.` };
      const c = iguais[0], valor = a.valor != null && Number(a.valor) > 0 ? Math.round(Number(a.valor) * 100) / 100 : 0, prev = data(a.previsao, "Previsão");
      ctx.confirmar({ titulo: "Abrir obra no FX", linhas: [cut(a.obra, 180), `Cliente: ${c ? c.name : nome + " (será cadastrado agora)"}`, !c && a.telefone && `Telefone: ${cut(a.telefone, 40)}`, valor && `Valor: ${brl(valor)}`, a.endereco && `Endereço: ${cut(a.endereco, 200)}`, prev && `Previsão: ${br(prev)}`].filter(Boolean), botao: "Abrir obra", acao: "fx_enviar", dados: { path: "/work-central/from-deal", body: { ...(c ? { client_id: c.id } : { client_name: nome, client_phone: cut(a.telefone, 40) || null }), name: cut(a.obra, 180), contracted_value: valor, address: cut(a.endereco, 300) || null, expected_date: prev }, feito: `Obra ${cut(a.obra, 100)} aberta no FX` } });
      return ESPERA;
    },
    async fx_agendar(a, ctx) {
      const w = await obra(ctx, a.obra), [tipo, nome] = TIPOS_FX[a.tipo] || TIPOS_FX.outro, d = data(a.data, "Data"), h = String(a.hora || "").match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
      if (!d || !h) return { erro: "Falta a data ou a hora." };
      const ini = new Date(`${d}T${h[1].padStart(2, "0")}:${h[2]}:00-03:00`), fim = new Date(+ini + Math.max(.5, Math.min(Number(a.duracao_horas) || 2, 12)) * 3600e3);
      if (ini < Date.now()) return { erro: `${quando(ini)} já passou. Confira a data com a pessoa.` };
      const vizinhos = (await fx(ctx, `/work-schedule/overview?from=${d}&to=${d}`)).events.filter((e) => e.status !== "cancelled" && new Date(e.start_at) < fim && new Date(e.end_at) > ini);
      ctx.confirmar({ titulo: `${nome}: ${rot(w)}`, linhas: [quando(ini) + " até " + new Date(fim).toLocaleTimeString("pt-BR", { timeZone: "America/Recife", hour: "2-digit", minute: "2-digit" }), cut(a.observacao, 300), ...vizinhos.slice(0, 3).map((e) => `Atenção: no mesmo horário já tem ${e.title}`)].filter(Boolean), botao: "Agendar", acao: "fx_enviar", dados: { path: "/work-schedule/events", body: { work_id: w.id, event_type: tipo, title: cut(`${nome}: ${w.name}`, 220), start_at: ini.toISOString(), end_at: fim.toISOString(), address: w.address || null, notes: cut(a.observacao, 300) || null }, feito: `${nome} de ${w.name} agendada para ${quando(ini)}` } });
      return ESPERA;
    },
    async fx_lancar_conta(a, ctx) {
      const w = await obra(ctx, a.obra), v = Math.round(Number(a.valor) * 100) / 100, venc = data(a.vencimento, "Vencimento"); if (!(v > 0)) return { erro: "Falta o valor." };
      const rec = a.tipo === "receber", d = cut(a.descricao, 200) || (rec ? "Recebimento" : "Despesa");
      ctx.confirmar({ titulo: `${rec ? "Conta a receber" : "Conta a pagar"}: ${brl(v)}`, linhas: [d, `Obra: ${rot(w)}`, venc && `Vencimento: ${br(venc)}`, a.ja_pago && "Já está paga"].filter(Boolean), botao: "Lançar", acao: "fx_enviar", dados: { path: `/work-finance/works/${w.id}/entries`, body: { entry_type: rec ? "revenue" : "expense", description: d, amount: v, due_at: venc, ...(a.ja_pago ? { status: "paid", paid_at: hoje() } : {}) }, feito: `${brl(v)} ${rec ? "a receber" : "a pagar"} lançado em ${w.name}` } });
      return ESPERA;
    },
    async fx_criar_pendencia(a, ctx) {
      const w = await obra(ctx, a.obra), t = cut(a.titulo, 220), prazo = data(a.prazo, "Prazo"); if (!t) return { erro: "Falta dizer o que fazer." };
      ctx.confirmar({ titulo: `Pendência: ${t}`, linhas: [`Obra: ${rot(w)}`, a.responsavel && `Responsável: ${cut(a.responsavel, 160)}`, prazo && `Prazo: ${br(prazo)}`, a.urgente && "Urgente"].filter(Boolean), botao: "Criar pendência", acao: "fx_enviar", dados: { path: `/work-central/${w.id}/tasks`, body: { task_type: "general", title: t, responsible_name: cut(a.responsavel, 160) || null, due_date: prazo, priority: a.urgente ? "high" : "normal" }, feito: `Pendência criada em ${w.name}` } });
      return ESPERA;
    }
  },
  // O caminho vem do bilhete assinado pelo servidor, nunca da página
  fazer: { async fx_enviar(d, ctx) { await fx(ctx, d.path, d.body); return d.feito; } }
};
