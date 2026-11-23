const authenticate = require('../../middleware/authenticate');
const controller = require('./conversations.controller');
const schemas = require('./conversations.schemas');

async function routes(app) {
  app.get('/conversations', { preHandler: authenticate }, controller.list);
  app.post('/conversations/direct/:userId', { preHandler: authenticate }, controller.createDirect);
  app.get('/conversations/:id/messages', { preHandler: authenticate }, controller.getMessages);
  app.post('/conversations/:id/messages', {
    preHandler: authenticate,
    schema: schemas.message
  }, controller.send);
  app.post('/conversations/:id/read', { preHandler: authenticate }, controller.read);
}

module.exports = routes;
