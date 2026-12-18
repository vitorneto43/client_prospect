// Entrega ao navegador só o que é público (URL e chave anônima do Supabase) e quais recursos estão ligados.
export default function handler(req, res) {
  res.setHeader("Cache-Control", "public, max-age=300");
  res.json({
    supabaseUrl: process.env.SUPABASE_URL || "",
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY || "",
    google: !!process.env.GOOGLE_PLACES_API_KEY,
    ai: !!(process.env.ANTHROPIC_API_KEY || process.env.OPENAI_API_KEY)
  });
}
