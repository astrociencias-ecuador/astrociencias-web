// Panel de revisión común a los editores de artículos y de eventos: estado,
// comentario de devolución, botones del flujo (enviar, aprobar, devolver,
// publicar y, en eventos, reabrir) y el diálogo de publicar. Las reglas las
// aplica siempre el servidor (src/lib/flujo.ts); aquí solo se muestran.

import { useState, type MutableRefObject, type ReactNode } from "react";
import { ETIQUETAS_ESTADO, type Accion, type EstadoBorrador } from "../../lib/flujo";
import { LIMITES } from "../../lib/limites";
import type { EstadoGuardado } from "./guardado";

const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString("es-EC", { dateStyle: "medium", timeStyle: "short" });

export interface Devolucion {
  comentario: string;
  por: string;
  fecha: string;
}

interface OpcionesAcciones {
  /** Base de la API del borrador: `<api>/<id>/estado` y `<api>/<id>/publicar`. */
  api: string;
  guardarTodo: () => Promise<boolean>;
  idRef: MutableRefObject<string | null>;
  versionRef: MutableRefObject<string | null>;
  bloqueado: MutableRefObject<boolean>;
  setAviso: (aviso: string) => void;
  setEstado: (estado: EstadoGuardado) => void;
  /** Aviso si aún no hay borrador que enviar. */
  sinBorrador: string;
  /** Mensaje para una acción rechazada por el servidor. */
  mensaje: (status: number, error: string | undefined, campos?: string[]) => string;
}

/** Ejecuta las acciones del flujo de revisión: guarda antes y luego llama a la API. */
export function useAccionesRevision(op: OpcionesAcciones) {
  const [procesando, setProcesando] = useState(false);

  const ejecutar = async (accion: Accion, datos: { comentario?: string } = {}): Promise<boolean> => {
    setProcesando(true);
    op.setAviso("");
    try {
      if (!(await op.guardarTodo())) {
        op.setAviso("Hay cambios sin guardar. Espera a que se guarden (o recarga la página) e inténtalo de nuevo.");
        return false;
      }
      const id = op.idRef.current;
      if (!id) {
        op.setAviso(op.sinBorrador);
        return false;
      }
      // Publicar va por su propio endpoint: sube el borrador a GitHub antes de cambiar el estado.
      const r =
        accion === "publicar"
          ? await fetch(`${op.api}/${id}/publicar`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ version: op.versionRef.current }),
            })
          : await fetch(`${op.api}/${id}/estado`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ accion, version: op.versionRef.current, comentario: datos.comentario }),
            });
      if (r.ok) {
        // Quien envía, publica o reabre se queda viendo el borrador;
        // el editor que aprueba o devuelve vuelve a la cola.
        if (accion === "aprobar" || accion === "devolver") location.assign("/escribir/revision");
        else location.reload();
        return true;
      }
      const { error, campos } = (await r.json().catch(() => ({}))) as { error?: string; campos?: string[] };
      op.setAviso(op.mensaje(r.status, error, campos));
      if (r.status === 409) {
        op.bloqueado.current = true;
        op.setEstado("conflicto");
      } else if (r.status === 401) {
        op.bloqueado.current = true;
        op.setEstado("sesion");
      }
      return false;
    } catch {
      op.setAviso("No se ha podido completar la acción. Comprueba la conexión e inténtalo de nuevo.");
      return false;
    } finally {
      setProcesando(false);
    }
  };

  return { procesando, ejecutar };
}

/** Mensajes comunes a artículos y eventos para una acción rechazada. */
export function mensajeComun(status: number, error: string | undefined, destinatario: string): string {
  if (error === "imagen") return "Falta una de las imágenes del borrador. Recarga la página e inténtalo de nuevo.";
  if (error === "imagen-formato") {
    return "Una de las imágenes está dañada y no se puede preparar para la web. Quítala o súbela de nuevo.";
  }
  if (error === "github-config") {
    return "La publicación no está configurada en el servidor (falta el token de GitHub). Avisa a quien administra la web.";
  }
  if (error === "github-token" || error === "github-permisos") {
    return "GitHub ha rechazado el token de publicación (caducado o sin permisos). Avisa a quien administra la web.";
  }
  if (error === "github-github") return "GitHub no ha respondido bien. Espera un momento e inténtalo de nuevo.";
  if (error === "sin-comentario") return `Escribe un comentario para ${destinatario} explicando qué debe cambiar.`;
  if (status === 409) return "Alguien ha cambiado este borrador mientras tanto. Recarga la página para ver la última versión.";
  if (status === 403) return "No puedes hacer esto con el borrador en su estado actual. Recarga la página.";
  if (status === 401) return "Tu sesión ha caducado. Vuelve a entrar.";
  if (status === 404) return "No encontramos este borrador. Puede que ya no tengas acceso a él.";
  return "No se ha podido completar la acción. Inténtalo de nuevo.";
}

export interface PropsPanelRevision {
  estado: EstadoBorrador;
  explicacion: string;
  acciones: Accion[];
  devolucion: Devolucion | null;
  /** A quién se devuelve: «autor» o «equipo» (textos de los botones). */
  destinatario: "autor" | "equipo";
  procesando: boolean;
  ejecutar: (accion: Accion, datos?: { comentario?: string }) => Promise<boolean>;
  /** Si devuelve un texto, no se envía y se muestra como aviso (p. ej. faltan campos). */
  antesDeEnviar?: () => string | null;
  setAviso: (aviso: string) => void;
  /** Dónde quedó publicado (se muestra con «Ver en la web»). */
  publicacion: { url: string; urlCommit: string } | null;
  /** Título y contenido del diálogo de publicar; con bloqueado, sin botón «Publicar ahora». */
  publicar: { titulo: string; contenido: ReactNode; bloqueado?: boolean };
  /** Datos bajo la explicación (firma, lo que falta…). */
  children?: ReactNode;
}

export function PanelRevision(p: PropsPanelRevision) {
  const [devolviendo, setDevolviendo] = useState(false);
  const [comentario, setComentario] = useState("");
  const [publicando, setPublicando] = useState(false);
  const { procesando, ejecutar, acciones } = p;
  const etiquetaDestinatario = p.destinatario === "autor" ? "al autor" : "al equipo";

  const enviar = () => {
    const motivo = p.antesDeEnviar?.();
    if (motivo) {
      p.setAviso(motivo);
      return;
    }
    if (window.confirm("¿Enviar a revisión? No podrás editarlo hasta que te lo devuelvan.")) {
      void ejecutar("enviar");
    }
  };
  const aprobar = () => {
    if (window.confirm("¿Aprobar este borrador? Quedará listo para publicar y nadie podrá editarlo.")) {
      void ejecutar("aprobar");
    }
  };
  const reabrir = () => {
    if (
      window.confirm(
        "¿Actualizar el evento? El borrador vuelve a «En edición»: haz los cambios y envíalo de nuevo a revisión. " +
          "El evento publicado no cambia hasta que un editor lo vuelva a publicar.",
      )
    ) {
      void ejecutar("reabrir");
    }
  };

  return (
    <section className="panel-revision" aria-labelledby="revision-titulo">
      <div className="panel-revision-cabecera">
        <h2 id="revision-titulo">Revisión</h2>
        <span className={`estado-revision estado-revision-${p.estado}`}>{ETIQUETAS_ESTADO[p.estado]}</span>
      </div>
      <p>{p.explicacion}</p>
      {p.children}

      {p.devolucion && (
        <figure className="comentario-revision">
          <figcaption>
            Comentario de {p.devolucion.por} · {fechaHora(p.devolucion.fecha)}
          </figcaption>
          <blockquote>{p.devolucion.comentario}</blockquote>
        </figure>
      )}

      {p.publicacion && (
        <div className="publicacion">
          <p>Netlify actualiza la web en unos minutos: hasta entonces la dirección puede dar «no encontrado».</p>
          <div className="acciones-revision">
            <a className="boton boton-principal" href={p.publicacion.url}>
              Ver en la web
            </a>
            <a className="boton boton-secundario" href={p.publicacion.urlCommit} rel="noopener noreferrer">
              Ver el cambio en GitHub
            </a>
          </div>
        </div>
      )}

      {acciones.length > 0 && !devolviendo && !publicando && (
        <div className="acciones-revision">
          {acciones.includes("enviar") && (
            <button type="button" className="boton boton-principal" disabled={procesando} onClick={enviar}>
              Enviar a revisión
            </button>
          )}
          {acciones.includes("publicar") && (
            <button
              type="button"
              className="boton boton-principal"
              disabled={procesando}
              onClick={() => setPublicando(true)}
            >
              Publicar
            </button>
          )}
          {acciones.includes("aprobar") && (
            <button type="button" className="boton boton-principal" disabled={procesando} onClick={aprobar}>
              Aprobar
            </button>
          )}
          {acciones.includes("devolver") && (
            <button
              type="button"
              className="boton boton-secundario"
              disabled={procesando}
              onClick={() => setDevolviendo(true)}
            >
              Devolver {etiquetaDestinatario}
            </button>
          )}
          {acciones.includes("reabrir") && (
            <button type="button" className="boton boton-secundario" disabled={procesando} onClick={reabrir}>
              Actualizar el evento
            </button>
          )}
        </div>
      )}

      {devolviendo && (
        <form
          className="form-devolver"
          onSubmit={(e) => {
            e.preventDefault();
            void ejecutar("devolver", { comentario });
          }}
        >
          <label htmlFor="revision-comentario">Comentario para {p.destinatario === "autor" ? "el autor" : "el equipo"}</label>
          <textarea
            id="revision-comentario"
            rows={4}
            required
            maxLength={LIMITES.comentario}
            value={comentario}
            placeholder="Explica qué debe cambiar antes de volver a enviarlo."
            onChange={(e) => setComentario(e.target.value)}
          />
          <div className="acciones-revision">
            <button type="submit" className="boton boton-principal" disabled={procesando || !comentario.trim()}>
              Devolver con este comentario
            </button>
            <button
              type="button"
              className="boton boton-secundario"
              disabled={procesando}
              onClick={() => setDevolviendo(false)}
            >
              Cancelar
            </button>
          </div>
        </form>
      )}

      {publicando && (
        <form
          className="form-devolver"
          aria-labelledby="publicar-titulo"
          onSubmit={(e) => {
            e.preventDefault();
            if (!p.publicar.bloqueado) void ejecutar("publicar");
          }}
        >
          <h3 id="publicar-titulo">{p.publicar.titulo}</h3>
          {p.publicar.contenido}
          <div className="acciones-revision">
            {!p.publicar.bloqueado && (
              <button type="submit" className="boton boton-principal" disabled={procesando}>
                {procesando ? "Publicando…" : "Publicar ahora"}
              </button>
            )}
            <button
              type="button"
              className="boton boton-secundario"
              disabled={procesando}
              onClick={() => setPublicando(false)}
            >
              Cancelar
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
