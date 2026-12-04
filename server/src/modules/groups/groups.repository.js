const pool = require('../../config/database');

async function create(data) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const group = await client.query(
      `INSERT INTO groups (nombre, emoji, color, created_by)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [data.nombre, data.emoji || null, data.color || null, data.created_by]
    );
    await client.query(
      `INSERT INTO group_members (group_id, user_id, rol)
       VALUES ($1, $2, 'admin')`,
      [group.rows[0].id, data.created_by]
    );
    await client.query(
      `INSERT INTO conversations (tipo, group_id)
       VALUES ('group', $1)`,
      [group.rows[0].id]
    );
    await client.query(
      `INSERT INTO voice_channels (group_id, nombre)
       VALUES ($1, 'Sala general')`,
      [group.rows[0].id]
    );
    await client.query('COMMIT');
    return group.rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function listForUser(userId) {
  const result = await pool.query(
    `SELECT g.*
     FROM groups g
     JOIN group_members gm ON gm.group_id = g.id
     WHERE gm.user_id = $1
     ORDER BY g.nombre`,
    [userId]
  );
  return result.rows;
}

async function getForUser(groupId, userId) {
  const result = await pool.query(
    `SELECT g.*, gm.rol
     FROM groups g
     JOIN group_members gm ON gm.group_id = g.id
     WHERE g.id = $1 AND gm.user_id = $2`,
    [groupId, userId]
  );
  return result.rows[0] || null;
}

async function addMember(groupId, userId, rol = 'member') {
  const result = await pool.query(
    `INSERT INTO group_members (group_id, user_id, rol)
     VALUES ($1, $2, $3)
     ON CONFLICT (group_id, user_id)
     DO UPDATE SET rol = EXCLUDED.rol
     RETURNING *`,
    [groupId, userId, rol]
  );
  return result.rows[0];
}

async function removeMember(groupId, userId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT id FROM groups WHERE id = $1 FOR UPDATE', [groupId]);
    const member = await client.query(
      'SELECT rol FROM group_members WHERE group_id = $1 AND user_id = $2',
      [groupId, userId]
    );
    if (!member.rowCount) {
      await client.query('COMMIT');
      return null;
    }
    if (member.rows[0].rol === 'admin') {
      const admins = await client.query(
        "SELECT count(*)::int AS count FROM group_members WHERE group_id = $1 AND rol = 'admin'",
        [groupId]
      );
      if (admins.rows[0].count <= 1) {
        throw Object.assign(new Error('El grupo debe conservar al menos un administrador'), { statusCode: 409 });
      }
    }
    await client.query(
      `DELETE FROM voice_participants vp USING voice_channels vc
       WHERE vp.voice_channel_id = vc.id AND vc.group_id = $1 AND vp.user_id = $2`,
      [groupId, userId]
    );
    const result = await client.query(
      'DELETE FROM group_members WHERE group_id = $1 AND user_id = $2 RETURNING *',
      [groupId, userId]
    );
    await client.query('COMMIT');
    return result.rows[0] || null;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function leave(groupId, userId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT id FROM groups WHERE id = $1 FOR UPDATE', [groupId]);
    const member = await client.query(
      'SELECT rol FROM group_members WHERE group_id = $1 AND user_id = $2',
      [groupId, userId]
    );
    if (!member.rowCount) {
      await client.query('COMMIT');
      return null;
    }
    if (member.rows[0].rol === 'admin') {
      const admins = await client.query(
        "SELECT 1 FROM group_members WHERE group_id = $1 AND rol = 'admin' AND user_id <> $2 LIMIT 1",
        [groupId, userId]
      );
      if (!admins.rowCount) {
        const successor = await client.query(
          `SELECT user_id FROM group_members
           WHERE group_id = $1 AND user_id <> $2
           ORDER BY joined_at, user_id LIMIT 1`,
          [groupId, userId]
        );
        if (!successor.rowCount) {
          throw Object.assign(new Error('No podés salir porque sos el único miembro administrador'), { statusCode: 409 });
        }
        await client.query(
          "UPDATE group_members SET rol = 'admin' WHERE group_id = $1 AND user_id = $2",
          [groupId, successor.rows[0].user_id]
        );
      }
    }
    await client.query(
      `DELETE FROM voice_participants vp USING voice_channels vc
       WHERE vp.voice_channel_id = vc.id AND vc.group_id = $1 AND vp.user_id = $2`,
      [groupId, userId]
    );
    const result = await client.query(
      'DELETE FROM group_members WHERE group_id = $1 AND user_id = $2 RETURNING *',
      [groupId, userId]
    );
    await client.query('COMMIT');
    return result.rows[0] || null;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function members(groupId) {
  const result = await pool.query(
    `SELECT p.*, gm.rol
     FROM group_members gm
     JOIN profiles p ON p.id = gm.user_id
     WHERE gm.group_id = $1
     ORDER BY p.nombre`,
    [groupId]
  );
  return result.rows;
}

module.exports = { create, listForUser, getForUser, addMember, removeMember, leave, members };
