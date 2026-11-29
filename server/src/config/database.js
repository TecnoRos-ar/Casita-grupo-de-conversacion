const { Pool, types } = require('pg');
const env = require('./env');

if (!env.databaseUrl) {
  throw new Error('Falta DATABASE_URL');
}

// Las fechas sin hora (DATE) se devuelven como AAAA-MM-DD, sin pasar por Date ni zona horaria.
types.setTypeParser(1082, value => value);

const pool = new Pool({ connectionString: env.databaseUrl });

module.exports = pool;
