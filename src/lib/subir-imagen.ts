// Recibe una imagen subida a un borrador (de artículo o de evento) y la guarda
// en la tienda «editor-imagenes». Quien llama ya ha comprobado que el usuario
// puede editar ese borrador.

import { randomUUID } from "node:crypto";
import { tiendaImagenes } from "./borradores";
import { MAX_BYTES_IMAGEN, TIPOS_IMAGEN, detectarTipo } from "./imagenes";
import { json } from "./respuestas";

/** El cuerpo de la petición es el archivo tal cual. Responde { url } (201) o el error. */
export async function recibirImagen(borradorId: string, request: Request, usuarioId: string): Promise<Response> {
  const declarado = Number(request.headers.get("content-length") ?? 0);
  if (declarado > MAX_BYTES_IMAGEN) return json({ error: "demasiado-grande" }, 413);

  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength === 0) return json({ error: "vacia" }, 400);
  if (bytes.byteLength > MAX_BYTES_IMAGEN) return json({ error: "demasiado-grande" }, 413);

  // El tipo se decide por los bytes, no por lo que diga el navegador.
  const tipo = detectarTipo(bytes);
  if (!tipo) return json({ error: "tipo" }, 415);

  const archivo = `${randomUUID()}.${TIPOS_IMAGEN[tipo]}`;
  await tiendaImagenes().set(`${borradorId}/${archivo}`, bytes.buffer as ArrayBuffer, {
    metadata: { tipo, subidaPor: usuarioId, subida: new Date().toISOString() },
  });
  return json({ url: `/api/imagenes/${borradorId}/${archivo}` }, 201);
}
