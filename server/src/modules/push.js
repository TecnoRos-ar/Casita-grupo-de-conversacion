const { query } = require('../config/db');
const { HttpError } = require('../lib/http');
const { requireUser } = require('../auth');
const { pushPublicKey } = require('../lib/push');

// CAS-HAL-31: suscripciones a notificaciones push (el brief las pide: mensajes nuevos y tareas asignadas).
function endpointValido(v) {
  if (typeof v !== 'string' || v.length > 1000) return false;
  try { return new URL(v).protocol === 'https:'; } catch { return false; }
}
const claveValida = v => typeof v === 'string' && v.length > 0 && v.length <= 200 && /^[A-Za-z0-9_\-=]+$/.test(v);

module.exports = async function pushRoutes(app) {
  // Clave pública VAPID para que el navegador se suscriba (null si el servidor no tiene push).
  app.get('/push/key', async () => ({ publicKey: pushPublicKey() }));

  app.register(async priv => {
    priv.addHook('preHandler', requireUser);

    // Body: la suscripción del navegador { endpoint, keys: { p256dh, auth } }.
    // Un dispositivo recibe las notificaciones de quien tiene la sesión abierta en él: si otra
    // cuenta registra la misma dirección, pasa a ser suya (la anterior ya no la recibe).
    priv.post('/push/subscriptions', async (req, reply) => {
      const { endpoint, keys } = req.body || {};
      if (!endpointValido(endpoint) || !keys || !claveValida(keys.p256dh) || !claveValida(keys.auth)) {
        throw new HttpError(400, 'Suscripción inválida');
      }
      await query(
        `INSERT INTO push_subscriptions (user_id, endpoint, keys) VALUES ($1, $2, $3)
         ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, keys = EXCLUDED.keys`,
        [req.user.id, endpoint, { p256dh: keys.p256dh, auth: keys.auth }]);
      return reply.code(201).send({ ok: true });
    });

    // Body: { endpoint }. Solo borra la propia; responde igual si no existía (CAS-HAL-20).
    priv.delete('/push/subscriptions', async (req, reply) => {
      const endpoint = req.body?.endpoint;
      if (typeof endpoint !== 'string') throw new HttpError(400, 'Falta endpoint');
      await query('DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2', [endpoint, req.user.id]);
      return reply.code(204).send();
    });
  });
};
