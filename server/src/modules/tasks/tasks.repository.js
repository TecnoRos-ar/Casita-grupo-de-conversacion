const pool = require('../../config/database');

async function canAssign(data) {
  const result = await pool.query(
    `SELECT 1 FROM conversations c
     WHERE c.id = $1 AND (
       ($2::uuid IS NOT NULL AND c.tipo = 'direct'
        AND EXISTS (SELECT 1 FROM conversation_members cm
                    WHERE cm.conversation_id = c.id AND cm.user_id = $3)
        AND EXISTS (SELECT 1 FROM conversation_members cm
                    WHERE cm.conversation_id = c.id AND cm.user_id = $2))
       OR ($4::uuid IS NOT NULL AND c.tipo = 'group' AND c.group_id = $4
           AND EXISTS (SELECT 1 FROM group_members gm
                       WHERE gm.group_id = c.group_id AND gm.user_id = $3))
     )`,
    [data.conversation_id, data.assignee_user_id || null,
      data.created_by, data.assignee_group_id || null]
  );
  return result.rowCount > 0;
}

async function create(data) {
  const result = await pool.query(
    `INSERT INTO tasks
      (titulo, detalle, created_by, assignee_user_id, assignee_group_id,
       conversation_id, due_date)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [data.titulo, data.detalle || null, data.created_by,
      data.assignee_user_id || null, data.assignee_group_id || null,
      data.conversation_id, data.due_date || null]
  );
  await pool.query(
    `INSERT INTO task_events (task_id, user_id, tipo, estado_nuevo)
     VALUES ($1, $2, 'created', 'pending')`,
    [result.rows[0].id, data.created_by]
  );
  await pool.query(
    `INSERT INTO messages (conversation_id, sender_id, texto, task_id)
     VALUES ($1, $2, $3, $4)`,
    [data.conversation_id, data.created_by,
      `Nueva tarea: "${data.titulo}"`, result.rows[0].id]
  );
  return result.rows[0];
}

async function listForUser(userId) {
  const result = await pool.query(
    `SELECT t.*,
      to_char(t.due_date, 'YYYY-MM-DD') AS due_date,
      creator.nombre AS created_by_nombre,
      assignee.nombre AS assignee_nombre,
      taker.nombre AS taken_by_nombre,
      CASE WHEN t.estado <> 'done' AND t.due_date IS NOT NULL
            AND t.due_date < CURRENT_DATE
           THEN 'overdue'
           ELSE t.estado
      END AS estado_visible
     FROM tasks t
    JOIN profiles creator ON creator.id = t.created_by
    LEFT JOIN profiles assignee ON assignee.id = t.assignee_user_id
    LEFT JOIN profiles taker ON taker.id = t.taken_by
     WHERE t.created_by = $1
        OR t.assignee_user_id = $1
        OR t.assignee_group_id IN (
          SELECT group_id FROM group_members WHERE user_id = $1
        )
     ORDER BY t.due_date NULLS LAST, t.created_at DESC`,
    [userId]
  );
  return result.rows;
}

async function take(taskId, userId) {
  const result = await pool.query(
    `UPDATE tasks SET taken_by = $2, estado = 'in_progress', updated_at = now()
     WHERE id = $1 AND assignee_group_id IS NOT NULL AND taken_by IS NULL
       AND assignee_group_id IN (
         SELECT group_id FROM group_members WHERE user_id = $2
       )
     RETURNING *`,
    [taskId, userId]
  );
  if (result.rows[0]) {
    await pool.query(
      `INSERT INTO task_events (task_id, user_id, tipo, estado_nuevo)
       VALUES ($1, $2, 'taken', 'in_progress')`,
      [taskId, userId]
    );
    await pool.query(
      `INSERT INTO messages (conversation_id, sender_id, texto, task_id)
       SELECT conversation_id, $2, 'Tomó la tarea: "' || titulo || '"', id
       FROM tasks WHERE id = $1`,
      [taskId, userId]
    );
  }
  return result.rows[0] || null;
}

async function updateStatus(taskId, userId, estado) {
  const result = await pool.query(
    `WITH previous AS (
       SELECT id, estado FROM tasks
       WHERE id = $1 AND (assignee_user_id = $2 OR taken_by = $2)
       FOR UPDATE
     )
     UPDATE tasks t SET estado = $3, updated_at = now()
     FROM previous p WHERE t.id = p.id
     RETURNING t.*, p.estado AS estado_anterior`,
    [taskId, userId, estado]
  );
  if (result.rows[0]) {
    await pool.query(
      `INSERT INTO task_events
        (task_id, user_id, tipo, estado_anterior, estado_nuevo)
        VALUES ($1, $2, 'status_changed', $3, $4)`,
       [taskId, userId, result.rows[0].estado_anterior, estado]
    );
    await pool.query(
      `INSERT INTO messages (conversation_id, sender_id, texto, task_id)
       SELECT conversation_id, $2,
            CASE WHEN $4 = 'done' AND $3 <> 'done'
              THEN 'Tarea terminada: "' || titulo || '"'
              WHEN $3 = 'done' AND $4 <> 'done'
              THEN 'Reabrió la tarea: "' || titulo || '"'
              WHEN $4 = 'in_progress'
              THEN 'Puso en curso la tarea: "' || titulo || '"'
              ELSE 'Actualizó la tarea: "' || titulo || '"'
              END,
            id
       FROM tasks WHERE id = $1`,
       [taskId, userId, result.rows[0].estado_anterior, estado]
    );
  }
  return result.rows[0] || null;
}

async function remind(taskId, userId) {
  const task = await pool.query(
    `SELECT * FROM tasks
     WHERE id = $1 AND created_by = $2`,
    [taskId, userId]
  );
  if (!task.rowCount) return null;

  await pool.query(
    `INSERT INTO task_events (task_id, user_id, tipo)
     VALUES ($1, $2, 'reminder')`,
    [taskId, userId]
  );
  await pool.query(
    `INSERT INTO messages (conversation_id, sender_id, texto, task_id)
     VALUES ($1, $2, 'Recordatorio de tarea', $3)`,
    [task.rows[0].conversation_id, userId, taskId]
  );
  return task.rows[0];
}

module.exports = { canAssign, create, listForUser, take, updateStatus, remind };
