require('dotenv').config();

const pool = require('./config/database');

const users = [
  {
    id: '10000000-0000-4000-8000-000000000001',
    nombre: 'Sofia Martinez',
    telefono: '+54 9 11 5555-1001',
    telefono_normalizado: '5491155551001',
    color: '#e8673c'
  },
  {
    id: '10000000-0000-4000-8000-000000000002',
    nombre: 'Lucia Gomez',
    telefono: '+54 9 11 5555-1002',
    telefono_normalizado: '5491155551002',
    color: '#3a9d6e'
  },
  {
    id: '10000000-0000-4000-8000-000000000003',
    nombre: 'Martin Ruiz',
    telefono: '+54 9 11 5555-1003',
    telefono_normalizado: '5491155551003',
    color: '#6b5be6'
  },
  {
    id: '10000000-0000-4000-8000-000000000004',
    nombre: 'Diego Fernandez',
    telefono: '+54 9 11 5555-1004',
    telefono_normalizado: '5491155551004',
    color: '#1f8fb8'
  }
];

async function seed() {
  const client = await pool.connect();
  try {
    if (process.env.SEED_ONLY_IF_EMPTY) {
      const seeded = await client.query('SELECT 1 FROM profiles WHERE id = $1', [users[0].id]);
      if (seeded.rowCount) {
        console.log('Los datos de prueba ya estan cargados: no se modifican.');
        return;
      }
    }
    await client.query('BEGIN');

    for (const user of users) {
      await client.query(
        `INSERT INTO profiles
          (id, nombre, telefono, telefono_normalizado, color)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id)
         DO UPDATE SET
           nombre = EXCLUDED.nombre,
           telefono = EXCLUDED.telefono,
           telefono_normalizado = EXCLUDED.telefono_normalizado,
           color = EXCLUDED.color,
           updated_at = now()`,
        [user.id, user.nombre, user.telefono, user.telefono_normalizado, user.color]
      );
    }

    const ownerId = users[0].id;
    for (const user of users.slice(1)) {
      await client.query(
        `INSERT INTO contacts
          (owner_id, nombre, telefono, telefono_normalizado, linked_user_id, estado)
         VALUES ($1, $2, $3, $4, $5, 'linked')
         ON CONFLICT (owner_id, telefono_normalizado)
         DO UPDATE SET
           nombre = EXCLUDED.nombre,
           telefono = EXCLUDED.telefono,
           linked_user_id = EXCLUDED.linked_user_id,
           estado = 'linked',
           updated_at = now()`,
        [ownerId, user.nombre, user.telefono,
          user.telefono_normalizado, user.id]
      );
    }

    const groups = [
      {
        id: '20000000-0000-4000-8000-000000000001',
        nombre: 'Equipo Trabajo',
        emoji: '💼',
        color: '#ffe3d3'
      },
      {
        id: '20000000-0000-4000-8000-000000000002',
        nombre: 'Familia',
        emoji: '👨‍👩‍👧',
        color: '#dcf1e6'
      },
      {
        id: '20000000-0000-4000-8000-000000000003',
        nombre: 'Futbol Jueves',
        emoji: '⚽',
        color: '#e5e1fb'
      }
    ];

    for (const group of groups) {
      await client.query(
        `INSERT INTO groups (id, nombre, emoji, color, created_by)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id)
         DO UPDATE SET
           nombre = EXCLUDED.nombre,
           emoji = EXCLUDED.emoji,
           color = EXCLUDED.color,
           updated_at = now()`,
        [group.id, group.nombre, group.emoji, group.color, ownerId]
      );

      await client.query(
        `INSERT INTO group_members (group_id, user_id, rol)
         VALUES ($1, $2, 'admin')
         ON CONFLICT (group_id, user_id)
         DO UPDATE SET rol = 'admin'`,
        [group.id, ownerId]
      );

      for (const user of users.slice(1)) {
        await client.query(
          `INSERT INTO group_members (group_id, user_id, rol)
           VALUES ($1, $2, 'member')
           ON CONFLICT (group_id, user_id)
           DO UPDATE SET rol = 'member'`,
          [group.id, user.id]
        );
      }

      await client.query(
        `INSERT INTO conversations (tipo, group_id)
         SELECT 'group', $1
         WHERE NOT EXISTS (
           SELECT 1 FROM conversations
           WHERE tipo = 'group' AND group_id = $1
         )`,
        [group.id]
      );

      await client.query(
        `INSERT INTO voice_channels (group_id, nombre)
         SELECT $1, 'Sala general'
         WHERE NOT EXISTS (
           SELECT 1 FROM voice_channels
           WHERE group_id = $1 AND nombre = 'Sala general'
         )`,
        [group.id]
      );
    }

    const workConversation = await client.query(
      `SELECT id FROM conversations
       WHERE tipo = 'group' AND group_id = $1`,
      [groups[0].id]
    );
    const workConversationId = workConversation.rows[0].id;

    const seededTasks = [
      {
        id: '30000000-0000-4000-8000-000000000001',
        titulo: 'Revisar informe trimestral',
        detalle: 'Chequear numeros y dejar observaciones.',
        created_by: ownerId,
        assignee_user_id: users[1].id,
        assignee_group_id: null,
        due_date: '2026-11-20',
        estado: 'pending'
      },
      {
        id: '30000000-0000-4000-8000-000000000002',
        titulo: 'Preparar reunion del jueves',
        detalle: 'Compartir agenda antes del medio dia.',
        created_by: users[1].id,
        assignee_user_id: null,
        assignee_group_id: groups[0].id,
        due_date: '2026-11-25',
        estado: 'in_progress',
        taken_by: users[2].id
      },
      {
        id: '30000000-0000-4000-8000-000000000003',
        titulo: 'Enviar presupuesto',
        detalle: '',
        created_by: ownerId,
        assignee_user_id: users[2].id,
        assignee_group_id: null,
        due_date: '2026-11-28',
        estado: 'done'
      }
    ];

    for (const task of seededTasks) {
      await client.query(
        `INSERT INTO tasks
          (id, titulo, detalle, created_by, assignee_user_id,
           assignee_group_id, conversation_id, due_date, estado, taken_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (id)
         DO UPDATE SET
           titulo = EXCLUDED.titulo,
           detalle = EXCLUDED.detalle,
           estado = EXCLUDED.estado,
           due_date = EXCLUDED.due_date,
           taken_by = EXCLUDED.taken_by,
           updated_at = now()`,
        [task.id, task.titulo, task.detalle, task.created_by,
          task.assignee_user_id, task.assignee_group_id,
          workConversationId, task.due_date, task.estado,
          task.taken_by || null]
      );
    }

    await client.query('COMMIT');
    console.log('Datos de prueba creados.');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

seed().catch(error => {
  console.error(error);
  process.exit(1);
});
