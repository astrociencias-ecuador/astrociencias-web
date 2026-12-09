import type { APIRoute } from "astro";
import { leerBorrador } from "../../../../lib/borradores";
import { puedeEditar } from "../../../../lib/flujo";
import { json } from "../../../../lib/respuestas";
import { recibirImagen } from "../../../../lib/subir-imagen";

export const prerender = false;

// Sube una imagen a un borrador. El cuerpo es el archivo tal cual.
// Devuelve { url } para usarla en el texto o como imagen destacada.
export const POST: APIRoute = async ({ params, request, locals }) => {
  const usuario = locals.usuario!;
  const actual = await leerBorrador(usuario, params.id ?? "");
  if (!actual) return json({ error: "no-encontrado" }, 404);
  // En revisión (para autores) o aprobado no se pueden añadir imágenes.
  if (!puedeEditar(usuario, actual.borrador)) return json({ error: "bloqueado" }, 403);
  return recibirImagen(actual.borrador.id, request, usuario.id);
};
