// Publicación de un borrador de evento aprobado (fase 2 de los eventos).
//
// Un editor pulsa «Publicar» → .md con el frontmatter de la colección
// «eventos», en el mismo formato que Keystatic → en un solo commit a la rama
// de GitHub («Publish event: <título>»):
//   src/content/eventos/<slug>.md
//   public/images/eventos/<slug>/portada.webp   (como guarda Keystatic la
//                                               portada; optimizada como las
//                                               imágenes de los artículos)
// → el borrador queda «publicado». Las compilaciones automáticas de Netlify están
// detenidas: el commit sale en la web en el próximo día de publicación (despliegue
// manual, ver README.md).
//
// Si el borrador ya se había publicado y se reabrió (p. ej. para añadir la
// grabación), se actualiza el mismo archivo («Update event: <título>»), pero
// solo si nadie lo ha cambiado en el repositorio desde entonces: si lo
// editaron en Keystatic, no se pisa («modificado-fuera»).
//
// Todo se comprueba aquí, en el servidor: rol de editor, estado «aprobado»,
// versión (ETag) y campos obligatorios.

import { leerImagen } from "./borradores";
import {
  contextoEvento,
  leerBorradorEvento,
  marcarEventoPublicado,
  obligatoriosQueFaltan,
  type BorradorEvento,
  type PublicacionEvento,
} from "./borradores-eventos";
import { tieneEnlace, tieneLugar, type CampoObligatorio } from "./campos-evento";
import { puedeAplicar } from "./flujo";
import { commitArchivos, configGitHub, ErrorGitHub, shaArchivo, shaBlob, type ArchivoCommit } from "./github";
import type { Usuario } from "./identidad";
import { RUTA_IMAGEN } from "./limpiar-html";
import { htmlAMarkdown } from "./markdown";
import { equiposValidos } from "./opciones-equipos";
import { optimizarImagen } from "./optimizar-imagen";
import { slugDe, yaml } from "./publicar";

export type ResultadoPublicacionEvento =
  | { ok: true; publicacion: PublicacionEvento }
  | {
      ok: false;
      motivo:
        | "no-encontrado"
        | "conflicto"
        | "no-permitido"
        | "incompleto"
        | "imagen"
        | "imagen-formato"
        | "modificado-fuera"
        | `github-${ErrorGitHub["motivo"]}`;
      /** Campos que faltan (solo con «incompleto»). */
      campos?: CampoObligatorio[];
    };

/**
 * Keystatic guarda las horas con una «Z» que no es UTC: es la hora de Ecuador
 * tal cual (ver src/lib/hora-ecuador.ts). «2026-12-13T20:00» → «2026-12-13T20:00:00.000Z».
 */
const horaKeystatic = (local: string) => `${local}:00.000Z`;

/** El .md completo del evento, con los campos en el orden del esquema de Keystatic. */
export function markdownDelEvento(
  b: BorradorEvento,
  { portada, equipos }: { portada: string | null; equipos: string[] },
): string {
  const texto = (campo: string, valor: string | null | undefined) =>
    valor && valor.trim() ? [`${campo}: ${yaml(valor)}`] : [];
  const frontmatter = [
    "---",
    `titulo: ${yaml(b.titulo)}`,
    `inicio: ${horaKeystatic(b.inicio!)}`,
    ...(b.fin ? [`fin: ${horaKeystatic(b.fin)}`] : []),
    `modalidad: ${b.modalidad}`,
    // Solo los campos que corresponden a la modalidad (como se ven en el editor).
    ...(tieneLugar(b.modalidad) ? [...texto("ciudad", b.ciudad), ...texto("lugar", b.lugar)] : []),
    ...(tieneEnlace(b.modalidad) ? texto("enlaceEnLinea", b.enlaceEnLinea) : []),
    ...texto("inscripcion", b.inscripcion),
    ...texto("video", b.video),
    `area: ${yaml(b.area ?? "")}`,
    // Como los guarda Keystatic (multiRelationship): una lista de ids.
    ...(equipos.length ? ["equipos:", ...equipos.map((e) => `  - ${yaml(e)}`)] : []),
    ...(portada ? [`portada: ${yaml(portada)}`, ...texto("portadaAlt", b.portadaAlt)] : []),
    `resumen: ${yaml(b.resumen)}`,
    "---",
  ];
  const cuerpo = htmlAMarkdown(b.descripcion);
  return `${frontmatter.join("\n")}\n${cuerpo.trim() ? `\n${cuerpo.trimEnd()}\n` : ""}`;
}

export async function publicarEvento(
  usuario: Usuario,
  id: string,
  versionCliente: string,
): Promise<ResultadoPublicacionEvento> {
  const actual = await leerBorradorEvento(usuario, id);
  if (!actual) return { ok: false, motivo: "no-encontrado" };
  if (actual.version !== versionCliente) return { ok: false, motivo: "conflicto" };
  const b = actual.borrador;
  // Solo editores y solo desde «aprobado» (src/lib/flujo.ts).
  if (!puedeAplicar(usuario, b, "publicar", contextoEvento(usuario, b))) return { ok: false, motivo: "no-permitido" };

  const faltan = await obligatoriosQueFaltan(b);
  if (faltan.length) return { ok: false, motivo: "incompleto", campos: faltan };

  // Portada: máximo 1600 px de ancho y WebP (los GIF, tal cual).
  let portada: { extension: string; bytes: Uint8Array } | null = null;
  const m = b.portada ? RUTA_IMAGEN.exec(b.portada) : null;
  if (m && m[1] === id) {
    const original = await leerImagen(id, m[2]);
    if (!original) return { ok: false, motivo: "imagen" };
    try {
      const optimizada = await optimizarImagen(original);
      portada = { extension: optimizada.extension, bytes: optimizada.bytes };
    } catch (e) {
      console.error(`[publicar-evento] ${id}: no se pudo procesar la portada:`, e);
      return { ok: false, motivo: "imagen-formato" };
    }
  }

  try {
    const config = configGitHub();
    const equipos = await equiposValidos([b.equipo]);
    const codificar = (texto: string) => new TextEncoder().encode(texto);
    const preparar = (slug: string) => {
      const rutaPortada = portada ? `/images/eventos/${slug}/portada.${portada.extension}` : null;
      const md = codificar(markdownDelEvento(b, { portada: rutaPortada, equipos }));
      const archivos: ArchivoCommit[] = [
        { ruta: `src/content/eventos/${slug}.md`, contenido: md },
        ...(portada && rutaPortada ? [{ ruta: `public${rutaPortada}`, contenido: portada.bytes }] : []),
      ];
      return { md, ruta: archivos[0].ruta, archivos };
    };
    const firma = `\n\nPublished from the editor by ${usuario.nombre}.\nDraft: ${id}`;
    const terminar = async (slug: string, sha: string, ruta: string, commit: { sha: string; url: string } | null) => {
      const publicacion: PublicacionEvento = {
        slug,
        sha,
        commit: commit?.sha ?? null,
        urlCommit: commit?.url ?? `https://github.com/${config.repo}/blob/${config.rama}/${ruta}`,
        fecha: new Date().toISOString(),
      };
      await marcarEventoPublicado(usuario, id, publicacion);
      return { ok: true as const, publicacion };
    };

    // Actualización de un evento ya publicado: el mismo archivo.
    if (b.publicacion) {
      const { slug } = b.publicacion;
      const { md, ruta, archivos } = preparar(slug);
      const sha = shaBlob(md);
      const existente = await shaArchivo(config, ruta);
      // Ya subido por un intento anterior que no llegó a marcar el borrador.
      if (existente === sha) return terminar(slug, sha, ruta, null);
      // Cambiado (o borrado) en el repositorio desde que se publicó: no se pisa.
      if (existente !== b.publicacion.sha) return { ok: false, motivo: "modificado-fuera" };
      const commit = await commitArchivos(config, archivos, `Update event: ${b.titulo}${firma}`);
      return terminar(slug, sha, ruta, commit);
    }

    // Primer slug libre: «base», «base-2»… Si ya existe exactamente este
    // mismo archivo (un intento anterior), se reutiliza sin volver a subirlo.
    const base = slugDe(b.titulo, "evento");
    for (let n = 1; n <= 20; n++) {
      const slug = n === 1 ? base : `${base}-${n}`;
      const { md, ruta, archivos } = preparar(slug);
      const sha = shaBlob(md);
      const existente = await shaArchivo(config, ruta);
      if (existente && existente !== sha) continue;
      const commit = existente ? null : await commitArchivos(config, archivos, `Publish event: ${b.titulo}${firma}`);
      return terminar(slug, sha, ruta, commit);
    }
    throw new ErrorGitHub("github", `Ya hay demasiados eventos con la dirección «${base}».`);
  } catch (e) {
    if (e instanceof ErrorGitHub) {
      console.error(`[publicar-evento] ${id}: ${e.message}`);
      return { ok: false, motivo: `github-${e.motivo}` };
    }
    throw e;
  }
}
