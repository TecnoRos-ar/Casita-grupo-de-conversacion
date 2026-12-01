const { query, tx } = require('../config/db');
const { HttpError, requireUuid, cleanText } = require('../lib/http');
const { requireUser, isGroupMember, isGroupAdmin } = require('../auth');
const { publishToUsers } = require('../realtime');

const BG_RE = /^#[0-9a-f]{6}$/i;
const DEFAULT_BG = ['#ffe3d3', '#dcf1e6', '#e5e1fb', '#fbe0de', '#d8eef7', '#fdf0d5', '#f5ddf0', '#e4f0d6'];

const GROUP_SELECT = `
  SELECT g.id, g.nombre, g.emoji, g.bg, gm.role, c.id AS conversation_id,
         (SELECT count(*)::int FROM group_members x WHERE x.group_id = g.id) AS miembros,
         (SELECT count(*)::int FROM messages m
           WHERE m.conversation_id = c.id AND m.sender_id <> $1
             AND m.created_at > cm.last_read_at) AS no_leidos,
         (SELECT count(*)::int FROM voice_participants vp
            JOIN voice_channels vc ON vc.id = vp.channel_id
           WHERE vc.group_id = g.id) AS en_voz
    FROM groups g
    JOIN group_members gm ON gm.group_id = g.id AND gm.user_id = $1
    JOIN conversations c ON c.group_id = g.id
    JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = $1`;

// Solo se pueden sumar personas que son contactos vinculados del usuario.
async function linkedContactIds(db, ownerId, ids) {
  if (!ids.length) return [];
  const { rows } = await db.query(
    `SELECT DISTINCT a.linked_user_id FROM contacts a
       JOIN contacts b ON b.owner_id = a.linked_user_id AND b.linked_user_id = a.owner_id
      WHERE a.owner_id = $1 AND a.linked_user_id = ANY($2::uuid[])`, [ownerId, ids]);
  return rows.map(r => r.linked_user_id);
}

function uuidList(v) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new HttpError(400, 'Se esperaba una lista de identificadores');
  return [...new Set(v.map(id => requireUuid(id, 'Miembro')))];
}

async function addMembers(db, groupId, conversationId, userIds) {
  for (const id of userIds) {
    await db.query(
      'INSERT INTO group_members (group_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [groupId, id]);
    await db.query(
      'INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [conversationId, id]);
  }
}

module.exports = async function groupRoutes(app) {
  app.addHook('preHandler', requireUser);

  app.get('/groups', async req => {
    const { rows } = await query(`${GROUP_SELECT} ORDER BY g.created_at`, [req.user.id]);
    return rows;
  });

  // Body: { nombre, emoji?, bg?, memberIds?: [userId] }
  app.post('/groups', async (req, reply) => {
    const b = req.body || {};
    const nombre = cleanText(b.nombre, 60, { required: true, label: 'Nombre' });
    const emoji = cleanText(b.emoji, 8) || '🏠';
    const bg = BG_RE.test(b.bg) ? b.bg : DEFAULT_BG[Math.floor(Math.random() * DEFAULT_BG.length)];
    const requested = uuidList(b.memberIds);

    const group = await tx(async db => {
      const members = (await linkedContactIds(db, req.user.id, requested)).filter(id => id !== req.user.id);
      const g = (await db.query(
        'INSERT INTO groups (nombre, emoji, bg, created_by) VALUES ($1, $2, $3, $4) RETURNING id',
        [nombre, emoji, bg, req.user.id])).rows[0];
      await db.query("INSERT INTO group_members (group_id, user_id, role) VALUES ($1, $2, 'admin')", [g.id, req.user.id]);
      const conv = (await db.query(
        "INSERT INTO conversations (tipo, group_id) VALUES ('group', $1) RETURNING id", [g.id])).rows[0];
      await db.query('INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2)', [conv.id, req.user.id]);
      await addMembers(db, g.id, conv.id, members);
      await db.query("INSERT INTO voice_channels (group_id, nombre) VALUES ($1, 'General')", [g.id]);
      return (await db.query(`${GROUP_SELECT} WHERE g.id = $2`, [req.user.id, g.id])).rows[0];
    });
    return reply.code(201).send(group);
  });

  app.get('/groups/:id/members', async req => {
    requireUuid(req.params.id, 'Grupo');
    if (!(await isGroupMember({ query }, req.params.id, req.user.id))) throw new HttpError(404, 'Grupo no encontrado');
    const { rows } = await query(
      `SELECT p.id, p.nombre, p.telefono, p.color, gm.role
         FROM group_members gm JOIN profiles p ON p.id = gm.user_id
        WHERE gm.group_id = $1 ORDER BY gm.joined_at`, [req.params.id]);
    return rows;
  });

  // Body: { userIds: [userId] } - solo admins, solo contactos vinculados del admin.
  app.post('/groups/:id/members', async req => {
    requireUuid(req.params.id, 'Grupo');
    const requested = uuidList(req.body?.userIds);
    return tx(async db => {
      if (!(await isGroupAdmin(db, req.params.id, req.user.id))) {
        throw new HttpError(403, 'Solo un admin puede agregar miembros');
      }
      const conv = (await db.query('SELECT id FROM conversations WHERE group_id = $1', [req.params.id])).rows[0];
      const members = await linkedContactIds(db, req.user.id, requested);
      await addMembers(db, req.params.id, conv.id, members);
      return { agregados: members.length };
    });
  });

  // Sacar a un miembro (solo admins) o salir del grupo (cualquier miembro, con su propio id).
  // CAS-HAL-14: el grupo nunca queda sin admin. Si sale el único admin, pasa a serlo el miembro
  // más antiguo; si no queda nadie, el grupo se elimina.
  app.delete('/groups/:id/members/:userId', async (req, reply) => {
    requireUuid(req.params.id, 'Grupo');
    requireUuid(req.params.userId, 'Miembro');
    const self = req.params.userId === req.user.id;
    const avisar = await tx(async db => {
      if (!(await isGroupMember(db, req.params.id, req.user.id))) throw new HttpError(404, 'Grupo no encontrado');
      if (!self && !(await isGroupAdmin(db, req.params.id, req.user.id))) {
        throw new HttpError(403, 'Solo un admin puede sacar miembros');
      }
      const quitado = await db.query(
        'DELETE FROM group_members WHERE group_id = $1 AND user_id = $2 RETURNING role',
        [req.params.id, req.params.userId]);
      if (!quitado.rows[0]) throw new HttpError(404, 'Esa persona no es miembro del grupo');
      await db.query(
        `DELETE FROM conversation_members cm USING conversations c
          WHERE cm.conversation_id = c.id AND c.group_id = $1 AND cm.user_id = $2`,
        [req.params.id, req.params.userId]);
      await db.query(
        `DELETE FROM voice_participants vp USING voice_channels vc
          WHERE vp.channel_id = vc.id AND vc.group_id = $1 AND vp.user_id = $2`,
        [req.params.id, req.params.userId]);
      const quedan = (await db.query(
        'SELECT user_id, role FROM group_members WHERE group_id = $1 ORDER BY joined_at', [req.params.id])).rows;
      if (!quedan.length) {
        await db.query('DELETE FROM groups WHERE id = $1', [req.params.id]);
        return [req.params.userId];
      }
      if (!quedan.some(m => m.role === 'admin')) {
        await db.query("UPDATE group_members SET role = 'admin' WHERE group_id = $1 AND user_id = $2",
          [req.params.id, quedan[0].user_id]);
      }
      return [req.params.userId, ...quedan.map(m => m.user_id)];
    });
    publishToUsers(avisar, { type: 'group_update', groupId: req.params.id, removedUserId: req.params.userId });
    return reply.code(204).send();
  });

  app.delete('/groups/:id', async (req, reply) => {
    requireUuid(req.params.id, 'Grupo');
    if (!(await isGroupAdmin({ query }, req.params.id, req.user.id))) {
      throw new HttpError(403, 'Solo un admin puede eliminar el grupo');
    }
    await query('DELETE FROM groups WHERE id = $1', [req.params.id]);
    return reply.code(204).send();
  });
};
