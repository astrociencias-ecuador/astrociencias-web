// Equipos que se pueden elegir en el editor propio (/escribir): los que existen
// en src/content/equipos, en el orden de /equipos. Lo usan los borradores de
// artículos (campo «equipos») y de eventos (campo «equipo»).

import { getCollection } from "astro:content";

export interface OpcionEquipo {
  id: string;
  nombre: string;
}

/** Equipos existentes, por `orden` y después por nombre (como en /equipos). */
export async function opcionesEquipos(): Promise<OpcionEquipo[]> {
  const equipos = await getCollection("equipos");
  const orden = (o: number | null | undefined) => o ?? Number.POSITIVE_INFINITY;
  return equipos
    .sort((a, b) => orden(a.data.orden) - orden(b.data.orden) || a.data.nombre.localeCompare(b.data.nombre, "es"))
    .map((e) => ({ id: e.id, nombre: e.data.nombre }));
}

/**
 * Solo los ids de equipos que existen, sin repetir y en el orden de /equipos
 * (lo que llega del navegador o de los roles; lo demás se descarta).
 */
export async function equiposValidos(ids: unknown): Promise<string[]> {
  if (!Array.isArray(ids)) return [];
  const elegidos = new Set(ids.filter((i): i is string => typeof i === "string"));
  return (await opcionesEquipos()).filter((e) => elegidos.has(e.id)).map((e) => e.id);
}
