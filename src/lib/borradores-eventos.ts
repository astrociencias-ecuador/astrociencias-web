// Borradores de eventos del editor propio (fase 1), en Netlify Blobs.
//
// Tienda «editor-eventos»: una entrada JSON por borrador, con su id como clave.
// La portada se guarda como las imágenes de los artículos, en «editor-imagenes»
// («<id del borrador>/<id de la imagen>.<ext>»).
//
// Permisos (se comprueban siempre aquí, en el servidor):
//   editor          → todos los borradores, de cualquier equipo.
//   «equipo:<slug>» → los borradores de sus equipos, los haya creado quien los
//                     haya creado (el equipo trabaja junto). Solo puede crear o
//                     mover un borrador a uno de sus equipos.
//   el resto        → ninguno (404, para no revelar qué borradores existen).
// Solo cuentan los equipos que existen en src/content/equipos.
//
// Fase 1: solo el estado «edicion» (sin revisión ni publicación).

import { getStore } from "@netlify/blobs";
import { randomUUID } from "node:crypto";
import { AREAS } from "../content/areas";
import { esIdValido, etagEmulado, noEncontrado } from "./borradores";
import {
  LIMITES_EVENTO,
  MODALIDADES,
  camposQueFaltan,
  enlaceValido,
  erroresDeFormato,
  fechaLocal,
  type CampoObligatorio,
  type CamposEvento,
  type ErroresEvento,
} from "./campos-evento";
import type { EstadoBorrador } from "./flujo";
import type { Usuario } from "./identidad";
import { esImagenDelBorrador, limpiarHtml, textoPlano } from "./limpiar-html";
import { opcionesEquipos, type OpcionEquipo } from "./opciones-equipos";

export type { OpcionEquipo };

export interface BorradorEvento extends CamposEvento {
  id: string;
  propietario: { id: string; nombre: string; correo: string };
  creado: string;
  actualizado: string;
  /** Fase 1: siempre «edicion». */
  estado: Extract<EstadoBorrador, "edicion">;
}

export interface BorradorEventoConVersion {
  borrador: BorradorEvento;
  /** ETag de Blobs (para no pisar cambios ajenos). */
  version: string;
}

const tienda = () => getStore({ name: "editor-eventos", consistency: "strong" });

/** Equipos para los que el usuario puede escribir eventos: todos (editor) o los de sus roles. */
export async function equiposPermitidos(usuario: Usuario): Promise<OpcionEquipo[]> {
  const todos = await opcionesEquipos();
  if (usuario.rol === "editor") return todos;
  return todos.filter((e) => usuario.equipos.includes(e.id));
}

/** Nombre de cada equipo, para listas y avisos. */
export async function nombresEquipos(): Promise<Map<string, string>> {
  return new Map((await opcionesEquipos()).map((e) => [e.id, e.nombre]));
}

/** ¿Puede escribir eventos? Editores, y quien tenga un rol «equipo:<slug>» de un equipo que existe. */
export async function escribeEventos(usuario: Usuario): Promise<boolean> {
  return usuario.rol === "editor" || (await equiposPermitidos(usuario)).length > 0;
}

function puedeAcceder(usuario: Usuario, borrador: BorradorEvento): boolean {
  return usuario.rol === "editor" || usuario.equipos.includes(borrador.equipo);
}

async function puedeUsarEquipo(usuario: Usuario, equipo: unknown): Promise<"si" | "no-existe" | "no-permitido"> {
  if (typeof equipo !== "string" || !equipo) return "no-existe";
  const todos = await opcionesEquipos();
  if (!todos.some((e) => e.id === equipo)) return "no-existe";
  return usuario.rol === "editor" || usuario.equipos.includes(equipo) ? "si" : "no-permitido";
}

/** Lee un borrador si el usuario puede verlo; si no existe o no puede, null (→ 404). */
export async function leerBorradorEvento(
  usuario: Usuario,
  id: string,
  { avisar = true } = {},
): Promise<BorradorEventoConVersion | null> {
  if (!esIdValido(id)) return avisar ? noEncontrado(id, "id no válido") : null;
  const t = tienda();
  const entrada = await t.getWithMetadata(id, { type: "json" });
  if (!entrada?.data) return avisar ? noEncontrado(id, "no existe en la tienda de eventos") : null;
  const etag = entrada.etag ?? (await etagEmulado(t, id));
  if (!etag) return noEncontrado(id, "Blobs no devolvió ETag");
  const borrador = entrada.data as BorradorEvento;
  if (!puedeAcceder(usuario, borrador)) {
    return noEncontrado(id, `sin permiso (rol ${usuario.rol}, equipos [${usuario.equipos}], equipo ${borrador.equipo})`);
  }
  return { borrador, version: etag };
}

/** Borradores de eventos que el usuario puede ver, del más reciente al más antiguo. */
export async function listarBorradoresEventos(usuario: Usuario): Promise<BorradorEvento[]> {
  const t = tienda();
  const { blobs } = await t.list();
  const todos = await Promise.all(blobs.map((b) => t.get(b.key, { type: "json" }) as Promise<BorradorEvento | null>));
  return todos
    .filter((b): b is BorradorEvento => !!b && puedeAcceder(usuario, b))
    .sort((a, b) => b.actualizado.localeCompare(a.actualizado));
}

export type ResultadoEvento =
  | { ok: true; version: string; borrador: BorradorEvento; faltan: CampoObligatorio[] }
  | { ok: false; motivo: "no-encontrado" | "conflicto" | "bloqueado" | "demasiado-grande" }
  | { ok: false; motivo: "equipo-no-permitido" | "equipo" }
  | { ok: false; motivo: "invalido"; errores: ErroresEvento };

/**
 * Lo que el navegador puede mandar de un borrador de evento. El editor manda
 * siempre todos los campos: uno que falte se guarda vacío (salvo el equipo,
 * que se conserva).
 */
export type CambiosEvento = Partial<Record<keyof CamposEvento, unknown>>;

/**
 * Valida y limpia lo que llega del navegador. Las fechas y los enlaces mal
 * escritos, o un fin anterior al inicio, impiden guardar («invalido»). Los
 * obligatorios que falten no lo impiden (es un borrador, con guardado
 * automático): se devuelven en «faltan» para mostrarlos.
 */
function limpiarCampos(
  id: string,
  equipo: string,
  cambios: CambiosEvento,
): { ok: true; campos: CamposEvento } | { ok: false; errores: ErroresEvento } {
  const errores = erroresDeFormato(cambios);
  if (Object.keys(errores).length > 0) return { ok: false, errores };

  const modalidad = MODALIDADES.find((m) => m === cambios.modalidad) ?? "presencial";
  const portada =
    typeof cambios.portada === "string" && esImagenDelBorrador(cambios.portada, id) ? cambios.portada : null;
  return {
    ok: true,
    campos: {
      equipo,
      titulo: textoPlano(cambios.titulo, LIMITES_EVENTO.titulo),
      inicio: fechaLocal(cambios.inicio),
      fin: fechaLocal(cambios.fin),
      modalidad,
      // Se guardan aunque no correspondan a la modalidad (por si se vuelve a cambiar);
      // al publicar (fase 2) solo se usarán los que correspondan.
      ciudad: textoPlano(cambios.ciudad, LIMITES_EVENTO.ciudad),
      lugar: textoPlano(cambios.lugar, LIMITES_EVENTO.lugar),
      enlaceEnLinea: enlaceValido(cambios.enlaceEnLinea),
      inscripcion: enlaceValido(cambios.inscripcion),
      video: enlaceValido(cambios.video),
      area: AREAS.find((a) => a === cambios.area) ?? null,
      // Texto plano en una línea, como el título.
      resumen: textoPlano(cambios.resumen, LIMITES_EVENTO.resumen),
      portada,
      portadaAlt: portada ? textoPlano(cambios.portadaAlt, LIMITES_EVENTO.portadaAlt) : "",
      descripcion:
        typeof cambios.descripcion === "string" ? limpiarHtml(cambios.descripcion, id, { imagenes: false }) : "",
    },
  };
}

/** Crea un borrador del equipo indicado (que el usuario debe poder usar) con los datos iniciales. */
export async function crearBorradorEvento(usuario: Usuario, cambios: CambiosEvento): Promise<ResultadoEvento> {
  const permiso = await puedeUsarEquipo(usuario, cambios.equipo);
  if (permiso === "no-existe") return { ok: false, motivo: "equipo" };
  if (permiso === "no-permitido") return { ok: false, motivo: "equipo-no-permitido" };

  const id = randomUUID();
  const limpio = limpiarCampos(id, cambios.equipo as string, cambios);
  if (!limpio.ok) return { ok: false, motivo: "invalido", errores: limpio.errores };

  const ahora = new Date().toISOString();
  const borrador: BorradorEvento = {
    id,
    propietario: { id: usuario.id, nombre: usuario.nombre, correo: usuario.correo },
    ...limpio.campos,
    creado: ahora,
    actualizado: ahora,
    estado: "edicion",
  };
  const r = await tienda().setJSON(id, borrador, { onlyIfNew: true });
  if (!r.modified || !r.etag) throw new Error("No se pudo crear el borrador del evento.");
  return { ok: true, version: r.etag, borrador, faltan: camposQueFaltan(borrador) };
}

/**
 * Guarda los cambios si la versión del navegador sigue siendo la última
 * (si no, «conflicto»). El equipo nuevo también tiene que estar permitido.
 */
export async function guardarBorradorEvento(
  usuario: Usuario,
  id: string,
  versionCliente: string,
  cambios: CambiosEvento,
): Promise<ResultadoEvento> {
  const actual = await leerBorradorEvento(usuario, id);
  if (!actual) return { ok: false, motivo: "no-encontrado" };
  if (actual.version !== versionCliente) return { ok: false, motivo: "conflicto" };
  if (actual.borrador.estado !== "edicion") return { ok: false, motivo: "bloqueado" };
  if (typeof cambios.descripcion === "string" && cambios.descripcion.length > LIMITES_EVENTO.descripcion) {
    return { ok: false, motivo: "demasiado-grande" };
  }

  const equipo = cambios.equipo === undefined ? actual.borrador.equipo : cambios.equipo;
  const permiso = await puedeUsarEquipo(usuario, equipo);
  if (permiso === "no-existe") return { ok: false, motivo: "equipo" };
  if (permiso === "no-permitido") return { ok: false, motivo: "equipo-no-permitido" };

  const limpio = limpiarCampos(id, equipo as string, cambios);
  if (!limpio.ok) return { ok: false, motivo: "invalido", errores: limpio.errores };

  const borrador: BorradorEvento = {
    ...actual.borrador,
    ...limpio.campos,
    actualizado: new Date().toISOString(),
  };
  const r = await tienda().setJSON(id, borrador, { onlyIfMatch: actual.version });
  if (!r.modified || !r.etag) return { ok: false, motivo: "conflicto" };
  return { ok: true, version: r.etag, borrador, faltan: camposQueFaltan(borrador) };
}

/** Campos de un borrador tal como los usa el formulario del editor (texto vacío = sin valor). */
export function formularioDe(b: BorradorEvento | null, equipo = "") {
  return {
    equipo: b?.equipo ?? equipo,
    titulo: b?.titulo ?? "",
    inicio: b?.inicio ?? "",
    fin: b?.fin ?? "",
    modalidad: b?.modalidad ?? "presencial",
    ciudad: b?.ciudad ?? "",
    lugar: b?.lugar ?? "",
    enlaceEnLinea: b?.enlaceEnLinea ?? "",
    inscripcion: b?.inscripcion ?? "",
    video: b?.video ?? "",
    area: b?.area ?? "",
    resumen: b?.resumen ?? "",
    portada: b?.portada ?? null,
    portadaAlt: b?.portadaAlt ?? "",
  } satisfies Record<keyof Omit<CamposEvento, "descripcion">, unknown>;
}

/** Un solo equipo posible (rol de equipo con un solo equipo): se muestra fijo. */
export const equipoFijo = (usuario: Usuario, permitidos: OpcionEquipo[]) =>
  usuario.rol !== "editor" && permitidos.length === 1;

/** ¿Puede añadir imágenes al borrador? (Fase 1: mientras esté «en edición».) */
export const puedeEditarEvento = (borrador: BorradorEvento) => borrador.estado === "edicion";
