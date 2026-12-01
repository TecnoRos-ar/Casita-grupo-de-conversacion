const { query, tx } = require('../config/db');
const { env } = require('../config/env');
const { HttpError } = require('../lib/http');
const { COOKIE_NAME, newToken, hashToken, normalizeEmail, cookieOptions, checkGooglePayload } = require('../lib/session');
const { sendLoginEmail, sendRecoveryUsedNotice } = require('../lib/mail');
const { PROFILE_COLUMNS } = require('../auth');

const MAGIC_MINUTES = 15;
const MAX_LINKS_PER_EMAIL_HOUR = 5;
const MAX_ATTEMPTS_PER_IP_HOUR = 40;
const COLORS = ['#e8673c', '#3a9d6e', '#6b5be6', '#d6453d', '#1f8fb8', '#c47f17', '#b0469b', '#4f7a2b', '#e0567f', '#2e6fd8'];

// Limite simple por IP en memoria (en serverless se reinicia, pero el limite por email vive en la base).
const ipHits = new Map();
function limitByIp(req) {
  const now = Date.now();
  const recent = (ipHits.get(req.ip) || []).filter(t => now - t < 3600e3);
  if (recent.length >= MAX_ATTEMPTS_PER_IP_HOUR) throw new HttpError(429, 'Demasiados intentos. Probá de nuevo más tarde.');
  recent.push(now);
  ipHits.set(req.ip, recent);
  if (ipHits.size > 5000) {
    for (const [ip, hits] of ipHits) if (!hits.some(t => now - t < 3600e3)) ipHits.delete(ip);
  }
}

// Busca la cuenta por google_sub, email principal o correo de recuperacion (verificado); si no existe, la crea.
// Es seguro unir por email porque tanto Google como el link magico lo verifican.
// Devuelve { user, viaRecovery }: viaRecovery avisa que se entro con el correo secundario.
async function findOrCreateUser(db, { email, sub = null, nombre = '', picture = null }) {
  let user = sub
    ? (await db.query(`SELECT ${PROFILE_COLUMNS} FROM profiles WHERE google_sub = $1`, [sub])).rows[0]
    : null;
  if (!user) user = (await db.query(`SELECT ${PROFILE_COLUMNS} FROM profiles WHERE email = $1`, [email])).rows[0];
  let viaRecovery = false;
  if (!user) {
    user = (await db.query(`SELECT ${PROFILE_COLUMNS} FROM profiles WHERE recovery_email = $1`, [email])).rows[0];
    viaRecovery = Boolean(user);
  }

  if (user) {
    if (sub) {
      await db.query(
        'UPDATE profiles SET google_sub = COALESCE(google_sub, $2), avatar_url = COALESCE(avatar_url, $3) WHERE id = $1',
        [user.id, sub, picture]);
    }
    return { user, viaRecovery };
  }
  const count = Number((await db.query('SELECT count(*) FROM profiles')).rows[0].count);
  const finalName = (nombre || email.split('@')[0]).slice(0, 80);
  const { rows } = await db.query(
    `INSERT INTO profiles (nombre, email, google_sub, avatar_url, color)
     VALUES ($1, $2, $3, $4, $5) RETURNING ${PROFILE_COLUMNS}`,
    [finalName, email, sub, picture, COLORS[count % COLORS.length]]);
  // Quienes ya habian agregado este email quedan esperando que la nueva cuenta confirme (no se enlaza solo).
  await db.query(
    `UPDATE contacts SET pending_user_id = $1
      WHERE email = $2 AND linked_user_id IS NULL AND pending_user_id IS NULL
        AND declined_at IS NULL AND owner_id <> $1`, [rows[0].id, email]);
  return { user: rows[0], viaRecovery: false };
}

// Aviso al correo principal cuando alguien entra con el de recuperacion (mejor esfuerzo).
function noticeRecoveryLogin(user, usedEmail, log) {
  sendRecoveryUsedNotice(user.email, usedEmail, log).catch(err => log.warn({ err }, 'no se pudo enviar el aviso de recuperacion'));
}

// Para borrar la cookie hay que repetir los mismos atributos con los que se creo.
const clearOptions = () => {
  const { maxAge, ...rest } = cookieOptions({ isProd: env.isProd, days: env.sessionDays, crossSite: env.crossSiteCookie });
  return rest;
};

async function startSession(db, userId, req, reply) {
  const token = newToken();
  await db.query(
    `INSERT INTO sessions (token_hash, user_id, user_agent, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(days => $4::int))`,
    [hashToken(token), userId, String(req.headers['user-agent'] || '').slice(0, 300), env.sessionDays]);
  reply.setCookie(COOKIE_NAME, token, cookieOptions({ isProd: env.isProd, days: env.sessionDays, crossSite: env.crossSiteCookie }));
}

// Mantenimiento barato: borra sesiones vencidas y links viejos.
async function cleanup() {
  await query('DELETE FROM sessions WHERE expires_at < now()').catch(() => {});
  await query("DELETE FROM login_tokens WHERE expires_at < now() - interval '1 day'").catch(() => {});
}

module.exports = async function authRoutes(app) {
  // Que metodos de ingreso ofrece este servidor (lo usa la pantalla de login).
  app.get('/auth/config', async () => ({
    google_client_id: env.googleClientId || null,
    magic_link: true,
    dev: env.allowDevAuth
  }));

  // 1) Pide el link. Responde siempre igual exista o no la cuenta (no revela emails registrados).
  app.post('/auth/magic/request', async (req) => {
    limitByIp(req);
    const email = normalizeEmail(req.body?.email);
    if (!email) throw new HttpError(400, 'Ingresá un email válido');

    const recent = Number((await query(
      "SELECT count(*) FROM login_tokens WHERE email = $1 AND created_at > now() - interval '1 hour'", [email]
    )).rows[0].count);
    if (recent >= MAX_LINKS_PER_EMAIL_HOUR) {
      throw new HttpError(429, 'Pediste muchos links seguidos. Esperá un rato e intentá de nuevo.');
    }

    const token = newToken();
    await query(
      `INSERT INTO login_tokens (email, token_hash, expires_at)
       VALUES ($1, $2, now() + make_interval(mins => $3::int))`,
      [email, hashToken(token), MAGIC_MINUTES]);
    await sendLoginEmail(email, `${env.appUrl}/?login_token=${token}`, req.log);
    return { ok: true };
  });

  // 2) El frontend manda el token del link por POST (un GET podria ser "gastado" por el
  //    escaner de links del correo). El token se usa una sola vez.
  app.post('/auth/magic/verify', async (req, reply) => {
    limitByIp(req);
    const token = req.body?.token;
    if (typeof token !== 'string' || !token || token.length > 200) throw new HttpError(400, 'Link inválido');

    const result = await tx(async db => {
      const { rows } = await db.query(
        `UPDATE login_tokens SET used_at = now()
          WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
        RETURNING email`, [hashToken(token)]);
      if (!rows[0]) throw new HttpError(400, 'El link venció o ya fue usado. Pedí uno nuevo.');
      const found = await findOrCreateUser(db, { email: rows[0].email });
      await startSession(db, found.user.id, req, reply);
      return { ...found, usedEmail: rows[0].email };
    });
    cleanup();
    if (result.viaRecovery) noticeRecoveryLogin(result.user, result.usedEmail, req.log);
    return result.user;
  });

  // Ingreso con Google: el frontend manda el ID token (credential) de Google Identity Services.
  app.post('/auth/google', async (req, reply) => {
    limitByIp(req);
    if (!env.googleClientId) throw new HttpError(503, 'El ingreso con Google no está configurado');
    const credential = req.body?.credential;
    if (typeof credential !== 'string' || !credential || credential.length > 4096) {
      throw new HttpError(400, 'Credencial de Google inválida');
    }

    // Google verifica la firma y la vigencia; nosotros validamos audiencia, emisor y email.
    const response = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
    if (!response.ok) throw new HttpError(401, 'No pudimos verificar tu cuenta de Google');
    let google;
    try {
      google = checkGooglePayload(await response.json(), env.googleClientId);
    } catch (err) {
      throw new HttpError(401, err.message);
    }

    const result = await tx(async db => {
      const found = await findOrCreateUser(db, {
        email: google.email, sub: google.sub, nombre: google.nombre, picture: google.picture
      });
      await startSession(db, found.user.id, req, reply);
      return found;
    });
    cleanup();
    if (result.viaRecovery) noticeRecoveryLogin(result.user, google.email, req.log);
    return result.user;
  });

  app.post('/auth/logout', async (req, reply) => {
    const token = req.cookies?.[COOKIE_NAME];
    if (token) await query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
    reply.clearCookie(COOKIE_NAME, clearOptions());
    return { ok: true };
  });

  // Cierra TODAS las sesiones de la cuenta (por si se perdio un dispositivo).
  app.post('/auth/logout-all', async (req, reply) => {
    const token = req.cookies?.[COOKIE_NAME];
    if (token) {
      await query(
        'DELETE FROM sessions WHERE user_id = (SELECT user_id FROM sessions WHERE token_hash = $1)', [hashToken(token)]);
    }
    reply.clearCookie(COOKIE_NAME, clearOptions());
    return { ok: true };
  });
};
