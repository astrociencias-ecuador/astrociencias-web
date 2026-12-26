// Iconos de línea de «Qué hacemos» (página «Quiénes somos»). La lista la
// comparten el esquema (src/content.config.ts), Keystatic (para elegir el icono
// de cada actividad) y src/components/IconoActividad.astro, que los dibuja.
export const ICONOS_ACTIVIDAD = [
  { value: "charla", label: "Charla (pizarra)" },
  { value: "escuela", label: "Escuela" },
  { value: "campamento", label: "Campamento (carpa)" },
  { value: "revista", label: "Revista" },
  { value: "calendario", label: "Calendario" },
  { value: "libro", label: "Libro" },
  { value: "telescopio", label: "Telescopio" },
  { value: "estrella", label: "Estrella" },
] as const;

export type IconoActividad = (typeof ICONOS_ACTIVIDAD)[number]["value"];

export const CLAVES_ICONO_ACTIVIDAD = ICONOS_ACTIVIDAD.map((i) => i.value) as [IconoActividad, ...IconoActividad[]];
