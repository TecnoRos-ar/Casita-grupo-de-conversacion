const pool = require('../config/database');

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function authenticate(request, reply) {
  if (process.env.NODE_ENV === 'production') {
    return reply.code(501).send({ error: 'Login real pendiente de configurar' });
  }

  const userId = request.headers['x-user-id'];
  if (!userId) {
    return reply.code(401).send({ error: 'Falta el encabezado x-user-id' });
  }
  if (!UUID.test(userId)) {
    return reply.code(401).send({ error: 'Usuario no valido' });
  }
  const profile = await pool.query('SELECT 1 FROM profiles WHERE id = $1', [userId]);
  if (!profile.rowCount) {
    return reply.code(401).send({ error: 'Usuario no valido' });
  }

  request.user = { id: userId };
}

module.exports = authenticate;
