const pool = require('../../config/database');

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
      cp.nombre AS created_by_nombre,
      COALESCE(ap.nombre, ag.nombre) AS assignee_nombre,
      tp.nombre AS taken_by_nombre,
      CASE WHEN t.estado <> 'done' AND t.due_date IS NOT NULL
            AND t.due_date < CURRENT_DATE
           THEN 'overdue'
           ELSE t.estado
      END AS estado_visible
     FROM tasks t
     JOIN profiles cp ON cp.id = t.created_by
     LEFT JOIN profiles ap ON ap.id = t.assignee_user_id
     LEFT JOIN groups ag ON ag.id = t.assignee_group_id
     LEFT JOIN profiles tp ON tp.id = t.taken_by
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
       VALUES ($1, $2, 'Tarea tomada', $3)`,
      [result.rows[0].conversation_id, userId, taskId]
    );
  }
  return result.rows[0] || null;
}

async function updateStatus(taskId, userId, estado) {
  const result = await pool.query(
    `UPDATE tasks SET estado = $3, updated_at = now()
     WHERE id = $1 AND (assignee_user_id = $2 OR taken_by = $2)
     RETURNING *`,
    [taskId, userId, estado]
  );
  if (result.rows[0]) {
    await pool.query(
      `INSERT INTO task_events
        (task_id, user_id, tipo, estado_anterior, estado_nuevo)
       VALUES ($1, $2, 'status_changed', $3, $4)`,
      [taskId, userId, result.rows[0].estado === estado ? null : result.rows[0].estado, estado]
    );
    await pool.query(
      `INSERT INTO messages (conversation_id, sender_id, texto, task_id)
       SELECT conversation_id, $2,
              CASE WHEN $3 = 'done' THEN 'Tarea terminada'
                   WHEN $3 = 'pending' THEN 'Tarea pendiente de nuevo'
                   ELSE 'Tarea en curso'
              END,
              id
       FROM tasks WHERE id = $1`,
      [taskId, userId, estado]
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

module.exports = { create, listForUser, take, updateStatus, remind };
