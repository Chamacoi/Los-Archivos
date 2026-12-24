// Health check: says who is paying for the model, without spending tokens.
const REPO = "https://raw.githubusercontent.com/Chamacoi/Los-Archivos/main";

export default async function handler(req, res) {
  let repo = "sin comprobar";
  try {
    const r = await fetch(`${REPO}/libro.json`, { method: "GET" });
    repo = r.ok ? "ok" : `HTTP ${r.status}`;
  } catch (e) {
    repo = `error: ${e.message}`;
  }

  const oidc = req.headers["x-vercel-oidc-token"] || process.env.VERCEL_OIDC_TOKEN || "";
  const vias = [];
  if (oidc) vias.push("vercel-ai-gateway (token OIDC por invocación)");
  if (process.env.OPENROUTER_API_KEY) vias.push("openrouter (clave del proyecto)");
  if (process.env.AGENTE_DEMO_SIN_CLAVE === "1") vias.push("pollinations-demo (público, sin clave: solo para probar)");

  res.status(200).json({
    repo,
    modelo: process.env.AGENTE_MODELO || "(el de la vía disponible)",
    vias: vias.length ? vias : ["NINGUNA: el sitio no puede generar hasta que se añada AI Gateway o una clave"],
    cuota: { porIpHora: 15, globalDia: 200, nota: "best-effort, en memoria por instancia" },
  });
}
