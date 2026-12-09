// Flujo de revisión de los borradores del editor propio (fase 3).
//
//   edicion ──enviar──▶ revision ──aprobar──▶ aprobado
//      ▲                   │  ▲                   │
//      │                devolver                devolver
//      │                   ▼  │                   │
//      └───────────── devuelto ◀──────────────────┘
//                         └──enviar──▶ revision
//
//   aprobado ──publicar──▶ publicado (el .md ya está en GitHub)
//   publicado ──reabrir──▶ edicion   (solo eventos: para actualizar el evento
//                                     publicado, p. ej. con la grabación)
//
// Quién puede qué (se comprueba siempre en el servidor). «Responsable» es quien
// creó el borrador (artículos) o cualquiera de su equipo (eventos):
//   enviar   → solo responsables, desde «edicion» o «devuelto».
//   aprobar  → solo editores, desde «revision».
//   devolver → solo editores, desde «revision» o «aprobado», con comentario.
//   publicar → solo editores, desde «aprobado» (src/lib/publicar.ts y
//              src/lib/publicar-evento.ts).
//   reabrir  → responsables y editores, desde «publicado», solo si el tipo de
//              borrador lo admite (eventos).
//   editar el contenido:
//     «edicion» y «devuelto» → responsables y editores;
//     «revision»             → solo editores;
//     «aprobado»             → nadie (hay que devolverlo antes);
//     «publicado»            → nadie (los artículos se cambian en el repositorio;
//                               los eventos, reabriéndolos).
//
// Este módulo no depende de Blobs ni de Astro: solo reglas.

import type { Usuario } from "./identidad";

export const ESTADOS = ["edicion", "revision", "aprobado", "devuelto", "publicado"] as const;
export type EstadoBorrador = (typeof ESTADOS)[number];

export const ETIQUETAS_ESTADO: Record<EstadoBorrador, string> = {
  edicion: "En edición",
  revision: "En revisión",
  aprobado: "Aprobado",
  devuelto: "Devuelto",
  publicado: "Publicado",
};

export const ACCIONES = ["enviar", "aprobar", "devolver", "publicar", "reabrir"] as const;
export type Accion = (typeof ACCIONES)[number];

/**
 * Acciones que solo cambian el estado (POST /api/borradores/[id]/estado).
 * «publicar» no está: solo la aplica publicarBorrador, después de subir el
 * artículo a GitHub, para que nunca quede marcado como publicado sin estarlo.
 */
export const ACCIONES_ESTADO = ["enviar", "aprobar", "devolver", "reabrir"] as const;
export type AccionEstado = (typeof ACCIONES_ESTADO)[number];

/** Una entrada del historial de revisión. */
export interface EventoRevision {
  accion: Accion;
  por: { id: string; nombre: string };
  fecha: string;
  /** Solo al devolver. */
  comentario?: string;
}

/** Lo que las reglas necesitan saber de un borrador. */
export interface BorradorFlujo {
  propietario: { id: string };
  estado: EstadoBorrador;
}

const DESTINO: Record<Accion, EstadoBorrador> = {
  enviar: "revision",
  aprobar: "aprobado",
  devolver: "devuelto",
  publicar: "publicado",
  reabrir: "edicion",
};

export const esAccionEstado = (valor: unknown): valor is AccionEstado =>
  typeof valor === "string" && (ACCIONES_ESTADO as readonly string[]).includes(valor);

/** Estado de un borrador guardado antes de la fase 3 (sin campo «estado»). */
export const estadoDe = (valor: unknown): EstadoBorrador =>
  typeof valor === "string" && (ESTADOS as readonly string[]).includes(valor)
    ? (valor as EstadoBorrador)
    : "edicion";

export function esPropietario(usuario: Usuario, borrador: BorradorFlujo): boolean {
  return borrador.propietario.id === usuario.id;
}

/**
 * Lo que cambia según el tipo de borrador. Por defecto (artículos), el
 * responsable es quien lo creó y un borrador publicado no se reabre.
 */
export interface ContextoFlujo {
  /** ¿Es responsable del borrador (lo envía y lo edita como su autor)? */
  responsable: boolean;
  /** ¿Se puede reabrir una vez publicado? (Solo eventos.) */
  reabrible?: boolean;
}

const contextoArticulo = (usuario: Usuario, borrador: BorradorFlujo): ContextoFlujo => ({
  responsable: esPropietario(usuario, borrador),
});

/** ¿Puede cambiar el título, el texto o las imágenes en el estado actual? */
export function puedeEditar(
  usuario: Usuario,
  borrador: BorradorFlujo,
  ctx: ContextoFlujo = contextoArticulo(usuario, borrador),
): boolean {
  const editor = usuario.rol === "editor";
  switch (borrador.estado) {
    case "edicion":
    case "devuelto":
      return editor || ctx.responsable;
    case "revision":
      return editor;
    case "aprobado":
    case "publicado":
      return false;
  }
}

/** ¿Puede aplicar esta acción al borrador en su estado actual? */
export function puedeAplicar(
  usuario: Usuario,
  borrador: BorradorFlujo,
  accion: Accion,
  ctx: ContextoFlujo = contextoArticulo(usuario, borrador),
): boolean {
  const editor = usuario.rol === "editor";
  switch (accion) {
    case "enviar":
      return ctx.responsable && (borrador.estado === "edicion" || borrador.estado === "devuelto");
    case "aprobar":
      return editor && borrador.estado === "revision";
    case "devolver":
      return editor && (borrador.estado === "revision" || borrador.estado === "aprobado");
    case "publicar":
      return editor && borrador.estado === "aprobado";
    case "reabrir":
      return !!ctx.reabrible && (editor || ctx.responsable) && borrador.estado === "publicado";
  }
}

/** Acciones disponibles para mostrar los botones (el servidor vuelve a comprobarlas). */
export function accionesPermitidas(
  usuario: Usuario,
  borrador: BorradorFlujo,
  ctx: ContextoFlujo = contextoArticulo(usuario, borrador),
): Accion[] {
  return ACCIONES.filter((a) => puedeAplicar(usuario, borrador, a, ctx));
}

export const estadoTras = (accion: Accion): EstadoBorrador => DESTINO[accion];

/** Último comentario de devolución, para mostrárselo al autor. */
export function ultimaDevolucion(historial: EventoRevision[]): EventoRevision | null {
  for (let i = historial.length - 1; i >= 0; i--) {
    if (historial[i].accion === "devolver") return historial[i];
  }
  return null;
}

/**
 * Comentario de devolución: texto plano con saltos de línea. No se pasa por
 * sanitize-html (convertiría «&» en «&amp;»); se muestra siempre como texto,
 * así que no puede inyectar HTML. Se quitan caracteres de control.
 */
export function limpiarComentario(valor: unknown, maximo: number): string {
  if (typeof valor !== "string") return "";
  return valor
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, maximo);
}
