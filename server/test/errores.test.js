// CAS-HAL-05, 06, 07 y 08: identificacion, telefono repetido, identificadores invalidos y textos en blanco.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { start, stop, call, profile, group } = require('./helpers');

before(start);
after(stop);

test('CAS-HAL-06: un telefono que ya tiene cuenta responde 409 con un mensaje claro', async () => {
  const ana = await profile('Ana');
  const beto = await profile('Beto');

  const repetido = await call('POST', '/profiles', { body: { nombre: 'Otra', telefono: ana.telefono } });
  assert.equal(repetido.status, 409);
  assert.match(repetido.body.error, /telefono/i);

  const otroFormato = await call('POST', '/profiles', {
    body: { nombre: 'Otra', telefono: ana.telefono.replace(/[ -]/g, '') }
  });
  assert.equal(otroFormato.status, 409);

  const editar = await call('PATCH', '/me', { user: beto.id, body: { nombre: 'Beto', telefono: ana.telefono } });
  assert.equal(editar.status, 409);
  assert.match(editar.body.error, /telefono/i);
});

test('CAS-HAL-07: x-user-id invalido o de un perfil que no existe responde 401', async () => {
  assert.equal((await call('GET', '/me', { user: 'no-es-un-uuid' })).status, 401);
  assert.equal((await call('GET', '/groups', { user: "' OR 1=1 --" })).status, 401);
  assert.equal((await call('GET', '/tasks', { user: randomUUID() })).status, 401);
  assert.equal((await call('GET', '/me')).status, 401);
});

test('CAS-HAL-07: un identificador invalido o inexistente responde 4xx, no 500', async () => {
  const ana = await profile('Ana');
  const beto = await profile('Beto');
  const grupo = await group(ana);

  assert.equal((await call('GET', '/conversations/no-es-un-uuid/messages', { user: ana.id })).status, 400);
  assert.equal((await call('POST', '/tasks/no-es-un-uuid/take', { user: ana.id })).status, 400);
  assert.equal((await call('GET', '/profiles/no-es-un-uuid', { user: ana.id })).status, 400);

  const miembro = await call('POST', `/groups/${grupo.id}/members`, { user: ana.id, body: { user_id: randomUUID() } });
  assert.equal(miembro.status, 404);
  assert.equal((await call('POST', `/conversations/direct/${randomUUID()}`, { user: ana.id })).status, 404);

  const directo = await call('POST', `/conversations/direct/${beto.id}`, { user: ana.id });
  const tarea = await call('POST', '/tasks', {
    user: ana.id,
    body: { titulo: 'A nadie', assignee_user_id: randomUUID(), conversation_id: directo.body.id }
  });
  assert.ok(tarea.status >= 400 && tarea.status < 500, `respondio ${tarea.status}`);
});

test('CAS-HAL-05: el perfil de otro usuario no se entrega a quien no se identifica', async () => {
  const ana = await profile('Ana');
  const beto = await profile('Beto');
  assert.equal((await call('GET', `/profiles/${beto.id}`)).status, 401);
  const identificado = await call('GET', `/profiles/${beto.id}`, { user: ana.id });
  assert.equal(identificado.status, 200);
  assert.equal(identificado.body.nombre, 'Beto');
});

test('CAS-HAL-08: los textos en blanco se rechazan con 400', async () => {
  const ana = await profile('Ana');
  const beto = await profile('Beto');
  const grupo = await group(ana, [beto]);

  assert.equal((await call('POST', '/profiles', { body: { nombre: '   ' } })).status, 400);
  assert.equal((await call('POST', '/groups', { user: ana.id, body: { nombre: '   ' } })).status, 400);
  assert.equal((await call('POST', `/conversations/${grupo.conversationId}/messages`, {
    user: ana.id, body: { texto: '   ' }
  })).status, 400);
  assert.equal((await call('POST', '/tasks', {
    user: ana.id,
    body: { titulo: '   ', assignee_group_id: grupo.id, conversation_id: grupo.conversationId }
  })).status, 400);

  // Lo que ya funcionaba: un texto normal se acepta.
  assert.equal((await call('POST', `/conversations/${grupo.conversationId}/messages`, {
    user: ana.id, body: { texto: 'Hola' }
  })).status, 201);
});
