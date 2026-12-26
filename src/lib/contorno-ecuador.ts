// Contorno propio y simplificado del Ecuador continental, en un lienzo de
// 11,2 unidades por grado: el ecuador pasa por y = 20,2 y la Mitad del Mundo
// (78,46° O) queda en x = 155,8. Lo usan CieloEcuador.astro (sobre el arco del
// hero), IconoEquipo.astro (equipos Norte, Centro y Sur) y el fondo de «Nuestra
// historia» en /quienes-somos.
export const CONTORNO_ECUADOR =
  "M151 4 L142.6 9.3 L137.6 13 L138.2 19.5 L133.7 27 L130.5 30.9 L128.4 32.6 L129.8 37.6 L127.5 44.9 L134.2 49.9 L139.8 50.5 L141 53.8 L138.7 56.6 L135.9 58.3 L137.6 65 L143.2 69.5 L146.6 71.8 L149.9 76.2 L154.4 71.8 L156.6 59.4 L163.4 53.8 L176.8 49.4 L188 38.2 L192.5 30.9 L191.4 21.4 L184.6 19.1 L179 16.9 L167.8 15.8 L164.5 10.7 L157.8 6.8 Z";

/** Caja del contorno (x, y, ancho, alto), para encuadrarlo en un viewBox. */
export const CAJA_ECUADOR = { x: 127.5, y: 4, ancho: 65, alto: 72.2 };
