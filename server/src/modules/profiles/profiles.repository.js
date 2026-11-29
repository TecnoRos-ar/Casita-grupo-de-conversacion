const pool = require('../../config/database');

async function create(data) {
  const result = await pool.query(
    `INSERT INTO profiles (nombre, telefono, telefono_normalizado, color, avatar)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [data.nombre, data.telefono || null, data.telefono_normalizado || null,
      data.color || null, data.avatar || null]
  );
  return result.rows[0];
}

async function findById(id) {
  const result = await pool.query('SELECT * FROM profiles WHERE id = $1', [id]);
  return result.rows[0] || null;
}

async function findByPhone(phone) {
  const result = await pool.query(
    'SELECT * FROM profiles WHERE telefono_normalizado = $1',
    [phone]
  );
  return result.rows[0] || null;
}

async function update(id, data) {
  const result = await pool.query(
    `UPDATE profiles
     SET nombre = COALESCE($2, nombre),
         telefono = COALESCE($3, telefono),
         telefono_normalizado = COALESCE($4, telefono_normalizado),
         color = COALESCE($5, color),
         avatar = COALESCE($6, avatar),
         updated_at = now()
     WHERE id = $1
     RETURNING *`,
    [id, data.nombre, data.telefono, data.telefono_normalizado,
      data.color, data.avatar]
  );
  return result.rows[0] || null;
}

// Contactos que otros cargaron con este telefono antes de que la persona tuviera cuenta.
async function linkContacts(id, phone) {
  await pool.query(
    `UPDATE contacts
     SET linked_user_id = $1, estado = 'linked', updated_at = now()
     WHERE telefono_normalizado = $2 AND linked_user_id IS NULL`,
    [id, phone]
  );
}

module.exports = { create, findById, findByPhone, update, linkContacts };
