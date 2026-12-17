// Editor visual de artículos (isla de React con TipTap).
// Guarda solo, unos segundos después de cada cambio, en /api/borradores.
// El servidor vuelve a validar y limpiar todo lo que llega desde aquí,
// y comprueba el rol en cada cambio de estado del flujo de revisión.

import { useCallback, useRef, useState, type DragEvent } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import Image from "@tiptap/extension-image";
import FileHandler from "@tiptap/extension-file-handler";
import { AREAS } from "../../content/areas";
import type { OpcionEvento } from "../../lib/cronicas";
import type { DatosFirma } from "../../lib/firma";
import type { Accion, EstadoBorrador } from "../../lib/flujo";
import { LIMITES } from "../../lib/limites";
import { BarraHerramientas, kitTexto } from "./BarraHerramientas";
import { BarraEstado, MB, TIPOS_ACEPTADOS, useGuardadoAutomatico } from "./guardado";
import { mensajeComun, PanelRevision, useAccionesRevision, type Devolucion } from "./revision";
import "./editor.css";

export interface DatosIniciales {
  id: string | null;
  version: string | null;
  titulo: string;
  resumen: string;
  area: string | null;
  imagen: string | null;
  imagenAlt: string;
  /** Evento relacionado (id), opcional. */
  evento: string | null;
  /** Eventos que se pueden elegir, del más reciente al más antiguo. */
  eventos: OpcionEvento[];
  /** Equipos relacionados (ids). En uno nuevo, los de los roles «equipo:<slug>» de quien lo crea. */
  equipos: string[];
  /** Equipos que se pueden elegir, en el orden de /equipos. */
  opcionesEquipos: { id: string; nombre: string }[];
  contenido: string;
  actualizado: string | null;
  /** Estado en el flujo de revisión. */
  estadoRevision: EstadoBorrador;
  /** Si el usuario puede editar el contenido en este estado (lo decide el servidor). */
  editable: boolean;
  /** Acciones de revisión que el usuario puede aplicar (el servidor las vuelve a comprobar). */
  acciones: Accion[];
  /** Último comentario al devolverlo, si está devuelto. */
  devolucion: Devolucion | null;
  /** Nombre de quien creó el borrador (para explicar qué falta si no tiene ficha). */
  creador: string;
  /** Autor con el que se publica: la ficha del rol «autor:<ficha>» del creador (src/lib/firma.ts). */
  firma: DatosFirma;
  /** Dónde quedó publicado, si lo está. */
  publicacion: { slug: string; urlCommit: string } | null;
}

interface Campos {
  titulo: string;
  resumen: string;
  area: string;
  imagen: string | null;
  imagenAlt: string;
  evento: string;
  equipos: string[];
}

export default function EditorArticulo({ inicial }: { inicial: DatosIniciales }) {
  const [campos, setCampos] = useState<Campos>({
    titulo: inicial.titulo,
    resumen: inicial.resumen,
    area: inicial.area ?? "",
    imagen: inicial.imagen,
    imagenAlt: inicial.imagenAlt,
    evento: inicial.evento ?? "",
    equipos: inicial.equipos,
  });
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
    api: "/api/borradores",
    rutaEditar: (id) => `/escribir/editar/${id}`,
    datos: () => ({
      ...camposRef.current,
      area: camposRef.current.area || null,
      evento: camposRef.current.evento || null,
      contenido: editorRef.current?.getHTML() ?? "",
    }),
    alRechazar: (r) =>
      r.status === 413 ? "El texto es demasiado largo para guardarlo. Divide el artículo o quita contenido." : null,
  });

  const cambiar = <K extends keyof Campos>(campo: K, valor: Campos[K]) => {
    camposRef.current = { ...camposRef.current, [campo]: valor };
    setCampos(camposRef.current);
    programar();
  };

  const insertarImagenes = useCallback(
    async (editor: Editor, archivos: File[], posicion?: number) => {
      for (const archivo of archivos) {
        const url = await subirImagen(archivo);
        if (!url) continue;
        const nodo = { type: "image", attrs: { src: url, alt: "" } };
        if (posicion === undefined) editor.chain().focus().insertContent(nodo).run();
        else editor.chain().insertContentAt(posicion, nodo).focus().run();
      }
    },
    [subirImagen],
  );

  const editor = useEditor({
    immediatelyRender: false,
    editable,
    content: inicial.contenido,
    extensions: [
      kitTexto(),
      Image.configure({ inline: false, allowBase64: false }),
      FileHandler.configure({
        consumePasteEvent: true,
        onDrop: (ed, archivos, posicion) => void insertarImagenes(ed, archivos, posicion),
        onPaste: (ed, archivos) => void insertarImagenes(ed, archivos),
      }),
    ],
    editorProps: {
      attributes: { class: "cuerpo-editor", "aria-label": "Cuerpo del artículo" },
      // Las imágenes pegadas desde otras webs no se guardan: hay que subirlas.
      transformPastedHTML: (html) => html.replace(/<img\b[^>]*>/gi, ""),
    },
    onUpdate: () => programar(),
  });
  editorRef.current = editor;

  // Cambios de estado del flujo de revisión
  const { procesando, ejecutar } = useAccionesRevision({
    api: "/api/borradores",
    guardarTodo,
    idRef,
    versionRef,
    bloqueado,
    setAviso,
    setEstado,
    sinBorrador: "Escribe el título y el texto antes de enviarlo a revisión.",
    mensaje: mensajeAccion,
  });

  // Imagen destacada
  const elegirDestacada = async (archivo: File | undefined) => {
    if (!archivo) return;
    const url = await subirImagen(archivo);
    if (url) cambiar("imagen", url);
  };
  const soltarDestacada = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    void elegirDestacada(e.dataTransfer.files[0]);
  };

  return (
    <div className="editor-articulo">
      <BarraEstado estado={estado} ultimoGuardado={ultimoGuardado} motivoEspera={motivoEspera} subiendo={subiendo} />
      <PanelRevision
        estado={inicial.estadoRevision}
        explicacion={explicacion(inicial.estadoRevision, editable)}
        acciones={inicial.acciones}
        devolucion={inicial.devolucion}
        destinatario="autor"
        procesando={procesando}
        ejecutar={ejecutar}
        setAviso={setAviso}
        publicacion={
          inicial.publicacion
            ? { url: `/blog/${inicial.publicacion.slug}`, urlCommit: inicial.publicacion.urlCommit }
            : null
        }
        publicar={{
          titulo: "Publicar en el blog",
          bloqueado: !!inicial.firma.problema,
          contenido: inicial.firma.problema ? (
            <p className="aviso-firma" role="alert">
              {mensajeFirma(inicial.firma, inicial.creador)}
            </p>
          ) : (
            <>
              <p className="publicar-autor">
                Se publicará firmado por <strong>{inicial.firma.nombre}</strong>.
              </p>
              <p className="ayuda">
                La firma es la ficha de autor de quien creó el borrador y no se puede cambiar aquí. Se subirá al
                repositorio como artículo del blog, con sus imágenes. Saldrá en la web en el próximo día de
                publicación. Después ya no se podrá editar aquí.
              </p>
            </>
          ),
        }}
      >
        <p className={inicial.firma.problema ? "firma firma-sin-ficha" : "firma"}>
          <span className="firma-etiqueta">Autor o autora</span>{" "}
          {inicial.firma.nombre ? <strong>{inicial.firma.nombre}</strong> : <strong>Sin ficha de autor</strong>}
          {inicial.firma.problema && ` (${inicial.creador})`}
        </p>
      </PanelRevision>

      {aviso && (
        <p className="aviso-editor" role="alert">
          {aviso}
        </p>
      )}

      <div className="hoja">
        <div className="campo">
          <label htmlFor="ed-titulo">Título</label>
          <textarea
            id="ed-titulo"
            className="entrada-titulo"
            rows={2}
            maxLength={LIMITES.titulo}
            value={campos.titulo}
            readOnly={!editable}
            placeholder="Título del artículo"
            onChange={(e) => cambiar("titulo", e.target.value.replace(/\n/g, " "))}
          />
        </div>

        <div className="campo">
          <label htmlFor="ed-resumen">Resumen</label>
          <textarea
            id="ed-resumen"
            className="entrada-resumen"
            rows={3}
            maxLength={LIMITES.resumen}
            value={campos.resumen}
            readOnly={!editable}
            placeholder="Una o dos frases que resuman el artículo."
            onChange={(e) => cambiar("resumen", e.target.value)}
          />
        </div>

        <div className="campo campo-area">
          <label htmlFor="ed-area">Área</label>
          <select id="ed-area" value={campos.area} disabled={!editable} onChange={(e) => cambiar("area", e.target.value)}>
            <option value="">Sin elegir</option>
            {AREAS.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </div>

        <div className="campo campo-evento">
          <label htmlFor="ed-evento">Evento relacionado (opcional)</label>
          <select
            id="ed-evento"
            value={campos.evento}
            disabled={!editable}
            aria-describedby="ed-evento-ayuda"
            onChange={(e) => cambiar("evento", e.target.value)}
          >
            <option value="">Ninguno</option>
            {inicial.eventos.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.etiqueta}
              </option>
            ))}
          </select>
          <span className="ayuda" id="ed-evento-ayuda">
            Si el artículo trata de un evento (p. ej. su crónica). El artículo enlazará al evento y el evento al artículo.
          </span>
        </div>

        {inicial.opcionesEquipos.length > 0 && (
          <fieldset className="grupo-opciones">
            <legend>Equipos (opcional)</legend>
            <div className="opciones" id="ed-equipos">
              {inicial.opcionesEquipos.map((e) => (
                <label key={e.id} className="opcion">
                  <input
                    type="checkbox"
                    value={e.id}
                    checked={campos.equipos.includes(e.id)}
                    disabled={!editable}
                    onChange={(ev) =>
                      cambiar(
                        "equipos",
                        ev.target.checked
                          ? inicial.opcionesEquipos.map((o) => o.id).filter((id) => id === e.id || campos.equipos.includes(id))
                          : campos.equipos.filter((id) => id !== e.id),
                      )
                    }
                  />
                  {e.nombre}
                </label>
              ))}
            </div>
            <span className="ayuda">El artículo aparecerá en la página de cada equipo que marques.</span>
          </fieldset>
        )}

        <fieldset className="destacada-editor">
          <legend>Imagen destacada</legend>
          {campos.imagen ? (
            <div className="destacada-con-imagen">
              <img src={campos.imagen} alt="" />
              <div className="campo">
                <label htmlFor="ed-alt">Texto alternativo</label>
                <input
                  id="ed-alt"
                  type="text"
                  maxLength={LIMITES.imagenAlt}
                  value={campos.imagenAlt}
                  readOnly={!editable}
                  placeholder="Describe la imagen para quien no puede verla"
                  onChange={(e) => cambiar("imagenAlt", e.target.value)}
                />
              </div>
              {editable && (
                <button type="button" className="enlace" onClick={() => cambiar("imagen", null)}>
                  Quitar imagen
                </button>
              )}
            </div>
          ) : !editable ? (
            <p className="ayuda">Sin imagen destacada.</p>
          ) : (
            <div className="zona-soltar" onDragOver={(e) => e.preventDefault()} onDrop={soltarDestacada}>
              <label htmlFor="ed-destacada" className="boton-archivo">
                Elegir imagen
              </label>
              <input
                id="ed-destacada"
                type="file"
                className="oculto"
                accept={TIPOS_ACEPTADOS.join(",")}
                onChange={(e) => {
                  void elegirDestacada(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <span>o arrástrala aquí. JPG, PNG, WebP o GIF, hasta {MB} MB.</span>
            </div>
          )}
        </fieldset>

        <div className="campo">
          <span className="etiqueta-campo" id="ed-cuerpo">
            Texto
          </span>
          {editor && editable && <BarraHerramientas editor={editor} subirImagen={insertarImagenes} />}
          <div className="marco-cuerpo" aria-labelledby="ed-cuerpo">
            <EditorContent editor={editor} />
          </div>
          {editable && (
            <span className="ayuda">
              Puedes arrastrar o pegar imágenes en el texto (JPG, PNG, WebP o GIF, hasta {MB} MB).
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

/** Por qué no se puede publicar sin ficha y qué tiene que hacer un editor. */
function mensajeFirma(firma: DatosFirma, creador: string): string {
  if (firma.problema === "ficha-inexistente") {
    return (
      `No se puede publicar: el rol de ${creador} apunta a la ficha «${firma.ficha}», que no existe en la web. ` +
      "Un editor debe crear esa ficha en Keystatic, o corregir su rol autor:<ficha> en Netlify Identity y " +
      "devolverle el borrador para que lo vuelva a enviar (así se guarda la ficha nueva)."
    );
  }
  return (
    `No se puede publicar: ${creador} no tiene ficha de autor. ` +
    "Un editor debe asignarle primero el rol autor:<ficha> en Netlify Identity (Identity → su usuario → Roles), " +
    "con el nombre de su ficha de src/content/autores. Después, devuélveselo para que lo vuelva a enviar: " +
    "así el borrador guarda su ficha."
  );
}

const NOMBRES_CAMPOS: Record<string, string> = {
  titulo: "título",
  resumen: "resumen",
  area: "área",
  contenido: "texto",
};

/** Mensaje para un cambio de estado o una publicación rechazados por el servidor. */
function mensajeAccion(status: number, error: string | undefined, campos?: string[]): string {
  if (error === "incompleto" && campos?.length) {
    return `Para publicarlo falta: ${campos.map((c) => NOMBRES_CAMPOS[c] ?? c).join(", ")}. Devuélvelo al autor o complétalo antes de aprobarlo.`;
  }
  if (error === "incompleto") return "Añade un título y texto antes de enviarlo a revisión.";
  if (error === "sin-ficha" || error === "ficha-inexistente") {
    return "No se puede publicar: quien creó el borrador no tiene una ficha de autor válida. Un editor debe asignarle el rol autor:<ficha> en Netlify Identity.";
  }
  return mensajeComun(status, error, "el autor");
}

const EXPLICACION: Record<EstadoBorrador, string> = {
  edicion: "Cuando esté listo, envíalo a revisión. Mientras lo revisan no podrás editarlo.",
  revision: "Los editores lo están revisando.",
  aprobado: "Aprobado y listo para publicar.",
  devuelto: "Los editores lo han devuelto con un comentario. Haz los cambios y vuelve a enviarlo.",
  publicado: "Publicado: el artículo ya está en el repositorio. Para cambiarlo, edítalo en Keystatic.",
};

function explicacion(estado: EstadoBorrador, editable: boolean): string {
  let texto = EXPLICACION[estado];
  if (estado === "revision" && editable) texto += " Puedes editarlo antes de aprobarlo o devolverlo.";
  if (estado === "revision" && !editable) texto += " No puedes editarlo mientras tanto.";
  return texto;
}
