// Minimal serverless function: extracts one section of one chapter with the
// book's own rules. No dependencies, no build step, so the repo stays static.

const REPO = "https://raw.githubusercontent.com/Chamacoi/Los-Archivos/main";

// Model routing, in order of preference:
//   1. Vercel AI Gateway with the project's own OIDC token (no provider key at all).
//   2. A provider key in the project env (OpenRouter).
// Nothing is ever pasted into the page.
const GATEWAY_URL = "https://ai-gateway.vercel.sh/v1/chat/completions";
const CUOTA = { global: [], porIp: {} };

async function llamaModelo(sistema, usuario, oidc, compacto) {
  const intentos = [];

  if (oidc) {
    intentos.push({
      via: "vercel-ai-gateway",
      url: GATEWAY_URL,
      cabeceras: { authorization: `Bearer ${oidc}` },
      modelo: process.env.AGENTE_MODELO || "openai/gpt-4o-mini",
    });
  }
  if (process.env.OPENROUTER_API_KEY) {
    intentos.push({
      via: "openrouter",
      url: "https://openrouter.ai/api/v1/chat/completions",
      cabeceras: { authorization: `Bearer ${process.env.OPENROUTER_API_KEY}` },
      modelo: process.env.AGENTE_MODELO || "deepseek/deepseek-chat-v3.1:free",
    });
  }
  if (process.env.AGENTE_DEMO_SIN_CLAVE === "1") {
    intentos.push({
      via: "pollinations-demo",
      url: "https://text.pollinations.ai/openai",
      cabeceras: {},
      modelo: "openai",
      esDemo: true,
    });
  }
  if (!intentos.length) {
    return { error: "el sitio no tiene modelo configurado (ni AI Gateway ni clave de proveedor)", estado: 501 };
  }

  let ultimo = null;
  for (const i of intentos) {
    try {
      const r = await fetch(i.url, {
        method: "POST",
        headers: { "content-type": "application/json", ...i.cabeceras },
        body: JSON.stringify({
          model: i.modelo,
          temperature: 0.7,
          max_tokens: i.esDemo ? 2048 : 2048,
          messages: [
            { role: "system", content: sistema },
            { role: "user", content: usuario },
          ],
        }),
      });
      let datos = await r.json().catch(() => ({}));
      if (!r.ok) {
        const msg = datos?.error?.message || `HTTP ${r.status}`;
        // Free endpoints cap the prompt length: retry this route once, compact.
        if (compacto && /too long|16[.,]?000|4[.,]?000 tokens/i.test(String(msg))) {
          const r2 = await fetch(i.url, {
            method: "POST",
            headers: { "content-type": "application/json", ...i.cabeceras },
            body: JSON.stringify({
              model: i.modelo,
              temperature: 0.7,
              max_tokens: 2048,
              messages: [
                { role: "system", content: compacto.sistema },
                { role: "user", content: compacto.usuario },
              ],
            }),
          });
          const d2 = await r2.json().catch(() => ({}));
          if (r2.ok) {
            return {
              texto: (d2.choices?.[0]?.message?.content || "").trim(),
              via: `${i.via} (prompt compacto)`,
              modelo: i.modelo,
              demo: Boolean(i.esDemo),
              uso: d2.usage || null,
            };
          }
          ultimo = { error: d2?.error?.message || `HTTP ${r2.status}`, estado: 502, via: i.via };
          continue;
        }
        ultimo = { error: msg, estado: 502, via: i.via };
        // 403 del Gateway sin tarjeta: no insiste, prueba el siguiente camino
        continue;
      }
      return {
        texto: (datos.choices?.[0]?.message?.content || "").trim(),
        via: i.via,
        demo: Boolean(i.esDemo),
        modelo: i.modelo,
        uso: datos.usage || null,
      };
    } catch (e) {
      ultimo = { error: `no se pudo hablar con ${i.via}: ${e.message}`, estado: 502 };
    }
  }
  return ultimo || { error: "sin respuesta del modelo", estado: 502 };
}

async function trae(ruta) {
  const r = await fetch(`${REPO}/${ruta}`);
  return r.ok ? await r.text() : "";
}

async function contexto(numero) {
  const [regimen, plantilla, personas, previo] = await Promise.all([
    trae("MANUSCRITO/00-LEEME.md"),
    trae("escritura/PROMPTS/03-capitulo.md"),
    trae("PERSONAS.md"),
    trae(`MANUSCRITO/01-parte-I/${String(numero - 1).padStart(2, "0")}-capitulo.md`),
  ]);
  // APUNTES.md is ~620 KB: fetch it only to slice the chapter's own dossier out.
  let dossier = "";
  const apuntes = await trae("APUNTES.md");
  if (apuntes) {
    const marca = new RegExp(`^### 0 [^.]*\\. I\\.${numero} .*$`, "m");
    const m = apuntes.match(marca);
    if (m) {
      const resto = apuntes.slice(m.index + m[0].length);
      const fin = resto.search(/^###? /m);
      dossier = m[0] + "\n" + (fin > 0 ? resto.slice(0, fin) : resto.slice(0, 12000));
    }
  }
  return {
    regimen: regimen.slice(0, 9000),
    plantilla: plantilla.slice(0, 4000),
    personas: personas.slice(0, 8000),
    cierrePrevio: previo ? previo.slice(-2600) : "",
    dossier: dossier.slice(0, 14000),
  };
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "usa POST" });
    return;
  }
  // Best-effort quota: the site may be paying for these calls, and the page is
  // public. Per-instance memory only; good enough to stop casual abuse.
  const ip = (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "anon";
  const ahora = Date.now();
  CUOTA.global = CUOTA.global.filter((s) => ahora - s < 86400_000);
  CUOTA.porIp[ip] = (CUOTA.porIp[ip] || []).filter((s) => ahora - s < 3600_000);
  if (CUOTA.global.length >= 200) {
    res.status(429).json({ error: "el sitio ha agotado su cuota diaria de generación" });
    return;
  }
  if (CUOTA.porIp[ip].length >= 15) {
    res.status(429).json({ error: "demasiadas secciones seguidas desde tu conexión; prueba en una hora" });
    return;
  }

  const cuerpo = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const numero = Number(cuerpo.numero);
  const seccion = Number(cuerpo.seccion);
  const total = Number(cuerpo.total) || 5;
  const titulo = (cuerpo.titulo || "").toString().slice(0, 120);
  const indicaciones = (cuerpo.indicaciones || "").toString().slice(0, 4000);
  const anteriores = (cuerpo.anteriores || "").toString().slice(-9000);

  if (!numero || numero < 1 || numero > 126 || !seccion || seccion < 1 || seccion > 6) {
    res.status(400).json({ error: "numero de capítulo (1-126) y seccion (1-6) obligatorios" });
    return;
  }

  const ctx = await contexto(numero);

  const sistema = [
    "Escribes el capítulo de una obra en castellano que ya tiene 33 capítulos.",
    "El libro es un ensayo con archivo: se prueba con papeles, no se predica.",
    "Devuelves SOLO el texto de la sección pedida, en Markdown, empezando por '## <n>. '.",
    "",
    "REGLAS QUE NO SE NEGOCIAN",
    "- Tercera persona. Cero primera persona del narrador.",
    "- El narrador no valora, no explica la tesis y no pone moraleja.",
    "- Cifras y hechos: solo los que constan en el dossier y en el capítulo anterior. Lo que no consta se escribe «no consta».",
    "- Nombres propios: solo los de PERSONAS (Alfa, Boomer, Equis, Milenial, Zeta y sus oficios) y El Servidor.",
    "- Documentos citados en bloque «> », con sus faltas sin corregir.",
    "- Prohibidas las palabras «religión» y «fiesta».",
    "- El Servidor habla en todos los capítulos: mínimo una frase, techo ocho, sin primera persona.",
    "- Cierre en imagen u objeto, nunca en tesis.",
    "",
    "RÉGIMEN VIGENTE DEL TEXTO (del propio repo):",
    ctx.regimen,
    "",
    "MÉTODO DE CAPÍTULO (del propio repo):",
    ctx.plantilla,
    "",
    "PERSONAS Y OFICIOS:",
    ctx.personas,
  ].join("\n");

  const usuario = [
    `Capítulo I.${numero}${titulo ? ` «${titulo}»` : ""}. Escribe la sección ${seccion} de ${total}.`,
    indicaciones ? `\nIndicaciones del autor:\n${indicaciones}` : "",
    ctx.dossier
      ? `\nDossier de este capítulo (material fijado, no se contradice):\n${ctx.dossier}`
      : "\nNo hay dossier para este capítulo: no inventes hechos nuevos; usa lo que ya está fijado.",
    ctx.cierrePrevio ? `\nAsí termina el capítulo anterior (continuidad de voz y estado):\n${ctx.cierrePrevio}` : "",
    anteriores ? `\nLlevas escrito esto del capítulo:\n${anteriores}` : "",
    "\nDevuelve solo la sección, sin comentarios ni títulos adicionales.",
  ].join("\n");

  CUOTA.global.push(ahora);
  CUOTA.porIp[ip].push(ahora);
  // On Vercel the OIDC token arrives in a per-request header, not as an env
  // var; locally it comes from VERCEL_OIDC_TOKEN (via `vercel env pull`).
  const oidc = req.headers["x-vercel-oidc-token"] || process.env.VERCEL_OIDC_TOKEN || "";
  // Same material, cut down: free endpoints cap the prompt length.
  const compacto = {
    sistema: [
      sistema.split("RÉGIMEN VIGENTE DEL TEXTO")[0],
      "RÉGIMEN VIGENTE DEL TEXTO (resumen):",
      ctx.regimen.slice(0, 2600),
      "",
      "PERSONAS:",
      ctx.personas.slice(0, 2200),
    ].join("\n"),
    usuario: usuario
      .replace(ctx.dossier, ctx.dossier.slice(0, 4200))
      .replace(ctx.cierrePrevio, ctx.cierrePrevio.slice(0, 1200))
      .replace(anteriores, anteriores.slice(-1500)),
  };
  const salida = await llamaModelo(sistema, usuario, oidc, compacto);
  if (salida.error) {
    res.status(salida.estado || 502).json({ error: salida.error, via: salida.via || null });
    return;
  }
  res.status(200).json({
    texto: salida.texto,
    modelo: salida.modelo,
    via: salida.via,
    seccion,
    total,
    uso: salida.uso,
  });
}
