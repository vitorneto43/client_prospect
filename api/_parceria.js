// Varredor de indicações: descobre se a empresa indicada virou cliente.
// A mesma regra roda dentro do FX e do Real Condominimo (cada um confere só os próprios clientes).
export const mailKey = (v) => String(v || "").trim().toLowerCase();
export const docKey = (v) => { const d = String(v || "").toUpperCase().replace(/[^0-9A-Z]/g, ""); return d.length === 14 || d.length === 11 ? d : ""; };
// DDD + 8 últimos números: casa "81 99999-8888", "+55 (81) 9999-8888" e "5581999998888"
export const phoneKey = (v) => {
  let d = String(v || "").replace(/\D/g, "").replace(/^0+/, "");
  if (d.length >= 12 && d.startsWith("55")) d = d.slice(2);
  return d.length === 10 || d.length === 11 ? d.slice(0, 2) + d.slice(-8) : "";
};
const COMMON = new Set("ltda me epp eireli sa s a mei cia de da do das dos e o os as condominio cond edificio ed residencial vidracaria vidros comercio servicos empresa".split(" "));
export const nameKey = (v) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(w => w && !COMMON.has(w)).join(" ");

/**
 * contacts: [{ id, ref, name, email, phone, doc, partner: { email, phone } }]
 * customers: [{ ref, name, since, emails: [], phones: [], doc }]
 * by: "ligado" (já confirmado), "documento", "email", "telefone" ou "nome" (só parecido: precisa conferir)
 */
export function findCustomers(contacts, customers) {
  const list = customers.map(c => ({ c, doc: docKey(c.doc), emails: (c.emails || []).map(mailKey).filter(Boolean), phones: (c.phones || []).map(phoneKey).filter(Boolean), name: nameKey(c.name) }));
  const out = [];
  for (const k of contacts) {
    const doc = docKey(k.doc), email = mailKey(k.email), phone = phoneKey(k.phone), name = nameKey(k.name);
    const tests = k.ref ? [["ligado", x => String(x.c.ref) === String(k.ref)]] : [
      ["documento", x => doc && x.doc === doc], ["email", x => email && x.emails.includes(email)], ["telefone", x => phone && x.phones.includes(phone)],
      ["nome", x => name.length >= 4 && (x.name === name || (Math.min(name.length, x.name.length) >= 8 && (x.name.includes(name) || name.includes(x.name))))]];
    for (const [by, test] of tests) {
      const hits = list.filter(test); if (!hits.length) continue;
      const pm = mailKey(k.partner?.email), pp = phoneKey(k.partner?.phone);
      for (const x of hits.slice(0, 3)) out.push({ id: k.id, by, customer: x.c, self: !!((pm && x.emails.includes(pm)) || (pp && x.phones.includes(pp))) });
      break;
    }
  }
  return out;
}
