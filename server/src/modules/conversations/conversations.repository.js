const pool = require('../../config/database');

async function canAccess(conversationId, userId) {
  const result = await pool.query(
    `SELECT c.*
     FROM conversations c
     WHERE c.id = $1 AND (
       c.tipo = 'direct' AND EXISTS (
         SELECT 1 FROM conversation_members cm
         WHERE cm.conversation_id = c.id AND cm.user_id = $2
       )
       OR c.tipo = 'group' AND EXISTS (
         SELECT 1 FROM group_members gm
         WHERE gm.group_id = c.group_id AND gm.user_id = $2
       )
     )`,
    [conversationId, userId]
  );
  return result.rows[0] || null;
}

async function createDirect(userId, otherId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query(
      `SELECT c.*
       FROM conversations c
       JOIN conversation_members a ON a.conversation_id = c.id AND a.user_id = $1
       JOIN conversation_members b ON b.conversation_id = c.id AND b.user_id = $2
       WHERE c.tipo = 'direct'
       LIMIT 1`,
      [userId, otherId]
    );
    if (existing.rowCount) {
      await client.query('COMMIT');
      return existing.rows[0];
    }
    const conversation = await client.query(
      `INSERT INTO conversations (tipo) VALUES ('direct') RETURNING *`
    );
    await client.query(
      `INSERT INTO conversation_members (conversation_id, user_id)
       VALUES ($1, $2), ($1, $3)`,
      [conversation.rows[0].id, userId, otherId]
    );
    await client.query('COMMIT');
    return conversation.rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function listForUser(userId) {
  const result = await pool.query(
    `SELECT c.*, g.nombre AS group_nombre,
       other_member.user_id AS other_user_id,
       other_profile.nombre AS other_nombre
     FROM conversations c
     LEFT JOIN groups g ON g.id = c.group_id
     LEFT JOIN conversation_members other_member
       ON other_member.conversation_id = c.id AND other_member.user_id <> $1
     LEFT JOIN profiles other_profile ON other_profile.id = other_member.user_id
     WHERE c.tipo = 'direct' AND EXISTS (
       SELECT 1 FROM conversation_members cm
       WHERE cm.conversation_id = c.id AND cm.user_id = $1
     )
     OR c.tipo = 'group' AND EXISTS (
       SELECT 1 FROM group_members gm
       WHERE gm.group_id = c.group_id AND gm.user_id = $1
     )
     ORDER BY c.created_at DESC`,
    [userId]
  );
  return result.rows;
}

async function messages(conversationId) {
  const result = await pool.query(
    `SELECT m.*, p.nombre AS sender_nombre
     FROM messages m
     JOIN profiles p ON p.id = m.sender_id
     WHERE m.conversation_id = $1
     ORDER BY m.created_at`,
    [conversationId]
  );
  return result.rows;
}

async function send(conversationId, senderId, data) {
  const result = await pool.query(
    `INSERT INTO messages (conversation_id, sender_id, texto, task_id)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [conversationId, senderId, data.texto, data.task_id || null]
  );
  return result.rows[0];
}

async function markRead(conversationId, userId) {
  await pool.query(
    `INSERT INTO reads (conversation_id, user_id, last_read_at)
     VALUES ($1, $2, now())
     ON CONFLICT (conversation_id, user_id)
     DO UPDATE SET last_read_at = now()`,
    [conversationId, userId]
  );
}

module.exports = { canAccess, createDirect, listForUser, messages, send, markRead };
