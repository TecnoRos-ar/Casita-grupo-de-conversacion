// Adaptador serverless para Vercel: la API Fastify se publica bajo /api.
const buildApp = require('../server/src/app');

let appPromise;

module.exports = async (req, res) => {
  if (!appPromise) {
    appPromise = buildApp().then(async app => {
      await app.ready();
      return app;
    });
  }
  const app = await appPromise;
  // La API responde en la raiz (/groups, /tasks...): se quita el prefijo /api.
  req.url = req.url.replace(/^\/api(?=\/|\?|$)/, '') || '/';
  app.server.emit('request', req, res);
};
