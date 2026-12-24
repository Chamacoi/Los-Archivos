// Health check: says whether the agent can actually run, without spending tokens.
const REPO = "https://raw.githubusercontent.com/Chamacoi/Los-Archivos/main";

export default async function handler(req, res) {
  const prov = process.env.AGENTE_PROVEEDOR || "openrouter";
  const nombreClave = { openrouter: "OPENROUTER_API_KEY", openai: "OPENAI_API_KEY", anthropic: "ANTHROPIC_API_KEY" }[prov];
  let repo = "sin comprobar";
  try {
    const r = await fetch(`${REPO}/libro.json`, { method: "HEAD" });
    repo = r.ok ? "ok" : `HTTP ${r.status}`;
  } catch (e) {
    repo = `error: ${e.message}`;
  }
  res.status(200).json({
    repo,
    proveedor: prov,
    modelo: process.env.AGENTE_MODELO || "(el del proveedor por defecto)",
    claveModelo: process.env[nombreClave] ? "configurada" : `FALTA ${nombreClave}`,
    claveDeAcceso: process.env.AGENTE_CLAVE ? "configurada" : "FALTA AGENTE_CLAVE",
  });
}
