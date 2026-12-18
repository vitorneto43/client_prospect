// Informações públicas para o navegador: recursos ligados e links de pagamento.
export default function handler(req, res) {
  res.setHeader("Cache-Control", "public, max-age=300");
  res.json({
    google: !!process.env.GOOGLE_PLACES_API_KEY,
    mail: !!(process.env.BREVO_API_KEY && process.env.MAIL_FROM),
    stripe: { pro: process.env.STRIPE_LINK_PRO || "", empresa: process.env.STRIPE_LINK_EMPRESA || "", portal: process.env.STRIPE_PORTAL_URL || "" }
  });
}
