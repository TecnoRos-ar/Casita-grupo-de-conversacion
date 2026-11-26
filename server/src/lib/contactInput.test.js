const test = require('node:test');
const assert = require('node:assert');
const { parseContactItem } = require('./contactInput');

test('email: se normaliza a minusculas y el telefono queda informativo', () => {
  const c = parseContactItem({ nombre: ' Ana ', email: 'ANA@Mail.com', telefono: '+54 9 11 5555-1234' });
  assert.strictEqual(c.email, 'ana@mail.com');
  assert.strictEqual(c.nombre, 'Ana');
  assert.ok(c.telefono);
});

test('solo telefono valido: se acepta sin email', () => {
  const c = parseContactItem({ nombre: 'Beto', telefono: '+54 9 11 5555-1234' });
  assert.strictEqual(c.email, null);
  assert.ok(c.norm);
});

test('sin email ni telefono valido: null', () => {
  assert.strictEqual(parseContactItem({ nombre: 'X' }), null);
  assert.strictEqual(parseContactItem({ nombre: 'X', email: 'no-es-email', telefono: 'abc' }), null);
  assert.strictEqual(parseContactItem(null), null);
});

test('sin nombre usa el email', () => {
  assert.strictEqual(parseContactItem({ email: 'a@b.co' }).nombre, 'a@b.co');
});
