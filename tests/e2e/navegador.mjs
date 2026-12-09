// Utilidades compartidas por las pruebas e2e: navegador con sesiones de
// prueba, peticiones a la API, lectura de los datos del editor y recuento de
// comprobaciones.

import zlib from "node:zlib";
import { chromium } from "playwright-core";

/** PNG RGBA con un degradado, para probar que se reduce a 1600 px y se pasa a WebP. */
export function crearPng(ancho, alto) {
  const fila = 1 + ancho * 4;
  const crudo = Buffer.alloc(fila * alto);
  for (let y = 0; y < alto; y++) {
    for (let x = 0; x < ancho; x++) {
      const i = y * fila + 1 + x * 4;
      crudo[i] = (x * 255) / ancho;
      crudo[i + 1] = (y * 255) / alto;
      crudo[i + 2] = ((x + y) * 7) & 255;
      crudo[i + 3] = 255;
    }
  }
  const trozo = (tipo, datos) => {
    const largo = Buffer.alloc(4);
    largo.writeUInt32BE(datos.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from(tipo), datos])));
    return Buffer.concat([largo, Buffer.from(tipo), datos, crc]);
  };
  const cabecera = Buffer.alloc(13);
  cabecera.writeUInt32BE(ancho, 0);
  cabecera.writeUInt32BE(alto, 4);
  cabecera.set([8, 6, 0, 0, 0], 8); // 8 bits, RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    trozo("IHDR", cabecera),
    trozo("IDAT", zlib.deflateSync(crudo)),
    trozo("IEND", Buffer.alloc(0)),
  ]);
}

/** Recuento de comprobaciones: ok(cond, texto) las anota; resumen(errores) imprime y devuelve los fallos. */
export function contador() {
  let pasos = 0;
  const fallos = [];
  const ok = (cond, texto) => {
    pasos++;
    console.log(`${cond ? "OK   " : "FALLO"}  ${texto}`);
    if (!cond) fallos.push(texto);
  };
  const resumen = (errores) => {
    for (const e of errores) console.log("ERROR DEL NAVEGADOR", e);
    console.log(`\n${pasos - fallos.length}/${pasos} comprobaciones correctas, ${errores.length} errores del navegador`);
    return fallos.length + errores.length;
  };
  return { ok, resumen };
}

/**
 * Chrome instalado en el equipo (o el ejecutable de CHROME_PATH): no se descarga
 * ningún navegador. sesion(nombre, token) abre una pestaña con la cookie de esa
 * cuenta de prueba; los errores del navegador se acumulan en `errores`.
 */
export async function abrirNavegador(base) {
  const browser = await chromium.launch(
    process.env.CHROME_PATH
      ? { executablePath: process.env.CHROME_PATH, headless: true }
      : { channel: "chrome", headless: true },
  );
  const errores = [];
  async function sesion(nombre, token) {
    const ctx = await browser.newContext({ baseURL: base });
    await ctx.addCookies([{ name: "ace_sesion", value: token, url: base }]);
    const page = await ctx.newPage();
    page.on("dialog", (d) => d.accept());
    page.on("pageerror", (e) => errores.push(`[${nombre}] pageerror: ${e.message}`));
    page.on("console", (m) => {
      // Solo se ignora la auditoría de la barra de Astro (dev) interrumpida al navegar.
      if (m.type() !== "error" || m.text().includes("Error while running audit's match function")) return;
      errores.push(`[${nombre}] console: ${m.text()}`);
    });
    return { ctx, page };
  }
  return { browser, errores, sesion };
}

/** Petición directa a la API, con la cookie de la sesión y el mismo Origin. */
export const peticion = (base, page, metodo, ruta, cuerpo) =>
  page.request.fetch(ruta, {
    method: metodo,
    headers: { "Content-Type": "application/json", Origin: base },
    data: cuerpo,
  });

/** Datos que el servidor pasó a la isla del editor (props serializadas por Astro). */
export async function datosEditor(page) {
  const props = await page.locator("astro-island").first().getAttribute("props");
  const decodificar = (v) =>
    Array.isArray(v) && typeof v[0] === "number"
      ? v[0] === 0
        ? decodificar(v[1])
        : v[0] === 1
          ? v[1].map(decodificar)
          : v[1]
      : v && typeof v === "object"
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, decodificar(x)]))
        : v;
  return decodificar(JSON.parse(props)).inicial;
}

/**
 * Las insignias de estado van en mayúsculas por CSS (text-transform) e
 * innerText devuelve el texto ya transformado: se compara su texto real.
 */
export const textoReal = async (locator) => ((await locator.textContent()) ?? "").replace(/\s+/g, " ").trim();

/** Ancho y alto de un WebP (VP8, VP8L o VP8X), o null si no es WebP. */
export function tamanoWebp(b) {
  if (!b || b.toString("ascii", 0, 4) !== "RIFF" || b.toString("ascii", 8, 12) !== "WEBP") return null;
  const trozo = b.toString("ascii", 12, 16);
  if (trozo === "VP8 ") return { ancho: b.readUInt16LE(26) & 0x3fff, alto: b.readUInt16LE(28) & 0x3fff };
  if (trozo === "VP8L") {
    const bits = b.readUInt32LE(21);
    return { ancho: (bits & 0x3fff) + 1, alto: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (trozo === "VP8X") return { ancho: b.readUIntLE(24, 3) + 1, alto: b.readUIntLE(27, 3) + 1 };
  return null;
}
