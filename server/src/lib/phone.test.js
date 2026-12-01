const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizePhone } = require('./phone');

test('el mismo celular argentino da la misma clave en distintos formatos', () => {
  const esperado = '1155551001';
  for (const raw of [
    '+54 9 11 5555-1001',
    '+54 11 5555-1001',
    '549 11 5555 1001',
    '011 5555-1001',
    '11 5555-1001',
    '1155551001',
    '(011) 15 5555-1001',
    '0054 9 11 5555-1001'
  ]) {
    assert.equal(normalizePhone(raw), esperado, raw);
  }
});

test('codigos de area de 3 digitos (Cordoba)', () => {
  assert.equal(normalizePhone('+54 9 351 555-2222'), '3515552222');
  assert.equal(normalizePhone('0351 15 555-2222'), '3515552222');
});

test('numeros invalidos devuelven null', () => {
  assert.equal(normalizePhone(''), null);
  assert.equal(normalizePhone(null), null);
  assert.equal(normalizePhone(undefined), null);
  assert.equal(normalizePhone('abc'), null);
  assert.equal(normalizePhone('12345'), null);
});

test('numeros de otros paises conservan sus digitos', () => {
  assert.equal(normalizePhone('+34 612 345 678'), '34612345678');
});
