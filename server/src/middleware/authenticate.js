const pool = require('../config/database');

async function authenticate(request, reply) {
  if (process.env.NODE_ENV === 'production') {
    return reply.code(501).send({ error: 'Login real pendiente de configurar' });
  }

  const userId = request.headers['x-user-id'];
  if (!userId) {
    return reply.code(401).send({ error: 'Falta el encabezado x-user-id' });
  }

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) {
    return reply.code(401).send({ error: 'El perfil de usuario no es válido' });
  }

  const profile = await pool.query('SELECT id FROM profiles WHERE id = $1', [userId]);
  if (!profile.rowCount) {
    return reply.code(401).send({ error: 'El perfil de usuario no existe' });
  }

  request.user = { id: userId };
}

module.exports = authenticate;
