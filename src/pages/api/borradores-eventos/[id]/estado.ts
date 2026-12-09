import type { APIRoute } from "astro";
import { cambiarEstadoEvento } from "../../../../lib/borradores-eventos";
import { esAccionEstado } from "../../../../lib/flujo";
import { json } from "../../../../lib/respuestas";
import { cuerpoJson } from "../../../../lib/respuestas-eventos";

export const prerender = false;

const ESTADOS = {
  "no-encontrado": 404,
  "no-permitido": 403,
  conflicto: 409,
  // Faltan obligatorios para enviarlo: { campos: [...] }.
  incompleto: 422,
  "sin-comentario": 422,
} as const;

// Cambia el estado de un borrador de evento en el flujo de revisión.
// Cuerpo: { accion: "enviar" | "aprobar" | "devolver" | "reabrir", version, comentario? }.
// «publicar» no se acepta aquí: va por /publicar, que sube el evento a GitHub.
// El middleware ya ha comprobado la sesión y el origen; el rol, el equipo y el
// estado se comprueban en cambiarEstadoEvento (src/lib/flujo.ts).
export const POST: APIRoute = async ({ params, request, locals }) => {
  const cuerpo = await cuerpoJson(request);
  if (!cuerpo || !esAccionEstado(cuerpo.accion) || typeof cuerpo.version !== "string") {
    return json({ error: "peticion" }, 400);
  }
  const r = await cambiarEstadoEvento(locals.usuario!, params.id ?? "", cuerpo.version, cuerpo.accion, cuerpo.comentario);
  if (!r.ok) return json({ error: r.motivo, ...(r.motivo === "incompleto" ? { campos: r.campos } : {}) }, ESTADOS[r.motivo]);
  return json({ estado: r.borrador.estado, version: r.version });
};
