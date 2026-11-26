const crypto = require('node:crypto');

const COOKIE_NAME = 'casita_session';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Token aleatorio de 256 bits (lo que viaja en la cookie o en el link del email).
const newToken = () => crypto.randomBytes(32).toString('base64url');

// En la base solo se guarda el hash del token.
const hashToken = token => crypto.createHash('sha256').update(String(token)).digest('hex');

function normalizeEmail(raw) {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  return email.length <= 254 && EMAIL_RE.test(email) ? email : null;
}

// crossSite = true cuando el frontend y la API viven en dominios distintos (ej: Vercel + Render).
// Con SameSite=Lax el navegador NO envia la cookie en fetch ni en el WebSocket entre sitios,
// asi que en ese caso hace falta SameSite=None (que exige Secure). El chequeo de Origin en
// app.js sigue protegiendo contra CSRF.
function cookieOptions({ isProd, days, crossSite = false }) {
  return {
    path: '/',
    httpOnly: true,                          // JavaScript del navegador no puede leerla
    sameSite: crossSite ? 'none' : 'lax',    // Lax: no se envia en POST desde otros sitios (defensa CSRF)
    secure: isProd || crossSite,             // solo por HTTPS en produccion (obligatorio con None)
    maxAge: days * 24 * 3600                 // segundos
  };
}

// Valida el payload ya verificado por Google (respuesta de tokeninfo).
// Devuelve { sub, email, nombre, picture } o lanza Error con el motivo.
function checkGooglePayload(p, clientId, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!clientId) throw new Error('Google no esta configurado');
  if (!p || typeof p !== 'object') throw new Error('Token de Google invalido');
  if (p.aud !== clientId) throw new Error('El token no es para esta aplicacion');
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(p.iss)) throw new Error('Emisor invalido');
  if (Number(p.exp) <= nowSeconds) throw new Error('El token de Google vencio');
  if (!p.sub) throw new Error('Token de Google sin identificador');
  const email = normalizeEmail(p.email);
  if (!email || String(p.email_verified) !== 'true') throw new Error('Tu email de Google no esta verificado');
  return { sub: String(p.sub), email, nombre: String(p.name || '').trim(), picture: p.picture || null };
}

module.exports = { COOKIE_NAME, newToken, hashToken, normalizeEmail, cookieOptions, checkGooglePayload };
