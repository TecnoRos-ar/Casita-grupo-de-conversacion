const pool = require('../../config/database');

async function list(ownerId) {
  const result = await pool.query(
    'SELECT * FROM contacts WHERE owner_id = $1 ORDER BY nombre',
    [ownerId]
  );
  return result.rows;
}

async function upsert(ownerId, contact) {
  const result = await pool.query(
    `INSERT INTO contacts
      (owner_id, nombre, telefono, telefono_normalizado, linked_user_id, estado)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (owner_id, telefono_normalizado)
     DO UPDATE SET nombre = EXCLUDED.nombre,
                   telefono = EXCLUDED.telefono,
                   linked_user_id = EXCLUDED.linked_user_id,
                   estado = EXCLUDED.estado,
                   updated_at = now()
     RETURNING *`,
    [ownerId, contact.nombre, contact.telefono, contact.telefono_normalizado,
      contact.linked_user_id || null, contact.estado]
  );
  return result.rows[0];
}

async function remove(ownerId, id) {
  const result = await pool.query(
    'DELETE FROM contacts WHERE id = $1 AND owner_id = $2 RETURNING id',
    [id, ownerId]
  );
  return result.rows[0] || null;
}

async function linkPending(phone, userId) {
  await pool.query(
    `UPDATE contacts
     SET linked_user_id = $2, estado = 'linked', updated_at = now()
     WHERE telefono_normalizado = $1 AND linked_user_id IS NULL
       AND owner_id <> $2`,
    [phone, userId]
  );
}

module.exports = { list, upsert, remove, linkPending };
