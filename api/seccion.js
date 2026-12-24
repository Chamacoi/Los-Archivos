// Minimal serverless function: extracts one section of one chapter with the
// book's own rules. No dependencies, no build step, so the repo stays static.

const REPO = "https://raw.githubusercontent.com/Chamacoi/Los-Archivos/main";

const PROVEEDORES = {
  openrouter: {
    url: "https://openrouter.ai/api/v1/chat/completions",
    env: "OPENROUTER_API_KEY",
    modelo: "deepseek/deepseek-chat",
    cabeceras: {},
  },
  openai: {
    url: "https://api.openai.com/v1/chat/completions",
    env: "OPENAI_API_KEY",
    modelo: "gpt-4o-mini",
    cabeceras: {},
  },
  anthropic: {
    url: "https://api.anthropic.com/v1/messages",
    env: "ANTHROPIC_API_KEY",
    modelo: "claude-sonnet-4-5",
    cabeceras: { "anthropic-version": "2023-06-01" },
  },
};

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
  const clave = process.env.AGENTE_CLAVE;
  const recibida =
    (req.headers.authorization || "").replace(/^Bearer\s+/i, "") || req.headers["x-clave"];
  if (!clave) {
    res.status(501).json({
      error: "falta AGENTE_CLAVE en el proyecto: nadie debe poder gastar tu clave de modelo",
    });
    return;
  }
  if (recibida !== clave) {
    res.status(401).json({ error: "clave incorrecta" });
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

  const prov = PROVEEDORES[process.env.AGENTE_PROVEEDOR || "openrouter"];
  const apiKey = process.env[prov.env];
  if (!apiKey) {
    res.status(501).json({ error: `falta ${prov.env} en el proyecto` });
    return;
  }
  const modelo = process.env.AGENTE_MODELO || prov.modelo;

  const ctx = await contexto(numero);

  const sistema = [
    "Escribes el capítulo de una obra en castellano que ya tiene 33 capítulos.",
    "El libro es un ensayo con archivo: se prueba con papeles, no se predica.",
    "Devuelves SOLO el texto de la sección pedida, en Markdown, empezando por '## <n>. '.",
    "",
    "REGLAS QUE NO SE NEGOCIAN",
    "- Tercera persona. Cero primera persona del narrador. No hay «yo», ni «nosotros» del autor.",
    "- El narrador no valora, no explica la tesis y no pone moraleja.",
    "- Cifras y hechos: solo los que constan en el dossier y en el capítulo anterior. Lo que no consta se escribe «no consta».",
    "- Nombres propios: solo los de PERSONAS (Alfa, Boomer, Equis, Milenial, Zeta y sus oficios) y El Servidor.",
    "- Documentos citados en bloque «> », con sus faltas sin corregir.",
    "- Prohibidas las palabras «religión» y «fiesta».",
    "- El Servidor habla en todos los capítulos: mínimo una frase, techo ocho, y no usa la primera persona.",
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
    ctx.dossier ? `\nDossier de este capítulo (material fijado, no se contradice):\n${ctx.dossier}` : "\nNo hay dossier para este capítulo: no inventes hechos nuevos; usa lo que ya está fijado.",
    ctx.cierrePrevio ? `\nAsí termina el capítulo anterior (continuidad de voz y de estado):\n${ctx.cierrePrevio}` : "",
    anteriores ? `\nLlevas escrito esto del capítulo:\n${anteriores}` : "",
    "\nDevuelve solo la sección, sin comentarios ni títulos adicionales.",
  ].join("\n");

  const peticion =
    prov.url.includes("anthropic")
      ? { model: modelo, max_tokens: 2000, system: sistema, messages: [{ role: "user", content: usuario }] }
      : {
          model: modelo,
          max_tokens: 2000,
          temperature: 0.7,
          messages: [
            { role: "system", content: sistema },
            { role: "user", content: usuario },
          ],
        };

  let r;
  try {
    r = await fetch(prov.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(prov.url.includes("anthropic")
          ? { "x-api-key": apiKey }
          : { authorization: `Bearer ${apiKey}` }),
        ...prov.cabeceras,
      },
      body: JSON.stringify(peticion),
    });
  } catch (e) {
    res.status(502).json({ error: `no se pudo hablar con el proveedor: ${e.message}` });
    return;
  }
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) {
    res.status(502).json({ error: datos?.error?.message || `proveedor HTTP ${r.status}` });
    return;
  }
  const texto = prov.url.includes("anthropic")
    ? (datos.content || []).map((c) => c.text || "").join("")
    : datos.choices?.[0]?.message?.content || "";

  res.status(200).json({
    texto: texto.trim(),
    modelo,
    seccion,
    total,
    uso: datos.usage || null,
  });
}
