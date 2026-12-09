import type { APIRoute } from "astro";
import { leerBorradorEvento, puedeEditarEvento } from "../../../../lib/borradores-eventos";
import { json } from "../../../../lib/respuestas";
import { recibirImagen } from "../../../../lib/subir-imagen";

export const prerender = false;

// Sube la portada de un borrador de evento (el archivo tal cual, como en los
// artículos). Devuelve { url }.
export const POST: APIRoute = async ({ params, request, locals }) => {
  const usuario = locals.usuario!;
  const actual = await leerBorradorEvento(usuario, params.id ?? "");
  if (!actual) return json({ error: "no-encontrado" }, 404);
  if (!puedeEditarEvento(usuario, actual.borrador)) return json({ error: "bloqueado" }, 403);
  return recibirImagen(actual.borrador.id, request, usuario.id);
};
