const { Pool } = require('pg');
const env = require('./env');

if (!env.databaseUrl) {
  throw new Error('Falta DATABASE_URL');
}

const pool = new Pool({ connectionString: env.databaseUrl });

module.exports = pool;
