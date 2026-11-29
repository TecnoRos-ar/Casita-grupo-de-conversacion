const repository = require('./contacts.repository');
const profiles = require('../profiles/profiles.repository');

function normalizePhone(phone) {
  return String(phone || '').replace(/\D/g, '') || null;
}

async function importContacts(ownerId, contacts) {
  const owner = await profiles.findById(ownerId);
  const imported = [];
  const skipped = [];
  for (const item of contacts) {
    const phone = normalizePhone(item.telefono);
    const motivo = !phone ? 'El telefono no tiene numeros'
      : phone === owner?.telefono_normalizado ? 'Es tu propio numero'
        : null;
    if (motivo) {
      skipped.push({ telefono: item.telefono, motivo });
      continue;
    }
    const profile = await profiles.findByPhone(phone);
    imported.push(await repository.upsert(ownerId, {
      nombre: item.nombre || item.name || phone,
      telefono: item.telefono,
      telefono_normalizado: phone,
      linked_user_id: profile?.id || null,
      estado: profile ? 'linked' : 'pending'
    }));
  }
  return { contacts: imported, skipped };
}

module.exports = {
  importContacts,
  list: repository.list,
  remove: repository.remove
};
