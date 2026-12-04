const repository = require('./contacts.repository');
const profiles = require('../profiles/profiles.repository');

function normalizePhone(phone) {
  return String(phone || '').replace(/\D/g, '') || null;
}

async function importContacts(ownerId, contacts) {
  const imported = [];
  for (const item of contacts) {
    const phone = normalizePhone(item.telefono);
    if (!phone) continue;
    const profile = await profiles.findByPhone(phone);
    imported.push(await repository.upsert(ownerId, {
      nombre: item.nombre || item.name || phone,
      telefono: item.telefono,
      telefono_normalizado: phone,
      linked_user_id: profile?.id || null,
      estado: profile ? 'linked' : 'pending'
    }));
  }
  return { contacts: imported, skipped: contacts.length - imported.length };
}

async function linkPending(phone, userId) {
  if (!phone) return;
  await repository.linkPending(phone, userId);
}

module.exports = {
  importContacts,
  linkPending,
  list: repository.list,
  remove: repository.remove
};
