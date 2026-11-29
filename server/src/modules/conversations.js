const { query, tx } = require('../config/db');
const { HttpError, requireUuid, cleanText } = require('../lib/http');
const { requireUser, isConversationMember } = require('../auth');
const { insertMessage, ensureDirectConversation, areLinked } = require('../lib/chat');
const { publishMessage } = require('../realtime');

async function requireMembership(req) {
  requireUuid(req.params.id, 'Conversacion');
  if (!(await isConversationMember({ query }, req.params.id, req.user.id))) {
    throw new HttpError(404, 'Conversacion no encontrada');
  }
}

module.exports = async function conversationRoutes(app) {
  app.addHook('preHandler', requireUser);

  // Todas las conversaciones del usuario: grupos y chats directos.
  app.get('/conversations', async req => {
    const { rows } = await query(
      `SELECT c.id, c.tipo, c.group_id, g.nombre AS group_nombre, g.emoji AS group_emoji,
              p.id AS peer_id, p.nombre AS peer_nombre, p.color AS peer_color, p.telefono AS peer_telefono,
              lm.texto AS ultimo_texto, lm.created_at AS ultimo_at,
              (SELECT count(*)::int FROM messages m
                WHERE m.conversation_id = c.id AND m.sender_id <> $1
                  AND m.created_at > me.last_read_at) AS no_leidos
         FROM conversations c
         JOIN conversation_members me ON me.conversation_id = c.id AND me.user_id = $1
         LEFT JOIN groups g ON g.id = c.group_id
         LEFT JOIN conversation_members other
                ON other.conversation_id = c.id AND other.user_id <> $1 AND c.tipo = 'direct'
         LEFT JOIN profiles p ON p.id = other.user_id
         LEFT JOIN LATERAL (
              SELECT texto, created_at FROM messages
               WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) lm ON true
        ORDER BY COALESCE(lm.created_at, c.created_at) DESC`, [req.user.id]);
    return rows;
  });

  // Abre (o crea) el chat directo con un contacto vinculado.
  app.post('/conversations/direct/:userId', async (req, reply) => {
    requireUuid(req.params.userId, 'Usuario');
    const id = await tx(db => ensureDirectConversation(db, req.user.id, req.params.userId));
    return reply.send({ id });
  });

  // Query: limit (max 100, por defecto 50), before (ISO) para paginar hacia atras.
  app.get('/conversations/:id/messages', async req => {
    await requireMembership(req);
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
    const before = req.query.before ? new Date(req.query.before) : null;
    if (before && Number.isNaN(before.getTime())) throw new HttpError(400, 'Parametro before invalido');
    const { rows } = await query(
      `SELECT m.id, m.conversation_id, m.sender_id, p.nombre AS sender_nombre,
              m.texto, m.es_evento_tarea, m.created_at
         FROM messages m JOIN profiles p ON p.id = m.sender_id
        WHERE m.conversation_id = $1 AND ($2::timestamptz IS NULL OR m.created_at < $2)
        ORDER BY m.created_at DESC LIMIT $3`,
      [req.params.id, before, limit]);
    return rows.reverse();
  });

  app.post('/conversations/:id/messages', async (req, reply) => {
    await requireMembership(req);
    const texto = cleanText(req.body?.texto, 4000, { required: true, label: 'El mensaje' });
    // En un chat directo solo se escribe mientras dura el vinculo mutuo: eliminar un contacto lo corta.
    const peer = (await query(
      `SELECT cm.user_id FROM conversations c
         JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id <> $2
        WHERE c.id = $1 AND c.tipo = 'direct'`, [req.params.id, req.user.id])).rows[0];
    if (peer && !(await areLinked({ query }, req.user.id, peer.user_id))) {
      throw new HttpError(403, 'Solo puedes chatear con tus contactos');
    }
    const message = await insertMessage({ query }, {
      conversationId: req.params.id, senderId: req.user.id, texto });
    await publishMessage(message);
    return reply.code(201).send(message);
  });

  app.post('/conversations/:id/read', async (req) => {
    await requireMembership(req);
    await query(
      'UPDATE conversation_members SET last_read_at = now() WHERE conversation_id = $1 AND user_id = $2',
      [req.params.id, req.user.id]);
    return { ok: true };
  });
};
