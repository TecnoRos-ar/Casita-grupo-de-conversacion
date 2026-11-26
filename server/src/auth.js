const { env } = require('./config/env');
const { query } = require('./config/db');
const { HttpError, isUuid } = require('./lib/http');

const PROFILE_COLUMNS = 'id, nombre, telefono, email, recovery_email, color, avatar_url';

const { COOKIE_NAME, hashToken } = require('./lib/session');

// Mismas columnas que PROFILE_COLUMNS pero calificadas, para consultas con JOIN.
const SESSION_USER_COLUMNS = PROFILE_COLUMNS.split(', ').map(c => `p.${c}`).join(', ');

async function userFromId(id) {
  if (!isUuid(id)) return null;
  const { rows } = await query(`SELECT ${PROFILE_COLUMNS} FROM profiles WHERE id = $1`, [id]);
  return rows[0] || null;
}

// Sesion real: cookie HTTP-only con un token aleatorio; en la base solo esta su hash.
async function userFromSession(req) {
  const token = req.cookies && req.cookies[COOKIE_NAME];
  if (typeof token !== 'string' || !token || token.length > 200) return null;
  const { rows } = await query(
    `SELECT ${SESSION_USER_COLUMNS} FROM sessions s JOIN profiles p ON p.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > now()`, [hashToken(token)]);
  return rows[0] || null;
}

// Punto unico de autenticacion: primero la sesion; el header x-user-id (solo desarrollo)
// queda como alternativa mientras ALLOW_DEV_AUTH=true y NODE_ENV != production.
async function userFromRequest(req) {
  const user = await userFromSession(req);
  if (user) return user;
  if (env.allowDevAuth) return userFromId(req.headers['x-user-id']);
  return null;
}

// preHandler: exige usuario autenticado y lo deja en req.user.
async function requireUser(req) {
  const user = await userFromRequest(req);
  if (!user) throw new HttpError(401, 'No autenticado');
  req.user = user;
}

async function isGroupMember(db, groupId, userId) {
  const { rowCount } = await db.query(
    'SELECT 1 FROM group_members WHERE group_id = $1 AND user_id = $2', [groupId, userId]);
  return rowCount > 0;
}

async function isGroupAdmin(db, groupId, userId) {
  const { rowCount } = await db.query(
    "SELECT 1 FROM group_members WHERE group_id = $1 AND user_id = $2 AND role = 'admin'", [groupId, userId]);
  return rowCount > 0;
}

async function isConversationMember(db, conversationId, userId) {
  const { rowCount } = await db.query(
    'SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2', [conversationId, userId]);
  return rowCount > 0;
}

module.exports = {
  PROFILE_COLUMNS,
  userFromId,
  userFromSession,
  userFromRequest,
  requireUser,
  isGroupMember,
  isGroupAdmin,
  isConversationMember
};
