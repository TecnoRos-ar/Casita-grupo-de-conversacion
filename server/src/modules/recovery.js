const { query, tx } = require('../config/db');
const { env } = require('../config/env');
const { HttpError } = require('../lib/http');
const { newToken, hashToken, normalizeEmail } = require('../lib/session');
const { sendRecoveryVerifyEmail } = require('../lib/mail');
const { requireUser, PROFILE_COLUMNS } = require('../auth');

const VERIFY_MINUTES = 15;
const MAX_PER_HOUR = 5;

// Correo secundario de recuperacion: sirve para volver a entrar si se pierde el principal.
// Solo se guarda en el perfil despues de confirmarlo con un link enviado a esa direccion.
module.exports = async function recoveryRoutes(app) {
  app.addHook('preHandler', requireUser);

  app.post('/me/recovery-email', async req => {
    const email = normalizeEmail(req.body?.email);
    if (!email) throw new HttpError(400, 'Ingresá un email válido');
    if (email === req.user.email) throw new HttpError(400, 'Tiene que ser distinto de tu email principal');

    const recent = Number((await query(
      "SELECT count(*) FROM email_verifications WHERE user_id = $1 AND created_at > now() - interval '1 hour'",
      [req.user.id])).rows[0].count);
    if (recent >= MAX_PER_HOUR) throw new HttpError(429, 'Pediste muchos links seguidos. Esperá un rato.');

    // Si ya es el email de OTRA cuenta no se envia nada, pero se responde igual:
    // asi no se puede averiguar quien usa Casita probando direcciones.
    const taken = await query(
      'SELECT 1 FROM profiles WHERE (email = $1 OR recovery_email = $1) AND id <> $2', [email, req.user.id]);
    if (!taken.rowCount) {
      const token = newToken();
      await query(
        `INSERT INTO email_verifications (user_id, email, token_hash, expires_at)
         VALUES ($1, $2, $3, now() + make_interval(mins => $4::int))`,
        [req.user.id, email, hashToken(token), VERIFY_MINUTES]);
      await sendRecoveryVerifyEmail(email, `${env.appUrl}/?verify_recovery=${token}`, req.log);
    }
    return { ok: true };
  });

  // El link se canjea con la sesion iniciada: solo la misma cuenta que lo pidio puede confirmarlo.
  app.post('/me/recovery-email/verify', async req => {
    const token = req.body?.token;
    if (typeof token !== 'string' || !token || token.length > 200) throw new HttpError(400, 'Link inválido');
    try {
      return await tx(async db => {
        const { rows } = await db.query(
          `UPDATE email_verifications SET used_at = now()
            WHERE token_hash = $1 AND user_id = $2 AND used_at IS NULL AND expires_at > now()
          RETURNING email`, [hashToken(token), req.user.id]);
        if (!rows[0]) throw new HttpError(400, 'El link venció, ya fue usado o es de otra cuenta.');
        const other = await db.query('SELECT 1 FROM profiles WHERE email = $1 AND id <> $2', [rows[0].email, req.user.id]);
        if (other.rowCount) throw new HttpError(409, 'Ese correo ya está en uso en otra cuenta');
        const updated = await db.query(
          `UPDATE profiles SET recovery_email = $2 WHERE id = $1 RETURNING ${PROFILE_COLUMNS}`,
          [req.user.id, rows[0].email]);
        return updated.rows[0];
      });
    } catch (err) {
      if (err.code === '23505') throw new HttpError(409, 'Ese correo ya está en uso en otra cuenta');
      throw err;
    }
  });

  app.delete('/me/recovery-email', async req => {
    const { rows } = await query(
      `UPDATE profiles SET recovery_email = NULL WHERE id = $1 RETURNING ${PROFILE_COLUMNS}`, [req.user.id]);
    return rows[0];
  });
};
