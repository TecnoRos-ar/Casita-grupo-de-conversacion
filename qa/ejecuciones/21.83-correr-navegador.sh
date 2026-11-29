#!/usr/bin/env bash
# Corre 21.83-guion-navegador.cjs en un entorno aislado (bwrap): sin directorio personal ni sesiones.
# Usa el Chrome del equipo y el Playwright ya instalado en 21.81-proyecto2-regalitos/automatizacion.
# Requiere Casita accesible en http://localhost:5175 (túnel SSH al puerto 5173 de la PC de prueba).
#   SALIDA=capturas-AAAA-MM-DD ./21.83-correr-navegador.sh
set -euo pipefail
aqui="$(cd "$(dirname "$0")" && pwd)"
pw="$(realpath "$aqui/../../21.81-proyecto2-regalitos/automatizacion/node_modules")"
salida="$aqui/${SALIDA:-capturas-$(date +%F)}"; mkdir -p "$salida"
node_bin="$(dirname "$(readlink -f "$(asdf which node 2>/dev/null || command -v node)")")"
exec bwrap --unshare-all --share-net --die-with-parent \
  --ro-bind /usr /usr --ro-bind /opt /opt --ro-bind /etc/fonts /etc/fonts --ro-bind /etc/hosts /etc/hosts \
  --symlink usr/lib /lib --symlink usr/lib /lib64 --symlink usr/bin /bin \
  --proc /proc --dev /dev --tmpfs /tmp --tmpfs /home/aislado --setenv HOME /home/aislado \
  --ro-bind "$(dirname "$node_bin")" "$(dirname "$node_bin")" --setenv PATH "$node_bin:/usr/bin" \
  --ro-bind "$pw" /pw --ro-bind "$aqui/${GUION:-21.83-guion-navegador.cjs}" /guion.cjs --bind "$salida" /salida \
  --setenv PLAYWRIGHT /pw/playwright-core --setenv SALIDA /salida --chdir /salida \
  node /guion.cjs
