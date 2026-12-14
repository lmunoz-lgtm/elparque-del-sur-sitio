import { EmailMessage } from "cloudflare:email";

// Recibe el formulario de contacto del sitio y lo reenvía por correo.
// Las respuestas del correo van directo a la persona (Reply-To) si dejó su email.

const limpiar = (v, max) => String(v ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, max);
const enc = (s) => "=?UTF-8?B?" + btoa(String.fromCharCode(...new TextEncoder().encode(s))) + "?=";
const b64 = (s) => {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/.{1,76}/g, "$&\r\n");
};

function cors(origin, env) {
  const ok = env.ORIGENES.split(",").includes(origin);
  return {
    "Access-Control-Allow-Origin": ok ? origin : "null",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
  };
}

const json = (data, status, headers) =>
  new Response(JSON.stringify(data), { status, headers: { ...headers, "Content-Type": "application/json" } });

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const h = cors(origin, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
    if (request.method !== "POST") return json({ ok: false, error: "Método no permitido" }, 405, h);
    if (!env.ORIGENES.split(",").includes(origin)) return json({ ok: false, error: "Origen no permitido" }, 403, h);

    let d;
    try { d = await request.json(); } catch { return json({ ok: false, error: "Datos inválidos" }, 400, h); }

    // Campo trampa: los bots lo llenan, las personas no lo ven.
    if (d.web) return json({ ok: true }, 200, h);

    const nombre = limpiar(d.nombre, 120);
    const telefono = limpiar(d.telefono, 40);
    const correo = limpiar(d.correo, 160);
    const visita = limpiar(d.visita, 60);
    const mensaje = String(d.mensaje ?? "").trim().slice(0, 4000);

    if (nombre.length < 2 || telefono.replace(/\D/g, "").length < 8)
      return json({ ok: false, error: "Faltan nombre o teléfono" }, 400, h);
    const correoValido = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo);

    const cuerpo = [
      "Nueva solicitud desde el sitio de El Parque del Sur",
      "",
      `Nombre: ${nombre}`,
      `Teléfono o WhatsApp: ${telefono}`,
      `Correo: ${correoValido ? correo : "(no indicó)"}`,
      `¿Cuándo le acomoda visitar?: ${visita || "(no indicó)"}`,
      "",
      "Mensaje:",
      mensaje || "(sin mensaje)",
      "",
      `WhatsApp directo: https://wa.me/${telefono.replace(/\D/g, "")}`,
    ].join("\r\n");

    const asunto = `Solicitud de visita: ${nombre}`;
    const id = `<${crypto.randomUUID()}@elparquedelsur.cl>`;
    const raw = [
      `From: ${enc("El Parque del Sur (sitio web)")} <${env.REMITENTE}>`,
      `To: <${env.DESTINO}>`,
      correoValido ? `Reply-To: ${enc(nombre)} <${correo}>` : null,
      `Subject: ${enc(asunto)}`,
      `Message-ID: ${id}`,
      `Date: ${new Date().toUTCString()}`,
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=UTF-8",
      "Content-Transfer-Encoding: base64",
      "",
      b64(cuerpo),
    ].filter((l) => l !== null).join("\r\n");

    try {
      await env.CORREO.send(new EmailMessage(env.REMITENTE, env.DESTINO, raw));
      return json({ ok: true }, 200, h);
    } catch (e) {
      console.error("Error al enviar:", e && e.message);
      return json({ ok: false, error: "No se pudo enviar" }, 502, h);
    }
  },
};
