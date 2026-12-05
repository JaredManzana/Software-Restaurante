// Puente de Cloudflare: recibe las respuestas del formulario y las sube al repo PRIVADO.
// Acepta un solo envío: si respuestas.md ya existe, rechaza cualquier envío nuevo.
//
// Secretos que hay que configurar en Cloudflare (Settings → Variables and Secrets):
//   GITHUB_TOKEN  token "fine-grained" con permiso Contents: Read and write SOLO en el repo de respuestas
//   CODIGO        código de acceso que va en el link que le mandas al cliente (?c=...)

const REPO = "JaredStudios/Software-Restaurante-respuestas";
const ARCHIVO = "respuestas.md";
const ORIGEN = "https://jaredstudios.github.io";

const cors = {
  "Access-Control-Allow-Origin": ORIGEN,
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { ...cors, "Content-Type": "application/json" } });

// Compara el código sin filtrar información por tiempos de respuesta.
function igual(a, b) {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] || 0) ^ (y[i] || 0);
  return d === 0;
}

const b64 = (s) => {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
};

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
    if (req.headers.get("Origin") !== ORIGEN) return json({ error: "Origen no permitido" }, 403);

    const texto = await req.text();
    if (texto.length > 60000) return json({ error: "Las respuestas son demasiado largas." }, 413);
    let datos;
    try { datos = JSON.parse(texto); } catch { return json({ error: "Datos inválidos." }, 400); }

    if (typeof datos.codigo !== "string" || !env.CODIGO || !igual(datos.codigo, env.CODIGO))
      return json({ error: "El código de acceso no es válido." }, 403);

    const r = datos.respuestas;
    const ok = Array.isArray(r) && r.length > 0 && r.length <= 40 &&
      r.every((x) => x && typeof x.q === "string" && typeof x.a === "string" && x.q.length <= 500 && x.a.length <= 8000);
    if (!ok) return json({ error: "Datos inválidos." }, 400);

    const fecha = new Date().toLocaleString("es-PE", { timeZone: "America/Lima" });
    const md = `# Respuestas del cliente\n\nEnviado: ${fecha} (hora de Lima)\n\n` +
      r.map((x, i) => `## ${i + 1}. ${x.q}\n\n${x.a.trim() || "_Sin respuesta_"}\n`).join("\n");

    // Sin "sha", GitHub solo crea el archivo si NO existe: así es imposible sobrescribirlo.
    const gh = await fetch(`https://api.github.com/repos/${REPO}/contents/${ARCHIVO}`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "cuestionario-restaurante",
      },
      body: JSON.stringify({ message: `Respuestas del cliente (${fecha})`, content: b64(md) }),
    });

    if (gh.status === 201) return json({ ok: true });
    if (gh.status === 422 || gh.status === 409)
      return json({ error: "Este cuestionario ya fue enviado. Ya no se puede modificar." }, 409);
    return json({ error: "No se pudo guardar. Intenta de nuevo en unos minutos." }, 502);
  },
};
