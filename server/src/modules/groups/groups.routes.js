const authenticate = require('../../middleware/authenticate');
const controller = require('./groups.controller');
const schemas = require('./groups.schemas');

async function routes(app) {
  app.post('/groups', { preHandler: authenticate, schema: schemas.create }, controller.create);
  app.get('/groups', { preHandler: authenticate }, controller.list);
  app.get('/groups/:id', { preHandler: authenticate }, controller.get);
  app.post('/groups/:id/members', {
    preHandler: authenticate,
    schema: schemas.member
  }, controller.addMember);
  app.delete('/groups/:id/members/:userId', {
    preHandler: authenticate
  }, controller.removeMember);
  app.delete('/groups/:id/leave', { preHandler: authenticate }, controller.leave);
}

module.exports = routes;
