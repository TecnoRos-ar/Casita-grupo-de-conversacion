const { query } = require('./config/db');
const { isUuid } = require('./lib/http');
const { userFromId, userFromRequest, isConversationMember } = require('./auth');
const { env } = require('./config/env');

// Hub en memoria: sirve para UNA instancia del servidor.
// Para varias instancias, reemplazar por Redis pub/sub o LISTEN/NOTIFY de PostgreSQL.
// En entornos serverless no hay sockets: publish simplemente no hace nada
// y el frontend recurre a consultas periodicas.
const sockets = new Map(); // userId -> Set<WebSocket>

function publishToUsers(userIds, event) {
  const data = JSON.stringify(event);
  for (const id of userIds) {
    for (const ws of sockets.get(id) || []) {
      if (ws.readyState === 1) ws.send(data);
    }
  }
}

async function conversationMemberIds(conversationId, exceptUserId = null) {
  const { rows } = await query(
    'SELECT user_id FROM conversation_members WHERE conversation_id = $1 AND user_id IS DISTINCT FROM $2',
    [conversationId, exceptUserId]);
  return rows.map(r => r.user_id);
}

// Avisa a todos los miembros de la conversacion (incluido el emisor, para sus otras pestanas).
async function publishMessage(message) {
  if (!sockets.size) return;
  const ids = await conversationMemberIds(message.conversation_id);
  publishToUsers(ids, { type: 'message', conversationId: message.conversation_id, message });
}

async function publishVoice(groupId, payload) {
  if (!sockets.size) return;
  const { rows } = await query('SELECT user_id FROM group_members WHERE group_id = $1', [groupId]);
  publishToUsers(rows.map(r => r.user_id), { type: 'voice', groupId, ...payload });
}

function registerRealtime(app) {
  if (env.serverless) return;

  app.get('/ws', { websocket: true }, async (socket, req) => {
    // Evita que otro sitio abra un WebSocket en nombre del usuario.
    const origin = req.headers.origin;
    if (origin && !env.corsOrigins.includes(origin)) {
      socket.close(4403, 'Origen no permitido');
      return;
    }
    // La cookie de sesion viaja en el handshake; ?userId= solo existe en desarrollo.
    const user = (await userFromRequest(req))
      || (env.allowDevAuth ? await userFromId(req.query.userId) : null);
    if (!user) {
      socket.close(4401, 'No autenticado');
      return;
    }
    if (!sockets.has(user.id)) sockets.set(user.id, new Set());
    sockets.get(user.id).add(socket);
    socket.send(JSON.stringify({ type: 'ready' }));

    socket.on('message', async raw => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'typing' && isUuid(msg.conversationId)
            && await isConversationMember({ query }, msg.conversationId, user.id)) {
          publishToUsers(await conversationMemberIds(msg.conversationId, user.id),
            { type: 'typing', conversationId: msg.conversationId, userId: user.id, nombre: user.nombre });
        }
      } catch { /* mensaje invalido: se ignora */ }
    });

    socket.on('close', () => {
      const set = sockets.get(user.id);
      if (!set) return;
      set.delete(socket);
      if (!set.size) sockets.delete(user.id);
    });
  });
}

module.exports = { registerRealtime, publishMessage, publishVoice, publishToUsers };
