import type { APIRoute } from "astro";
import { guardarBorradorEvento } from "../../../lib/borradores-eventos";
import { json } from "../../../lib/respuestas";
import { cuerpoJson, respuestaEvento } from "../../../lib/respuestas-eventos";

export const prerender = false;

// Guarda los cambios de un borrador de evento (guardado automático del editor).
// Cuerpo: { version, equipo, titulo, inicio, fin, modalidad, ciudad, lugar,
// enlaceEnLinea, inscripcion, video, area, resumen, portada, portadaAlt, descripcion }.
export const PUT: APIRoute = async ({ params, request, locals }) => {
  const cuerpo = await cuerpoJson(request);
  if (!cuerpo || typeof cuerpo.version !== "string") return json({ error: "peticion" }, 400);
  return respuestaEvento(await guardarBorradorEvento(locals.usuario!, params.id ?? "", cuerpo.version, cuerpo));
};
