const { query, tx } = require('../config/db');
const { env } = require('../config/env');
const { HttpError, requireUuid, cleanText, validDate } = require('../lib/http');
const { requireUser, isGroupMember } = require('../auth');
const { insertMessage, ensureDirectConversation, areLinked } = require('../lib/chat');
const { publishMessage } = require('../realtime');
const { sendPush, recortar } = require('../lib/push');

const ESTADOS = ['pending', 'in_progress', 'done'];
const REMIND_EVERY_MINUTES = 60;

// $1 = zona horaria. "overdue" es un estado derivado: vencida y sin terminar.
const TASK_SELECT = `
  SELECT t.id, t.titulo, t.detalle, t.due_date, t.estado,
         CASE WHEN t.estado <> 'done' AND t.due_date IS NOT NULL
                   AND t.due_date < (now() AT TIME ZONE $1::text)::date
              THEN 'overdue' ELSE t.estado END AS estado_visible,
         t.created_by, cb.nombre AS created_by_nombre,
         t.assignee_user_id, au.nombre AS assignee_user_nombre,
         t.assignee_group_id, ag.nombre AS assignee_group_nombre,
         t.taken_by, tb.nombre AS taken_by_nombre,
         t.conversation_id, t.created_at, t.completed_at
    FROM tasks t
    JOIN profiles cb ON cb.id = t.created_by
    LEFT JOIN profiles au ON au.id = t.assignee_user_id
    LEFT JOIN groups ag ON ag.id = t.assignee_group_id
    LEFT JOIN profiles tb ON tb.id = t.taken_by`;

async function loadTask(db, id) {
  const { rows } = await db.query(`${TASK_SELECT} WHERE t.id = $2`, [env.timezone, id]);
  return rows[0];
}

// Publica los mensajes de evento una vez confirmada la transaccion.
const publishAll = messages => Promise.all(messages.filter(Boolean).map(publishMessage));

// En un chat directo los avisos de tareas siguen la misma regla que los mensajes:
// solo mientras las dos personas siguen vinculadas. Un grupo no tiene esa condicion.
async function canNotify(db, conversationId, userId) {
  if (!conversationId) return false;
  const peer = (await db.query(
    `SELECT cm.user_id FROM conversations c
       JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id <> $2
      WHERE c.id = $1 AND c.tipo = 'direct'`, [conversationId, userId])).rows[0];
  return !peer || areLinked(db, userId, peer.user_id);
}

module.exports = async function taskRoutes(app) {
  app.addHook('preHandler', requireUser);

  // Tareas visibles: las que creaste, te asignaron, tomaste o fueron asignadas a un grupo tuyo.
  app.get('/tasks', async req => {
    const { rows } = await query(
      `${TASK_SELECT}
        WHERE t.created_by = $2 OR t.assignee_user_id = $2 OR t.taken_by = $2
           OR t.assignee_group_id IN (SELECT group_id FROM group_members WHERE user_id = $2)
        ORDER BY (t.estado = 'done'), t.due_date NULLS LAST, t.created_at DESC`,
      [env.timezone, req.user.id]);
    return rows;
  });

  // Body: { titulo, detalle?, due_date?, assignee_user_id | assignee_group_id }
  // La conversacion donde se avisa se deduce en el servidor (se ignora conversation_id).
  app.post('/tasks', async (req, reply) => {
    const b = req.body || {};
    const titulo = cleanText(b.titulo, 140, { required: true, label: 'El titulo' });
    const detalle = cleanText(b.detalle, 1000);
    const due = b.due_date ? validDate(b.due_date, 'Fecha de vencimiento') : null;
    const toUser = b.assignee_user_id || null;
    const toGroup = b.assignee_group_id || null;
    if (Boolean(toUser) === Boolean(toGroup)) {
      throw new HttpError(400, 'Asigna la tarea a una persona o a un grupo (solo uno)');
    }

    const { id, message, avisar } = await tx(async db => {
      let conversationId = null;
      let destino;
      if (toGroup) {
        requireUuid(toGroup, 'Grupo');
        if (!(await isGroupMember(db, toGroup, req.user.id))) throw new HttpError(403, 'No eres miembro de ese grupo');
        const g = (await db.query(
          `SELECT g.nombre, c.id AS conversation_id FROM groups g
             JOIN conversations c ON c.group_id = g.id WHERE g.id = $1`, [toGroup])).rows[0];
        conversationId = g.conversation_id;
        destino = `el grupo ${g.nombre}`;
      } else {
        requireUuid(toUser, 'Persona');
        const who = (await db.query('SELECT nombre FROM profiles WHERE id = $1', [toUser])).rows[0];
        if (!who) throw new HttpError(404, 'Persona no encontrada');
        if (toUser === req.user.id) {
          destino = 'mi';
        } else {
          conversationId = await ensureDirectConversation(db, req.user.id, toUser, { action: 'delegar tareas' });
          destino = who.nombre;
        }
      }

      const t = (await db.query(
        `INSERT INTO tasks (titulo, detalle, due_date, created_by, assignee_user_id, assignee_group_id, conversation_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [titulo, detalle, due, req.user.id, toUser, toGroup, conversationId])).rows[0];

      const message = conversationId
        ? await insertMessage(db, {
            conversationId, senderId: req.user.id, esEventoTarea: true,
            texto: `Nueva tarea para ${destino}: "${titulo}"${due ? ` · vence ${due}` : ''}`
          })
        : null;
      // Push de tarea asignada: a la persona, o a los miembros del grupo (menos quien la crea).
      const avisar = toGroup
        ? (await db.query('SELECT user_id FROM group_members WHERE group_id = $1 AND user_id <> $2',
            [toGroup, req.user.id])).rows.map(r => r.user_id)
        : (toUser !== req.user.id ? [toUser] : []);
      return { id: t.id, message, avisar };
    });

    await publishAll([message]);
    sendPush(avisar, { tipo: 'tarea', taskId: id, title: `Nueva tarea de ${req.user.nombre}`, body: recortar(titulo) });
    return reply.code(201).send(await loadTask({ query }, id));
  });

  // Tomar una tarea asignada a un grupo: gana el primero (operacion atomica).
  app.post('/tasks/:id/take', async req => {
    requireUuid(req.params.id, 'Tarea');
    const message = await tx(async db => {
      const { rows } = await db.query(
        `UPDATE tasks SET taken_by = $2
          WHERE id = $1 AND assignee_group_id IS NOT NULL AND taken_by IS NULL AND estado <> 'done'
            AND EXISTS (SELECT 1 FROM group_members gm
                         WHERE gm.group_id = tasks.assignee_group_id AND gm.user_id = $2)
        RETURNING titulo, conversation_id`, [req.params.id, req.user.id]);
      if (!rows[0]) {
        const t = (await db.query(
          `SELECT t.taken_by FROM tasks t
             JOIN group_members gm ON gm.group_id = t.assignee_group_id AND gm.user_id = $2
            WHERE t.id = $1`, [req.params.id, req.user.id])).rows[0];
        if (!t) throw new HttpError(404, 'Tarea no encontrada');
        throw new HttpError(409, 'La tarea ya fue tomada o esta terminada');
      }
      return rows[0].conversation_id
        ? insertMessage(db, {
            conversationId: rows[0].conversation_id, senderId: req.user.id, esEventoTarea: true,
            texto: `Tome la tarea: "${rows[0].titulo}"`
          })
        : null;
    });
    await publishAll([message]);
    return loadTask({ query }, req.params.id);
  });

  // Body: { estado: 'pending' | 'in_progress' | 'done' } - solo quien la ejecuta.
  app.patch('/tasks/:id/status', async req => {
    requireUuid(req.params.id, 'Tarea');
    const estado = req.body?.estado;
    if (!ESTADOS.includes(estado)) throw new HttpError(400, `Estado invalido (${ESTADOS.join(', ')})`);

    const message = await tx(async db => {
      const { rows } = await db.query(
        `UPDATE tasks
            SET estado = $2::text,
                completed_at = CASE WHEN $2::text = 'done' THEN now() ELSE NULL END
          WHERE id = $1 AND (assignee_user_id = $3 OR taken_by = $3)
        RETURNING titulo, conversation_id`, [req.params.id, estado, req.user.id]);
      if (!rows[0]) throw new HttpError(404, 'Tarea no encontrada o no eres quien la ejecuta');
      // El estado cambia igual; solo se omite el aviso si ya no hay vinculo.
      return estado === 'done' && await canNotify(db, rows[0].conversation_id, req.user.id)
        ? insertMessage(db, {
            conversationId: rows[0].conversation_id, senderId: req.user.id, esEventoTarea: true,
            texto: `Termine: "${rows[0].titulo}"`
          })
        : null;
    });
    await publishAll([message]);
    return loadTask({ query }, req.params.id);
  });

  // Solo quien delegó la tarea; como maximo un recordatorio por hora.
  app.post('/tasks/:id/remind', async req => {
    requireUuid(req.params.id, 'Tarea');
    const message = await tx(async db => {
      const t = (await db.query(
        `SELECT titulo, conversation_id, estado, last_reminded_at,
                (last_reminded_at > now() - make_interval(mins => $3)) AS reciente
           FROM tasks WHERE id = $1 AND created_by = $2 FOR UPDATE`,
        [req.params.id, req.user.id, REMIND_EVERY_MINUTES])).rows[0];
      if (!t) throw new HttpError(404, 'Tarea no encontrada');
      if (t.estado === 'done') throw new HttpError(409, 'La tarea ya esta terminada');
      if (t.reciente) throw new HttpError(429, 'Ya enviaste un recordatorio hace poco');
      if (t.conversation_id && !(await canNotify(db, t.conversation_id, req.user.id))) {
        throw new HttpError(403, 'Solo puedes recordar tareas a tus contactos');
      }
      await db.query('UPDATE tasks SET last_reminded_at = now() WHERE id = $1', [req.params.id]);
      return t.conversation_id
        ? insertMessage(db, {
            conversationId: t.conversation_id, senderId: req.user.id, esEventoTarea: true,
            texto: `Recordatorio: "${t.titulo}"`
          })
        : null;
    });
    await publishAll([message]);
    return { ok: true };
  });
};
