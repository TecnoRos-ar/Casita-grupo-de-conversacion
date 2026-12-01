const Fastify = require('fastify');
const { env, assertProductionEnv } = require('./config/env');
const { query } = require('./config/db');
const { registerRealtime } = require('./realtime');

// Construye la app Fastify. La usan server.js (proceso normal) y los
// adaptadores serverless de Vercel (api/index.js) y Netlify (netlify/functions/api.js).
async function buildApp() {
  assertProductionEnv();

  const app = Fastify({
    logger: env.nodeEnv === 'test' ? false : { level: env.logLevel },
    trustProxy: env.trustProxy // IP real del cliente detras de Render/Fly/Vercel (limites de intentos)
  });

  await app.register(require('@fastify/cors'), {
    origin: env.corsOrigins,
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS']
  });
  // Cookie de sesion (casita_session). El token se guarda hasheado en la base.
  await app.register(require('@fastify/cookie'), env.sessionSecret ? { secret: env.sessionSecret } : {});
  if (!env.serverless) await app.register(require('@fastify/websocket'));

  // Defensa CSRF extra: un POST/PATCH/DELETE con cookie solo se acepta desde origenes propios.
  app.addHook('onRequest', async req => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return;
    const origin = req.headers.origin;
    if (origin && !env.corsOrigins.includes(origin)) {
      const err = new Error('Origen no permitido');
      err.statusCode = 403;
      throw err;
    }
  });

  // El frontend manda siempre Content-Type: application/json, tambien en POST sin cuerpo
  // (/take, /read, /remind...). Fastify rechaza por defecto ese cuerpo vacio: lo aceptamos.
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    if (!body) return done(null, {});
    try {
      done(null, JSON.parse(body));
    } catch {
      const err = new Error('JSON invalido');
      err.statusCode = 400;
      done(err);
    }
  });

  app.setErrorHandler((err, req, reply) => {
    let status = err.statusCode || err.status || 500;
    let message = err.message;
    // Errores de PostgreSQL previsibles
    if (err.code === '22P02') { status = 400; message = 'Dato con formato invalido'; }
    else if (err.code === '23505') { status = 409; message = 'Ya existe un registro igual'; }
    else if (err.code === '23503') { status = 400; message = 'Referencia a un registro inexistente'; }
    if (status >= 500) {
      req.log.error(err);
      message = 'Error interno del servidor';
    }
    reply.code(status).send({ error: message });
  });
  app.setNotFoundHandler((req, reply) => reply.code(404).send({ error: 'Ruta no encontrada' }));

  app.get('/health', async () => {
    await query('SELECT 1');
    return { ok: true };
  });

  registerRealtime(app);
  await app.register(require('./modules/auth'));
  await app.register(require('./modules/profile'));
  await app.register(require('./modules/recovery'));
  await app.register(require('./modules/contacts'));
  await app.register(require('./modules/groups'));
  await app.register(require('./modules/conversations'));
  await app.register(require('./modules/tasks'));
  await app.register(require('./modules/voice'));
  await app.register(require('./modules/push'));

  return app;
}

module.exports = buildApp;
