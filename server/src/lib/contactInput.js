const { normalizeEmail } = require('./session');
const { normalizePhone } = require('./phone');

// Limpia un contacto que llega de la importacion: { nombre|name, email?, telefono|phone? }.
// Un contacto necesita email (para vincularse) o telefono (solo como dato; no se vincula).
// Devuelve null si no tiene ninguno de los dos.
function parseContactItem(item) {
  const email = normalizeEmail(String(item?.email ?? ''));
  const telefonoRaw = String(item?.telefono ?? item?.phone ?? '').trim().slice(0, 30);
  const norm = normalizePhone(telefonoRaw);
  if (!email && !norm) return null;
  const nombre = (String(item?.nombre ?? item?.name ?? '').trim() || email || telefonoRaw).slice(0, 80);
  return { nombre, email, telefono: norm ? telefonoRaw : null, norm };
}

module.exports = { parseContactItem };
