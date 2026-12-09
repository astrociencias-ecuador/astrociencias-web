// Campos de un borrador de evento y sus reglas, compartidos por el servidor
// (src/lib/borradores-eventos.ts, que las aplica siempre) y el editor del
// navegador (que solo las usa para avisar antes de guardar).
// Son los de la colección «eventos» (src/content.config.ts), más el equipo.
// Sin dependencias de Astro ni de Node.

import { AREAS } from "../content/areas";

export const MODALIDADES = ["presencial", "en-linea", "hibrido"] as const;
export type Modalidad = (typeof MODALIDADES)[number];

export const ETIQUETAS_MODALIDAD: Record<Modalidad, string> = {
  presencial: "Presencial",
  "en-linea": "En línea",
  hibrido: "Híbrido",
};

/** Ciudad y lugar: presencial o híbrido. Enlace para unirse: en línea o híbrido. */
export const tieneLugar = (m: Modalidad) => m !== "en-linea";
export const tieneEnlace = (m: Modalidad) => m !== "presencial";

export const LIMITES_EVENTO = {
  titulo: 200,
  resumen: 600,
  ciudad: 120,
  lugar: 200,
  url: 500,
  portadaAlt: 300,
  /** Tamaño máximo del HTML de la descripción. */
  descripcion: 100_000,
} as const;

/** Lo que se guarda de un borrador de evento (además de id, propietario, fechas y estado). */
export interface CamposEvento {
  equipo: string;
  titulo: string;
  /** Hora de Ecuador, «2026-12-13T20:00» (como <input type="datetime-local">). */
  inicio: string | null;
  fin: string | null;
  modalidad: Modalidad;
  ciudad: string;
  lugar: string;
  enlaceEnLinea: string | null;
  inscripcion: string | null;
  /** Grabación (opcional). */
  video: string | null;
  area: (typeof AREAS)[number] | null;
  /** Resumen breve: una o dos frases. */
  resumen: string;
  portada: string | null;
  portadaAlt: string;
  /** HTML ya limpio (sin imágenes). */
  descripcion: string;
}

/**
 * Obligatorios para enviarlo a revisión y publicarlo (los de la colección, más
 * el equipo). Para guardar el borrador no hace falta ninguno salvo el equipo.
 */
export const OBLIGATORIOS = ["equipo", "titulo", "inicio", "area", "resumen"] as const;
export type CampoObligatorio = (typeof OBLIGATORIOS)[number];

export const NOMBRES_CAMPOS_EVENTO: Record<string, string> = {
  equipo: "equipo",
  titulo: "título",
  inicio: "inicio",
  fin: "fin",
  area: "área",
  resumen: "descripción breve",
  enlaceEnLinea: "enlace para unirse en línea",
  inscripcion: "enlace de inscripción",
  video: "grabación",
};

const FECHA_LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** «2026-12-13T20:00» si es una fecha y hora válidas; si no, null. */
export function fechaLocal(valor: unknown): string | null {
  if (typeof valor !== "string" || !FECHA_LOCAL.test(valor)) return null;
  // Se comprueba que exista (sin 31 de febrero ni 25:00): Date.UTC no cambia de zona.
  const [a, m, d, h, min] = valor.split(/[-T:]/).map(Number);
  const f = new Date(Date.UTC(a, m - 1, d, h, min));
  return f.getUTCFullYear() === a && f.getUTCMonth() === m - 1 && f.getUTCDate() === d &&
    f.getUTCHours() === h && f.getUTCMinutes() === min
    ? valor
    : null;
}

/** Enlace http(s) válido, o null. */
export function enlaceValido(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const limpio = valor.trim();
  if (!limpio || limpio.length > LIMITES_EVENTO.url) return null;
  try {
    const url = new URL(limpio);
    return url.protocol === "https:" || url.protocol === "http:" ? limpio : null;
  } catch {
    return null;
  }
}

/** Errores de formato que impiden guardar (campo → motivo). */
export type ErroresEvento = Partial<Record<"inicio" | "fin" | "enlaceEnLinea" | "inscripcion" | "video", string>>;

/**
 * Comprueba fechas y enlaces tal como llegan (texto vacío = sin valor).
 * El fin, si lo hay, debe ser posterior al inicio. El enlace para unirse en
 * línea solo se comprueba si la modalidad lo usa (si no, no se ve en el editor).
 */
export function erroresDeFormato(datos: {
  modalidad?: unknown;
  inicio?: unknown;
  fin?: unknown;
  enlaceEnLinea?: unknown;
  inscripcion?: unknown;
  video?: unknown;
}): ErroresEvento {
  const errores: ErroresEvento = {};
  const vacio = (v: unknown) => v === undefined || v === null || (typeof v === "string" && !v.trim());

  if (!vacio(datos.inicio) && !fechaLocal(datos.inicio)) errores.inicio = "La fecha y hora de inicio no son válidas.";
  if (!vacio(datos.fin) && !fechaLocal(datos.fin)) errores.fin = "La fecha y hora de fin no son válidas.";
  const inicio = fechaLocal(datos.inicio);
  const fin = fechaLocal(datos.fin);
  // Mismo formato y misma zona: se comparan como texto.
  if (inicio && fin && fin <= inicio) errores.fin = "El fin debe ser posterior al inicio.";

  // Igual que al guardar: una modalidad desconocida cuenta como presencial.
  const presencial = datos.modalidad !== "en-linea" && datos.modalidad !== "hibrido";
  for (const campo of ["enlaceEnLinea", "inscripcion", "video"] as const) {
    if (campo === "enlaceEnLinea" && presencial) continue;
    if (!vacio(datos[campo]) && !enlaceValido(datos[campo])) {
      errores[campo] = "Debe ser un enlace completo, que empiece por https://.";
    }
  }
  return errores;
}

/** Obligatorios que faltan, en el orden del formulario. */
export function camposQueFaltan(c: Pick<CamposEvento, CampoObligatorio>): CampoObligatorio[] {
  return OBLIGATORIOS.filter((campo) => {
    const v = c[campo];
    return typeof v === "string" ? !v.trim() : v === null;
  });
}
