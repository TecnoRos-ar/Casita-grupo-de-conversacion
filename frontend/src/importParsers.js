// Lectura de contactos pegados como texto o exportados del telefono (.vcf / .csv).
// Todas devuelven [{ nombre, email?, telefono? }]. Los contactos se vinculan por EMAIL
// (el telefono es solo un dato); la validacion final la hace el servidor.

const EMAIL_RE = /[^\s,;<>"']+@[^\s,;<>"']+\.[^\s,;<>"']+/;
const PHONE_RE = /(\+?\d[\d\s\-().]{6,})/;

// Una persona por linea: "Ana Lopez, ana@mail.com, +54 9 11 4444-1111", "Pedro; pedro@mail.com", "Luz 1144443333".
export function parseLines(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      const email = line.match(EMAIL_RE)?.[0] || '';
      const rest = email ? line.replace(email, ' ') : line;
      const phone = rest.match(PHONE_RE)?.[1].trim() || '';
      if (!email && !phone) return null;
      const nombre = rest
        .replace(phone, '')
        .replace(/["'<>]/g, '')
        .replace(/[,;\t]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const out = { nombre: nombre || email || phone };
      if (email) out.email = email;
      if (phone) out.telefono = phone;
      return out;
    })
    .filter(Boolean);
}

// vCard (.vcf): toma FN (o N), el primer EMAIL y el primer TEL de cada tarjeta.
export function parseVcf(text) {
  return String(text || '')
    .split(/END:VCARD/i)
    .map(card => {
      const unfolded = card.replace(/\r?\n[ \t]/g, '');
      const fn = unfolded.match(/^FN[^:\r\n]*:(.+)$/im)?.[1];
      const n = unfolded.match(/^N[^:\r\n]*:(.+)$/im)?.[1];
      const email = unfolded.match(/^EMAIL[^:\r\n]*:(.+)$/im)?.[1]?.trim() || '';
      const tel = unfolded.match(/^TEL[^:\r\n]*:(.+)$/im)?.[1]?.replace(/^tel:/i, '').trim() || '';
      if (!email && !tel) return null;
      const nombre = (fn || (n ? n.split(';').filter(Boolean).reverse().join(' ') : '') || email || tel).trim();
      const out = { nombre };
      if (email) out.email = email;
      if (tel) out.telefono = tel;
      return out;
    })
    .filter(Boolean);
}

export function parseContactsFile(text) {
  return /BEGIN:VCARD/i.test(text) ? parseVcf(text) : parseLines(text);
}

export function contactsToText(list) {
  return list.map(c => [c.nombre, c.email, c.telefono].filter(Boolean).join(', ')).join('\n');
}
