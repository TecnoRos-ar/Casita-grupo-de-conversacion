const fs = require('node:fs/promises');
const path = require('node:path');
const pool = require('./config/database');

async function migrate() {
  const client = await pool.connect();

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS migrations (
        name TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);

    const directory = path.join(__dirname, '..', 'migrations');
    const files = (await fs.readdir(directory)).filter(name => name.endsWith('.sql')).sort();

    for (const name of files) {
      const applied = await client.query(
        'SELECT 1 FROM migrations WHERE name = $1',
        [name]
      );
      if (applied.rowCount) continue;

      await client.query('BEGIN');
      const sql = await fs.readFile(path.join(directory, name), 'utf8');
      await client.query(sql);
      await client.query('INSERT INTO migrations (name) VALUES ($1)', [name]);
      await client.query('COMMIT');
      console.log(`Aplicada: ${name}`);
    }
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

migrate().catch(error => {
  console.error(error);
  process.exit(1);
});
