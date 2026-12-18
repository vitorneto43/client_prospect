import { body, requireUser, fetchWithTimeout } from "./_lib.js";

// IA: dá uma nota ao lead, resume a oportunidade e escreve a primeira mensagem de abordagem.
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST" });
  const user = await requireUser(req, res); if (!user) return;
  const { lead = {}, company = "", offer = "", tone = "profissional e amigável", channel = "whatsapp" } = body(req);
  if (!offer) return res.status(400).json({ error: "Descreva o que sua empresa vende em Configurações, para a IA escrever a abordagem." });

  const facts = {
    nome: lead.name, nicho: lead.niche, cidade: lead.city, endereco: lead.address, site: lead.website || "não tem",
    instagram: lead.instagram || "não encontrado", nota_google: lead.rating ?? "sem nota", avaliacoes: lead.reviews ?? 0,
    tem_whatsapp: !!lead.whatsapp, tem_email: !!lead.email
  };
  const prompt = `Você é um especialista em prospecção B2B no Brasil.
Minha empresa: ${company || "(sem nome)"}.
O que eu vendo: ${offer}
Tom desejado: ${tone}.

Empresa prospectada (dados públicos):
${JSON.stringify(facts, null, 2)}

Responda SOMENTE com JSON válido, sem texto fora dele, no formato:
{"score": número de 0 a 100 (chance de essa empresa precisar do que vendo e fechar),
 "summary": "2 frases em português: por que é (ou não) uma boa oportunidade e qual dor atacar",
 "message": "primeira mensagem de ${channel === "email" ? "e-mail (com linha 'Assunto:' no início)" : "WhatsApp"}, em português do Brasil, curta (até 600 caracteres), personalizada com o nome e o nicho, sem promessas exageradas, terminando com uma pergunta simples"}`;

  try {
    let text;
    if (process.env.ANTHROPIC_API_KEY) {
      const r = await fetchWithTimeout("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({ model: process.env.AI_MODEL || "claude-haiku-5-5", max_tokens: 700, messages: [{ role: "user", content: prompt }] })
      }, 45000);
      const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || "IA indisponível");
      text = j.content?.map(c => c.text || "").join("");
    } else if (process.env.OPENAI_API_KEY) {
      const r = await fetchWithTimeout("https://api.openai.com/v1/chat/completions", {
        method: "POST", headers: { "content-type": "application/json", Authorization: "Bearer " + process.env.OPENAI_API_KEY },
        body: JSON.stringify({ model: process.env.AI_MODEL || "gpt-4o-mini", messages: [{ role: "user", content: prompt }], response_format: { type: "json_object" } })
      }, 45000);
      const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || "IA indisponível");
      text = j.choices?.[0]?.message?.content;
    } else {
      return res.json(fallback(lead, company, offer, channel));
    }
    const json = JSON.parse(String(text).slice(String(text).indexOf("{"), String(text).lastIndexOf("}") + 1));
    res.json({ score: Math.max(0, Math.min(100, Math.round(Number(json.score) || 0))), summary: String(json.summary || ""), message: String(json.message || ""), ai: true });
  } catch (e) {
    res.json({ ...fallback(lead, company, offer, channel), warning: "IA falhou (" + e.message + "); usei o modelo padrão." });
  }
}

// Sem chave de IA: nota por regras simples e mensagem modelo
function fallback(lead, company, offer, channel) {
  let score = 40;
  if (!lead.website) score += 15;            // sem site: costuma precisar de presença digital
  if (lead.whatsapp) score += 10;
  if (lead.email) score += 5;
  if (lead.rating && lead.rating < 4.2) score += 10;
  if (lead.reviews && lead.reviews > 100) score += 10;
  const first = `Olá, tudo bem? Vi a ${lead.name || "sua empresa"}${lead.city ? " aqui em " + lead.city : ""} e achei o trabalho de vocês muito interessante. ` +
    `Sou da ${company || "nossa empresa"} e ajudamos negócios de ${lead.niche || "seu segmento"} com ${offer}. ` +
    `Posso te mostrar em 5 minutos como isso funcionaria para vocês?`;
  return {
    score: Math.min(score, 95),
    summary: `${lead.website ? "Tem site" : "Não tem site"}${lead.rating ? `, nota ${lead.rating} no Google` : ""}. Abordagem sugerida pelo modelo padrão (configure uma chave de IA para análises personalizadas).`,
    message: channel === "email" ? `Assunto: Uma ideia para a ${lead.name || "sua empresa"}\n\n${first}` : first,
    ai: false
  };
}
