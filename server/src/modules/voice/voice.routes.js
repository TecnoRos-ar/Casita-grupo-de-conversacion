const authenticate = require('../../middleware/authenticate');
const controller = require('./voice.controller');
const schemas = require('./voice.schemas');

async function routes(app) {
  app.get('/groups/:groupId/voice', { preHandler: authenticate }, controller.list);
  app.post('/groups/:groupId/voice', {
    preHandler: authenticate,
    schema: schemas.channel
  }, controller.create);
  app.post('/voice/:id/join', { preHandler: authenticate }, controller.join);
  app.patch('/voice/:id/mute', {
    preHandler: authenticate,
    schema: schemas.mute
  }, controller.mute);
  app.delete('/voice/:id/leave', { preHandler: authenticate }, controller.leave);
}

module.exports = routes;
