const authenticate = require('../../middleware/authenticate');
const controller = require('./push.controller');
const schemas = require('./push.schemas');

async function routes(app) {
  app.post('/push/subscriptions', {
    preHandler: authenticate,
    schema: schemas.subscribe
  }, controller.subscribe);
  app.delete('/push/subscriptions/:endpoint', {
    preHandler: authenticate
  }, controller.unsubscribe);
}

module.exports = routes;
