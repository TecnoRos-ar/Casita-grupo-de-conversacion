require('dotenv').config({ quiet: true });

const nodeEnv = process.env.NODE_ENV || 'development';
const isProd = nodeEnv === 'production';

const env = {
  nodeEnv,
  isProd,
  port: Number(process.env.PORT || 3000),
  logLevel: process.env.LOG_LEVEL || 'info',
  databaseUrl: process.env.DATABASE_URL || 'postgres://casita:casita@localhost:5432/casita',
  databaseSsl: process.env.DATABASE_SSL === 'true',
  timezone: process.env.APP_TIMEZONE || 'America/Argentina/Buenos_Aires',
  sessionSecret: process.env.SESSION_SECRET || '',
  corsOrigins: (process.env.CORS_ORIGIN || 'http://localhost:5173').split(',').map(s => s.trim()).filter(Boolean),
  // El acceso por x-user-id jamas se acepta en produccion.
  allowDevAuth: process.env.ALLOW_DEV_AUTH === 'true' && !isProd,
  runMigrations: process.env.RUN_MIGRATIONS !== 'false',
  // En funciones serverless no hay procesos persistentes (sin WebSocket, pool chico).
  serverless: Boolean(process.env.VERCEL || process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME),
  // URL publica del frontend: a donde apunta el link magico del email.
  appUrl: (process.env.APP_URL || 'http://localhost:5173').replace(/\/+$/, ''),
  trustProxy: process.env.TRUST_PROXY === 'true',
  // true si el frontend esta en OTRO dominio que la API (Vercel + Render, etc.): la cookie
  // de sesion se emite con SameSite=None; Secure, si no el navegador no la manda.
  crossSiteCookie: process.env.CROSS_SITE_COOKIE === 'true',
  sessionDays: Number(process.env.SESSION_DAYS || 30),
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  mail: {
    resendApiKey: process.env.RESEND_API_KEY || '',
    from: process.env.MAIL_FROM || 'Casita <onboarding@resend.dev>'
  },
  livekit: {
    url: process.env.LIVEKIT_URL || '',
    apiKey: process.env.LIVEKIT_API_KEY || '',
    apiSecret: process.env.LIVEKIT_API_SECRET || ''
  }
};

function assertProductionEnv() {
  if (!env.isProd) return;
  if (!env.sessionSecret || env.sessionSecret.length < 32) {
    throw new Error('SESSION_SECRET es obligatorio en produccion (minimo 32 caracteres)');
  }
  if (!process.env.CORS_ORIGIN || !process.env.APP_URL) {
    throw new Error('CORS_ORIGIN y APP_URL (URL publica del frontend, con https) son obligatorios en produccion');
  }
}

module.exports = { env, assertProductionEnv };
