// Guardado automático de los editores (artículos y eventos).
// Guarda unos segundos después de cada cambio; crea el borrador en el servidor
// con el primer cambio (no al abrir la página), así no quedan borradores vacíos.
// El servidor vuelve a validar y limpiar todo lo que llega desde aquí.

import { useCallback, useEffect, useRef, useState } from "react";
import { MAX_BYTES_IMAGEN, TIPOS_IMAGEN } from "../../lib/imagenes";

export type EstadoGuardado =
  | "sin-cambios"
  | "espera"
  | "pendiente"
  | "guardando"
  | "guardado"
  | "error"
  | "rechazado"
  | "conflicto"
  | "sesion"
  | "solo-lectura"
  | "bloqueado";

/** Respuesta del servidor ya leída (el cuerpo de un Response solo se puede leer una vez). */
export interface Respuesta {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  cuerpo: any;
}

export interface OpcionesGuardado {
  id: string | null;
  version: string | null;
  actualizado: string | null;
  editable: boolean;
  /** Base de la API: POST crea, PUT `<api>/<id>` guarda, POST `<api>/<id>/imagenes` sube. */
  api: string;
  /** Dirección del editor de un borrador ya creado (se pone en la barra al crearlo). */
  rutaEditar: (id: string) => string;
  /** Campos que se mandan al guardar (sin la versión). */
  datos: () => Record<string, unknown>;
  /** Mandar los campos ya al crear (eventos: el equipo decide quién puede crearlo). */
  crearConDatos?: boolean;
  /** Si devuelve un texto, aún no se crea el borrador (p. ej. falta elegir el equipo). */
  esperar?: () => string | null;
  /**
   * Respuesta rechazada (403, 413, 422…): mensaje para el aviso, o null si no
   * es un rechazo conocido. No se reintenta: se vuelve a guardar con el
   * siguiente cambio.
   */
  alRechazar?: (r: Respuesta) => string | null;
  /** Después de cada guardado correcto, con la respuesta del servidor. */
  alGuardar?: (cuerpo: Respuesta["cuerpo"]) => void;
}

const ESPERA_GUARDADO_MS = 1500;
const REINTENTO_MS = 10_000;
export const TIPOS_ACEPTADOS = Object.keys(TIPOS_IMAGEN);
export const MB = (MAX_BYTES_IMAGEN / 1024 / 1024).toFixed(0);

const JSON_CABECERAS = { "Content-Type": "application/json" };

async function pedir(url: string, init: RequestInit): Promise<Respuesta> {
  const r = await fetch(url, init);
  return { status: r.status, cuerpo: await r.json().catch(() => ({})) };
}

export function useGuardadoAutomatico(opciones: OpcionesGuardado) {
  const { editable } = opciones;
  const [estado, setEstado] = useState<EstadoGuardado>(
    !editable ? "solo-lectura" : opciones.actualizado ? "guardado" : "sin-cambios",
  );
  const [ultimoGuardado, setUltimoGuardado] = useState(opciones.actualizado);
  const [aviso, setAviso] = useState("");
  const [motivoEspera, setMotivoEspera] = useState("");
  const [subiendo, setSubiendo] = useState(0);

  // Referencias para que el guardado use siempre los datos más recientes.
  const op = useRef(opciones);
  op.current = opciones;
  const idRef = useRef(opciones.id);
  const versionRef = useRef(opciones.version);
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);
  const guardando = useRef(false);
  const otraVez = useRef(false);
  const bloqueado = useRef(!editable);
  const creando = useRef<Promise<Respuesta> | null>(null);
  /** Guardado en marcha (para esperar a que termine antes de cambiar de estado). */
  const enCurso = useRef<Promise<void> | null>(null);
  /** Hay cambios que todavía no ha confirmado el servidor. */
  const sucio = useRef(false);

  /** Crea el borrador (una sola petición aunque la pidan a la vez el guardado y una imagen). */
  const crear = useCallback((): Promise<Respuesta> => {
    creando.current ??= (async () => {
      try {
        const { api, rutaEditar, datos, crearConDatos } = op.current;
        const r = await pedir(api, {
          method: "POST",
          headers: JSON_CABECERAS,
          body: JSON.stringify(crearConDatos ? datos() : {}),
        });
        if (r.status === 201) {
          idRef.current = r.cuerpo.id;
          versionRef.current = r.cuerpo.version;
          history.replaceState(null, "", rutaEditar(r.cuerpo.id));
        }
        return r;
      } finally {
        creando.current = null;
      }
    })();
    return creando.current;
  }, []);

  const guardarCambios = (): Promise<Respuesta> =>
    pedir(`${op.current.api}/${idRef.current}`, {
      method: "PUT",
      headers: JSON_CABECERAS,
      body: JSON.stringify({ version: versionRef.current, ...op.current.datos() }),
    });

  const guardar = useCallback((): Promise<void> => {
    if (bloqueado.current) return Promise.resolve();
    if (guardando.current) {
      otraVez.current = true;
      return enCurso.current ?? Promise.resolve();
    }
    if (temporizador.current) clearTimeout(temporizador.current);
    guardando.current = true;
    setEstado("guardando");

    enCurso.current = (async () => {
      try {
        // Lo que se envía ahora; si se cambia algo durante el envío, vuelve a quedar sucio.
        sucio.current = false;
        if (!idRef.current && creando.current) await creando.current;
        let r: Respuesta;
        if (idRef.current) {
          r = await guardarCambios();
        } else {
          r = await crear();
          // Sin datos al crear (artículos): se guardan justo después.
          if (r.status === 201 && !op.current.crearConDatos) r = await guardarCambios();
        }

        if (r.status === 200 || r.status === 201) {
          versionRef.current = r.cuerpo.version;
          if (r.cuerpo.actualizado) setUltimoGuardado(r.cuerpo.actualizado);
          op.current.alGuardar?.(r.cuerpo);
          setEstado(otraVez.current ? "pendiente" : "guardado");
          setAviso("");
          return;
        }
        sucio.current = true;
        const rechazo = op.current.alRechazar?.(r) ?? null;
        if (r.status === 409) {
          bloqueado.current = true;
          setEstado("conflicto");
        } else if (r.status === 401) {
          bloqueado.current = true;
          setEstado("sesion");
        } else if (rechazo) {
          setEstado("rechazado");
          setAviso(rechazo);
        } else if (r.status === 403) {
          // El borrador ha cambiado de estado (p. ej. lo han enviado a revisión en otra pestaña).
          bloqueado.current = true;
          setEstado("bloqueado");
        } else {
          throw new Error(String(r.status));
        }
      } catch {
        sucio.current = true;
        setEstado("error");
        temporizador.current = setTimeout(() => void guardar(), REINTENTO_MS);
      } finally {
        guardando.current = false;
        enCurso.current = null;
        if (otraVez.current && !bloqueado.current) {
          otraVez.current = false;
          void guardar();
        }
      }
    })();
    return enCurso.current;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [crear]);

  /** Guarda ya lo pendiente y espera. Devuelve false si queda algo sin guardar. */
  const guardarTodo = useCallback(async (): Promise<boolean> => {
    if (temporizador.current) clearTimeout(temporizador.current);
    for (let i = 0; i < 5; i++) {
      if (enCurso.current) {
        await enCurso.current;
      } else if (sucio.current && !bloqueado.current) {
        await guardar();
      } else {
        break;
      }
    }
    return !sucio.current && !enCurso.current;
  }, [guardar]);

  /** Programa un guardado poco después del último cambio. */
  const programar = useCallback(() => {
    if (bloqueado.current) return;
    sucio.current = true;
    if (temporizador.current) clearTimeout(temporizador.current);
    const espera = !idRef.current ? (op.current.esperar?.() ?? null) : null;
    if (espera) {
      setMotivoEspera(espera);
      setEstado("espera");
      return;
    }
    setEstado("pendiente");
    temporizador.current = setTimeout(() => void guardar(), ESPERA_GUARDADO_MS);
  }, [guardar]);

  /** Id del borrador, creándolo si aún no existe (para subir una imagen antes de escribir nada). */
  const asegurarId = useCallback(async (): Promise<string> => {
    if (idRef.current) return idRef.current;
    const espera = op.current.esperar?.() ?? null;
    if (espera) throw new Error(espera);
    const r = await crear();
    if (r.status === 201) return r.cuerpo.id as string;
    if (r.status === 401) throw new Error("Tu sesión ha caducado. Vuelve a entrar para subir imágenes.");
    throw new Error(op.current.alRechazar?.(r) ?? "No se pudo crear el borrador. Inténtalo de nuevo.");
  }, [crear]);

  /** Sube una imagen al borrador y devuelve su URL (o null, con el motivo en el aviso). */
  const subirImagen = useCallback(
    async (archivo: File): Promise<string | null> => {
      if (!TIPOS_ACEPTADOS.includes(archivo.type)) {
        setAviso(`«${archivo.name}» no es una imagen admitida. Usa JPG, PNG, WebP o GIF.`);
        return null;
      }
      if (archivo.size > MAX_BYTES_IMAGEN) {
        setAviso(`«${archivo.name}» pesa más de ${MB} MB. Redúcela antes de subirla.`);
        return null;
      }
      setSubiendo((n) => n + 1);
      try {
        let id: string;
        try {
          id = await asegurarId();
        } catch (e) {
          setAviso((e as Error).message);
          return null;
        }
        const r = await fetch(`${op.current.api}/${id}/imagenes`, {
          method: "POST",
          headers: { "Content-Type": archivo.type },
          body: archivo,
        });
        if (r.ok) {
          setAviso("");
          return ((await r.json()) as { url: string }).url;
        }
        setAviso(
          r.status === 415
            ? `«${archivo.name}» no es una imagen válida.`
            : r.status === 413
              ? `«${archivo.name}» pesa más de ${MB} MB.`
              : r.status === 401
                ? "Tu sesión ha caducado. Vuelve a entrar para subir imágenes."
                : r.status === 403
                  ? "Este borrador ya no se puede editar en su estado actual."
                  : `No se pudo subir «${archivo.name}». Inténtalo de nuevo.`,
        );
        return null;
      } catch {
        setAviso(`No se pudo subir «${archivo.name}». Comprueba la conexión.`);
        return null;
      } finally {
        setSubiendo((n) => n - 1);
      }
    },
    [asegurarId],
  );

  // Avisa al salir con cambios sin guardar.
  useEffect(() => {
    const alSalir = (e: BeforeUnloadEvent) => {
      if (["espera", "pendiente", "guardando", "rechazado"].includes(estado) || subiendo > 0) e.preventDefault();
    };
    window.addEventListener("beforeunload", alSalir);
    return () => window.removeEventListener("beforeunload", alSalir);
  }, [estado, subiendo]);

  return {
    estado,
    setEstado,
    ultimoGuardado,
    motivoEspera,
    aviso,
    setAviso,
    subiendo,
    programar,
    guardarTodo,
    subirImagen,
    idRef,
    versionRef,
    bloqueado,
  };
}

const hora = (iso: string) => new Date(iso).toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit" });

function textoEstado(estado: EstadoGuardado, ultimo: string | null, motivoEspera: string): string {
  switch (estado) {
    case "sin-cambios":
      return "Empieza a escribir: se guardará solo.";
    case "espera":
      return motivoEspera;
    case "pendiente":
      return "Cambios sin guardar…";
    case "guardando":
      return "Guardando…";
    case "guardado":
      return ultimo ? `Guardado a las ${hora(ultimo)}` : "Guardado";
    case "error":
      return "No se pudo guardar. Se reintentará en unos segundos.";
    case "rechazado":
      return "No se ha guardado: corrige lo que se indica abajo.";
    case "conflicto":
      return "Alguien ha guardado otra versión de este borrador. Recarga para ver la última; tus cambios desde entonces no se han guardado.";
    case "sesion":
      return "Tu sesión ha caducado. Los últimos cambios no se han guardado.";
    case "solo-lectura":
      return "Solo lectura: en este estado no puedes editar el borrador.";
    case "bloqueado":
      return "El borrador ha cambiado de estado y ya no puedes editarlo. Recarga la página; tus últimos cambios no se han guardado.";
  }
}

/** Barra fija con el estado del guardado. */
export function BarraEstado({
  estado,
  ultimoGuardado,
  motivoEspera,
  subiendo,
}: {
  estado: EstadoGuardado;
  ultimoGuardado: string | null;
  motivoEspera: string;
  subiendo: number;
}) {
  return (
    <div className="barra-estado" role="status" aria-live="polite">
      <span className={`estado estado-${estado}`}>{textoEstado(estado, ultimoGuardado, motivoEspera)}</span>
      {subiendo > 0 && <span className="estado">Subiendo imagen…</span>}
      {estado === "conflicto" && (
        <button type="button" className="enlace" onClick={() => location.reload()}>
          Recargar
        </button>
      )}
      {estado === "sesion" && (
        <a href={`/escribir/entrar?volver=${encodeURIComponent(location.pathname)}`}>Volver a entrar</a>
      )}
    </div>
  );
}
