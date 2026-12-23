import NICHES from "./_niches.js";

// SEO: uma página para cada nicho (/prospeccao/clinica-odontologica), o índice de nichos,
// sitemap.xml e robots.txt. Cada página tem título, descrição, dados estruturados e links internos.
// Endereço oficial: o Google precisa ver sempre o mesmo domínio, mesmo se a página abrir pelo endereço da Vercel
const SITE = "https://www.clientprospect.online";
export const slug = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const BY_SLUG = new Map(NICHES.map(([n, g]) => [slug(n), { name: n, group: g }]));
const CITIES = ["São Paulo", "Rio de Janeiro", "Belo Horizonte", "Brasília", "Salvador", "Fortaleza", "Recife", "Curitiba", "Porto Alegre", "Manaus", "Goiânia", "Belém", "Campinas", "Florianópolis", "Natal", "João Pessoa"];

// Páginas do produto: uma para cada assunto que o cliente procura
const PRODUTO = {
  "software-de-prospeccao": { nome: "Software de prospecção", h1: "Software de prospecção de clientes", title: "Software de prospecção de clientes B2B | Client Prospect", desc: "Encontre empresas por nicho e cidade, veja telefone, WhatsApp e e-mail e acompanhe cada venda no CRM. Comece grátis, com 50 empresas por mês.",
    lead: "Escolha o tipo de empresa e a cidade. O Client Prospect mostra os contatos e organiza cada conversa até a venda.",
    blocos: [["O que ele faz", ["Busca empresas por nicho e cidade em todo o Brasil", "Mostra telefone, WhatsApp, e-mail, site e endereço, quando disponíveis", "Dá uma nota de potencial de 0 a 100", "Sugere a primeira mensagem", "Guarda tudo em um CRM"]], ["Para quem serve", ["Agências, contadores e consultores", "Representantes e vendedores", "Quem vende serviço ou sistema para empresas"]]],
    faq: [["Ele dispara mensagem em massa?", "Não. Você fala com cada empresa individualmente, pelo seu WhatsApp ou e-mail."], ["Preciso instalar?", "Não. Funciona no navegador, no celular e no computador."]] },
  "lista-de-empresas": { nome: "Lista de empresas", h1: "Lista de empresas por cidade e segmento", title: "Lista de empresas por cidade e segmento | Client Prospect", desc: "Monte sua lista de empresas por cidade e segmento, com telefone, WhatsApp, e-mail e endereço, e baixe em Excel. Grátis até 50 por mês.",
    lead: "Monte a sua lista na hora, só com o segmento e a cidade que interessam, e baixe em Excel.",
    blocos: [["O que vem na lista", ["Nome e endereço", "Telefone, com indicação de WhatsApp", "E-mail, site e redes sociais, quando a empresa publica"]], ["Cuidados que tomamos", ["Telefone de outro estado ou repetido em várias empresas é descartado", "As empresas mais novas aparecem primeiro", "Mostramos o mês da base usada na busca"]]],
    faq: [["Dá para baixar em Excel?", "Sim. A busca, o CRM e a lista de clientes podem ser baixados em planilha."], ["Os dados estão sempre certos?", "Nem sempre. Empresas mudam de telefone e de endereço. Confirme o contato na primeira mensagem."]] },
  "crm-de-vendas": { nome: "CRM de vendas", h1: "CRM de vendas que já vem com os clientes para procurar", title: "CRM de vendas com busca de clientes | Client Prospect", desc: "CRM de vendas simples, para acompanhar cada negociação e achar novos clientes no mesmo lugar. Plano grátis, sem cartão para começar.",
    lead: "Você acha a empresa, salva no CRM e acompanha até fechar, tudo no mesmo lugar.",
    blocos: [["No CRM você pode", ["Mover cada empresa pelas etapas da venda", "Anotar as conversas", "Marcar a próxima ação para não esquecer o retorno", "Registrar o valor da negociação", "Separar quem já virou cliente"]]],
    faq: [["Tem plano gratuito?", "Sim. O plano grátis inclui o CRM, o painel e 50 empresas por mês."], ["Consigo levar meus dados embora?", "Sim. O CRM inteiro pode ser baixado em Excel."]] },
  "precos": { nome: "Preços", h1: "Quanto custa um CRM de vendas com busca de clientes?", title: "Quanto custa? Preços do CRM de vendas | Client Prospect", desc: "Plano grátis com 50 empresas por mês, Pro por R$ 97 e Empresa por R$ 297 por mês. Veja o que está em cada plano do Client Prospect.",
    lead: "Você começa sem pagar e só muda de plano se precisar de mais empresas.",
    blocos: [["Grátis: R$ 0", ["50 empresas por mês", "CRM e painel", "Exportação para Excel"]], ["Pro: R$ 97 por mês", ["2.000 empresas por mês", "Mensagens sugeridas ilimitadas", "Busca de e-mail e WhatsApp nos sites", "Suporte por WhatsApp"]], ["Empresa: R$ 297 por mês", ["10.000 empresas por mês", "Mensagens sugeridas ilimitadas", "Suporte prioritário"]]],
    faq: [["Qual plano escolher?", "Comece no grátis. Se as 50 empresas acabarem antes do fim do mês, o Pro é o próximo passo."]] },
};

export default function handler(req, res) {
  const site = SITE;
  const page = req.query.page, s = req.query.slug;

  if (page === "robots") {
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    return res.send(`User-agent: *\nAllow: /\nDisallow: /app\nDisallow: /api/\n\nSitemap: ${site}/sitemap.xml\n`);
  }
  if (page === "sitemap") {
    const urls = ["/", ...Object.keys(PRODUTO).map((k) => "/" + k), "/prospeccao", "/privacidade", "/termos", ...NICHES.map(([n]) => "/prospeccao/" + slug(n))];
    res.setHeader("Content-Type", "application/xml; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=86400");
    return res.send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `<url><loc>${site}${u}</loc><changefreq>${u === "/" ? "weekly" : "monthly"}</changefreq><priority>${u === "/" ? "1.0" : u === "/prospeccao" ? "0.9" : "0.7"}</priority></url>`).join("\n")}\n</urlset>`);
  }

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=86400, stale-while-revalidate=604800");

  const prod = Object.hasOwn(PRODUTO, String(req.query.produto)) ? PRODUTO[req.query.produto] : null;
  if (prod) {
    const outros = Object.entries(PRODUTO).filter(([, x]) => x !== prod);
    const body = `<section class="hero"><div class="wrap"><p class="crumbs"><a href="/">Início</a> › ${esc(prod.nome)}</p>
      <h1>${esc(prod.h1)}</h1><p class="lead">${esc(prod.lead)}</p><a class="btn big" href="/app#cadastro">Começar grátis</a></div></section>
      <section><div class="wrap two">${prod.blocos.map(([t, l]) => `<div><h2>${esc(t)}</h2><ul class="check">${l.map((i) => `<li>${esc(i)}</li>`).join("")}</ul></div>`).join("")}</div></section>
      <section class="alt"><div class="wrap"><h2>Perguntas frequentes</h2>${prod.faq.map(([a, b]) => `<details><summary>${esc(a)}</summary><p>${esc(b)}</p></details>`).join("")}</div></section>
      <section><div class="wrap"><h2>Veja também</h2><div class="links">${outros.map(([k, x]) => `<a href="/${k}">${esc(x.nome)}</a>`).join("")}<a href="/prospeccao">Empresas por nicho</a></div></div></section>`;
    return res.send(layout({ site, path: "/" + req.query.produto, title: prod.title, desc: prod.desc, body, ld: [breadcrumb(site, [["Início", "/"], [prod.nome, "/" + req.query.produto]])] }));
  }

  if (page === "nichos") {
    const groups = [...new Set(NICHES.map(n => n[1]))];
    const body = `<section class="hero"><div class="wrap"><p class="crumbs"><a href="/">Início</a> › Nichos</p>
      <h1>Prospecção de clientes por nicho</h1><p class="lead">Escolha o segmento e encontre empresas com telefone, WhatsApp, e-mail e endereço em qualquer cidade do Brasil. São ${NICHES.length} nichos.</p></div></section>
      <section><div class="wrap">${groups.map(g => `<h2>${esc(g)}</h2><div class="links">${NICHES.filter(n => n[1] === g).map(([n]) => `<a href="/prospeccao/${slug(n)}">${esc(n)}</a>`).join("")}</div>`).join("")}</div></section>`;
    return res.send(layout({ site, path: "/prospeccao", title: `Prospecção de clientes por nicho: ${NICHES.length} segmentos | Client Prospect`,
      desc: `Lista de empresas por nicho com telefone, WhatsApp e e-mail. ${NICHES.length} segmentos, de clínicas a transportadoras, com CRM para acompanhar as vendas.`, body,
      ld: [breadcrumb(site, [["Início", "/"], ["Nichos", "/prospeccao"]])] }));
  }

  const n = BY_SLUG.get(String(s || ""));
  if (!n) { res.status(404); return res.send(layout({ site, path: "/prospeccao", title: "Nicho não encontrado | Client Prospect", desc: "", noindex: true,
    body: `<section class="hero"><div class="wrap"><h1>Nicho não encontrado</h1><p class="lead"><a href="/prospeccao" style="color:#fff">Ver todos os nichos</a></p></div></section>` })); }

  const name = n.name, low = name.toLowerCase();
  const related = NICHES.filter(x => x[1] === n.group && x[0] !== name).slice(0, 12);
  const faq = [
    [`Como conseguir uma lista de empresas de ${low}?`, `No Client Prospect, você escolhe "${name}" e a cidade. O sistema mostra as empresas com telefone, WhatsApp, e-mail, site e endereço, e você salva as que interessam no CRM.`],
    [`Dá para baixar a lista de ${low} em Excel?`, `Sim. Qualquer busca, o CRM inteiro ou a lista de clientes podem ser baixados em planilha Excel com um clique.`],
    [`O Client Prospect envia mensagens em massa para ${low}?`, `Não. O Client Prospect mostra as empresas e organiza o seu CRM. Você aborda cada empresa individualmente, pelo seu WhatsApp ou e-mail, o que respeita a LGPD e evita bloqueios.`],
    [`Quanto custa prospectar ${low}?`, `Você pode começar grátis, com 50 empresas por mês. Os planos pagos liberam mais empresas por mês.`]
  ];
  const body = `
  <section class="hero"><div class="wrap">
    <p class="crumbs"><a href="/">Início</a> › <a href="/prospeccao">Nichos</a> › ${esc(name)}</p>
    <h1>Lista de empresas de ${esc(low)} com telefone, WhatsApp e e-mail</h1>
    <p class="lead">Encontre ${esc(low)} em qualquer cidade do Brasil, veja os contatos de cada empresa e acompanhe as negociações no CRM até a venda.</p>
    <a class="btn big" href="/app#cadastro">Buscar ${esc(low)} grátis</a>
  </div></section>
  <section><div class="wrap two">
    <div><h2>O que você recebe de cada empresa de ${esc(low)}</h2>
      <ul class="check"><li>Nome e endereço completo</li><li>Telefone e indicação de WhatsApp (celular)</li><li>E-mail, site, Instagram e Facebook, quando a empresa publica</li><li>Nota e número de avaliações, quando disponíveis</li><li>Nota de potencial de 0 a 100 e uma mensagem de abordagem sugerida</li></ul></div>
    <div><h2>Como prospectar ${esc(low)} em 3 passos</h2>
      <ol class="steps"><li><b>Busque</b> "${esc(name)}" e a cidade desejada.</li><li><b>Salve no CRM</b> as empresas com mais potencial.</li><li><b>Aborde uma a uma</b> pelo WhatsApp, telefone ou e-mail e registre cada conversa até fechar.</li></ol></div>
  </div></section>
  <section class="alt"><div class="wrap"><h2>Dicas para vender para ${esc(low)}</h2>
    <div class="tips">
      <p><b>Pesquise antes de chamar.</b> Veja o site e o Instagram da empresa e cite algo específico na primeira mensagem.</p>
      <p><b>Fale da dor do segmento.</b> Negócios de ${esc(low)} costumam valorizar mais clientes, menos tempo perdido e organização.</p>
      <p><b>Mensagem curta.</b> Apresente-se em uma frase, diga o benefício e termine com uma pergunta simples.</p>
      <p><b>Registre tudo no CRM.</b> Anote a resposta, marque a próxima ação e não deixe nenhum retorno esquecido.</p>
    </div></div></section>
  <section><div class="wrap"><h2>Encontre ${esc(low)} nas principais cidades</h2>
    <p class="muted">${CITIES.map(c => esc(name) + " em " + esc(c)).join(" · ")}</p></div></section>
  <section class="alt"><div class="wrap"><h2>Perguntas frequentes</h2>
    ${faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("")}</div></section>
  ${related.length ? `<section><div class="wrap"><h2>Outros nichos de ${esc(n.group.toLowerCase())}</h2><div class="links">${related.map(([r]) => `<a href="/prospeccao/${slug(r)}">${esc(r)}</a>`).join("")}<a href="/prospeccao">Todos os nichos →</a></div></div></section>` : ""}
  <section class="cta"><div class="wrap"><h2>Comece a prospectar ${esc(low)} agora</h2><p>Crie sua conta grátis e veja as primeiras empresas em menos de um minuto.</p><a class="btn big" href="/app#cadastro">Criar conta grátis</a></div></section>`;

  res.send(layout({ site, path: "/prospeccao/" + slug(name),
    title: `${name}: lista de empresas com telefone, WhatsApp e e-mail | Client Prospect`,
    desc: `Encontre empresas de ${low} em qualquer cidade, com telefone, WhatsApp, e-mail e endereço. Baixe em Excel e acompanhe as vendas no CRM. Comece grátis.`,
    body, ld: [breadcrumb(site, [["Início", "/"], ["Nichos", "/prospeccao"], [name, "/prospeccao/" + slug(name)]]),
      { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }] }));
}

function breadcrumb(site, items) {
  return { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: items.map(([name, path], i) => ({ "@type": "ListItem", position: i + 1, name, item: site + path })) };
}

function layout({ site, path, title, desc, body, ld = [], noindex = false }) {
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
${noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${site}${path}">`}
<meta property="og:type" content="website"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${site}${path}"><meta property="og:image" content="${site}/assets/og.png"><meta property="og:locale" content="pt_BR"><meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/assets/icon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;700;800&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/base.css">
<style>
.wrap{max-width:1100px;margin:0 auto;padding:0 20px}section{padding:52px 0}.alt{background:var(--card)}
.top{border-bottom:1px solid var(--line);background:var(--bg)}.top .wrap{display:flex;align-items:center;gap:12px;min-height:64px}
.logo{display:flex;align-items:center;gap:10px;font-weight:800;font-size:19px;text-decoration:none;color:var(--ink)}.logo i{width:32px;height:32px;border-radius:10px;background:var(--pri);display:grid;place-items:center;color:#fff;font-style:normal;font-size:14px}
.top nav{margin-left:auto;display:flex;gap:8px}
.hero{background:var(--pri);color:#fff}.hero h1{font-size:clamp(30px,4.6vw,48px);font-weight:800;letter-spacing:-.02em;max-width:860px}
.lead{font-size:18px;opacity:.92;max-width:700px;margin:14px 0 24px}.crumbs{font-size:14px;opacity:.85;margin:0 0 12px}.crumbs a{color:#fff}
.btn.big{background:#fff;color:var(--pri);border-color:#fff;min-height:52px;font-size:17px}
h2{font-size:clamp(22px,3vw,30px);font-weight:800;margin-bottom:16px}
.two{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:32px}@media(max-width:760px){.two{grid-template-columns:minmax(0,1fr)}}
.check{padding-left:20px;display:grid;gap:8px}.steps{padding-left:20px;display:grid;gap:10px}
.tips{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}@media(max-width:760px){.tips{grid-template-columns:minmax(0,1fr)}}.tips p{margin:0;padding:16px;border-left:4px solid var(--pri);background:var(--bg);border-radius:0 12px 12px 0}
.links{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:24px}.links a{padding:8px 14px;border:1px solid var(--line);border-radius:99px;text-decoration:none;color:var(--ink);background:var(--card);font-size:15px}.links a:hover{border-color:var(--pri);color:var(--pri)}
details{border-bottom:1px solid var(--line);padding:14px 0}summary{font-weight:700;cursor:pointer}details p{color:var(--muted);margin:10px 0 0}
.muted{color:var(--muted)}.cta{background:var(--acc);color:#fff;text-align:center}.cta .btn.big{color:var(--acc)}.cta p{font-size:18px}
footer{padding:28px 0;color:var(--muted);font-size:14px}footer .wrap{display:flex;flex-wrap:wrap;gap:14px;justify-content:space-between}footer a{color:var(--muted)}
</style>
${ld.map(x => `<script type="application/ld+json">${JSON.stringify(x).replace(/</g, "\\u003c")}</script>`).join("")}
</head><body>
<header class="top"><div class="wrap"><a class="logo" href="/"><i>CP</i>Client Prospect</a><nav><a class="btn sm ghost" href="/app">Entrar</a><a class="btn sm pri" href="/app#cadastro">Começar grátis</a></nav></div></header>
<main>${body}</main>
<footer><div class="wrap"><span>© ${new Date().getFullYear()} Client Prospect · Veiga Softwares</span><span><a href="/prospeccao">Nichos</a> · <a href="/privacidade">Privacidade e LGPD</a> · <a href="/termos">Termos de uso</a></span></div></footer>
</body></html>`;
}
