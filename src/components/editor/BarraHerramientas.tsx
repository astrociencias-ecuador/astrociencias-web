// Barra de formato y configuración del texto enriquecido (TipTap), compartidas
// por el editor de artículos y el de eventos.

import { useRef } from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { LIMITES } from "../../lib/limites";
import { TIPOS_ACEPTADOS } from "./guardado";

/** Lo que permite el texto: títulos de sección, negrita, cursiva, listas, citas y enlaces. */
export const kitTexto = () =>
  StarterKit.configure({
    heading: { levels: [2, 3] },
    code: false,
    codeBlock: false,
    strike: false,
    underline: false,
    horizontalRule: false,
    link: {
      openOnClick: false,
      autolink: true,
      defaultProtocol: "https",
      HTMLAttributes: { rel: "noopener noreferrer nofollow", target: null },
    },
  });

/**
 * Barra de formato del texto. Sin `subirImagen` (descripción de los eventos)
 * no hay botones de imagen.
 */
export function BarraHerramientas({
  editor,
  subirImagen,
}: {
  editor: Editor;
  subirImagen?: (editor: Editor, archivos: File[]) => Promise<void>;
}) {
  const activo = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      h2: e.isActive("heading", { level: 2 }),
      h3: e.isActive("heading", { level: 3 }),
      negrita: e.isActive("bold"),
      cursiva: e.isActive("italic"),
      vinetas: e.isActive("bulletList"),
      numerada: e.isActive("orderedList"),
      cita: e.isActive("blockquote"),
      enlace: e.isActive("link"),
      imagen: e.isActive("image"),
    }),
  });
  const entradaImagen = useRef<HTMLInputElement>(null);

  const enlace = () => {
    const previo = editor.getAttributes("link").href as string | undefined;
    const url = window.prompt("Dirección del enlace (déjala vacía para quitarlo):", previo ?? "https://");
    if (url === null) return;
    const limpia = url.trim();
    if (!limpia) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      return;
    }
    if (!/^(https?:\/\/|mailto:)/i.test(limpia)) {
      window.alert("El enlace debe empezar por https://, http:// o mailto:");
      return;
    }
    editor.chain().focus().extendMarkRange("link").setLink({ href: limpia }).run();
  };

  const textoAlternativo = () => {
    const previo = (editor.getAttributes("image").alt as string | undefined) ?? "";
    const alt = window.prompt("Texto alternativo de la imagen:", previo);
    if (alt === null) return;
    editor.chain().focus().updateAttributes("image", { alt: alt.slice(0, LIMITES.imagenAlt) }).run();
  };

  const botones: { texto: string; titulo: string; activo?: boolean; accion: () => void }[] = [
    { texto: "T2", titulo: "Título de sección", activo: activo.h2, accion: () => editor.chain().focus().toggleHeading({ level: 2 }).run() },
    { texto: "T3", titulo: "Subtítulo", activo: activo.h3, accion: () => editor.chain().focus().toggleHeading({ level: 3 }).run() },
    { texto: "N", titulo: "Negrita", activo: activo.negrita, accion: () => editor.chain().focus().toggleBold().run() },
    { texto: "C", titulo: "Cursiva", activo: activo.cursiva, accion: () => editor.chain().focus().toggleItalic().run() },
    { texto: "• Lista", titulo: "Lista con viñetas", activo: activo.vinetas, accion: () => editor.chain().focus().toggleBulletList().run() },
    { texto: "1. Lista", titulo: "Lista numerada", activo: activo.numerada, accion: () => editor.chain().focus().toggleOrderedList().run() },
    { texto: "“ Cita", titulo: "Cita o aviso destacado", activo: activo.cita, accion: () => editor.chain().focus().toggleBlockquote().run() },
    { texto: "Enlace", titulo: "Añadir o quitar enlace", activo: activo.enlace, accion: enlace },
  ];

  return (
    <div className="herramientas" role="toolbar" aria-label="Formato del texto">
      {botones.map((b) => (
        <button
          key={b.titulo}
          type="button"
          title={b.titulo}
          aria-label={b.titulo}
          aria-pressed={b.activo}
          className={b.activo ? "activo" : undefined}
          onMouseDown={(e) => e.preventDefault()}
          onClick={b.accion}
        >
          {b.texto}
        </button>
      ))}
      {subirImagen && (
        <>
          <button type="button" title="Insertar imagen" aria-label="Insertar imagen" onClick={() => entradaImagen.current?.click()}>
            Imagen
          </button>
          <input
            ref={entradaImagen}
            type="file"
            className="oculto"
            tabIndex={-1}
            aria-hidden="true"
            accept={TIPOS_ACEPTADOS.join(",")}
            multiple
            onChange={(e) => {
              void subirImagen(editor, Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />
        </>
      )}
      {subirImagen && activo.imagen && (
        <button type="button" title="Texto alternativo de la imagen" aria-label="Texto alternativo de la imagen" onClick={textoAlternativo}>
          Texto alt.
        </button>
      )}
    </div>
  );
}
