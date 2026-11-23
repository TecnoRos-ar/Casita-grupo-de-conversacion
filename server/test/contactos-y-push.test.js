// CAS-HAL-11, 13, 20 y 21: vinculo de contactos, lineas rechazadas, suscripciones push y datos de ejemplo.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { start, stop, phone, call, profile } = require('./helpers');

before(start);
after(stop);

test('CAS-HAL-11: un contacto se vincula cuando la persona crea su cuenta despues', async () => {
  const ana = await profile('Ana');
  const telefono = phone();
  await call('POST', '/contacts/import', { user: ana.id, body: { contacts: [{ nombre: 'Futuro', telefono }] } });

  const nuevo = await call('POST', '/profiles', { body: { nombre: 'Futuro', telefono } });
  const contacto = (await call('GET', '/contacts', { user: ana.id })).body.find(item => item.nombre === 'Futuro');
  assert.equal(contacto.linked_user_id, nuevo.body.id);
  assert.equal(contacto.estado, 'linked');
});

test('CAS-HAL-11: tambien se vincula cuando la persona agrega el telefono a su perfil', async () => {
  const ana = await profile('Ana');
  const telefono = phone();
  await call('POST', '/contacts/import', { user: ana.id, body: { contacts: [{ nombre: 'Sin numero', telefono }] } });
  const sinNumero = await call('POST', '/profiles', { body: { nombre: 'Sin numero' } });
  await call('PATCH', '/me', { user: sinNumero.body.id, body: { nombre: 'Sin numero', telefono } });

  const contacto = (await call('GET', '/contacts', { user: ana.id })).body[0];
  assert.equal(contacto.linked_user_id, sinNumero.body.id);
});

test('CAS-HAL-13: la importacion informa las lineas que no se importaron', async () => {
  const ana = await profile('Ana');
  const beto = await profile('Beto');
  const respuesta = await call('POST', '/contacts/import', {
    user: ana.id,
    body: { contacts: [
      { nombre: 'Beto', telefono: beto.telefono },
      { nombre: 'Sin numero', telefono: 'abc' },
      { nombre: 'Yo', telefono: ana.telefono }
    ] }
  });
  assert.equal(respuesta.status, 201);
  assert.equal(respuesta.body.imported, 1);
  assert.equal(respuesta.body.contacts[0].linked_user_id, beto.id);
  assert.deepEqual(respuesta.body.skipped, [
    { telefono: 'abc', motivo: 'El telefono no tiene numeros' },
    { telefono: ana.telefono, motivo: 'Es tu propio numero' }
  ]);
  assert.equal((await call('GET', '/contacts', { user: ana.id })).body.length, 1);
});

test('CAS-HAL-20: una suscripcion push no pasa a otro usuario', async () => {
  const ana = await profile('Ana');
  const beto = await profile('Beto');
  const endpoint = `https://push.example/prueba/${Date.now()}-${Math.random()}`;
  const body = { endpoint, keys: { p256dh: 'clave', auth: 'dato' } };

  assert.equal((await call('POST', '/push/subscriptions', { user: ana.id, body })).status, 201);
  assert.equal((await call('POST', '/push/subscriptions', { user: beto.id, body })).status, 409);
  // La duena puede renovarla y darla de baja.
  assert.equal((await call('POST', '/push/subscriptions', { user: ana.id, body })).status, 201);
  const baja = await call('DELETE', `/push/subscriptions/${encodeURIComponent(endpoint)}`, { user: ana.id });
  assert.equal(baja.status, 204);
});

test('CAS-HAL-21: el arranque no pisa los datos de ejemplo ya cargados; `npm run seed` si', async () => {
  const sofia = '10000000-0000-4000-8000-000000000001';
  const seed = env => execFileSync(process.execPath, [path.join(__dirname, '..', 'src', 'seed.js')], {
    env: { ...process.env, ...env }, stdio: 'pipe'
  });
  seed({});
  await call('PATCH', '/me', { user: sofia, body: { nombre: 'Sofia cambiada' } });

  seed({ SEED_ONLY_IF_EMPTY: '1' });
  assert.equal((await call('GET', '/me', { user: sofia })).body.nombre, 'Sofia cambiada');

  seed({});
  assert.equal((await call('GET', '/me', { user: sofia })).body.nombre, 'Sofia Martinez');
});
