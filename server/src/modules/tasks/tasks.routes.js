const authenticate = require('../../middleware/authenticate');
const controller = require('./tasks.controller');
const schemas = require('./tasks.schemas');

async function routes(app) {
  app.post('/tasks', { preHandler: authenticate, schema: schemas.create }, controller.create);
  app.get('/tasks', { preHandler: authenticate }, controller.list);
  app.post('/tasks/:id/take', { preHandler: authenticate }, controller.take);
  app.patch('/tasks/:id/status', {
    preHandler: authenticate,
    schema: schemas.status
  }, controller.updateStatus);
  app.post('/tasks/:id/remind', { preHandler: authenticate }, controller.remind);
}

module.exports = routes;
