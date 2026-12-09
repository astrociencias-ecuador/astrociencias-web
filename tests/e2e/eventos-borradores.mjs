// Prueba e2e de los eventos en el editor, en un navegador real.
// Fase 1 (borradores): una cuenta con rol «equipo:norte» escribe artículos
// como un autor (con su equipo ya elegido), crea y guarda un borrador de
// evento de su equipo (con portada) y no puede crearlo para otro; una editora
// crea borradores de cualquier equipo; quien no tiene rol de equipo no ve los
// eventos. También comprueba las reglas del servidor (403, 404, 422).
// Fase 2 (revisión y publicación): enviar con obligatorios sin rellenar se
// rechaza; la editora lo devuelve con un comentario, lo aprueba y lo publica
// (el .md y la portada en WebP, en el GitHub simulado de github-mock.mjs); el
// equipo no puede aprobar ni publicar; después se reabre para añadir la
// grabación y se actualiza el mismo evento; si alguien lo cambió en el
// repositorio, no se pisa.
// Se ejecuta con `npm run test:e2e` (tests/e2e/ejecutar.mjs).

import { abrirNavegador, contador, crearPng, datosEditor, peticion, tamanoWebp, textoReal } from "./navegador.mjs";

const PORTADA = crearPng(800, 450);

export async function probarBorradoresEventos(base, github) {
  const MARCA = Date.now();
  const TITULO_NORTE = `E2E evento Norte ${MARCA}`;
  const SLUG_NORTE = `e2e-evento-norte-${MARCA}`;
  const TITULO_SUR = `E2E evento Sur ${MARCA}`;
  const TITULO_CRONICA = `E2E crónica Norte ${MARCA}`;
  const AREA = "Astronomía y astrofísica";

  const { ok, resumen } = contador();
  const { browser, errores, sesion } = await abrirNavegador(base);
  const api = (page, metodo, ruta, cuerpo) => peticion(base, page, metodo, ruta, cuerpo);
  const esperarGuardado = (page) => page.locator(".barra-estado .estado-guardado").waitFor({ timeout: 15000 });
  const textoEstado = (page) => textoReal(page.locator(".barra-estado .estado").first());
  const estadoRevision = (page) => textoReal(page.locator(".estado-revision"));

  const N = (await sesion("equipo-norte", "token-equipo-norte")).page;
  const A = (await sesion("autora", "token-autor")).page;
  const E = (await sesion("editora", "token-editor")).page;

  try {
    // 1. Con solo rol de equipo ve sus eventos y también escribe artículos (las crónicas),
    //    con su equipo ya elegido en «Equipos».
    await N.goto("/escribir");
    ok((await N.locator("#titulo-eventos").innerText()) === "Mis eventos", "equipo: /escribir muestra «Mis eventos»");
    ok((await N.locator("#titulo-articulos").innerText()) === "Mis artículos", "equipo: también «Mis artículos»");
    ok((await N.locator(".nota-equipos").innerText()).includes("Equipo Norte"), "equipo: indica que escribe los eventos del Equipo Norte");
    await N.getByRole("link", { name: "Nuevo artículo" }).click();
    await N.waitForURL("**/escribir/nuevo");
    await N.locator("#ed-titulo").waitFor();
    const marcados = () => N.locator("#ed-equipos input:checked").evaluateAll((l) => l.map((i) => i.value));
    ok(JSON.stringify(await marcados()) === '["norte"]', "equipo: en un artículo nuevo, «Equipo Norte» viene marcado");
    await N.locator("#ed-titulo").fill(TITULO_CRONICA);
    await N.locator(".cuerpo-editor").click();
    await N.keyboard.type("Crónica de la noche de observación.");
    await esperarGuardado(N);
    await N.waitForURL(/\/escribir\/editar\/[0-9a-f-]{36}$/);
    const idCronica = N.url().split("/").pop();
    await N.reload();
    await N.locator("#ed-titulo").waitFor();
    ok(JSON.stringify(await marcados()) === '["norte"]', "equipo: el artículo se guardó con el Equipo Norte");
    let r = await api(N, "POST", `/api/borradores/${idCronica}/estado`, { accion: "enviar", version: (await datosEditor(N)).version });
    ok(r.status() === 200, `equipo: envía su artículo a revisión como un autor (→ ${r.status()})`);
    await N.goto("/escribir");
    ok((await N.locator("tr", { hasText: TITULO_CRONICA }).count()) === 1, "equipo: su artículo aparece en «Mis artículos»");
    // Los equipos que no existen se descartan al guardar.
    r = await api(N, "POST", "/api/borradores");
    const nuevo = await r.json();
    ok(r.status() === 201, `API: con solo rol de equipo se crean artículos (→ ${r.status()})`);
    r = await api(N, "PUT", `/api/borradores/${nuevo.id}`, { version: nuevo.version, titulo: "x", equipos: ["sur", "no-existe", "norte"] });
    ok(r.status() === 200, `API: guarda los equipos del artículo (→ ${r.status()})`);
    await N.goto(`/escribir/editar/${nuevo.id}`);
    ok(JSON.stringify((await datosEditor(N)).equipos) === '["norte","sur"]', "API: solo se guardan equipos que existen, en el orden de /equipos");

    // 2. Una autora sin rol de equipo no ve los eventos.
    await A.goto("/escribir");
    ok((await A.locator("#eventos").count()) === 0, "autora sin equipo: no ve «Mis eventos»");
    ok((await A.getByRole("link", { name: "Nuevo evento" }).count()) === 0, "autora sin equipo: sin «Nuevo evento»");
    await A.goto("/escribir/eventos/nuevo");
    ok(new URL(A.url()).pathname === "/escribir", "autora sin equipo: /escribir/eventos/nuevo la lleva a /escribir");
    await A.goto("/escribir/nuevo");
    await A.locator("#ed-titulo").waitFor();
    ok((await A.locator("#ed-equipos input:checked").count()) === 0, "autora sin equipo: ningún equipo marcado en un artículo nuevo");
    r = await api(A, "POST", "/api/borradores-eventos", { equipo: "norte", titulo: "x" });
    ok(r.status() === 403, `API: la autora sin equipo no crea eventos (→ ${r.status()})`);

    // 3. El equipo Norte crea un borrador desde el formulario.
    await N.goto("/escribir");
    await N.getByRole("link", { name: "Nuevo evento" }).click();
    await N.waitForURL("**/escribir/eventos/nuevo");
    const equipo = N.locator("#ev-equipo");
    await equipo.waitFor();
    ok((await equipo.inputValue()) === "norte" && (await equipo.isDisabled()), "equipo: el equipo viene elegido (Norte) y fijo");
    await N.locator("#ev-titulo").fill(TITULO_NORTE);
    await N.locator("#ev-resumen").fill("Observación con telescopios & charla breve.");
    await N.locator("#ev-inicio").fill("2027-03-20T19:00");
    await N.locator("#ev-fin").fill("2027-03-20T21:30");
    ok((await N.locator("#ev-enlaceEnLinea").count()) === 0, "presencial: sin enlace para unirse en línea");
    await N.locator("#ev-ciudad").fill("Ibarra");
    await N.locator("#ev-lugar").fill("Parque Pedro Moncayo");
    await N.locator("#ev-area").selectOption(AREA);
    await N.locator("#ev-inscripcion").fill("https://example.com/inscripcion");
    await N.locator(".cuerpo-evento").click();
    await N.keyboard.type("Traed ropa de abrigo.");
    await esperarGuardado(N);
    await N.waitForURL(/\/escribir\/eventos\/editar\/[0-9a-f-]{36}$/);
    const id = N.url().split("/").pop();
    ok(true, `equipo: borrador creado y guardado (${id})`);
    ok((await N.locator(".faltan").count()) === 0, "equipo: con los obligatorios rellenos no avisa de que falte nada");

    // Portada: se sube como las imágenes de los artículos.
    await N.locator("#ev-portada").setInputFiles({ name: "portada.png", mimeType: "image/png", buffer: PORTADA });
    await N.locator("#ev-portada-alt").waitFor();
    await N.locator("#ev-portada-alt").fill("Telescopios en el parque");
    await esperarGuardado(N);

    // El fin antes del inicio no se guarda: se marca el campo.
    const erroresAntes = errores.length;
    await N.locator("#ev-fin").fill("2027-03-20T18:00");
    await N.locator(".error-campo").waitFor({ timeout: 15000 });
    // Chrome anota en la consola la respuesta 422, que aquí es la esperada.
    const esperado = errores.slice(erroresAntes).findIndex((e) => e.includes("status of 422"));
    if (esperado >= 0) errores.splice(erroresAntes + esperado, 1);
    ok((await N.locator("#ev-fin-error").innerText()).includes("posterior al inicio"), "equipo: avisa de que el fin debe ser posterior al inicio");
    ok((await N.locator("#ev-fin").getAttribute("aria-invalid")) === "true", "equipo: el fin queda marcado (aria-invalid)");
    ok((await textoEstado(N)).startsWith("No se ha guardado"), "equipo: la barra indica que no se ha guardado");
    await N.locator("#ev-fin").fill("2027-03-20T21:30");
    await esperarGuardado(N);
    ok((await N.locator(".error-campo").count()) === 0, "equipo: al corregirlo se guarda y desaparece el aviso");

    // Todo se ha guardado.
    await N.reload();
    await N.locator("#ev-titulo").waitFor();
    ok((await N.locator("#ev-titulo").inputValue()) === TITULO_NORTE, "guardado: título");
    ok((await N.locator("#ev-resumen").inputValue()) === "Observación con telescopios & charla breve.", "guardado: descripción breve, con «&» intacto");
    ok((await N.locator("#ev-inicio").inputValue()) === "2027-03-20T19:00", "guardado: inicio (hora de Ecuador)");
    ok((await N.locator("#ev-fin").inputValue()) === "2027-03-20T21:30", "guardado: fin");
    ok((await N.locator("#ev-ciudad").inputValue()) === "Ibarra" && (await N.locator("#ev-lugar").inputValue()) === "Parque Pedro Moncayo", "guardado: ciudad y lugar");
    ok((await N.locator("#ev-area").inputValue()) === AREA, "guardado: área");
    ok((await N.locator("#ev-inscripcion").inputValue()) === "https://example.com/inscripcion", "guardado: inscripción");
    ok((await N.locator(".cuerpo-evento").innerText()).includes("Traed ropa de abrigo."), "guardado: descripción");
    const portada = N.locator(".destacada-con-imagen img");
    const srcPortada = await portada.getAttribute("src");
    ok(srcPortada?.startsWith(`/api/imagenes/${id}/`) ?? false, "guardado: portada subida al borrador");
    ok(await portada.evaluate((img) => img.complete && img.naturalWidth === 800), "la portada se ve");
    ok((await N.locator("#ev-portada-alt").inputValue()) === "Telescopios en el parque", "guardado: texto alternativo de la portada");

    await N.goto("/escribir");
    const fila = N.locator("#eventos tr", { hasText: TITULO_NORTE });
    ok((await fila.count()) === 1, "equipo: el borrador aparece en «Mis eventos»");
    const celdas = await fila.locator("td").allInnerTexts();
    ok(celdas[1] === "Equipo Norte" && celdas[3] === "Equipo Norte E2E", `lista: equipo y quién lo creó (${celdas[1]}, ${celdas[3]})`);
    ok((await textoReal(fila.locator(".estado"))) === "En edición", "lista: «En edición»");

    // 4. El servidor aplica las reglas.
    await N.goto(`/escribir/eventos/editar/${id}`);
    let d = await datosEditor(N);
    const base_ = { ...d.campos, version: d.version, descripcion: d.descripcion };
    r = await api(N, "PUT", `/api/borradores-eventos/${id}`, { ...base_, fin: "2027-03-20T18:59" });
    ok(r.status() === 422 && !!(await r.json()).errores?.fin, `API: fin antes del inicio → 422 (→ ${r.status()})`);
    r = await api(N, "PUT", `/api/borradores-eventos/${id}`, { ...base_, inicio: "2027-02-30T19:00" });
    ok(r.status() === 422 && !!(await r.json()).errores?.inicio, `API: fecha imposible → 422 (→ ${r.status()})`);
    r = await api(N, "PUT", `/api/borradores-eventos/${id}`, { ...base_, inscripcion: "javascript:alert(1)" });
    ok(r.status() === 422 && !!(await r.json()).errores?.inscripcion, `API: enlace no válido → 422 (→ ${r.status()})`);
    r = await api(N, "PUT", `/api/borradores-eventos/${id}`, { ...base_, equipo: "sur" });
    ok(r.status() === 403, `API: no puede pasar su borrador a otro equipo (→ ${r.status()})`);
    r = await api(N, "POST", "/api/borradores-eventos", { equipo: "sur", titulo: "Evento ajeno" });
    ok(r.status() === 403 && (await r.json()).error === "equipo-no-permitido", `API: no puede crear eventos de otro equipo (→ ${r.status()})`);
    r = await api(N, "POST", "/api/borradores-eventos", { titulo: "Sin equipo" });
    ok(r.status() === 422, `API: sin equipo no se crea (→ ${r.status()})`);
    r = await api(N, "POST", "/api/borradores-eventos", { equipo: "norte", titulo: "Solo título" });
    const incompleto = await r.json();
    const faltan = incompleto.faltan;
    ok(
      r.status() === 201 && JSON.stringify(faltan) === JSON.stringify(["inicio", "area", "resumen"]),
      `API: un borrador incompleto se guarda e indica qué falta (${JSON.stringify(faltan)})`,
    );
    r = await api(N, "PUT", `/api/borradores-eventos/${id}`, { ...base_, version: "etag-viejo" });
    ok(r.status() === 409, `API: guardar con versión antigua da conflicto (→ ${r.status()})`);

    // 5. La editora escribe eventos de cualquier equipo.
    await E.goto("/escribir");
    ok((await E.locator("#titulo-eventos").innerText()) === "Todos los eventos", "editora: ve «Todos los eventos»");
    ok((await E.locator("#eventos tr", { hasText: TITULO_NORTE }).count()) === 1, "editora: ve el borrador de Norte");
    await E.goto("/escribir/eventos/nuevo");
    await E.locator("#ev-equipo").waitFor();
    ok(!(await E.locator("#ev-equipo").isDisabled()) && (await E.locator("#ev-equipo").inputValue()) === "", "editora: elige el equipo (sin elegir al principio)");
    ok((await E.locator("#ev-equipo option").count()) === 6, "editora: puede elegir entre los cinco equipos");
    await E.locator("#ev-titulo").fill(TITULO_SUR);
    await E.locator(".estado-espera").waitFor();
    ok((await textoEstado(E)) === "Elige el equipo del evento para empezar a guardar.", "editora: sin equipo, espera para guardar");
    ok(new URL(E.url()).pathname === "/escribir/eventos/nuevo", "editora: sin equipo no se crea el borrador");
    await E.locator("#ev-equipo").selectOption("sur");
    await E.getByLabel("En línea", { exact: true }).check();
    await E.locator("#ev-enlaceEnLinea").fill("https://www.youtube.com/live/e2e");
    await esperarGuardado(E);
    await E.waitForURL(/\/escribir\/eventos\/editar\/[0-9a-f-]{36}$/);
    const idSur = E.url().split("/").pop();
    ok(true, `editora: borrador del equipo Sur creado (${idSur})`);
    r = await api(E, "POST", "/api/borradores-eventos", { equipo: "internacionales", titulo: "Evento Internacionales" });
    ok(r.status() === 201, `API: la editora crea eventos de Internacionales (→ ${r.status()})`);
    await E.goto(`/escribir/eventos/editar/${id}`);
    await E.locator("#ev-titulo").waitFor();
    ok((await E.locator("#ev-titulo").inputValue()) === TITULO_NORTE, "editora: abre el borrador de Norte");
    ok((await E.locator(".cabecera .nota").innerText()) === "Borrador de Equipo Norte E2E", "editora: indica de quién es");
    d = await datosEditor(E);
    r = await api(E, "PUT", `/api/borradores-eventos/${id}`, { ...d.campos, version: d.version, descripcion: d.descripcion, inscripcion: "https://example.com/inscribirse" });
    ok(r.status() === 200, `API: la editora edita el borrador de Norte (→ ${r.status()})`);

    // 6. Nadie ve borradores de equipos que no son suyos.
    r = await N.request.get(`/escribir/eventos/editar/${idSur}`);
    ok(r.status() === 404, `equipo: no abre el borrador de Sur (→ ${r.status()})`);
    r = await api(N, "PUT", `/api/borradores-eventos/${idSur}`, { version: "x", equipo: "norte", titulo: "hack" });
    ok(r.status() === 404, `API: el equipo no guarda en el borrador de Sur (→ ${r.status()})`);
    r = await A.request.get(`/escribir/eventos/editar/${id}`);
    ok(r.status() === 404, `autora sin equipo: no abre el borrador de Norte (→ ${r.status()})`);
    r = await A.request.get(srcPortada);
    ok(r.status() === 404, `autora sin equipo: no ve la portada del borrador de Norte (→ ${r.status()})`);
    r = await N.request.get(srcPortada);
    ok(r.status() === 200 && r.headers()["content-type"] === "image/png", `equipo: sí ve su portada (→ ${r.status()})`);
    await N.goto("/escribir");
    ok((await N.locator("#eventos tr", { hasText: TITULO_SUR }).count()) === 0, "equipo: el borrador de Sur no aparece en su lista");

    // ── Fase 2: revisión y publicación ──

    // 7. Enviar con obligatorios sin rellenar se rechaza y se dice qué falta.
    r = await api(N, "POST", `/api/borradores-eventos/${incompleto.id}/estado`, { accion: "enviar", version: incompleto.version });
    let cuerpo = await r.json();
    ok(
      r.status() === 422 && cuerpo.error === "incompleto" && JSON.stringify(cuerpo.campos) === '["inicio","area","resumen"]',
      `API: enviar sin inicio, área ni descripción breve → 422 con los campos (→ ${r.status()} ${JSON.stringify(cuerpo.campos)})`,
    );
    await N.goto(`/escribir/eventos/editar/${incompleto.id}`);
    await N.locator(".estado-revision").waitFor();
    ok((await N.locator(".faltan").innerText()).includes("inicio, área, descripción breve"), "equipo: el panel dice qué falta para enviarlo");
    await N.getByRole("button", { name: "Enviar a revisión" }).click();
    await N.locator(".aviso-editor").waitFor();
    ok(
      (await N.locator(".aviso-editor").innerText()) === "Para enviarlo a revisión falta: inicio, área, descripción breve.",
      "equipo: al pulsar «Enviar a revisión» incompleto, avisa de lo que falta",
    );
    ok((await estadoRevision(N)) === "En edición", "equipo: el evento incompleto sigue «En edición»");

    // 8. El equipo envía su evento completo.
    const rutaNorte = `/escribir/eventos/editar/${id}`;
    await N.goto(rutaNorte);
    await N.locator(".estado-revision").waitFor();
    ok((await N.getByRole("button", { name: "Aprobar" }).count()) === 0, "equipo: no ve «Aprobar»");
    await Promise.all([N.waitForNavigation(), N.getByRole("button", { name: "Enviar a revisión" }).click()]);
    await N.locator(".estado-revision").waitFor();
    ok((await estadoRevision(N)) === "En revisión", "equipo: tras enviar, «En revisión»");
    ok(await N.locator("#ev-titulo").evaluate((e) => e.readOnly), "equipo: en revisión, el título es de solo lectura");
    d = await datosEditor(N);
    r = await api(N, "PUT", `/api/borradores-eventos/${id}`, { ...d.campos, version: d.version, descripcion: d.descripcion });
    ok(r.status() === 403, `API: el equipo no guarda en revisión (→ ${r.status()})`);
    r = await api(N, "POST", `/api/borradores-eventos/${id}/estado`, { accion: "aprobar", version: d.version });
    ok(r.status() === 403, `API: el equipo no puede aprobar (→ ${r.status()})`);
    r = await api(N, "POST", `/api/borradores-eventos/${id}/imagenes`, { x: 1 });
    ok(r.status() === 403, `API: el equipo no sube imágenes en revisión (→ ${r.status()})`);

    // 9. La editora lo ve en la cola de revisión, en la sección de eventos, y lo devuelve.
    const COMENTARIO = "Indica el punto de encuentro exacto & la hora de llegada.";
    await E.goto("/escribir/revision");
    const filaCola = E.locator("#eventos table tbody tr", { hasText: TITULO_NORTE });
    ok((await filaCola.count()) === 1, "editora: el evento aparece en «Eventos pendientes»");
    ok((await filaCola.locator("td").nth(1).innerText()) === "Equipo Norte", "cola: muestra el equipo");
    ok((await E.locator("#t-cola-eventos").innerText()).startsWith("Eventos pendientes"), "cola: sección propia de eventos");
    await E.goto("/escribir");
    ok(/Revisión \(\d+\)/.test(await E.locator("a.boton", { hasText: "Revisión" }).innerText()), "editora: el botón «Revisión» cuenta los eventos");
    await E.goto("/escribir/revision");
    await filaCola.getByRole("link").click();
    await E.waitForURL(`**${rutaNorte}`);
    await E.locator(".estado-revision").waitFor();
    d = await datosEditor(E);
    r = await api(E, "POST", `/api/borradores-eventos/${id}/estado`, { accion: "devolver", version: d.version, comentario: " " });
    ok(r.status() === 422, `API: devolver sin comentario se rechaza (→ ${r.status()})`);
    r = await api(E, "POST", `/api/borradores-eventos/${id}/estado`, { accion: "devolver", version: "etag-viejo", comentario: "x" });
    ok(r.status() === 409, `API: devolver con versión antigua da conflicto (→ ${r.status()})`);
    r = await api(E, "POST", `/api/borradores-eventos/${id}/publicar`, { version: d.version });
    ok(r.status() === 403, `API: no se publica sin aprobar (→ ${r.status()})`);
    await E.getByRole("button", { name: "Devolver al equipo" }).click();
    await E.locator("#revision-comentario").fill(COMENTARIO);
    await E.getByRole("button", { name: "Devolver con este comentario" }).click();
    await E.waitForURL("**/escribir/revision");
    ok((await E.locator("#eventos table tbody tr", { hasText: TITULO_NORTE }).count()) === 0, "editora: tras devolverlo, sale de la cola");

    // 10. El equipo ve el comentario, corrige y reenvía.
    await N.goto("/escribir");
    const filaN = N.locator("#eventos tr", { hasText: TITULO_NORTE });
    ok((await textoReal(filaN.locator(".estado"))) === "Devuelto", "equipo: en su lista, «Devuelto»");
    ok((await filaN.innerText()).includes(COMENTARIO), "equipo: en su lista ve el comentario");
    await N.goto(rutaNorte);
    await N.locator(".estado-revision").waitFor();
    ok((await N.locator(".comentario-revision blockquote").innerText()) === COMENTARIO, "equipo: ve el comentario en el editor");
    ok(!(await N.locator("#ev-lugar").evaluate((e) => e.readOnly)), "equipo: puede volver a editar");
    await N.locator("#ev-lugar").fill("Parque Pedro Moncayo, junto a la pileta (19:00)");
    // Reenvía en seguida: lo pendiente se guarda antes de cambiar de estado.
    await Promise.all([N.waitForNavigation(), N.getByRole("button", { name: "Enviar a revisión" }).click()]);
    await N.locator(".estado-revision").waitFor();
    ok((await estadoRevision(N)) === "En revisión", "equipo: reenviado, «En revisión»");
    ok((await N.locator("#ev-lugar").inputValue()) === "Parque Pedro Moncayo, junto a la pileta (19:00)", "equipo: el cambio hecho justo antes de reenviar se guardó");

    // 11. La editora lo aprueba; el equipo no puede publicarlo.
    await E.goto("/escribir/revision");
    ok((await textoReal(E.locator("#eventos tr", { hasText: TITULO_NORTE }).locator(".marca"))) === "Reenviado", "cola: el evento lleva «Reenviado»");
    await E.goto(rutaNorte);
    await E.locator(".estado-revision").waitFor();
    await E.getByRole("button", { name: "Aprobar" }).click();
    await E.waitForURL("**/escribir/revision");
    ok((await E.locator("ul.lista li", { hasText: TITULO_NORTE }).count()) === 1, "editora: aparece en «Eventos aprobados»");
    await N.goto(rutaNorte);
    await N.locator(".estado-revision").waitFor();
    ok((await estadoRevision(N)) === "Aprobado", "equipo: «Aprobado»");
    ok((await N.getByRole("button", { name: "Publicar" }).count()) === 0, "equipo: no ve «Publicar»");
    d = await datosEditor(N);
    r = await api(N, "POST", `/api/borradores-eventos/${id}/publicar`, { version: d.version });
    ok(r.status() === 403, `API: el equipo no puede publicar (→ ${r.status()})`);
    r = await api(N, "POST", `/api/borradores-eventos/${id}/estado`, { accion: "devolver", version: d.version, comentario: "x" });
    ok(r.status() === 403, `API: el equipo no puede devolver (→ ${r.status()})`);
    r = await api(E, "POST", `/api/borradores-eventos/${id}/estado`, { accion: "publicar", version: d.version });
    ok(r.status() === 400, `API: /estado no acepta «publicar» (→ ${r.status()})`);
    r = await api(E, "POST", `/api/borradores-eventos/${id}/publicar`, { version: "etag-viejo" });
    ok(r.status() === 409, `API: publicar con versión antigua da conflicto (→ ${r.status()})`);

    // 12. La editora lo publica.
    const commitsAntes = github.historial().length;
    await E.goto(rutaNorte);
    await E.locator(".estado-revision").waitFor();
    await E.getByRole("button", { name: "Publicar" }).click();
    ok((await E.locator("#publicar-titulo").innerText()) === "Publicar en la web", "diálogo: «Publicar en la web»");
    await Promise.all([E.waitForNavigation({ timeout: 30000 }), E.getByRole("button", { name: "Publicar ahora" }).click()]);
    await E.locator(".estado-revision").waitFor();
    ok((await estadoRevision(E)) === "Publicado", "editora: «Publicado»");
    ok((await E.getByRole("link", { name: "Ver en la web" }).getAttribute("href")) === `/eventos/${SLUG_NORTE}`, `editora: enlace a /eventos/${SLUG_NORTE}`);

    let rama = github.historial();
    ok(rama.length === commitsAntes + 1, "un solo commit");
    ok(rama[0].mensaje.split("\n")[0] === `Publish event: ${TITULO_NORTE}`, `mensaje «Publish event: <título>» (${rama[0].mensaje.split("\n")[0]})`);
    const rutaPortada = `/images/eventos/${SLUG_NORTE}/portada.webp`;
    const portadaPublicada = github.archivo(`public${rutaPortada}`);
    const tamano = tamanoWebp(portadaPublicada);
    ok(tamano?.ancho === 800 && tamano?.alto === 450, `portada publicada en WebP, 800×450 (public${rutaPortada})`);
    ok(!github.archivo(`public/images/eventos/${SLUG_NORTE}/portada.png`), "no se sube el PNG original");
    const mdEsperado = [
      "---",
      `titulo: "${TITULO_NORTE}"`,
      "inicio: 2027-03-20T19:00:00.000Z",
      "fin: 2027-03-20T21:30:00.000Z",
      "modalidad: presencial",
      'ciudad: "Ibarra"',
      'lugar: "Parque Pedro Moncayo, junto a la pileta (19:00)"',
      'inscripcion: "https://example.com/inscribirse"',
      `area: "${AREA}"`,
      "equipos:",
      '  - "norte"',
      `portada: "${rutaPortada}"`,
      'portadaAlt: "Telescopios en el parque"',
      'resumen: "Observación con telescopios & charla breve."',
      "---",
      "",
      "Traed ropa de abrigo.",
      "",
    ].join("\n");
    const md = github.archivo(`src/content/eventos/${SLUG_NORTE}.md`)?.toString() ?? "";
    ok(md === mdEsperado, "el .md tiene el formato de Keystatic para la colección «Eventos»");
    if (md !== mdEsperado) console.log(`--- esperado ---\n${mdEsperado}\n--- obtenido ---\n${md}`);

    // 13. Publicado: solo lectura. El equipo solo puede «Actualizar el evento».
    await N.goto(rutaNorte);
    await N.locator(".estado-revision").waitFor();
    ok((await estadoRevision(N)) === "Publicado", "equipo: «Publicado»");
    ok(await N.locator("#ev-video").evaluate((e) => e.readOnly), "equipo: publicado, en solo lectura");
    const botones = await N.locator(".acciones-revision button").allInnerTexts();
    ok(JSON.stringify(botones) === '["Actualizar el evento"]', `equipo: solo «Actualizar el evento» (${JSON.stringify(botones)})`);
    d = await datosEditor(N);
    r = await api(N, "PUT", `/api/borradores-eventos/${id}`, { ...d.campos, version: d.version, descripcion: d.descripcion, video: "https://youtu.be/x" });
    ok(r.status() === 403, `API: publicado no se puede guardar (→ ${r.status()})`);
    await N.goto("/escribir");
    ok((await textoReal(N.locator("#eventos tr", { hasText: TITULO_NORTE }).locator(".estado"))) === "Publicado", "equipo: en su lista, «Publicado»");

    // 14. Días después, el equipo añade la grabación: se reabre, se revisa y se actualiza el mismo evento.
    await N.goto(rutaNorte);
    await N.locator(".estado-revision").waitFor();
    await Promise.all([N.waitForNavigation(), N.getByRole("button", { name: "Actualizar el evento" }).click()]);
    await N.locator(".estado-revision").waitFor();
    ok((await estadoRevision(N)) === "En edición", "equipo: reabierto, «En edición»");
    ok((await N.locator(".panel-revision").innerText()).includes("el evento publicado"), "equipo: indica que actualiza el evento publicado");
    await N.locator("#ev-video").fill("https://www.youtube.com/watch?v=e2e-grabacion");
    await Promise.all([N.waitForNavigation(), N.getByRole("button", { name: "Enviar a revisión" }).click()]);
    await N.locator(".estado-revision").waitFor();
    ok((await estadoRevision(N)) === "En revisión", "equipo: la actualización, enviada a revisión");
    await E.goto("/escribir/revision");
    ok((await textoReal(E.locator("#eventos tr", { hasText: TITULO_NORTE }).locator(".marca"))) === "Actualización", "cola: marcada como «Actualización» (y no «Reenviado»)");
    await E.goto(rutaNorte);
    d = await datosEditor(E);
    r = await api(E, "POST", `/api/borradores-eventos/${id}/estado`, { accion: "aprobar", version: d.version });
    ok(r.status() === 200, `API: la editora aprueba la actualización (→ ${r.status()})`);
    await E.reload();
    await E.getByRole("button", { name: "Publicar" }).click();
    ok((await E.locator("#publicar-titulo").innerText()) === "Actualizar el evento publicado", "diálogo: «Actualizar el evento publicado»");
    await Promise.all([E.waitForNavigation({ timeout: 30000 }), E.getByRole("button", { name: "Publicar ahora" }).click()]);
    await E.locator(".estado-revision").waitFor();
    ok((await estadoRevision(E)) === "Publicado", "editora: actualización publicada");
    rama = github.historial();
    ok(rama[0].mensaje.split("\n")[0] === `Update event: ${TITULO_NORTE}`, "mensaje «Update event: <título>»");
    const md2 = github.archivo(`src/content/eventos/${SLUG_NORTE}.md`)?.toString() ?? "";
    ok(
      md2 === mdEsperado.replace('area:', 'video: "https://www.youtube.com/watch?v=e2e-grabacion"\narea:'),
      "el mismo .md, ahora con la grabación",
    );
    ok(!github.archivo(`src/content/eventos/${SLUG_NORTE}-2.md`), "no se crea otro evento");

    // 15. Si alguien lo cambia en el repositorio (Keystatic), una actualización no lo pisa.
    github.commitDirecto({ [`src/content/eventos/${SLUG_NORTE}.md`]: md2.replace("Traed ropa", "Traed mucha ropa") }, "Edit in Keystatic");
    const commitsKeystatic = github.historial().length;
    await N.reload();
    d = await datosEditor(N);
    r = await api(N, "POST", `/api/borradores-eventos/${id}/estado`, { accion: "reabrir", version: d.version });
    ok(r.status() === 200, `API: el equipo reabre (→ ${r.status()})`);
    r = await api(N, "POST", `/api/borradores-eventos/${id}/estado`, { accion: "enviar", version: (await r.json()).version });
    r = await api(E, "POST", `/api/borradores-eventos/${id}/estado`, { accion: "aprobar", version: (await r.json()).version });
    r = await api(E, "POST", `/api/borradores-eventos/${id}/publicar`, { version: (await r.json()).version });
    ok(r.status() === 422 && (await r.json()).error === "modificado-fuera", `API: cambiado en el repositorio → 422 «modificado-fuera» (→ ${r.status()})`);
    ok(github.historial().length === commitsKeystatic, "no pisa el cambio hecho en Keystatic");
    r = await api(A, "POST", `/api/borradores-eventos/${id}/estado`, { accion: "devolver", version: "x", comentario: "x" });
    ok(r.status() === 404, `API: la autora sin equipo no toca el evento (→ ${r.status()})`);
  } catch (e) {
    ok(false, `excepción: ${e.message.split("\n").slice(0, 3).join(" | ")}`);
  }

  await browser.close();
  return resumen(errores);
}
