class HttpError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const isUuid = v => typeof v === 'string' && UUID_RE.test(v);

function requireUuid(v, label = 'Identificador') {
  if (!isUuid(v)) throw new HttpError(400, `${label} invalido`);
  return v;
}

// Devuelve el texto recortado; con required lanza 400 si queda vacio o supera max.
function cleanText(v, max, { required = false, label = 'Texto' } = {}) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) {
    if (required) throw new HttpError(400, `${label} es obligatorio`);
    return '';
  }
  if (s.length > max) throw new HttpError(400, `${label} supera los ${max} caracteres`);
  return s;
}

function validDate(v, label = 'Fecha') {
  if (typeof v !== 'string' || !DATE_RE.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`))) {
    throw new HttpError(400, `${label} invalida (formato AAAA-MM-DD)`);
  }
  return v;
}

module.exports = { HttpError, isUuid, requireUuid, cleanText, validDate };
