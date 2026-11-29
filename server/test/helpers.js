// Ayudas de las pruebas de la API. Usan la base de DATABASE_URL: cada prueba crea
// sus propios perfiles, con telefonos al azar, y no toca los datos de ejemplo.
const assert = require('node:assert/strict');
const buildApp = require('../src/app');
const pool = require('../src/config/database');

let app;

async function start() {
  app = await buildApp({ logger: false });
  await app.ready();
}

async function stop() {
  await app.close();
  await pool.end();
}

function phone() {
  const digits = () => String(Math.floor(1000 + Math.random() * 9000));
  return `+54 9 11 7${digits()}-${digits()}`;
}

async function call(method, url, { user, body } = {}) {
  const response = await app.inject({
    method,
    url: `/api${url}`,
    headers: user ? { 'x-user-id': user } : {},
    payload: body
  });
  let json = {};
  try { json = response.json(); } catch { /* respuesta sin cuerpo */ }
  return { status: response.statusCode, body: json };
}

async function profile(nombre = 'Prueba') {
  const response = await call('POST', '/profiles', { body: { nombre, telefono: phone() } });
  assert.equal(response.status, 201);
  return response.body;
}

// Grupo creado por `owner` con los `members` agregados; devuelve tambien su conversacion.
async function group(owner, members = []) {
  const created = await call('POST', '/groups', { user: owner.id, body: { nombre: 'Grupo de prueba' } });
  assert.equal(created.status, 201);
  for (const member of members) {
    await call('POST', `/groups/${created.body.id}/members`, { user: owner.id, body: { user_id: member.id } });
  }
  const conversations = await call('GET', '/conversations', { user: owner.id });
  const conversation = conversations.body.find(item => item.group_id === created.body.id);
  return { id: created.body.id, conversationId: conversation.id };
}

async function messages(conversationId, user) {
  return (await call('GET', `/conversations/${conversationId}/messages`, { user: user.id })).body;
}

module.exports = { start, stop, phone, call, profile, group, messages };
