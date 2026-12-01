const { HttpError } = require('./http');

// Inserta un mensaje y devuelve la fila con el nombre del emisor.
// Para avisar en tiempo real, llamar a publishMessage() DESPUES del commit.
async function insertMessage(db, { conversationId, senderId, texto, esEventoTarea = false }) {
  const { rows } = await db.query(
    `WITH m AS (
       INSERT INTO messages (conversation_id, sender_id, texto, es_evento_tarea)
       VALUES ($1, $2, $3, $4) RETURNING *
     )
     SELECT m.id, m.conversation_id, m.sender_id, p.nombre AS sender_nombre,
            m.texto, m.es_evento_tarea, m.created_at
       FROM m JOIN profiles p ON p.id = m.sender_id`,
    [conversationId, senderId, texto, esEventoTarea]);
  return rows[0];
}

// true si las DOS personas se tienen como contacto vinculado. El vinculo es mutuo:
// si una de las dos elimina a la otra de su libreta, deja de haber chat y tareas en ambos sentidos.
async function areLinked(db, userId, otherId) {
  const { rowCount } = await db.query(
    `SELECT 1 FROM contacts a
       JOIN contacts b ON b.owner_id = a.linked_user_id AND b.linked_user_id = a.owner_id
      WHERE a.owner_id = $1 AND a.linked_user_id = $2`, [userId, otherId]);
  return rowCount > 0;
}

// Abre (o recupera) el chat directo entre dos personas.
// Solo permite chatear con contactos vinculados (en ambas libretas).
async function ensureDirectConversation(db, userId, otherId, { action = 'chatear' } = {}) {
  if (userId === otherId) throw new HttpError(400, `No puedes ${action} contigo mismo`);
  if (!(await areLinked(db, userId, otherId))) throw new HttpError(403, `Solo puedes ${action} con tus contactos`);

  const key = [userId, otherId].sort().join(':');
  let id;
  const created = await db.query(
    `INSERT INTO conversations (tipo, direct_key) VALUES ('direct', $1)
     ON CONFLICT (direct_key) DO NOTHING RETURNING id`, [key]);
  if (created.rows[0]) {
    id = created.rows[0].id;
  } else {
    id = (await db.query('SELECT id FROM conversations WHERE direct_key = $1', [key])).rows[0].id;
  }
  await db.query(
    `INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2), ($1, $3)
     ON CONFLICT DO NOTHING`, [id, userId, otherId]);
  return id;
}

module.exports = { insertMessage, ensureDirectConversation, areLinked };
