/* Assistente de abordagem — 100% grátis, roda no navegador (sem IA paga).
   Dá uma nota de potencial à empresa e monta mensagens sugeridas a partir do que o usuário vende. */
window.Assistant = (() => {
  // Nota de 0 a 100: quanto mais fácil de contatar e mais sinais de oportunidade, maior
  function score(l) {
    let s = 35;
    if (l.whatsapp) s += 20;           // contato direto e rápido
    if (l.email) s += 8;
    if (l.phone && !l.whatsapp) s += 5;
    if (!l.website) s += 10;           // sem site: costuma precisar de ajuda com presença e vendas
    if (l.instagram) s += 5;           // ativa nas redes: aberta a novidades
    if (l.reviews > 50) s += 7;        // movimento alto: tem orçamento
    if (l.rating && l.rating < 4.2) s += 5; // espaço para melhorar a experiência
    return Math.max(5, Math.min(98, s));
  }
  function summary(l) {
    const pts = [];
    if (l.whatsapp) pts.push("tem WhatsApp (contato rápido)"); else if (l.phone) pts.push("só telefone fixo: ligue em horário comercial");
    if (!l.website) pts.push("não tem site"); else pts.push("tem site: cite algo dele na abordagem");
    if (l.instagram) pts.push("ativa no Instagram");
    if (l.reviews) pts.push(`${l.reviews} avaliações${l.rating ? ", nota " + l.rating : ""}`);
    return pts.join(" · ");
  }
  const first = n => String(n || "").split(" ")[0];
  const pick = (arr, i) => arr[((i % arr.length) + arr.length) % arr.length];

  // Gera a mensagem. "variant" muda o texto a cada clique em "Outra versão".
  function message(l, s = {}, channel = "whatsapp", variant = 0) {
    const company = s.company || "nossa empresa", me = first(s.name);
    const offer = (s.offer || "uma solução para o seu negócio").replace(/\.$/, "");
    const niche = (l.niche || "o seu segmento").toLowerCase();
    const city = l.city ? ` aqui em ${l.city}` : "";
    const tone = s.tone || "profissional e amigável";
    const hi = tone === "formal" ? pick(["Bom dia! Tudo bem?", "Olá, como vai?"], variant) : tone === "descontraído" ? pick(["Oi, tudo certo? 😊", "E aí, tudo bem?"], variant) : pick(["Olá, tudo bem?", "Oi, tudo bem?"], variant);
    // telefone do CNPJ pode ter mudado de dono: a primeira frase confirma com quem está falando
    const intro = l.source === "receita" && channel !== "email" ? `Este contato é da ${l.name}? Encontrei no cadastro público de empresas; se não for, me avise que não chamo mais.` : pick([
      `Vi a ${l.name}${city} e gostei muito do trabalho de vocês.`,
      `Encontrei a ${l.name}${city} e fiquei curioso sobre como vocês atendem os clientes.`,
      `Estou falando com negócios de ${niche}${city} e a ${l.name} chamou minha atenção.`
    ], variant);
    const who = `Sou ${me ? me + ", " : ""}da ${company}.`;
    const pitch = pick([
      `Ajudamos empresas de ${niche} com ${offer}.`,
      `Trabalhamos com ${offer}, pensado para negócios como o de vocês.`,
      `Nosso foco é ${offer}, e temos tido bons resultados com ${niche}.`
    ], variant);
    const hook = !l.website ? pick([" Notei que vocês ainda não têm site, e isso pode ajudar a trazer mais clientes.", ""], variant) : "";
    const ask = tone === "direto ao ponto" ? "Posso te mandar uma proposta rápida?" : pick([
      "Posso te mostrar em 5 minutos como isso funcionaria para vocês?",
      "Faz sentido conversarmos rapidinho esta semana?",
      "Quem é a melhor pessoa para eu apresentar isso?"
    ], variant);
    const optout = channel === "email" ? "\n\nSe preferir não receber contatos, é só responder este e-mail que não envio mais." : "";
    const text = `${hi} ${intro} ${who} ${pitch}${hook} ${ask}${optout}`;
    return channel === "email" ? `Assunto: ${pick([`Uma ideia para a ${l.name}`, `${l.name} + ${company}`, `Pergunta rápida para a ${l.name}`], variant)}\n\n${text}${me ? "\n\n" + me + "\n" + company : ""}` : text;
  }
  return { score, summary, message };
})();
