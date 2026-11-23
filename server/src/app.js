const fastify = require('fastify');
const cors = require('@fastify/cors');
const pool = require('./config/database');

async function buildApp(options = {}) {
  const app = fastify({ logger: true, ...options });
  await app.register(cors, { origin: true });

  // Errores de PostgreSQL que son culpa del pedido: se responden como 4xx con un mensaje.
  const databaseErrors = {
    '22P02': [400, 'Identificador invalido'],
    23503: [404, 'El usuario o el recurso indicado no existe'],
    23505: [409, 'Ya existe un registro con esos datos']
  };
  app.setErrorHandler((error, request, reply) => {
    const known = databaseErrors[error.code];
    if (!known) return reply.send(error);
    const message = error.constraint === 'profiles_phone_unique'
      ? 'Ese telefono ya tiene una cuenta'
      : known[1];
    return reply.code(known[0]).send({ error: message });
  });

  async function health() {
    await pool.query('SELECT 1');
    return { status: 'ok', database: 'ok' };
  }

  app.get('/health', health);
  app.get('/api/health', health);

  await app.register(require('./modules/profiles/profiles.routes'), { prefix: '/api' });
  await app.register(require('./modules/contacts/contacts.routes'), { prefix: '/api' });
  await app.register(require('./modules/groups/groups.routes'), { prefix: '/api' });
  await app.register(require('./modules/conversations/conversations.routes'), { prefix: '/api' });
  await app.register(require('./modules/tasks/tasks.routes'), { prefix: '/api' });
  await app.register(require('./modules/voice/voice.routes'), { prefix: '/api' });
  await app.register(require('./modules/push/push.routes'), { prefix: '/api' });

  await app.register(require('./modules/profiles/profiles.routes'));
  await app.register(require('./modules/contacts/contacts.routes'));
  await app.register(require('./modules/groups/groups.routes'));
  await app.register(require('./modules/conversations/conversations.routes'));
  await app.register(require('./modules/tasks/tasks.routes'));
  await app.register(require('./modules/voice/voice.routes'));
  await app.register(require('./modules/push/push.routes'));

  return app;
}

module.exports = buildApp;
