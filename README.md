# Casita - React, Node.js y PostgreSQL

Monorepo de Casita:

- `frontend/`: PWA React creada con Vite.
- `server/`: API Node.js con Fastify y PostgreSQL.
- `server/migrations/`: esquema SQL de PostgreSQL.
- `docker-compose.yml`: PostgreSQL, pgAdmin y API local.
- `api/` y `netlify/`: adaptadores de despliegue serverless.

Este repositorio contiene el prototipo PWA de Casita y el backend Node.js.

## Requisitos

- Docker Desktop
- Docker Compose

## Levantar el proyecto

```powershell
docker compose up --build
```

Abre el frontend en http://localhost:5173.

Servicios disponibles:

| Servicio | URL |
|---|---|
| Frontend React | http://localhost:5173 |
| API | http://localhost:3000 |
| Health | http://localhost:3000/health |
| pgAdmin | http://localhost:5050 |
| PostgreSQL | localhost:5432 |

Credenciales locales:

```text
PostgreSQL:
  usuario: casita
  password: casita
  base: casita

pgAdmin:
  email: admin@casita.com
  password: casita
```

Dentro de pgAdmin, registra el servidor PostgreSQL usando el host `postgres`, no `localhost`.

## Usuarios de prueba

El arranque carga los datos de prueba la primera vez; en los arranques siguientes no los
modifica. Estos usuarios pueden elegirse desde la
pantalla inicial de `http://localhost:5173`:

| Usuario | Telefono |
|---|---|
| Sofia Martinez | +54 9 11 5555-1001 |
| Lucia Gomez | +54 9 11 5555-1002 |
| Martin Ruiz | +54 9 11 5555-1003 |
| Diego Fernandez | +54 9 11 5555-1004 |

Para volver los datos de prueba a su estado inicial:

```powershell
docker compose run --rm server npm run seed
```

## Ejecutar migraciones

Con Docker Compose, las migraciones se ejecutan antes de iniciar el servidor (ver el
`command` del servicio `server`). El servidor no las ejecuta por su cuenta.

Tambien pueden ejecutarse manualmente:

```powershell
docker compose run --rm server npm run migrate
```

## API de desarrollo

Mientras se implementa la autenticacion real, las rutas protegidas requieren:

```text
x-user-id: UUID-DE-PERFIL
```

Este encabezado es temporal y no debe enviarse ni aceptarse en produccion.

## Pruebas de la API

Con el proyecto levantado:

```powershell
docker compose exec server npm test
```

Las pruebas usan la base de datos local: crean sus propios perfiles y vuelven los datos
de prueba a su estado inicial.

## Probar sin Docker

Hace falta un PostgreSQL en marcha y un archivo `server/.env` con `DATABASE_URL`
(copiar `server/.env.example`).

```powershell
cd server
npm install
npm run migrate
npm run dev
```

Para iniciar solo el frontend:

```powershell
npm run dev:frontend
```

## Desplegar

### Vercel

El repositorio incluye `vercel.json` y `api/index.js`.

Variables de entorno necesarias:

```text
DATABASE_URL
SESSION_SECRET
NODE_ENV=production
```

El frontend se compila desde `frontend/` y la API se publica bajo `/api`.

### Netlify

El repositorio incluye `netlify.toml` y `netlify/functions/api.js`.

Variables de entorno necesarias:

```text
DATABASE_URL
SESSION_SECRET
NODE_ENV=production
```

Las rutas `/api/*` se redirigen a la funcion serverless.

Para LiveKit y push tambien se deben configurar las variables documentadas en
`server/.env.example`. No uses el puerto 5432 local ni credenciales locales en
Vercel o Netlify: conecta una instancia PostgreSQL administrada mediante
`DATABASE_URL`.

## Estructura

```text
casita-app/         Prototipo PWA original
frontend/           Aplicacion React y PWA
server/migrations/  Migraciones PostgreSQL
server/src/modules/ Modulos de perfil, contactos, grupos, conversaciones,
                    mensajes, tareas, voz y push
server/src/config/ Configuracion de entorno y PostgreSQL
server/src/migrate.js Ejecutador de migraciones
api/                Adaptador serverless para Vercel
netlify/            Adaptador serverless para Netlify
docker-compose.yml  API, PostgreSQL y pgAdmin
```
