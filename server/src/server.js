const buildApp = require('./app');
const { env } = require('./config/env');
const { pool } = require('./config/db');
const { migrate } = require('./migrate');

async function main() {
  if (env.runMigrations) await migrate();
  const app = await buildApp();
  await app.listen({ port: env.port, host: '0.0.0.0' });

  const shutdown = async () => {
    await app.close();
    await pool.end();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
