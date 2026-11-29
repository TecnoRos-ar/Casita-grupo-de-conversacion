// Normaliza un telefono a una clave comparable para vincular contactos con cuentas.
// Pensado para Argentina (+54): "+54 9 11 5555-1001", "011 5555-1001" y
// "11 5555-1001" dan todos la misma clave "1155551001".
// Numeros de otros paises se comparan por sus digitos completos.
// Devuelve null si no parece un telefono (menos de 7 digitos).
function normalizePhone(raw) {
  if (raw == null) return null;
  let d = String(raw).replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);          // prefijo internacional 00
  if (d.startsWith('54')) {
    d = d.slice(2);
    if (d.startsWith('9') && d.length === 11) d = d.slice(1); // el 9 de movil
  }
  if (d.startsWith('0')) d = d.slice(1);           // 0 troncal: 011..., 0351...
  // Formato antiguo de celular: codigo de area + 15 + numero
  if (d.length === 12) {
    if (d.slice(2, 4) === '15') d = d.slice(0, 2) + d.slice(4);
    else if (d.slice(3, 5) === '15') d = d.slice(0, 3) + d.slice(5);
  }
  return d.length >= 7 ? d : null;
}

module.exports = { normalizePhone };
