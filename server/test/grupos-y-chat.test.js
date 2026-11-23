// CAS-HAL-04, 10, 14 y 19: chats directos, marcado de leido, administradores y canales de voz.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start, stop, call, profile, group } = require('./helpers');

before(start);
after(stop);

test('CAS-HAL-04: un chat directo dice con quien es, y no se abre con uno mismo', async () => {
  const ana = await profile('Ana');
  const beto = await profile('Beto');
  const directo = await call('POST', `/conversations/direct/${beto.id}`, { user: ana.id });
  assert.equal(directo.status, 201);

  const deAna = (await call('GET', '/conversations', { user: ana.id })).body.find(item => item.id === directo.body.id);
  assert.equal(deAna.other_user_id, beto.id);
  assert.equal(deAna.other_nombre, 'Beto');
  const deBeto = (await call('GET', '/conversations', { user: beto.id })).body.find(item => item.id === directo.body.id);
  assert.equal(deBeto.other_nombre, 'Ana');

  assert.equal((await call('POST', `/conversations/direct/${ana.id}`, { user: ana.id })).status, 400);
  // Lo que ya funcionaba: repetir el pedido devuelve la misma conversacion.
  assert.equal((await call('POST', `/conversations/direct/${ana.id}`, { user: beto.id })).body.id, directo.body.id);
});

test('CAS-HAL-10: solo un miembro marca como leido el chat de un grupo', async () => {
  const ana = await profile('Ana');
  const dani = await profile('Dani');
  const grupo = await group(ana);
  assert.equal((await call('POST', `/conversations/${grupo.conversationId}/read`, { user: dani.id })).status, 404);
  assert.equal((await call('POST', `/conversations/${grupo.conversationId}/read`, { user: ana.id })).status, 200);
});

test('CAS-HAL-14: el grupo no queda sin administrador y un miembro puede salir', async () => {
  const ana = await profile('Ana');
  const beto = await profile('Beto');
  const caro = await profile('Caro');
  const grupo = await group(ana, [beto, caro]);

  const unicaAdmin = await call('DELETE', `/groups/${grupo.id}/members/${ana.id}`, { user: ana.id });
  assert.equal(unicaAdmin.status, 409);
  assert.match(unicaAdmin.body.error, /administrador/i);
  // Tampoco deja de serlo al volver a agregarse como miembro.
  assert.equal((await call('POST', `/groups/${grupo.id}/members`, { user: ana.id, body: { user_id: ana.id } })).status, 409);
  assert.equal((await call('POST', `/groups/${grupo.id}/members`, { user: ana.id, body: { user_id: caro.id } })).status, 201);

  assert.equal((await call('DELETE', `/groups/${grupo.id}/members/${caro.id}`, { user: beto.id })).status, 403);
  assert.equal((await call('DELETE', `/groups/${grupo.id}/members/${beto.id}`, { user: beto.id })).status, 204);
  assert.equal((await call('DELETE', `/groups/${grupo.id}/members/${caro.id}`, { user: ana.id })).status, 204);

  // Con otro administrador, la primera puede salir.
  await call('POST', `/groups/${grupo.id}/members`, { user: ana.id, body: { user_id: beto.id, rol: 'admin' } });
  assert.equal((await call('DELETE', `/groups/${grupo.id}/members/${ana.id}`, { user: ana.id })).status, 204);
});

test('CAS-HAL-19: un grupo nuevo tiene su canal de voz y quien sale del grupo sale del canal', async () => {
  const ana = await profile('Ana');
  const beto = await profile('Beto');
  const grupo = await group(ana, [beto]);

  const canales = await call('GET', `/groups/${grupo.id}/voice`, { user: ana.id });
  assert.equal(canales.body.length, 1);
  assert.equal(canales.body[0].nombre, 'Sala general');

  await call('POST', `/voice/${canales.body[0].id}/join`, { user: beto.id });
  await call('DELETE', `/groups/${grupo.id}/members/${beto.id}`, { user: ana.id });
  const despues = await call('GET', `/groups/${grupo.id}/voice`, { user: ana.id });
  assert.deepEqual(despues.body[0].participants, []);
});
