const authenticate = require('../../middleware/authenticate');
const controller = require('./profiles.controller');
const schemas = require('./profiles.schemas');

async function routes(app) {
  app.post('/profiles', { schema: schemas.profile }, controller.create);
  app.get('/profiles/demo', async () => {
    if (process.env.NODE_ENV === 'production') {
      throw Object.assign(new Error('Ruta no disponible'), { statusCode: 404 });
    }
    const pool = require('../../config/database');
    const result = await pool.query(
      `SELECT id, nombre, telefono, color
       FROM profiles
       WHERE id::text LIKE '10000000-%'
       ORDER BY nombre`
    );
    return result.rows;
  });
  app.get('/profiles/:id', { preHandler: authenticate }, controller.get);
  app.get('/me', { preHandler: authenticate }, controller.me);
  app.patch('/me', {
    preHandler: authenticate,
    schema: schemas.profile
  }, controller.update);
}

module.exports = routes;
