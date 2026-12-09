// Borradores de eventos del editor propio, en Netlify Blobs.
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
// Fase 2: el mismo flujo de revisión que los artículos (src/lib/flujo.ts), con
// el equipo como responsable: cualquiera del equipo (o quien lo creó) lo envía
// y lo edita como haría el autor de un artículo. Los editores lo aprueban, lo
// devuelven o lo publican (src/lib/publicar-evento.ts). Uno publicado se puede
// reabrir para actualizar el mismo evento (p. ej. añadir la grabación).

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
  OBLIGATORIOS,
  type CampoObligatorio,
  type CamposEvento,
  type ErroresEvento,
} from "./campos-evento";
import {
  accionesPermitidas,
  estadoDe,
  estadoTras,
  limpiarComentario,
  puedeAplicar,
  puedeEditar,
  type Accion,
  type AccionEstado,
  type ContextoFlujo,
  type EstadoBorrador,
  type EventoRevision,
} from "./flujo";
import type { Usuario } from "./identidad";
import { LIMITES } from "./limites";
import { esImagenDelBorrador, limpiarHtml, textoPlano } from "./limpiar-html";
import { opcionesEquipos, type OpcionEquipo } from "./opciones-equipos";

export type { OpcionEquipo };

export interface BorradorEvento extends CamposEvento {
  id: string;
  propietario: { id: string; nombre: string; correo: string };
  creado: string;
  actualizado: string;
  /** Estado en el flujo de revisión (los borradores de la fase 1 no lo tienen: «edicion»). */
  estado: EstadoBorrador;
  /** Envíos, aprobaciones, devoluciones, publicaciones y reaperturas, del más antiguo al más reciente. */
  historial: EventoRevision[];
  /**
   * Dónde quedó publicado. Se conserva al reabrirlo: la siguiente publicación
   * actualiza ese mismo archivo en vez de crear otro evento.
   */
  publicacion?: PublicacionEvento;
}

export interface PublicacionEvento {
  /** Nombre del archivo en src/content/eventos (sin .md) y dirección en /eventos/. */
  slug: string;
  /**
   * SHA de Git del .md publicado: al actualizarlo, si el archivo del
   * repositorio ya no es este (alguien lo cambió en Keystatic), no se pisa.
   */
  sha: string;
  /** null si ya estaba subido por un intento anterior (entonces urlCommit enlaza al archivo). */
  commit: string | null;
  urlCommit: string;
  /** Cuándo se publicó (ISO). */
  fecha: string;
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

/**
 * En el flujo de revisión, el responsable de un evento es su equipo (o quien
 * lo creó, p. ej. un editor sin rol de ese equipo). Uno publicado se puede reabrir.
 */
export const contextoEvento = (usuario: Usuario, borrador: BorradorEvento): ContextoFlujo => ({
  responsable: usuario.equipos.includes(borrador.equipo) || borrador.propietario.id === usuario.id,
  reabrible: true,
});

/** ¿Puede cambiar los campos o la portada en el estado actual? */
export const puedeEditarEvento = (usuario: Usuario, borrador: BorradorEvento) =>
  puedeEditar(usuario, borrador, contextoEvento(usuario, borrador));

/** Acciones de revisión que puede aplicar (para los botones; el servidor las vuelve a comprobar). */
export const accionesEvento = (usuario: Usuario, borrador: BorradorEvento): Accion[] =>
  accionesPermitidas(usuario, borrador, contextoEvento(usuario, borrador));

/** Completa lo que no tienen los borradores guardados en la fase 1. */
function normalizar(b: BorradorEvento): BorradorEvento {
  return { ...b, estado: estadoDe(b.estado), historial: Array.isArray(b.historial) ? b.historial : [] };
}

/** Obligatorios que faltan para enviarlo o publicarlo (también si su equipo ya no existe). */
export async function obligatoriosQueFaltan(b: BorradorEvento): Promise<CampoObligatorio[]> {
  const faltan = new Set<CampoObligatorio>(camposQueFaltan(b));
  if (!(await opcionesEquipos()).some((e) => e.id === b.equipo)) faltan.add("equipo");
  return OBLIGATORIOS.filter((c) => faltan.has(c));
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
  const borrador = normalizar(entrada.data as BorradorEvento);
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
    .map(normalizar)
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
      // al publicar solo se usan los que correspondan (src/lib/publicar-evento.ts).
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
    historial: [],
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
  if (!puedeEditarEvento(usuario, actual.borrador)) return { ok: false, motivo: "bloqueado" };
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

export type ResultadoCambioEstadoEvento =
  | { ok: true; version: string; borrador: BorradorEvento }
  | { ok: false; motivo: "no-encontrado" | "conflicto" | "no-permitido" | "sin-comentario" }
  | { ok: false; motivo: "incompleto"; campos: CampoObligatorio[] };

/**
 * Aplica una acción del flujo de revisión (enviar, aprobar, devolver o
 * reabrir), con las mismas reglas y comprobación de versión que los
 * artículos. Para enviarlo hacen falta todos los obligatorios.
 */
export async function cambiarEstadoEvento(
  usuario: Usuario,
  id: string,
  versionCliente: string,
  accion: AccionEstado,
  comentarioCliente: unknown,
): Promise<ResultadoCambioEstadoEvento> {
  const actual = await leerBorradorEvento(usuario, id);
  if (!actual) return { ok: false, motivo: "no-encontrado" };
  if (actual.version !== versionCliente) return { ok: false, motivo: "conflicto" };
  const previo = actual.borrador;
  if (!puedeAplicar(usuario, previo, accion, contextoEvento(usuario, previo))) {
    return { ok: false, motivo: "no-permitido" };
  }
  if (accion === "enviar") {
    const faltan = await obligatoriosQueFaltan(previo);
    if (faltan.length) return { ok: false, motivo: "incompleto", campos: faltan };
  }
  const comentario = limpiarComentario(comentarioCliente, LIMITES.comentario);
  if (accion === "devolver" && !comentario) return { ok: false, motivo: "sin-comentario" };

  const ahora = new Date().toISOString();
  const borrador: BorradorEvento = {
    ...previo,
    estado: estadoTras(accion),
    historial: [
      ...previo.historial,
      {
        accion,
        por: { id: usuario.id, nombre: usuario.nombre },
        fecha: ahora,
        ...(accion === "devolver" ? { comentario } : {}),
      },
    ],
    actualizado: ahora,
  };
  const r = await tienda().setJSON(id, borrador, { onlyIfMatch: actual.version });
  if (!r.modified || !r.etag) return { ok: false, motivo: "conflicto" };
  return { ok: true, version: r.etag, borrador };
}

/**
 * Marca el borrador como publicado, después de subirlo a GitHub (solo lo
 * llama publicarEvento, que ya ha comprobado el rol, el estado y la versión).
 * El evento ya está en el repositorio: si alguien guardó mientras tanto, se
 * vuelve a leer y se reintenta.
 */
export async function marcarEventoPublicado(
  usuario: Usuario,
  id: string,
  publicacion: PublicacionEvento,
): Promise<{ version: string; borrador: BorradorEvento }> {
  for (let intento = 0; intento < 3; intento++) {
    const actual = await leerBorradorEvento(usuario, id);
    if (!actual) throw new Error(`El borrador de evento ${id} ya no existe.`);
    const ahora = new Date().toISOString();
    const borrador: BorradorEvento = {
      ...actual.borrador,
      estado: estadoTras("publicar"),
      historial: [...actual.borrador.historial, { accion: "publicar", por: { id: usuario.id, nombre: usuario.nombre }, fecha: ahora }],
      publicacion,
      actualizado: ahora,
    };
    const r = await tienda().setJSON(id, borrador, { onlyIfMatch: actual.version });
    if (r.modified && r.etag) return { version: r.etag, borrador };
  }
  throw new Error(`No se pudo marcar como publicado el borrador de evento ${id}.`);
}
