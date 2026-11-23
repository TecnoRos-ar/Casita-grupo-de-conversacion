const pool = require('../../config/database');

async function list(groupId, userId) {
  const access = await pool.query(
    'SELECT 1 FROM group_members WHERE group_id = $1 AND user_id = $2',
    [groupId, userId]
  );
  if (!access.rowCount) return null;

  const result = await pool.query(
    `SELECT vc.*,
      COALESCE(json_agg(json_build_object(
        'user_id', p.id, 'nombre', p.nombre, 'muted', vp.muted
      )) FILTER (WHERE vp.user_id IS NOT NULL), '[]') AS participants
     FROM voice_channels vc
     LEFT JOIN voice_participants vp ON vp.voice_channel_id = vc.id
     LEFT JOIN profiles p ON p.id = vp.user_id
     WHERE vc.group_id = $1
     GROUP BY vc.id
     ORDER BY vc.nombre`,
    [groupId]
  );
  return result.rows;
}

async function create(groupId, userId, nombre) {
  const access = await pool.query(
    'SELECT 1 FROM group_members WHERE group_id = $1 AND user_id = $2',
    [groupId, userId]
  );
  if (!access.rowCount) return null;
  const result = await pool.query(
    'INSERT INTO voice_channels (group_id, nombre) VALUES ($1, $2) RETURNING *',
    [groupId, nombre]
  );
  return result.rows[0];
}

async function join(channelId, userId) {
  const access = await pool.query(
    `SELECT 1 FROM voice_channels vc
     JOIN group_members gm ON gm.group_id = vc.group_id
     WHERE vc.id = $1 AND gm.user_id = $2`,
    [channelId, userId]
  );
  if (!access.rowCount) return null;
  const result = await pool.query(
    `INSERT INTO voice_participants (voice_channel_id, user_id)
     VALUES ($1, $2)
     ON CONFLICT (voice_channel_id, user_id)
     DO UPDATE SET joined_at = now()
     RETURNING *`,
    [channelId, userId]
  );
  return result.rows[0];
}

async function mute(channelId, userId, muted) {
  const result = await pool.query(
    `UPDATE voice_participants SET muted = $3
     WHERE voice_channel_id = $1 AND user_id = $2
     RETURNING *`,
    [channelId, userId, muted]
  );
  return result.rows[0] || null;
}

async function leave(channelId, userId) {
  const result = await pool.query(
    `DELETE FROM voice_participants
     WHERE voice_channel_id = $1 AND user_id = $2
     RETURNING *`,
    [channelId, userId]
  );
  return result.rows[0] || null;
}

module.exports = { list, create, join, mute, leave };
