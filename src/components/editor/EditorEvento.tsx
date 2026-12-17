// Editor de borradores de eventos (isla de React): guardado automático en
// /api/borradores-eventos y el mismo flujo de revisión que los artículos
// (enviar, devolver, aprobar, publicar y, si ya está publicado, reabrirlo para
// actualizar el evento). Mismos campos que la colección «eventos», más el
// equipo. El servidor vuelve a comprobar el rol, el equipo, el estado, las
// fechas, los enlaces y los obligatorios.

import { useRef, useState, type DragEvent } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { AREAS } from "../../content/areas";
import {
  camposQueFaltan,
  ETIQUETAS_MODALIDAD,
  LIMITES_EVENTO,
  MODALIDADES,
  NOMBRES_CAMPOS_EVENTO,
  type ErroresEvento,
  type Modalidad,
  tieneEnlace,
  tieneLugar,
} from "../../lib/campos-evento";
import { BarraHerramientas, kitTexto } from "./BarraHerramientas";
import type { Accion, EstadoBorrador } from "../../lib/flujo";
import { BarraEstado, MB, TIPOS_ACEPTADOS, useGuardadoAutomatico } from "./guardado";
import { mensajeComun, PanelRevision, useAccionesRevision, type Devolucion } from "./revision";
import "./editor.css";

export interface CamposFormulario {
  equipo: string;
  titulo: string;
  inicio: string;
  fin: string;
  modalidad: Modalidad;
  ciudad: string;
  lugar: string;
  enlaceEnLinea: string;
  inscripcion: string;
  video: string;
  area: string;
  resumen: string;
  portada: string | null;
  portadaAlt: string;
}

export interface DatosEvento {
  id: string | null;
  version: string | null;
  actualizado: string | null;
  editable: boolean;
  campos: CamposFormulario;
  descripcion: string;
  /** Equipos que el usuario puede elegir (todos para editores; los de sus roles «equipo:<slug>»). */
  equipos: { id: string; nombre: string }[];
  /** Un solo equipo posible: se muestra elegido y sin poder cambiarlo. */
  equipoFijo: boolean;
  /** Estado en el flujo de revisión. */
  estadoRevision: EstadoBorrador;
  /** Acciones de revisión que el usuario puede aplicar (el servidor las vuelve a comprobar). */
  acciones: Accion[];
  /** Último comentario al devolverlo, si está devuelto. */
  devolucion: Devolucion | null;
  /** Dónde está publicado (también si se reabrió para actualizarlo). */
  publicacion: { slug: string; urlCommit: string } | null;
}

const nombres = (campos: string[]) => campos.map((c) => NOMBRES_CAMPOS_EVENTO[c] ?? c).join(", ");

export default function EditorEvento({ inicial }: { inicial: DatosEvento }) {
  const [campos, setCampos] = useState<CamposFormulario>(inicial.campos);
  const [errores, setErrores] = useState<ErroresEvento>({});
  const editable = inicial.editable;
  const camposRef = useRef(campos);
  const editorRef = useRef<Editor | null>(null);

  const {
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
  } = useGuardadoAutomatico({
    id: inicial.id,
    version: inicial.version,
    actualizado: inicial.actualizado,
    editable,
    api: "/api/borradores-eventos",
    rutaEditar: (id) => `/escribir/eventos/editar/${id}`,
    crearConDatos: true,
    datos: () => ({
      ...camposRef.current,
      area: camposRef.current.area || null,
      descripcion: editorRef.current?.getHTML() ?? "",
    }),
    esperar: () => (camposRef.current.equipo ? null : "Elige el equipo del evento para empezar a guardar."),
    alGuardar: () => setErrores({}),
    alRechazar: ({ status, cuerpo }) => {
      if (cuerpo?.error === "invalido") {
        const e = (cuerpo.errores ?? {}) as ErroresEvento;
        setErrores(e);
        return `Revisa: ${nombres(Object.keys(e))}.`;
      }
      if (cuerpo?.error === "equipo-no-permitido") return "Tu rol no te permite escribir eventos de ese equipo.";
      if (cuerpo?.error === "equipo") return "Elige uno de los equipos de la lista.";
      if (status === 413) return "La descripción es demasiado larga para guardarla.";
      return null;
    },
  });

  const { procesando, ejecutar } = useAccionesRevision({
    api: "/api/borradores-eventos",
    guardarTodo,
    idRef,
    versionRef,
    bloqueado,
    setAviso,
    setEstado,
    sinBorrador: "Elige el equipo y rellena el evento antes de enviarlo a revisión.",
    mensaje: mensajeAccion,
  });

  const cambiar = <K extends keyof CamposFormulario>(campo: K, valor: CamposFormulario[K]) => {
    camposRef.current = { ...camposRef.current, [campo]: valor };
    setCampos(camposRef.current);
    programar();
  };

  const editor = useEditor({
    immediatelyRender: false,
    editable,
    content: inicial.descripcion,
    extensions: [kitTexto()],
    editorProps: {
      attributes: { class: "cuerpo-editor cuerpo-evento", "aria-label": "Descripción del evento" },
      // La descripción no lleva imágenes (como en Keystatic): solo la portada.
      transformPastedHTML: (html) => html.replace(/<img\b[^>]*>/gi, ""),
    },
    onUpdate: () => programar(),
  });
  editorRef.current = editor;

  const elegirPortada = async (archivo: File | undefined) => {
    if (!archivo) return;
    const url = await subirImagen(archivo);
    if (url) cambiar("portada", url);
  };
  const soltarPortada = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    void elegirPortada(e.dataTransfer.files[0]);
  };

  /** Mensaje de error de un campo (del servidor), enlazado con aria-describedby. */
  const error = (campo: keyof ErroresEvento) =>
    errores[campo] ? (
      <span className="error-campo" id={`ev-${campo}-error`}>
        {errores[campo]}
      </span>
    ) : null;
  const describir = (campo: keyof ErroresEvento, ayuda?: string) =>
    [ayuda, errores[campo] ? `ev-${campo}-error` : undefined].filter(Boolean).join(" ") || undefined;

  /** Campo de enlace (inscripción, grabación, en línea). */
  const campoEnlace = (campo: "enlaceEnLinea" | "inscripcion" | "video", etiqueta: string, ayuda: string) => (
    <div className="campo">
      <label htmlFor={`ev-${campo}`}>{etiqueta}</label>
      <input
        id={`ev-${campo}`}
        type="url"
        inputMode="url"
        maxLength={LIMITES_EVENTO.url}
        value={campos[campo]}
        readOnly={!editable}
        placeholder="https://"
        aria-invalid={!!errores[campo]}
        aria-describedby={describir(campo, `ev-${campo}-ayuda`)}
        onChange={(e) => cambiar(campo, e.target.value.trim())}
      />
      <span className="ayuda" id={`ev-${campo}-ayuda`}>
        {ayuda}
      </span>
      {error(campo)}
    </div>
  );

  const equipoActual = inicial.equipos.find((e) => e.id === campos.equipo);
  // Las mismas reglas que aplica el servidor (src/lib/campos-evento.ts), al momento.
  const faltan = camposQueFaltan({
    equipo: campos.equipo,
    titulo: campos.titulo,
    inicio: campos.inicio || null,
    area: (campos.area || null) as Parameters<typeof camposQueFaltan>[0]["area"],
    resumen: campos.resumen,
  });

  return (
    <div className="editor-evento">
      <BarraEstado estado={estado} ultimoGuardado={ultimoGuardado} motivoEspera={motivoEspera} subiendo={subiendo} />

      <PanelRevision
        estado={inicial.estadoRevision}
        explicacion={explicacion(inicial.estadoRevision, editable, inicial.acciones)}
        acciones={inicial.acciones}
        devolucion={inicial.devolucion}
        destinatario="equipo"
        procesando={procesando}
        ejecutar={ejecutar}
        setAviso={setAviso}
        antesDeEnviar={() => (faltan.length ? `Para enviarlo a revisión falta: ${nombres(faltan)}.` : null)}
        publicacion={
          inicial.publicacion && inicial.estadoRevision === "publicado"
            ? { url: `/eventos/${inicial.publicacion.slug}`, urlCommit: inicial.publicacion.urlCommit }
            : null
        }
        publicar={{
          titulo: inicial.publicacion ? "Actualizar el evento publicado" : "Publicar en la web",
          contenido: (
            <p className="ayuda">
              {inicial.publicacion
                ? `Se cambiará el evento ya publicado (/eventos/${inicial.publicacion.slug}) con estos datos.`
                : "Se subirá al repositorio como evento, con su portada."}{" "}
              Saldrá en la web en el próximo día de publicación.
              Después solo se podrá cambiar aquí con «Actualizar el evento», que lo vuelve a pasar por revisión.
            </p>
          ),
        }}
      >
        <p className="firma">
          <span className="firma-etiqueta">Equipo</span>{" "}
          <strong>{equipoActual?.nombre ?? "Sin elegir"}</strong>
        </p>
        {inicial.publicacion && inicial.estadoRevision !== "publicado" && (
          <p className="firma">
            <span className="firma-etiqueta">Actualiza</span>{" "}
            <a href={`/eventos/${inicial.publicacion.slug}`}>el evento publicado</a>: al publicarlo de nuevo se
            cambia ese mismo evento.
          </p>
        )}
        {editable && faltan.length > 0 && (
          <p className="faltan">
            <span className="firma-etiqueta">Falta para enviarlo</span> {nombres(faltan)}
          </p>
        )}
      </PanelRevision>

      {aviso && (
        <p className="aviso-editor" role="alert">
          {aviso}
        </p>
      )}

      <div className="hoja">
        <div className="campo campo-area">
          <label htmlFor="ev-equipo">Equipo</label>
          <select
            id="ev-equipo"
            value={campos.equipo}
            disabled={!editable || inicial.equipoFijo}
            aria-describedby={inicial.equipoFijo ? "ev-equipo-ayuda" : undefined}
            onChange={(e) => cambiar("equipo", e.target.value)}
          >
            {!inicial.equipoFijo && <option value="">Elige un equipo</option>}
            {inicial.equipos.map((e) => (
              <option key={e.id} value={e.id}>
                {e.nombre}
              </option>
            ))}
          </select>
          {inicial.equipoFijo && equipoActual && (
            <span className="ayuda" id="ev-equipo-ayuda">
              Tus eventos son del {equipoActual.nombre}.
            </span>
          )}
        </div>

        <div className="campo">
          <label htmlFor="ev-titulo">Título</label>
          <textarea
            id="ev-titulo"
            className="entrada-titulo"
            rows={2}
            maxLength={LIMITES_EVENTO.titulo}
            value={campos.titulo}
            readOnly={!editable}
            placeholder="Título del evento"
            onChange={(e) => cambiar("titulo", e.target.value.replace(/\n/g, " "))}
          />
        </div>

        <div className="campo">
          <label htmlFor="ev-resumen">Descripción breve</label>
          <textarea
            id="ev-resumen"
            className="entrada-resumen"
            rows={2}
            maxLength={LIMITES_EVENTO.resumen}
            value={campos.resumen}
            readOnly={!editable}
            placeholder="Una o dos frases. Se muestra en la portada y bajo el título."
            onChange={(e) => cambiar("resumen", e.target.value.replace(/\n/g, " "))}
          />
        </div>

        <div className="fila-campos">
          <div className="campo">
            <label htmlFor="ev-inicio">Inicio</label>
            <input
              id="ev-inicio"
              type="datetime-local"
              value={campos.inicio}
              readOnly={!editable}
              aria-invalid={!!errores.inicio}
              aria-describedby={describir("inicio", "ev-hora-ayuda")}
              onChange={(e) => cambiar("inicio", e.target.value)}
            />
            {error("inicio")}
          </div>
          <div className="campo">
            <label htmlFor="ev-fin">Fin (opcional)</label>
            <input
              id="ev-fin"
              type="datetime-local"
              value={campos.fin}
              min={campos.inicio || undefined}
              readOnly={!editable}
              aria-invalid={!!errores.fin}
              aria-describedby={describir("fin", "ev-hora-ayuda")}
              onChange={(e) => cambiar("fin", e.target.value)}
            />
            {error("fin")}
          </div>
          <span className="ayuda fila-entera" id="ev-hora-ayuda">
            En hora de Ecuador. Sin fin, el evento pasa a «Eventos pasados» 2 horas después del inicio.
          </span>
        </div>

        <fieldset className="grupo-opciones">
          <legend>Modalidad</legend>
          <div className="opciones">
            {MODALIDADES.map((m) => (
              <label key={m} className="opcion">
                <input
                  type="radio"
                  name="ev-modalidad"
                  value={m}
                  checked={campos.modalidad === m}
                  disabled={!editable}
                  onChange={() => cambiar("modalidad", m)}
                />
                {ETIQUETAS_MODALIDAD[m]}
              </label>
            ))}
          </div>
        </fieldset>

        {tieneLugar(campos.modalidad) && (
          <div className="fila-campos">
            <div className="campo">
              <label htmlFor="ev-ciudad">Ciudad</label>
              <input
                id="ev-ciudad"
                type="text"
                maxLength={LIMITES_EVENTO.ciudad}
                value={campos.ciudad}
                readOnly={!editable}
                placeholder="Por ejemplo, Quito"
                onChange={(e) => cambiar("ciudad", e.target.value)}
              />
            </div>
            <div className="campo">
              <label htmlFor="ev-lugar">Lugar</label>
              <input
                id="ev-lugar"
                type="text"
                maxLength={LIMITES_EVENTO.lugar}
                value={campos.lugar}
                readOnly={!editable}
                placeholder="Nombre del sitio o dirección"
                onChange={(e) => cambiar("lugar", e.target.value)}
              />
            </div>
          </div>
        )}

        {tieneEnlace(campos.modalidad) &&
          campoEnlace("enlaceEnLinea", "Enlace para unirse en línea", "YouTube, Zoom, Meet… Se muestra el botón «Unirme en línea».")}

        <div className="campo campo-area">
          <label htmlFor="ev-area">Área</label>
          <select id="ev-area" value={campos.area} disabled={!editable} onChange={(e) => cambiar("area", e.target.value)}>
            <option value="">Sin elegir</option>
            {AREAS.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </div>

        {campoEnlace("inscripcion", "Enlace de inscripción (opcional)", "Si lo pones, se muestra el botón «Inscribirme».")}

        <fieldset className="destacada-editor">
          <legend>Imagen de portada</legend>
          {campos.portada ? (
            <div className="destacada-con-imagen">
              <img src={campos.portada} alt="" />
              <div className="campo">
                <label htmlFor="ev-portada-alt">Texto alternativo</label>
                <input
                  id="ev-portada-alt"
                  type="text"
                  maxLength={LIMITES_EVENTO.portadaAlt}
                  value={campos.portadaAlt}
                  readOnly={!editable}
                  placeholder="Describe la imagen para quien no puede verla"
                  onChange={(e) => cambiar("portadaAlt", e.target.value)}
                />
              </div>
              {editable && (
                <button type="button" className="enlace" onClick={() => cambiar("portada", null)}>
                  Quitar imagen
                </button>
              )}
            </div>
          ) : !editable ? (
            <p className="ayuda">Sin imagen de portada.</p>
          ) : (
            <div className="zona-soltar" onDragOver={(e) => e.preventDefault()} onDrop={soltarPortada}>
              <label htmlFor="ev-portada" className="boton-archivo">
                Elegir imagen
              </label>
              <input
                id="ev-portada"
                type="file"
                className="oculto"
                accept={TIPOS_ACEPTADOS.join(",")}
                onChange={(e) => {
                  void elegirPortada(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <span>o arrástrala aquí. JPG, PNG, WebP o GIF, hasta {MB} MB.</span>
            </div>
          )}
        </fieldset>

        <div className="campo">
          <span className="etiqueta-campo" id="ev-descripcion">
            Descripción
          </span>
          {editor && editable && <BarraHerramientas editor={editor} />}
          <div className="marco-cuerpo" aria-labelledby="ev-descripcion">
            <EditorContent editor={editor} />
          </div>
        </div>

        {campoEnlace(
          "video",
          "Grabación (opcional)",
          "Enlace al vídeo, p. ej. de YouTube. Cuando el evento termine, se muestra el botón «Ver la grabación».",
        )}
      </div>
    </div>
  );
}

/** Mensaje para un cambio de estado o una publicación rechazados por el servidor. */
function mensajeAccion(status: number, error: string | undefined, campos?: string[]): string {
  if (error === "incompleto" && campos?.length) return `Falta por completar: ${nombres(campos)}.`;
  if (error === "modificado-fuera") {
    return (
      "No se puede actualizar: alguien ha cambiado este evento en el repositorio (p. ej. en Keystatic) después de " +
      "publicarlo desde aquí. Haz el cambio en Keystatic para no perder el suyo."
    );
  }
  return mensajeComun(status, error, "el equipo");
}

const EXPLICACION: Record<EstadoBorrador, string> = {
  edicion:
    "Los cambios se guardan solos. Cuando esté completo, envíalo a revisión. Mientras lo revisan, nadie del equipo podrá editarlo.",
  revision: "Los editores lo están revisando.",
  aprobado: "Aprobado y listo para publicar.",
  devuelto: "Los editores lo han devuelto con un comentario. Haz los cambios y vuelve a enviarlo.",
  publicado: "Publicado: el evento ya está en el repositorio.",
};

function explicacion(estado: EstadoBorrador, editable: boolean, acciones: Accion[]): string {
  let texto = EXPLICACION[estado];
  if (estado === "revision") texto += editable ? " Puedes editarlo antes de aprobarlo o devolverlo." : " No se puede editar mientras tanto.";
  if (estado === "publicado" && acciones.includes("reabrir")) {
    texto += " Para cambiarlo (p. ej. añadir la grabación), pulsa «Actualizar el evento»: volverá a pasar por revisión.";
  }
  return texto;
}
