const env = require('./config/env');
const buildApp = require('./app');

async function start() {
  const app = await buildApp();
  await app.listen({ host: '0.0.0.0', port: env.port });
}

start().catch(error => {
  console.error(error);
  process.exit(1);
});
