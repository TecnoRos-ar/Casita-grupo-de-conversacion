# 🏠 Casita — chat, voz y tareas

Una app donde estás vos en el centro (tu casita) y tus grupos alrededor como burbujas. Cada grupo tiene **chat**, **canales de voz** y **tareas delegadas**, y además hay **mensajes directos** uno a uno. Es una mezcla de WhatsApp, Discord y Telegram con un gestor de tareas.

> ⚠️ **Esto es un prototipo.** Funciona entero en el navegador, pero:
> - Los datos se guardan solo en el navegador de cada persona (no se comparten entre usuarios).
> - Las respuestas de los demás y el audio de los canales de voz están **simulados**.
>
> Para que sea multiusuario real hay que conectarla a un servidor (ver "Próximos pasos").

## Funciones

- **Casita:** tus grupos alrededor, con globito de mensajes sin leer y un indicador 🔊 cuando hay gente en un canal de voz.
- **Importar números:** pegás una lista (`Nombre, +54 9 11 ...`, uno por línea) o subís un archivo `.vcf` / `.csv` exportado del teléfono. También podés crear un grupo con esos contactos en el mismo paso.
- **Grupos:** cada uno con 3 pestañas: Chat · Voz · Tareas.
- **Canales de voz:** entrar, silenciarte, invitar gente y salir. Mientras estás conectado, una barra te acompaña por toda la app.
- **Mensajes directos:** chats uno a uno con cada contacto.
- **Tareas:** filtros "Para mí", "Delegué", "Vencidas" y "Hechas". Cada tarea muestra quién te la pasó, el grupo y la fecha de vencimiento. Al delegar o terminar una tarea se avisa en el chat del grupo.
- **Instalable (PWA):** se puede agregar a la pantalla de inicio del celular como una app.

## Archivos

| Archivo | Para qué sirve |
|---|---|
| `index.html` | Toda la app (HTML, CSS y JavaScript en un solo archivo) |
| `manifest.json` | Nombre, colores e íconos para instalarla en el celular |
| `sw.js` | Service worker: hace que abra rápido y funcione sin internet |
| `icon.svg`, `icon-192.png`, `icon-512.png` | Íconos de la app |

No necesita instalar nada ni compilar.

## Publicarla gratis con GitHub Pages

1. Creá un repositorio nuevo en GitHub (puede ser público o privado con GitHub Pro; para gratis, público).
2. Subí todos estos archivos a la raíz del repositorio (botón **Add file → Upload files**).
3. Andá a **Settings → Pages**.
4. En **Source** elegí **Deploy from a branch**, rama `main`, carpeta `/ (root)` y guardá.
5. En uno o dos minutos te da un link del tipo `https://TU-USUARIO.github.io/NOMBRE-DEL-REPO/`.

### Instalarla en el celular

- **Android (Chrome):** abrí el link → menú ⋮ → **Instalar app** / **Agregar a pantalla principal**.
- **iPhone (Safari):** abrí el link → botón compartir → **Agregar a inicio**.

## Probarla en tu computadora

Podés abrir `index.html` con doble clic. Para que funcione la parte instalable (service worker) hace falta un servidor local, por ejemplo:

```bash
python3 -m http.server 8000
# y abrís http://localhost:8000
```

## Próximos pasos (versión real, multiusuario y gratis)

| Parte | Servicio sugerido (plan gratis) |
|---|---|
| Usuarios, PostgreSQL y chat en tiempo real | Node.js + Fastify + PostgreSQL (Docker local) |
| Canales de voz reales (WebRTC) | LiveKit Cloud (plan Build) |
| Login | Con Google o email (el login por SMS cobra cada mensaje) |
| Hosting | GitHub Pages, Vercel o Netlify |
