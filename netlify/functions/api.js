const serverless = require('serverless-http');
const buildApp = require('../../server/src/app');

let handler;

exports.handler = async (event, context) => {
  if (!handler) {
    const app = await buildApp();
    await app.ready();
    handler = serverless(app);
  }

  if (typeof event.path === 'string' && event.path.startsWith('/api')) {
    event.path = event.path.slice(4) || '/';
  }
  if (typeof event.rawUrl === 'string') {
    event.rawUrl = event.rawUrl.replace('/api', '', 1);
  }

  return handler(event, context);
};
