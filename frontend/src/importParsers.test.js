import test from 'node:test';
import assert from 'node:assert';
import { parseLines, parseVcf, contactsToText } from './importParsers.js';

test('lineas con email y telefono', () => {
  const [a, b, c] = parseLines('Ana Lopez, ana@mail.com, +54 9 11 4444-1111\nPedro; pedro@mail.com\nLuz 1144443333');
  assert.deepStrictEqual(a, { nombre: 'Ana Lopez', email: 'ana@mail.com', telefono: '+54 9 11 4444-1111' });
  assert.deepStrictEqual(b, { nombre: 'Pedro', email: 'pedro@mail.com' });
  assert.deepStrictEqual(c, { nombre: 'Luz', telefono: '1144443333' });
});

test('lineas sin email ni telefono se descartan', () => {
  assert.deepStrictEqual(parseLines('hola\n\n'), []);
});

test('vcard con EMAIL y TEL', () => {
  const vcf = 'BEGIN:VCARD\nFN:Ana\nEMAIL;TYPE=HOME:ana@mail.com\nTEL:+5411555\nEND:VCARD\nBEGIN:VCARD\nFN:Sin\nEND:VCARD';
  assert.deepStrictEqual(parseVcf(vcf), [{ nombre: 'Ana', email: 'ana@mail.com', telefono: '+5411555' }]);
});

test('ida y vuelta texto', () => {
  const list = [{ nombre: 'Ana', email: 'a@b.co', telefono: '1144443333' }];
  assert.deepStrictEqual(parseLines(contactsToText(list)), list);
});
