const pg = require('pg');
const { env } = require('./env');

// Devolver DATE como texto 'YYYY-MM-DD' evita corrimientos de dia por zona horaria.
pg.types.setTypeParser(1082, v => v);

const pool = new pg.Pool({
  connectionString: env.databaseUrl,
  max: env.serverless ? 1 : 10,
  ssl: env.databaseSsl ? true : undefined
});

const query = (text, params) => pool.query(text, params);

async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { pool, query, tx };
