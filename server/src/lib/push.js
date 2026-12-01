// Notificaciones push (Web Push con claves VAPID). Sin las tres variables no se envía nada.
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY: generarlas con `npx web-push generate-vapid-keys`
//   VAPID_SUBJECT: contacto del dueño de la app, por ejemplo mailto:hola@tudominio.com
const webpush = require('web-push');
const { query } = require('../config/db');

const publicKey = process.env.VAPID_PUBLIC_KEY || '';
const privateKey = process.env.VAPID_PRIVATE_KEY || '';
const subject = process.env.VAPID_SUBJECT || '';
const configured = Boolean(publicKey && privateKey && subject);
if (configured) webpush.setVapidDetails(subject, publicKey, privateKey);

// Manda la notificación a todos los dispositivos de esas personas. No espera ni falla:
// se llama después de guardar. Una suscripción vencida (404/410) se borra.
function sendPush(userIds, payload) {
  const ids = [...new Set(userIds)].filter(Boolean);
  if (!configured || !ids.length) return;
  (async () => {
    const { rows } = await query(
      'SELECT id, endpoint, keys FROM push_subscriptions WHERE user_id = ANY($1::uuid[])', [ids]);
    const body = JSON.stringify(payload);
    await Promise.all(rows.map(async s => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, body, { TTL: 3600 });
      } catch (err) {
        if (process.env.PUSH_DEBUG) console.error('[push]', err.statusCode, err.message);
        if (err.statusCode === 404 || err.statusCode === 410) {
          await query('DELETE FROM push_subscriptions WHERE id = $1', [s.id]).catch(() => {});
        }
      }
    }));
  })().catch(err => { if (process.env.PUSH_DEBUG) console.error('[push]', err); });
}

const recortar = (texto, n = 120) => (texto.length > n ? `${texto.slice(0, n - 1)}…` : texto);

module.exports = { pushConfigured: () => configured, pushPublicKey: () => (configured ? publicKey : null), sendPush, recortar };
