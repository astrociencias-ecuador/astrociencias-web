import type { APIRoute } from "astro";
import { publicarEvento } from "../../../../lib/publicar-evento";
import { json } from "../../../../lib/respuestas";
import { cuerpoJson } from "../../../../lib/respuestas-eventos";

export const prerender = false;

const ESTADOS = {
  "no-encontrado": 404,
  "no-permitido": 403,
  conflicto: 409,
  incompleto: 422,
  imagen: 500,
  // La portada no se puede decodificar (archivo dañado).
  "imagen-formato": 422,
  // Al actualizar un evento publicado: alguien cambió su archivo en el repositorio.
  "modificado-fuera": 422,
  "github-config": 503,
  "github-token": 502,
  "github-permisos": 502,
  "github-github": 502,
} as const;

// Publica un borrador de evento aprobado: lo sube a GitHub como .md con su
// portada (o actualiza el evento, si ya se había publicado). Cuerpo: { version }.
// El middleware ya ha comprobado la sesión y el origen; el rol de editor, el
// estado y los campos se comprueban en publicarEvento.
export const POST: APIRoute = async ({ params, request, locals }) => {
  const cuerpo = await cuerpoJson(request);
  if (!cuerpo || typeof cuerpo.version !== "string") return json({ error: "peticion" }, 400);
  const r = await publicarEvento(locals.usuario!, params.id ?? "", cuerpo.version);
  if (!r.ok) return json({ error: r.motivo, campos: r.campos }, ESTADOS[r.motivo]);
  return json({ publicacion: r.publicacion });
};
