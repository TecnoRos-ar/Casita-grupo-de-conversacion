// Datos de prueba (idempotente: se puede ejecutar varias veces).
// Crea 4 perfiles demo con telefono, se agregan entre si como contactos y comparten
// un grupo con chat, canales de voz y tareas.
const { pool, tx } = require('./config/db');
const { migrate } = require('./migrate');
const { normalizePhone } = require('./lib/phone');

const PEOPLE = [
  ['Sofia Martinez', '+54 9 11 5555-1001', '#e8673c'],
  ['Lucia Gomez', '+54 9 11 5555-1002', '#3a9d6e'],
  ['Martin Ruiz', '+54 9 11 5555-1003', '#6b5be6'],
  ['Diego Fernandez', '+54 9 11 5555-1004', '#1f8fb8']
];

async function seed() {
  await migrate();
  // CAS-HAL-21: con SEED_ONLY_IF_EMPTY=1 (docker-compose, en cada arranque) solo se cargan los
  // datos de ejemplo si la base no tiene perfiles; así no se pisan los cambios hechos.
  if (process.env.SEED_ONLY_IF_EMPTY === '1') {
    const { rows } = await pool.query('SELECT EXISTS (SELECT 1 FROM profiles) AS hay');
    if (rows[0].hay) {
      console.log('Datos de ejemplo: la base ya tiene perfiles, no se tocan.');
      return;
    }
  }
  await tx(async db => {
    const ids = [];
    for (const [nombre, telefono, color] of PEOPLE) {
      const { rows } = await db.query(
        `INSERT INTO profiles (nombre, telefono, telefono_norm, color, is_demo)
         VALUES ($1, $2, $3, $4, true)
         ON CONFLICT (telefono_norm) DO UPDATE SET nombre = EXCLUDED.nombre, is_demo = true
         RETURNING id`, [nombre, telefono, normalizePhone(telefono), color]);
      ids.push(rows[0].id);
    }

    // Todos son contactos de todos.
    for (const [i, owner] of ids.entries()) {
      for (const [j, other] of ids.entries()) {
        if (i === j) continue;
        await db.query(
          `INSERT INTO contacts (owner_id, nombre, telefono, telefono_norm, linked_user_id)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (owner_id, telefono_norm) DO UPDATE SET linked_user_id = EXCLUDED.linked_user_id`,
          [owner, PEOPLE[j][0], PEOPLE[j][1], normalizePhone(PEOPLE[j][1]), other]);
      }
    }

    if ((await db.query("SELECT 1 FROM groups WHERE nombre = 'Equipo Trabajo' AND created_by = $1", [ids[0]])).rowCount) {
      return; // ya sembrado
    }

    const g = (await db.query(
      `INSERT INTO groups (nombre, emoji, bg, created_by) VALUES ('Equipo Trabajo', '💼', '#ffe3d3', $1) RETURNING id`,
      [ids[0]])).rows[0];
    const conv = (await db.query(
      "INSERT INTO conversations (tipo, group_id) VALUES ('group', $1) RETURNING id", [g.id])).rows[0];
    for (const [i, id] of ids.entries()) {
      await db.query('INSERT INTO group_members (group_id, user_id, role) VALUES ($1, $2, $3)',
        [g.id, id, i === 0 ? 'admin' : 'member']);
      await db.query('INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2)', [conv.id, id]);
    }
    await db.query("INSERT INTO voice_channels (group_id, nombre) VALUES ($1, 'Daily 9:30'), ($1, 'Sala libre')", [g.id]);
    await db.query(
      `INSERT INTO messages (conversation_id, sender_id, texto, created_at) VALUES
         ($1, $2, 'Buen dia! Hoy cerramos el informe', now() - interval '1 hour'),
         ($1, $3, 'Te deje la tarea de revisar los numeros', now() - interval '50 minutes')`,
      [conv.id, ids[1], ids[0]]);
    await db.query(
      `INSERT INTO tasks (titulo, detalle, due_date, created_by, assignee_user_id, conversation_id)
       VALUES ('Revisar numeros del informe Q4', 'Chequear la planilla antes de las 18 h', current_date, $1, $2, $3)`,
      [ids[0], ids[1], conv.id]);
    await db.query(
      `INSERT INTO tasks (titulo, due_date, created_by, assignee_group_id, conversation_id)
       VALUES ('Preparar la presentacion del viernes', current_date + 3, $1, $2, $3)`,
      [ids[0], g.id, conv.id]);
  });
}

seed()
  .then(() => { console.log('seed listo'); return pool.end(); })
  .catch(err => { console.error(err); process.exit(1); });
