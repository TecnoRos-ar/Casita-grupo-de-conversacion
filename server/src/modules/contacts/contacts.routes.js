const authenticate = require('../../middleware/authenticate');
const controller = require('./contacts.controller');
const schemas = require('./contacts.schemas');

async function routes(app) {
  app.post('/contacts/import', {
    preHandler: authenticate,
    schema: schemas.import
  }, controller.importContacts);
  app.get('/contacts', { preHandler: authenticate }, controller.list);
  app.delete('/contacts/:id', { preHandler: authenticate }, controller.remove);
}

module.exports = routes;
