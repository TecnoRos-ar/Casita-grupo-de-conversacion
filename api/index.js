const serverless = require('serverless-http');
const buildApp = require('../server/src/app');

let handler;

module.exports = async (request, response) => {
  if (!handler) {
    const app = await buildApp();
    await app.ready();
    handler = serverless(app);
  }

  if (typeof request.url === 'string' && request.url.startsWith('/api')) {
    request.url = request.url.slice(4) || '/';
  }

  return handler(request, response);
};
