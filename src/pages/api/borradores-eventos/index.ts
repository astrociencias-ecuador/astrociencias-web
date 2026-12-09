import type { APIRoute } from "astro";
import { crearBorradorEvento } from "../../../lib/borradores-eventos";
import { json } from "../../../lib/respuestas";
import { cuerpoJson, respuestaEvento } from "../../../lib/respuestas-eventos";

export const prerender = false;

// Crea un borrador de evento. Cuerpo: { equipo, ...campos } (el equipo es
// obligatorio y el rol del usuario debe permitirlo; si no, 403). El middleware
// ya ha comprobado la sesión y el origen de la petición.
export const POST: APIRoute = async ({ request, locals }) => {
  const cuerpo = await cuerpoJson(request);
  if (!cuerpo) return json({ error: "peticion" }, 400);
  return respuestaEvento(await crearBorradorEvento(locals.usuario!, cuerpo), 201);
};
