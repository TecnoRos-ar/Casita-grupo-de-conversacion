const fastify = require('fastify');
const cors = require('@fastify/cors');
const pool = require('./config/database');

async function buildApp() {
  const app = fastify({ logger: true });
  await app.register(cors, { origin: true });

  app.setErrorHandler((error, request, reply) => {
    if (error.code === 'FST_ERR_VALIDATION') {
      request.log.warn(error);
      return reply.code(400).send({ error: 'Revisá los datos ingresados e intentá nuevamente.' });
    }
    if (error.code === '23505') {
      request.log.warn(error);
      const message = error.constraint === 'profiles_phone_unique'
        ? 'Este teléfono ya está registrado'
        : 'El recurso ya existe';
      return reply.code(409).send({ error: message });
    }
    if (['22P02', '23503', '23514', '23502'].includes(error.code)) {
      request.log.warn(error);
      return reply.code(400).send({ error: 'Los datos enviados contienen un identificador inválido o inexistente' });
    }
    request.log.error(error);
    const statusCode = error.statusCode >= 400 && error.statusCode < 500
      ? error.statusCode
      : 500;
    return reply.code(statusCode).send({
      error: statusCode === 500 ? 'Ocurrió un error interno. Intentá nuevamente.' : error.message
    });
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
