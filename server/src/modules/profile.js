const { query, tx } = require('../config/db');
const { env } = require('../config/env');
const { HttpError, cleanText } = require('../lib/http');
const { normalizePhone } = require('../lib/phone');
const { requireUser, PROFILE_COLUMNS } = require('../auth');

const COLORS = ['#e8673c', '#3a9d6e', '#6b5be6', '#d6453d', '#1f8fb8', '#c47f17', '#b0469b', '#4f7a2b', '#e0567f', '#2e6fd8'];
const COLOR_RE = /^#[0-9a-f]{6}$/i;

// Rutas publicas SOLO de desarrollo (perfiles de prueba y alta sin login).
async function devRoutes(app) {
  app.addHook('onRequest', async () => {
    if (!env.allowDevAuth) throw new HttpError(404, 'No disponible');
  });

  app.get('/profiles/demo', async () => {
    const { rows } = await query(
      `SELECT ${PROFILE_COLUMNS} FROM profiles WHERE is_demo ORDER BY nombre`);
    return rows;
  });

  // Alta sin verificacion, solo desarrollo. No vincula contactos (eso requiere email y confirmacion).
  app.post('/profiles', async (req, reply) => {
    const nombre = cleanText(req.body?.nombre, 80, { required: true, label: 'Nombre' });
    const telefono = cleanText(req.body?.telefono, 30) || null;
    const profile = await tx(async db => {
      const count = Number((await db.query('SELECT count(*) FROM profiles')).rows[0].count);
      const { rows } = await db.query(
        `INSERT INTO profiles (nombre, telefono, color) VALUES ($1, $2, $3) RETURNING ${PROFILE_COLUMNS}`,
        [nombre, telefono, COLORS[count % COLORS.length]]);
      return rows[0];
    });
    return reply.code(201).send(profile);
  });
}

async function meRoutes(app) {
  app.addHook('preHandler', requireUser);

  app.get('/me', async req => req.user);

  app.patch('/me', async req => {
    const b = req.body || {};
    const nombre = b.nombre === undefined ? req.user.nombre
      : cleanText(b.nombre, 80, { required: true, label: 'Nombre' });
    const color = b.color === undefined ? req.user.color : b.color;
    if (!COLOR_RE.test(color)) throw new HttpError(400, 'Color invalido (usa #rrggbb)');
    const avatar = b.avatar_url === undefined ? req.user.avatar_url : (cleanText(b.avatar_url, 500) || null);
    // VC-AUT-12: la foto solo puede ser una dirección https (nada de javascript:, data: ni http:).
    if (avatar && !/^https:\/\/[^\s"'<>]+$/i.test(avatar)) throw new HttpError(400, 'La foto tiene que ser una dirección https');
    // Telefono: solo informativo (no identifica ni vincula a nadie; los contactos se vinculan por email).
    const telefono = b.telefono === undefined ? req.user.telefono : (cleanText(b.telefono, 30) || null);
    if (telefono && !normalizePhone(telefono)) throw new HttpError(400, 'Teléfono inválido');

    const { rows } = await query(
      `UPDATE profiles SET nombre = $2, color = $3, avatar_url = $4, telefono = $5
        WHERE id = $1 RETURNING ${PROFILE_COLUMNS}`,
      [req.user.id, nombre, color, avatar, telefono]);
    return rows[0];
  });
}

module.exports = async function profileRoutes(app) {
  await app.register(devRoutes);
  await app.register(meRoutes);
};
module.exports.COLORS = COLORS;
