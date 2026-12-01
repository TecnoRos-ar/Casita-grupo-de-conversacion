const test = require('node:test');
const assert = require('node:assert');
const { newToken, hashToken, normalizeEmail, cookieOptions, checkGooglePayload } = require('./session');

const CLIENT = 'cliente-123.apps.googleusercontent.com';
const good = (over = {}) => ({
  aud: CLIENT, iss: 'https://accounts.google.com', exp: String(Math.floor(Date.now() / 1000) + 600),
  sub: '1099', email: 'Ana@Gmail.com', email_verified: 'true', name: 'Ana Lopez', ...over
});

test('los tokens son largos, distintos y el hash es estable', () => {
  const a = newToken(), b = newToken();
  assert.notStrictEqual(a, b);
  assert.ok(a.length >= 43);
  assert.strictEqual(hashToken(a), hashToken(a));
  assert.notStrictEqual(hashToken(a), a);
  assert.match(hashToken(a), /^[0-9a-f]{64}$/);
});

test('normalizeEmail pasa a minusculas y rechaza invalidos', () => {
  assert.strictEqual(normalizeEmail('  Ana@Mail.COM '), 'ana@mail.com');
  for (const bad of ['', 'ana', 'ana@', '@mail.com', 'a b@mail.com', null, 42]) assert.strictEqual(normalizeEmail(bad), null);
  assert.strictEqual(normalizeEmail('a@b.co'.padEnd(300, 'x')), null);
});

test('la cookie es httpOnly, sameSite lax y secure solo en produccion', () => {
  const prod = cookieOptions({ isProd: true, days: 30 });
  assert.deepStrictEqual([prod.httpOnly, prod.sameSite, prod.secure, prod.maxAge], [true, 'lax', true, 2592000]);
  assert.strictEqual(cookieOptions({ isProd: false, days: 1 }).secure, false);
});

test('Google: acepta un token valido y normaliza el email', () => {
  const r = checkGooglePayload(good(), CLIENT);
  assert.deepStrictEqual([r.sub, r.email, r.nombre], ['1099', 'ana@gmail.com', 'Ana Lopez']);
});

test('Google: rechaza audiencia, emisor, vencimiento y email sin verificar', () => {
  assert.throws(() => checkGooglePayload(good({ aud: 'otra-app' }), CLIENT), /esta aplicacion/);
  assert.throws(() => checkGooglePayload(good({ iss: 'https://evil.com' }), CLIENT), /Emisor/);
  assert.throws(() => checkGooglePayload(good({ exp: '1' }), CLIENT), /vencio/);
  assert.throws(() => checkGooglePayload(good({ email_verified: 'false' }), CLIENT), /verificado/);
  assert.throws(() => checkGooglePayload(good({ sub: '' }), CLIENT), /identificador/);
  assert.throws(() => checkGooglePayload(good(), ''), /configurado/);
});
