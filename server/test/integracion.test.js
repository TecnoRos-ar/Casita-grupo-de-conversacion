// Pruebas de integración contra PostgreSQL real. Se omiten si no hay TEST_DATABASE_URL.
//   TEST_DATABASE_URL=postgres://usuario:clave@localhost:5432/casita_test npm test
// La base se vacía al empezar: usar una base solo para pruebas.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const https = require('node:https');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DB = process.env.TEST_DATABASE_URL;
const opts = { skip: DB ? false : 'sin TEST_DATABASE_URL' };

let app, pool, A, B, C, pushServer, pushPedidos = [];

async function api(user, method, url, body) {
  const r = await app.inject({
    method, url,
    headers: { 'content-type': 'application/json', ...(user ? { 'x-user-id': user } : {}) },
    payload: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : null };
}

async function perfil(nombre) {
  const email = `${nombre.toLowerCase()}-${crypto.randomBytes(3).toString('hex')}@casita.invalid`;
  const { rows } = await pool.query('INSERT INTO profiles (nombre, email) VALUES ($1, $2) RETURNING id', [nombre, email]);
  return { id: rows[0].id, email, nombre };
}

// a agrega a b por correo y b acepta: quedan vinculados en las dos libretas.
async function vincular(a, b) {
  await api(a.id, 'POST', '/contacts/import', { contacts: [{ nombre: b.nombre, email: b.email }] });
  const pedidos = (await api(b.id, 'GET', '/contacts/requests')).body;
  const pedido = pedidos.find(p => p.de_email === a.email);
  if (pedido) assert.equal((await api(b.id, 'POST', `/contacts/requests/${pedido.id}/accept`)).status, 200);
}

const directoCon = async (yo, otro) =>
  (await api(yo.id, 'GET', '/conversations')).body.find(c => c.tipo === 'direct' && c.peer_id === otro.id);

// Servicio push falso (HTTPS con certificado propio): guarda lo que le llega.
function levantarServicioPush() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'casita-push-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=localhost', '-days', '1',
    '-keyout', path.join(dir, 'k.pem'), '-out', path.join(dir, 'c.pem')], { stdio: 'ignore' });
  return new Promise(resolve => {
    const srv = https.createServer({ key: fs.readFileSync(path.join(dir, 'k.pem')), cert: fs.readFileSync(path.join(dir, 'c.pem')) },
      (req, res) => {
        const partes = [];
        req.on('data', d => partes.push(d));
        req.on('end', () => {
          pushPedidos.push({ url: req.url, headers: req.headers, cuerpo: Buffer.concat(partes) });
          res.statusCode = req.url.includes('vencida') ? 410 : 201;
          res.end();
        });
      });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

test.before(async () => {
  if (!DB) return;
  process.env.DATABASE_URL = DB;
  process.env.NODE_ENV = 'test';
  process.env.ALLOW_DEV_AUTH = 'true';
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'; // solo para el servicio push falso
  const claves = require('web-push').generateVAPIDKeys();
  process.env.VAPID_PUBLIC_KEY = claves.publicKey;
  process.env.VAPID_PRIVATE_KEY = claves.privateKey;
  process.env.VAPID_SUBJECT = 'mailto:pruebas@casita.invalid';
  pool = require('../src/config/db').pool;
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await require('../src/migrate').migrate();
  app = await require('../src/app')();
  await app.ready();
  pushServer = await levantarServicioPush();
  A = await perfil('Ana'); B = await perfil('Beto'); C = await perfil('Caro');
  await vincular(A, B);
  await vincular(A, C);
});

test.after(async () => {
  if (!DB) return;
  await app.close();
  pushServer.close();
  await pool.end();
});

test('grupos: sacar miembros y salir sin dejar el grupo sin admin (CAS-HAL-14)', opts, async () => {
  const g = (await api(A.id, 'POST', '/groups', { nombre: 'Grupo QA', memberIds: [B.id, C.id] })).body;
  assert.equal(g.miembros, 3);
  let r = await api(B.id, 'DELETE', `/groups/${g.id}/members/${C.id}`);
  assert.equal(r.status, 403, 'un miembro común no saca a otro');
  r = await api(A.id, 'DELETE', `/groups/${g.id}/members/${C.id}`);
  assert.equal(r.status, 204, 'el admin saca a Caro');
  assert.ok(!(await api(C.id, 'GET', '/groups')).body.some(x => x.id === g.id), 'Caro ya no ve el grupo');
  assert.equal((await api(C.id, 'GET', `/conversations/${g.conversation_id}/messages`)).status, 404, 'ni su chat');
  r = await api(A.id, 'DELETE', `/groups/${g.id}/members/${A.id}`);
  assert.equal(r.status, 204, 'la única admin sale');
  const miembros = (await api(B.id, 'GET', `/groups/${g.id}/members`)).body;
  assert.deepEqual(miembros.map(m => [m.id, m.role]), [[B.id, 'admin']], 'Beto pasa a ser admin');
  r = await api(B.id, 'DELETE', `/groups/${g.id}/members/${B.id}`);
  assert.equal(r.status, 204);
  assert.equal((await pool.query('SELECT 1 FROM groups WHERE id = $1', [g.id])).rowCount, 0, 'sin miembros, el grupo se elimina');
  assert.equal((await api(A.id, 'DELETE', `/groups/${g.id}/members/${B.id}`)).status, 404);
});

test('eliminar un contacto corta el chat directo para los dos y vuelve al vincularse (CAS-HAL-29)', opts, async () => {
  const { id: chat } = (await api(A.id, 'POST', `/conversations/direct/${B.id}`)).body;
  assert.equal((await api(A.id, 'POST', `/conversations/${chat}/messages`, { texto: 'hola Beto' })).status, 201);
  const tarea = (await api(A.id, 'POST', '/tasks', { titulo: 'Tarea antes de eliminar', assignee_user_id: B.id })).body;
  assert.ok(await directoCon(A, B) && await directoCon(B, A));

  const contacto = (await api(A.id, 'GET', '/contacts')).body.find(c => c.linked_user_id === B.id);
  assert.equal((await api(A.id, 'DELETE', `/contacts/${contacto.id}`)).status, 204);

  assert.equal(await directoCon(A, B), undefined, 'Ana ya no ve el chat con Beto');
  assert.equal(await directoCon(B, A), undefined, 'Beto ya no ve el chat con Ana');
  assert.equal((await api(B.id, 'GET', `/conversations/${chat}/messages`)).status, 404, 'ni puede leerlo');
  const escribir = await api(B.id, 'POST', `/conversations/${chat}/messages`, { texto: 'sigo acá' });
  assert.equal(escribir.status, 403);
  assert.match(escribir.body.error, /contactos/);
  assert.equal((await api(A.id, 'POST', '/tasks', { titulo: 'Nueva', assignee_user_id: B.id })).status, 403, 'no se delegan tareas nuevas');

  // Pregunta de QA: la tarea directa ya creada se puede terminar (sin aviso en el chat) y no se puede recordar.
  assert.equal((await api(A.id, 'POST', `/tasks/${tarea.id}/remind`)).status, 403);
  assert.equal((await api(B.id, 'PATCH', `/tasks/${tarea.id}/status`, { estado: 'done' })).status, 200);

  await vincular(A, B);
  const vuelve = await directoCon(B, A);
  assert.ok(vuelve, 'al vincularse de nuevo el chat vuelve');
  const mensajes = (await api(B.id, 'GET', `/conversations/${vuelve.id}/messages`)).body;
  assert.ok(mensajes.some(m => m.texto === 'hola Beto'), 'con los mensajes de antes');
});

test('push: suscribirse, recibir mensajes y tareas cifrados, y darse de baja (CAS-HAL-31, CAS-HAL-20)', opts, async () => {
  assert.ok((await api(null, 'GET', '/push/key')).body.publicKey, 'el servidor publica su clave VAPID');
  const base = `https://127.0.0.1:${pushServer.address().port}`;
  const navegador = crypto.createECDH('prime256v1');
  navegador.generateKeys();
  const sub = endpoint => ({
    endpoint, keys: { p256dh: navegador.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') }
  });

  assert.equal((await api(B.id, 'POST', '/push/subscriptions', { endpoint: 'http://inseguro', keys: {} })).status, 400);
  assert.equal((await api(null, 'POST', '/push/subscriptions', sub(`${base}/beto`))).status, 401);
  assert.equal((await api(B.id, 'POST', '/push/subscriptions', sub(`${base}/beto`))).status, 201);
  assert.equal((await api(B.id, 'POST', '/push/subscriptions', sub(`${base}/vencida`))).status, 201);

  pushPedidos = [];
  const { id: chat } = (await api(A.id, 'POST', `/conversations/direct/${B.id}`)).body;
  await api(A.id, 'POST', `/conversations/${chat}/messages`, { texto: 'te aviso por push' });
  await api(A.id, 'POST', '/tasks', { titulo: 'Comprar pan', assignee_user_id: B.id });
  for (let i = 0; i < 50 && pushPedidos.filter(p => p.url === '/beto').length < 2; i++) await new Promise(r => setTimeout(r, 100));
  const aBeto = pushPedidos.filter(p => p.url === '/beto');
  assert.equal(aBeto.length, 2, 'llegan el mensaje y la tarea');
  for (const p of aBeto) {
    assert.equal(p.headers['content-encoding'], 'aes128gcm', 'el contenido va cifrado');
    assert.match(p.headers.authorization, /^vapid t=/, 'firmado con la clave VAPID');
    assert.ok(!p.cuerpo.toString('latin1').includes('Comprar pan'), 'el texto no viaja en claro');
  }
  await new Promise(r => setTimeout(r, 200));
  assert.equal((await pool.query("SELECT 1 FROM push_subscriptions WHERE endpoint LIKE '%vencida'")).rowCount, 0,
    'una suscripción vencida (410) se borra');
  assert.ok(!pushPedidos.some(p => p.url === '/ana'), 'quien escribe no se notifica a sí misma');

  // El mismo dispositivo pasa a otra cuenta: la anterior no la puede borrar (CAS-HAL-20).
  assert.equal((await api(C.id, 'POST', '/push/subscriptions', sub(`${base}/beto`))).status, 201);
  assert.equal((await api(B.id, 'DELETE', '/push/subscriptions', { endpoint: `${base}/beto` })).status, 204);
  assert.equal((await pool.query("SELECT user_id FROM push_subscriptions WHERE endpoint LIKE '%/beto'")).rows[0].user_id, C.id);
  assert.equal((await api(C.id, 'DELETE', '/push/subscriptions', { endpoint: `${base}/beto` })).status, 204);
  assert.equal((await pool.query("SELECT 1 FROM push_subscriptions WHERE endpoint LIKE '%/beto'")).rowCount, 0);
});

test('la foto de perfil solo acepta direcciones https (VC-AUT-12)', opts, async () => {
  for (const mala of ['javascript:alert(1)', 'data:text/html,hola', 'http://ejemplo.com/a.png']) {
    assert.equal((await api(A.id, 'PATCH', '/me', { avatar_url: mala })).status, 400, mala);
  }
  const r = await api(A.id, 'PATCH', '/me', { avatar_url: 'https://ejemplo.com/a.png' });
  assert.equal(r.status, 200);
  assert.equal(r.body.avatar_url, 'https://ejemplo.com/a.png');
});
