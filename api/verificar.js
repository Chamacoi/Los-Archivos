// Reduced serverless port of `nk verificar --rubrica` for the web agent.
// It is NOT a replacement for the kit: it runs the checks that can be done on
// the text alone, so a visitor sees the same gate the author sees.

const REPO = "https://raw.githubusercontent.com/Chamacoi/Los-Archivos/main";

const PROHIBIDAS = ["nos quedó esta paz", "en definitiva", "hay que decir", "sin duda alguna"];

const VALORATIVOS = [
  "afortunadamente", "desafortunadamente", "lamentablemente", "curiosamente",
  "sorprendentemente", "evidentemente", "obviamente", "trágicamente", "felizmente",
];

const CIERRES_TESIS = [
  "en definitiva", "en conclusión", "por lo tanto", "así pues", "en suma",
  "en resumen", "queda demostrado", "lo que demuestra",
];

const PRIMERA_PERSONA = /\b(?:yo|mí|mía|mío|mis|me)\b/gi;

function palabras(texto) {
  return texto.split(/\s+/).filter(Boolean).length;
}

function quitarCitas(texto) {
  return texto
    .split("\n")
    .filter((l) => !l.trimStart().startsWith(">"))
    .join("\n")
    .replace(/«[^»]*»/g, " ");
}

function auditar(texto, numero, presupuesto) {
  const avisos = [];
  const errores = [];
  const lineas = texto.split("\n");

  // 1. Encabezado
  const cab = texto.match(/^#\s+Capítulo\s+(\d+)\.\s+(.+)$/m);
  if (!cab) errores.push('falta el encabezado "# Capítulo N. Título"');
  else if (Number(cab[1]) !== numero) errores.push(`el encabezado dice capítulo ${cab[1]} y se pidió ${numero}`);

  // 2. Secciones
  const secciones = (texto.match(/^##\s+\d+\.\s+/gm) || []).length;
  if (secciones < 3 || secciones > 6) avisos.push(`${secciones} secciones numeradas (se esperan 3-6)`);

  // 3. Palabras frente al presupuesto
  const total = palabras(texto);
  const desvio = presupuesto ? (total - presupuesto) / presupuesto : 0;
  if (presupuesto && Math.abs(desvio) > 0.2) {
    avisos.push(`${total} palabras frente a ${presupuesto} de presupuesto (${(desvio * 100).toFixed(1)} %, tope ±20 %)`);
  }

  // 4. Proporción de citas
  const citadas = lineas.filter((l) => l.trimStart().startsWith(">")).reduce((n, l) => n + palabras(l.replace(/^>/, "")), 0);
  const pct = total ? (citadas / total) * 100 : 0;
  if (pct < 3 || pct > 45) avisos.push(`citas del ${pct.toFixed(1)} % (se espera 3-45 %)`);

  // 5. Primera persona en la narración
  const narracion = quitarCitas(texto).toLowerCase();
  const yo = (narracion.match(PRIMERA_PERSONA) || []).length;
  if (yo > 0) {
    const ejemplos = [...new Set((narracion.match(PRIMERA_PERSONA) || []).map((s) => s.toLowerCase()))].slice(0, 4);
    avisos.push(`${yo} ${yo === 1 ? "marca" : "marcas"} de primera persona en la narración (máximo 0): ${ejemplos.join(", ")}`);
  }

  // 6. Adverbios de valoración y cierre con tesis
  for (const adv of VALORATIVOS) {
    if (narracion.includes(adv)) avisos.push(`adverbio de valoración del narrador: «${adv}»`);
  }
  const ultimas = lineas.filter((l) => l.trim()).slice(-2).join(" ").toLowerCase();
  for (const c of CIERRES_TESIS) {
    if (ultimas.includes(c)) avisos.push(`el cierre usa un conector de tesis: «${c}»`);
  }

  // 7. Frases prohibidas
  for (const p of PROHIBIDAS) {
    if (narracion.includes(p)) errores.push(`frase prohibida: «${p}»`);
  }

  // 8. Nombres propios: no se puede completar sin el canon; se avisa si aparece un nombre nuevo probable
  const permitidos = ["alfa", "boomer", "equis", "milenial", "zeta", "servidor", "token", "insight", "chamacoi"];
  // Solo palabras capitalizadas en mitad de frase: al principio de línea o tras
  // punto se capitaliza por norma, y eso no dice nada de un nombre.
  const nombres = [...new Set(
    (texto.match(/(?<=[^\n.!?;:>«—\s]\s)[A-ZÁÉÍÓÚÑ][a-záéíóúñ]{2,}\b/g) || []).map((n) => n.trim().toLowerCase())
  )];
  const sospechosos = nombres.filter(
    (n) => !permitidos.includes(n) && !permitidos.some((p) => n.startsWith(p))
  );
  const comunes = new Set([
    "el", "la", "los", "las", "un", "una", "no", "sí", "y", "pero", "cuando", "como", "que",
    "capítulo", "se", "lo", "en", "por", "para", "con", "del", "al", "es", "era", "fue", "hay",
    "diciembre", "enero", "noviembre", "octubre", "julio", "junio", "marzo", "mayo", "agosto",
    "abril", "febrero", "septiembre", "lunes", "martes", "miércoles", "jueves", "viernes",
    "sábado", "domingo", "cuaderno", "cuadrante", "acta", "sesión", "sección", "archivo",
  ]);
  const raros = sospechosos.filter((n) => !comunes.has(n)).slice(0, 6);
  if (raros.length) avisos.push(`posibles nombres propios no declarados (revisar a mano): ${raros.join(", ")}`);

  return {
    numero,
    palabras: total,
    secciones,
    citasPct: Number(pct.toFixed(1)),
    primeraPersona: yo,
    errores,
    avisos,
    veredicto: errores.length ? "rechazado" : avisos.length ? "con avisos" : "limpio",
  };
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "usa POST" });
    return;
  }
  const clave = process.env.AGENTE_CLAVE;
  const recibida = (req.headers.authorization || "").replace(/^Bearer\s+/i, "") || req.headers["x-clave"];
  if (clave && recibida !== clave) {
    res.status(401).json({ error: "clave incorrecta" });
    return;
  }
  const cuerpo = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const numero = Number(cuerpo.numero) || 0;
  const texto = (cuerpo.texto || "").toString();
  if (!texto) {
    res.status(400).json({ error: "falta el texto a comprobar" });
    return;
  }
  let presupuesto = 3025;
  try {
    const r = await fetch(`${REPO}/libro.json`);
    if (r.ok) {
      const libro = await r.json();
      const cap = (libro.capitulos || []).find((c) => c.id === `I.${numero}` || c.numero === numero);
      if (cap && (cap.presupuesto || cap.palabras)) presupuesto = cap.presupuesto || presupuesto;
    }
  } catch { /* se queda el presupuesto por defecto */ }

  res.status(200).json({
    ...auditar(texto, numero, presupuesto),
    nota: "Comprobación reducida: no sustituye a `escritura/bin/nk verificar --rubrica`, que además revisa canon y nombres contra PERSONAS.",
  });
}
