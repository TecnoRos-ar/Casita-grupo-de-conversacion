const { query, tx } = require('../config/db');
const { HttpError, requireUuid } = require('../lib/http');
const { parseContactItem } = require('../lib/contactInput');
const { requireUser } = require('../auth');
const { publishToUsers } = require('../realtime');

const MAX_IMPORT = 500;

// Acepta la solicitud `contactId` dirigida a `userId`: enlaza a las dos personas.
// linked_user_id (lo que habilita chat, grupos y tareas) SOLO se completa aca, nunca al agregar.
async function acceptRequest(db, contactId, userId) {
  const req = (await db.query(
    `UPDATE contacts SET linked_user_id = pending_user_id, pending_user_id = NULL
      WHERE id = $1 AND pending_user_id = $2 RETURNING owner_id`, [contactId, userId])).rows[0];
  if (!req) return null;

  const owner = (await db.query('SELECT id, nombre, email, telefono FROM profiles WHERE id = $1', [req.owner_id])).rows[0];
  // Lado inverso: si quien acepta ya tenia a esa persona en su libreta, se la enlaza; si no, se crea.
  const updated = await db.query(
    `UPDATE contacts SET linked_user_id = $2, pending_user_id = NULL
      WHERE owner_id = $1 AND (linked_user_id = $2 OR pending_user_id = $2 OR (email IS NOT NULL AND email = $3))`,
    [userId, owner.id, owner.email]);
  if (!updated.rowCount) {
    await db.query(
      'INSERT INTO contacts (owner_id, nombre, email, telefono, linked_user_id) VALUES ($1, $2, $3, $4, $5)',
      [userId, owner.nombre, owner.email, owner.telefono, owner.id]);
  }
  return owner.id;
}

module.exports = async function contactRoutes(app) {
  app.addHook('preHandler', requireUser);

  // estado NO revela si la persona tiene cuenta: 'invited' = esperando que confirme (exista o no).
  app.get('/contacts', async req => {
    const { rows } = await query(
      `SELECT id, nombre, telefono, email, linked_user_id,
              CASE WHEN linked_user_id IS NOT NULL THEN 'linked'
                   WHEN email IS NOT NULL THEN 'invited'
                   ELSE 'no_email' END AS estado
         FROM contacts WHERE owner_id = $1 ORDER BY lower(nombre)`, [req.user.id]);
    return rows;
  });

  // Importa [{ nombre, email?, telefono? }]. Con email: pide confirmacion a esa persona si ya usa Casita.
  // Sin email (solo telefono): queda como dato, no se vincula.
  app.post('/contacts/import', async req => {
    const list = req.body?.contacts;
    if (!Array.isArray(list)) throw new HttpError(400, 'Se esperaba { contacts: [...] }');
    if (list.length > MAX_IMPORT) throw new HttpError(400, `Maximo ${MAX_IMPORT} contactos por importacion`);

    const me = (await query('SELECT email, recovery_email FROM profiles WHERE id = $1', [req.user.id])).rows[0];
    const mine = new Set([me?.email, me?.recovery_email].filter(Boolean));
    const notify = [];

    const out = await tx(async db => {
      const seen = new Set();
      const result = { recibidos: list.length, importados: 0, actualizados: 0, vinculados: 0, pendientes: 0, sin_email: 0, invalidos: 0 };

      for (const item of list) {
        const c = parseContactItem(item);
        const key = c && (c.email || `tel:${c.norm}`);
        if (!c || (c.email && mine.has(c.email)) || seen.has(key)) { result.invalidos++; continue; }
        seen.add(key);

        if (!c.email) {
          const { rows } = await db.query(
            `INSERT INTO contacts (owner_id, nombre, telefono, telefono_norm) VALUES ($1, $2, $3, $4)
             ON CONFLICT (owner_id, telefono_norm) DO UPDATE SET nombre = EXCLUDED.nombre
             RETURNING (xmax = 0) AS inserted`, [req.user.id, c.nombre, c.telefono, c.norm]);
          if (rows[0].inserted) result.importados++; else result.actualizados++;
          result.sin_email++;
          continue;
        }

        // El telefono de un contacto con email es solo informativo: no se normaliza ni se indexa.
        const target = (await db.query('SELECT id FROM profiles WHERE email = $1 AND id <> $2', [c.email, req.user.id])).rows[0];
        const { rows } = await db.query(
          `INSERT INTO contacts (owner_id, nombre, email, telefono, pending_user_id)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (owner_id, email) WHERE email IS NOT NULL DO UPDATE
             SET nombre = EXCLUDED.nombre, telefono = COALESCE(EXCLUDED.telefono, contacts.telefono),
                 -- Volver a agregar un contacto que quedo sin vinculo (la otra persona lo elimino) pide
                 -- la confirmacion de nuevo. Si la otra persona rechazo, no se vuelve a pedir.
                 pending_user_id = CASE WHEN contacts.linked_user_id IS NULL AND contacts.declined_at IS NULL
                                        THEN COALESCE(contacts.pending_user_id, EXCLUDED.pending_user_id)
                                        ELSE contacts.pending_user_id END
           RETURNING id, linked_user_id, pending_user_id, (xmax = 0) AS inserted`,
          [req.user.id, c.nombre, c.email, c.telefono, target?.id ?? null]);
        const row = rows[0];
        if (row.inserted) result.importados++; else result.actualizados++;

        if (row.linked_user_id) { result.vinculados++; continue; }
        // Si la otra persona ya me habia agregado a mi, los dos quieren: queda enlazado sin pedir nada mas.
        if (row.pending_user_id) {
          const reverse = (await db.query(
            'SELECT id FROM contacts WHERE owner_id = $1 AND pending_user_id = $2', [row.pending_user_id, req.user.id])).rows[0];
          if (reverse) {
            await acceptRequest(db, reverse.id, req.user.id);
            notify.push(['contact_update', row.pending_user_id]);
            result.vinculados++;
            continue;
          }
          notify.push(['contact_request', row.pending_user_id]);
        }
        result.pendientes++;
      }
      return result;
    });

    for (const [type, userId] of notify) publishToUsers([userId], { type });
    return out;
  });

  // Solicitudes que otras personas me hicieron y espero confirmar.
  app.get('/contacts/requests', async req => {
    const { rows } = await query(
      `SELECT c.id, p.nombre AS de_nombre, p.email AS de_email, p.color AS de_color, c.created_at
         FROM contacts c JOIN profiles p ON p.id = c.owner_id
        WHERE c.pending_user_id = $1 ORDER BY c.created_at DESC`, [req.user.id]);
    return rows;
  });

  app.post('/contacts/requests/:id/accept', async req => {
    requireUuid(req.params.id, 'Solicitud');
    const ownerId = await tx(db => acceptRequest(db, req.params.id, req.user.id));
    if (!ownerId) throw new HttpError(404, 'Solicitud no encontrada');
    publishToUsers([ownerId], { type: 'contact_update' });
    return { ok: true };
  });

  // Rechazar no le avisa a quien la envio (su contacto sigue como "esperando confirmacion").
  app.post('/contacts/requests/:id/decline', async req => {
    requireUuid(req.params.id, 'Solicitud');
    const { rowCount } = await query(
      'UPDATE contacts SET pending_user_id = NULL, declined_at = now() WHERE id = $1 AND pending_user_id = $2',
      [req.params.id, req.user.id]);
    if (!rowCount) throw new HttpError(404, 'Solicitud no encontrada');
    return { ok: true };
  });

  app.delete('/contacts/:id', async (req, reply) => {
    requireUuid(req.params.id, 'Contacto');
    const removed = await tx(async db => {
      const { rows } = await db.query(
        'DELETE FROM contacts WHERE id = $1 AND owner_id = $2 RETURNING linked_user_id', [req.params.id, req.user.id]);
      if (!rows[0]) return null;
      // El vinculo es mutuo: la otra persona vuelve a ver este contacto como "esperando confirmacion"
      // y, si quiere, puede volver a pedirlo. Sin esto podria seguir escribiendo y delegando tareas.
      if (rows[0].linked_user_id) {
        await db.query(
          'UPDATE contacts SET linked_user_id = NULL WHERE owner_id = $1 AND linked_user_id = $2',
          [rows[0].linked_user_id, req.user.id]);
      }
      return rows[0];
    });
    if (!removed) throw new HttpError(404, 'Contacto no encontrado');
    if (removed.linked_user_id) publishToUsers([removed.linked_user_id], { type: 'contact_update' });
    return reply.code(204).send();
  });
};
