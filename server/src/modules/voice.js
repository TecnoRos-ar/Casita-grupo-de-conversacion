const { query } = require('../config/db');
const { env } = require('../config/env');
const { HttpError, requireUuid, cleanText } = require('../lib/http');
const { requireUser, isGroupMember } = require('../auth');
const { publishVoice } = require('../realtime');

const STALE_HOURS = 12;

async function requireGroupMember(groupId, userId) {
  requireUuid(groupId, 'Grupo');
  if (!(await isGroupMember({ query }, groupId, userId))) throw new HttpError(404, 'Grupo no encontrado');
}

module.exports = async function voiceRoutes(app) {
  app.addHook('preHandler', requireUser);

  // Canales del grupo con quienes estan conectados ahora.
  app.get('/groups/:id/voice', async req => {
    await requireGroupMember(req.params.id, req.user.id);
    // Limpia presencias viejas (alguien que cerro la app sin salir).
    await query(
      `DELETE FROM voice_participants WHERE joined_at < now() - make_interval(hours => $1)`, [STALE_HOURS]);
    const { rows } = await query(
      `SELECT vc.id, vc.nombre,
              COALESCE(json_agg(json_build_object('id', p.id, 'nombre', p.nombre, 'color', p.color)
                                ORDER BY vp.joined_at) FILTER (WHERE p.id IS NOT NULL), '[]'::json) AS participants
         FROM voice_channels vc
         LEFT JOIN voice_participants vp ON vp.channel_id = vc.id
         LEFT JOIN profiles p ON p.id = vp.user_id
        WHERE vc.group_id = $1
        GROUP BY vc.id ORDER BY vc.created_at`, [req.params.id]);
    return rows;
  });

  app.post('/groups/:id/voice', async (req, reply) => {
    await requireGroupMember(req.params.id, req.user.id);
    const nombre = cleanText(req.body?.nombre, 40, { required: true, label: 'El nombre' });
    const { rows } = await query(
      'INSERT INTO voice_channels (group_id, nombre) VALUES ($1, $2) RETURNING id, nombre', [req.params.id, nombre]);
    return reply.code(201).send({ ...rows[0], participants: [] });
  });

  // Registra la presencia. El audio real (WebRTC con LiveKit) esta PENDIENTE:
  // aca hay que firmar un token de acceso con LIVEKIT_API_KEY/SECRET (livekit-server-sdk).
  app.post('/voice/:id/join', async req => {
    requireUuid(req.params.id, 'Canal');
    const ch = (await query('SELECT id, group_id FROM voice_channels WHERE id = $1', [req.params.id])).rows[0];
    if (!ch || !(await isGroupMember({ query }, ch.group_id, req.user.id))) throw new HttpError(404, 'Canal no encontrado');

    await query(
      `INSERT INTO voice_participants (user_id, channel_id) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET channel_id = EXCLUDED.channel_id, joined_at = now()`,
      [req.user.id, ch.id]);
    await publishVoice(ch.group_id, { channelId: ch.id, userId: req.user.id, action: 'join' });
    return { room: `voice:${ch.id}`, livekitUrl: env.livekit.url || null, token: null };
  });

  app.post('/voice/leave', async req => {
    const { rows } = await query(
      `DELETE FROM voice_participants vp USING voice_channels vc
        WHERE vp.channel_id = vc.id AND vp.user_id = $1
       RETURNING vc.id AS channel_id, vc.group_id`, [req.user.id]);
    if (rows[0]) {
      await publishVoice(rows[0].group_id, { channelId: rows[0].channel_id, userId: req.user.id, action: 'leave' });
    }
    return { ok: true };
  });
};
