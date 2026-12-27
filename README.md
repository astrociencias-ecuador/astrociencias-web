# Web de AstroCiencias Ecuador (ACE)

Web y blog de AstroCiencias Ecuador, asociación de divulgación de astronomía y más ciencias desde 2012. Sustituye al blog de Blogger (astrocienciasecu.blogspot.com). La visita el público (artículos, eventos, revista, recursos y equipos); la mantienen el equipo editorial con Keystatic y los autores y equipos regionales con el editor propio de `/escribir`.

## Cuentas

Todos los servicios están a nombre de ACE, con la cuenta **astrocienciasecuador@gmail.com**. Las contraseñas no se guardan en el repositorio.

- **GitHub**: la organización `astrociencias-ecuador`, con el repositorio `astrociencias-ecuador/astrociencias-web`.
- **Netlify**: el sitio https://astrociencias.netlify.app (despliegues, Functions, Blobs y Forms).
- **Netlify Identity**: las cuentas de `/escribir`, en ese mismo sitio de Netlify.
- **Keystatic Cloud**: el proyecto del equipo editorial (`astrociencias/astrociencias-web`, en `keystatic.config.ts`).

## Pila técnica

- **Astro**: páginas estáticas, CSS propio con variables (sin Tailwind ni frameworks de UI). Islas de React solo en el editor de `/escribir` (TipTap).
- **Keystatic**: editor visual en `/keystatic`. En local guarda en los archivos; en producción, en Keystatic Cloud, que hace commits en GitHub.
- **Netlify**:
  - Hosting de las páginas estáticas (adaptador `@astrojs/netlify`).
  - **Functions**: las rutas con `prerender = false` (panel de Keystatic, `/escribir`, `/api/*`).
  - **Identity**: login de `/escribir`, solo por invitación, con roles.
  - **Blobs**: borradores e imágenes del editor propio.
  - **Forms**: boletín (`boletin`) y envío de artículos (`articulo-colaborador`).
- **GitHub**: el repositorio es la fuente del contenido. Publicar desde `/escribir` hace un commit con la API de Git Data.

## Arquitectura

```mermaid
flowchart LR
  V[Visitantes] --> P[Páginas estáticas<br/>Netlify CDN]
  E[Editores] --> K["/keystatic<br/>Keystatic Cloud"]
  U[Autores, equipos<br/>y editores] --> W["/escribir"]
  W --> F[Netlify Functions<br/>+ Identity]
  F --> B[(Netlify Blobs<br/>borradores e imágenes)]
  F -->|al publicar| G[Commits en GitHub]
  K --> G
  G --> N[Build de Netlify]
  N --> P
```

## Empezar en local

1. **Node**: la versión de `.nvmrc` (`nvm use`). `package.json` exige al menos Node 22.23.4.
2. `npm install`
3. Copia `.env.example` a `.env` y rellénalo:

   | Variable | Para qué sirve |
   | --- | --- |
   | `IDENTITY_URL` | Identity del sitio publicado (`https://astrociencias.netlify.app/.netlify/identity`), para entrar en `/escribir` desde local. |
   | `PUBLIC_IDENTITY_URL` | En local, `/identidad-dev` (el proxy, ver abajo). En Netlify no se define. |
   | `PUBLIC_CUSDIS_APP_ID` | Comentarios del blog con Cusdis. |
   | `ACE_GITHUB_TOKEN` | Token fine-grained, solo este repositorio, «Contents: Read and write». Solo si quieres publicar de verdad desde local. Nunca con `PUBLIC_`. |
   | `ACE_GITHUB_REPO` | `propietario/repositorio` donde se publica. |
   | `ACE_GITHUB_RAMA` | Rama de publicación (por defecto `main`). |
   | `ACE_GITHUB_API` | Solo para las pruebas (apunta a un GitHub simulado). |

   En Netlify, las variables se definen en *Site configuration → Environment variables* (marca el token como secreto).
4. `npm run dev` y abre `http://localhost:4321`. Keystatic está en `/keystatic` y guarda en tus archivos locales.

**Proxy de Identity**: el navegador no puede llamar a la Identity del sitio publicado desde `localhost` (CORS). En `astro dev`, `astro.config.mjs` crea un proxy en `/identidad-dev` que reenvía a `IDENTITY_URL`. No existe al compilar: en producción se usa `/.netlify/identity`.

En local, Netlify Blobs está emulado (`.netlify/blobs-serve`). El emulador no envía ETag al leer, y el código lo compensa solo en desarrollo.

## Roles (Netlify Identity)

Los roles se asignan a cada usuario en Netlify, en *Identity → usuario → Roles* (`app_metadata.roles`).

| Rol | Qué puede hacer |
| --- | --- |
| `editor` | Ve y edita todos los borradores de artículos y eventos. Revisa (aprueba o devuelve con comentario) y publica en GitHub. Cola en `/escribir/revision`. |
| `autor` | Escribe artículos en `/escribir`, ve y edita solo los que creó, y los envía a revisión. |
| `autor:<ficha>` | Vincula la cuenta a su ficha en `src/content/autores/<ficha>.yaml`: es la firma con la que se publica. Sin ella no se puede publicar. Un editor también puede tenerla (solo firma). |
| `equipo:<slug>` | Borradores de eventos del equipo `src/content/equipos/<slug>.yaml`, que comparte todo el equipo: los crea, edita y envía a revisión, y reabre los publicados para actualizarlos (p. ej. con la grabación). También escribe artículos como un `autor`, con su equipo marcado. Se pueden tener varios. |

Las reglas se aplican siempre en el servidor (`src/lib/flujo.ts`, `src/lib/borradores.ts`, `src/lib/borradores-eventos.ts`).

## Contenido

Todo el contenido está en `src/content/`, con su esquema en `src/content.config.ts`. `keystatic.config.ts` debe tener el mismo esquema.

| Colección | Dónde | Cómo se edita |
| --- | --- | --- |
| Artículos del blog | `src/content/blog/*.md` (imágenes en `public/images/blog/`) | Keystatic, o `/escribir` (con revisión y publicación) |
| Autores | `src/content/autores/*.yaml` | Keystatic |
| Equipos | `src/content/equipos/*.yaml` | Keystatic |
| Eventos | `src/content/eventos/*.md` (portadas en `public/images/eventos/`) | Keystatic, o `/escribir` (equipos y editores) |
| Revista Astro&Ciencias | `src/content/revista/*.md` (portadas en `public/images/revista/`; los PDF no van al repositorio) | Keystatic |
| Páginas (inicio, quiénes somos, colabora) | `src/content/paginas/*.yaml` | Keystatic, grupo «Páginas» |

Otros datos compartidos: `src/content/areas.ts` (áreas), `src/content/contacto.ts` (correo y WhatsApp) y `src/content/recursos.ts`.

Las horas de los eventos son de Ecuador: Keystatic las guarda con una «Z» que **no** es UTC (ver `src/lib/hora-ecuador.ts`).

## Despliegue y créditos de Netlify

- Netlify da **300 créditos al mes**, y cada despliegue gasta **15**. Por eso no hay compilaciones diarias, y las partes que cambian solas (vídeos de YouTube, próximo/pasado de los eventos) se actualizan en el navegador o con una función con caché, sin desplegar.
- **Stop builds**: las compilaciones automáticas están detenidas (*Site configuration → Build & deploy → Continuous deployment → Stop builds*). Los commits de Keystatic y de `/escribir` llegan a GitHub en el momento, pero no salen en la web hasta el siguiente despliegue.
- **Un despliegue manual por semana**, el día de publicación: [día de publicación]. Se hace desde *Deploys → Trigger deploy → Deploy site* y publica todo lo que se haya subido a `main` desde el anterior.
- Antes de desplegar algo urgente fuera de ese día, ten en cuenta que gasta otros 15 créditos.

## Pruebas

`npm run test:e2e` ejecuta la prueba de extremo a extremo (`tests/e2e/`) en Chrome, con `playwright-core`.

- **Qué cubre**:
  - Flujo de artículos: escribir, enviar, devolver con comentario, reenviar, aprobar y publicar (el `.md` y las imágenes en WebP).
  - Eventos: borradores por equipo, revisión, publicación (`.md` y portada) y actualización de un evento publicado.
  - Permisos y errores del servidor (403, 404, 409, 422).
- **Sin servicios reales**: usa sustitutos locales de Identity y de GitHub, así que nunca escribe en el repositorio real.
- **Su propio servidor**: arranca y para su propio `astro dev`. Para el que tengas en marcha antes con `npx astro dev stop`.
- **Blobs locales**: restaura `.netlify/blobs-serve` al acabar.
- **Mantenimiento**: si cambias el flujo o los textos que comprueba, actualízala.

## Convenciones de Git

- `main` es lo que se publica. Cada cambio va en su propia rama (p. ej. `eventos-editor`, `recursos`) y se fusiona en `main` cuando está listo.
- Mensajes de commit **en inglés**, breves y en imperativo (p. ej. «Add review and publishing for event drafts»). El resto del proyecto (código, comentarios, textos) va en español.
- **Nunca `git push --force`**, ni en `main` ni en ramas compartidas. La publicación desde `/escribir` tampoco fuerza: si la rama avanzó, reintenta sobre el último commit.
- No subas `.env` ni tokens.

## Más información

- **`CLAUDE.md`**: la referencia detallada del proyecto: estructura, diseño, orden de la portada, cada fase del editor propio y las reglas.
- **`docs/`**: material de apoyo. `docs/referencias/` tiene maquetas de diseño. `docs/migracion/` (datos de la migración desde Blogger) está en `.gitignore`: no se sube al repositorio.
