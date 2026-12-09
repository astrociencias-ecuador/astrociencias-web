// Respuestas de la API de borradores de eventos (/api/borradores-eventos).

import type { ResultadoEvento } from "./borradores-eventos";
import { json } from "./respuestas";

const ESTADOS = {
  "no-encontrado": 404,
  conflicto: 409,
  bloqueado: 403,
  "demasiado-grande": 413,
  // El rol del usuario no le deja usar ese equipo.
  "equipo-no-permitido": 403,
  // Falta el equipo o no existe en src/content/equipos.
  equipo: 422,
  // Fechas o enlaces mal escritos, o fin anterior al inicio: { errores: { campo: motivo } }.
  invalido: 422,
} as const;

export function respuestaEvento(r: ResultadoEvento, exito = 200): Response {
  if (r.ok) {
    return json({ id: r.borrador.id, version: r.version, actualizado: r.borrador.actualizado, faltan: r.faltan }, exito);
  }
  return json(r.motivo === "invalido" ? { error: r.motivo, errores: r.errores } : { error: r.motivo }, ESTADOS[r.motivo]);
}

/** Lee el cuerpo JSON; null si no es un objeto. */
export async function cuerpoJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const cuerpo: unknown = await request.json();
    return cuerpo && typeof cuerpo === "object" && !Array.isArray(cuerpo) ? (cuerpo as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
