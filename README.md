# Casita — chat, voz y tareas

Monorepo de Casita: tu casita en el centro y tus grupos alrededor. Cada grupo tiene
chat, canales de voz y tareas delegadas, y hay mensajes directos uno a uno.

| Carpeta | Contenido |
|---|---|
| `frontend/` | PWA React + Vite |
| `server/` | API Node.js (Fastify, CommonJS) + PostgreSQL + WebSocket |
| `server/migrations/` | Esquema SQL (se aplica solo al arrancar) |
| `api/`, `netlify/` | Adaptadores serverless para Vercel y Netlify |
| `casita-app/` | Prototipo original de un solo archivo (solo referencia) |
| `docker-compose.yml` | PostgreSQL, pgAdmin, API y frontend para desarrollo |
| `Primeros_pasos.txt` | Plan de la Etapa 1 (usuarios y contactos) |

## Estado actual

**Funciona (con usuarios de prueba):** perfiles, contactos con importacion y vinculacion por
email con confirmacion, correo de recuperacion, grupos con roles, chat de grupo y directo en tiempo real (WebSocket), tareas
delegadas a una persona o a un grupo (tomar, en curso, hecha, recordar, vencidas), presencia
en canales de voz.

**Login real:** link magico por email y Google, con sesion en cookie HTTP-only (ver "Configurar el login").
El acceso de desarrollo por `x-user-id` sigue existiendo solo con `ALLOW_DEV_AUTH=true` y el servidor
lo **ignora siempre en produccion**.

**Todavia NO esta (ver "Pendiente para desarrollo"):** audio real, SMS/WhatsApp/Telegram/huella.

**Notificaciones push:** mensajes nuevos (al resto del chat) y tareas asignadas (a la persona o a los miembros del
grupo). Cada dispositivo las activa en "Mi cuenta"; al cerrar la sesion ese dispositivo deja de recibirlas. Necesitan
`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` y `VAPID_SUBJECT` (ver `server/.env.example`) y que la app se abra con https.

## Levantar todo en local

Requisitos: Docker Desktop y Docker Compose.

```bash
docker compose up --build
```

| Servicio | URL |
|---|---|
| Frontend | http://localhost:5173 |
| API | http://localhost:3000 (salud: `/health`) |
| pgAdmin | http://localhost:5050 (`admin@casita.com` / `casita`) |
| PostgreSQL | localhost:5432 (usuario, clave y base: `casita`) |

En pgAdmin registra el servidor con host `postgres`, no `localhost`.
Al arrancar se ejecutan migraciones y seed. Desde la pantalla inicial podes entrar con los
usuarios de prueba: Sofia Martinez, Lucia Gomez, Martin Ruiz y Diego Fernandez
(telefonos `+54 9 11 5555-1001` a `-1004`). Para recrear datos: `docker compose run --rm server npm run seed`.

### Sin Docker

```bash
cd server && npm install
cp .env.example .env        # cambiar el host de DATABASE_URL de "postgres" a "localhost"
npm run migrate && npm run seed && npm run dev
# en otra terminal
cd frontend && npm install && npm run dev
```

Tests del servidor: `cd server && npm test` (unitarios). Con una base de pruebas tambien corren los de
integracion (grupos, eliminar contactos, push, foto de perfil); **la base se vacia**:
`TEST_DATABASE_URL=postgres://casita:casita@localhost:5432/casita_test npm test`.
Pantalla: `frontend/e2e/pantalla.cjs` (ver el encabezado del archivo).

> **Nota:** `frontend/` todavia no tiene `package-lock.json`. Tras el primer `npm install`,
> subirlo y volver a `npm ci` en `frontend/Dockerfile`.

## Configurar el login

**Sin configurar nada** ya funciona en local: pedi el link con cualquier email y copialo de la consola
(`docker compose logs -f server`, linea `[DEV] Link de ingreso...`). Se pega en el navegador.

**Email real (Resend):** 1) cuenta en resend.com y una API key. 2) Crear `server/.env` con
`RESEND_API_KEY=re_...`. 3) Reiniciar el servidor. Con el remitente de prueba (`onboarding@resend.dev`)
Resend solo entrega al email dueño de la cuenta: para escribirle a cualquiera hay que verificar un
dominio en Resend y poner `MAIL_FROM=Casita <hola@tudominio.com>`.

**Google:** 1) console.cloud.google.com → crear proyecto → *APIs y servicios* → *Pantalla de consentimiento
de OAuth* (externo, con nombre y email). 2) *Credenciales* → *Crear credenciales* → *ID de cliente de OAuth*
→ tipo **Aplicacion web**. 3) En *Origenes autorizados de JavaScript* agregar `http://localhost:5173` y la URL
de produccion. No hace falta URI de redireccion ni secreto de cliente. 4) Poner el ID en `server/.env`:
`GOOGLE_CLIENT_ID=xxxx.apps.googleusercontent.com`.

**Como funciona:** el link del email lleva un token aleatorio (15 min, un solo uso) que el frontend
canjea por POST en `/auth/magic/verify`; Google entrega un ID token que el servidor verifica contra Google
(firma, audiencia, emisor, vencimiento y email verificado). En ambos casos se crea una sesion de 30 dias:
cookie `casita_session` (HttpOnly, SameSite=Lax, Secure en produccion) y en la base solo se guarda el
hash del token. Endpoints: `GET /auth/config`, `POST /auth/magic/request`, `/auth/magic/verify`,
`/auth/google`, `/auth/logout`, `/auth/logout-all`. Limites: 5 links por email por hora y 40 intentos
por IP por hora. Los POST/PATCH/DELETE solo se aceptan desde origenes de `CORS_ORIGIN`.

## Variables de entorno

Ver `server/.env.example`. Obligatorias en produccion: `NODE_ENV=production`, `DATABASE_URL`, `SESSION_SECRET`
(minimo 32 caracteres: `openssl rand -base64 48`), `CORS_ORIGIN` y `APP_URL` (ambas con la URL https del frontend),
`RESEND_API_KEY` y `MAIL_FROM`; `GOOGLE_CLIENT_ID` si se quiere Google; `TRUST_PROXY=true` detras de un proxy. Usar `DATABASE_SSL=true` con bases
administradas (Neon, Supabase, RDS). No usar credenciales ni el puerto 5432 locales en Vercel o Netlify.

## Despliegue

- **Vercel:** `vercel.json` + `api/index.js`. La API queda bajo `/api`.
- **Netlify:** `netlify.toml` + `netlify/functions/api.js`. `/api/*` se redirige a la funcion.

En ambos, las funciones serverless **no tienen WebSocket**: el frontend cae solo a consultar
cada pocos segundos. Para tiempo real hay que alojar `server/` en un proceso persistente
(Render, Fly.io, Railway, un VPS). **Si el frontend queda en otro dominio que la API**, poner
`CROSS_SITE_COOKIE=true` en el servidor (la cookie de sesion pasa a `SameSite=None; Secure`; sin esto el
navegador no la envia entre sitios y el login no persiste). Requiere https en ambos. Tampoco corren las migraciones al arrancar: ejecutarlas
una vez con `DATABASE_URL` apuntando a la base real (`npm --prefix server run migrate`).

## Contactos y confirmacion

- Los contactos se vinculan **solo por email**. El telefono es un dato informativo: no identifica ni vincula a nadie
  (asi nadie puede hacerse pasar por otro escribiendo su numero).
- Al agregar un contacto con email, si esa persona ya usa Casita recibe una **solicitud** (`GET /contacts/requests`).
  Hasta que acepta (`POST /contacts/requests/:id/accept`) no hay chat, grupos ni tareas (`linked_user_id` vacio).
  Si rechaza (`.../decline`) no se vuelve a pedir y quien agrego no recibe aviso. Si las dos personas se agregan, se vinculan solas.
- El vinculo es **mutuo**: si una de las dos personas elimina a la otra de su libreta (boton "Eliminar" en Contactos):
  - el **chat directo desaparece para las dos** (los mensajes se guardan y vuelve si se vinculan de nuevo);
  - no se pueden abrir chats, delegar tareas nuevas ni crear grupos juntas;
  - las **tareas ya delegadas** se pueden terminar (sin aviso en el chat) pero no recordar;
  - los **grupos que ya compartian siguen**, porque tambien son de los demas miembros: un admin puede sacar a quien
    quiera (pestaña Miembros) y cualquiera puede salir;
  - la otra persona la vuelve a ver como "esperando confirmacion" y, si la agrega de nuevo, recibe una solicitud nueva.
- **Grupos:** un admin agrega y saca miembros; cualquier miembro puede salir. Si sale el unico admin, pasa a serlo el
  miembro mas antiguo; si no queda nadie, el grupo se elimina.
- Si la persona se registra despues, la solicitud queda esperando al crear su cuenta. Quien agrega solo ve
  "esperando confirmacion", exista o no la cuenta (no se pueden descubrir emails registrados).
- Contactos solo con telefono se guardan como dato y no se pueden vincular (`sin_email` en la respuesta de importacion).
- **Correo de recuperacion:** `POST /me/recovery-email` envia un link al segundo correo; `POST /me/recovery-email/verify`
  lo confirma con la sesion iniciada; `DELETE /me/recovery-email` lo quita. Con ese correo tambien se puede entrar
  (link magico o Google) y cada ingreso avisa al correo principal. "Cerrar todas las sesiones" esta en Mi cuenta.
- Migracion: `server/migrations/003_contact_confirmation.sql` (se aplica sola al arrancar).

## Pendiente para desarrollo

1. **Otros metodos de confirmacion (opcionales).** Hoy se confirma por email (ver "Contactos y confirmacion").
   SMS, WhatsApp y Telegram necesitan un proveedor pago o un bot; huella / PIN del celular requieren passkeys (WebAuthn).
   Ninguno esta implementado. La confirmacion de quien agrega (re-autenticacion antes de importar) tampoco.
2. **Invitaciones** para contactos sin cuenta (link de invitacion).
3. **Voz real:** firmar el token de LiveKit en `POST /voice/:id/join` (hoy solo registra presencia) y conectar el cliente.
4. **Varias instancias:** el hub WebSocket es en memoria; usar Redis o `LISTEN/NOTIFY`.
5. Rate limiting y lockfile del frontend.

## Verificado y no verificado

Verificado: sintaxis de todo el codigo del servidor y del frontend (JSX), tests del servidor (13/13: telefonos, sesiones/Google, contactos) y del parser de contactos del frontend (4/4) y que
los campos y rutas que usa el frontend existen en la API. **No se ejecuto el sistema completo**
(sin acceso a npm ni a un PostgreSQL en el entorno donde se armo): el primer `docker compose up --build`
puede mostrar errores de integracion que hay que corregir.
