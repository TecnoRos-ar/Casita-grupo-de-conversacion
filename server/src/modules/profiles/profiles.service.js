const repository = require('./profiles.repository');

function normalizePhone(phone) {
  if (!phone) return null;
  return String(phone).replace(/\D/g, '') || null;
}

async function linkContacts(profile) {
  if (profile?.telefono_normalizado) {
    await repository.linkContacts(profile.id, profile.telefono_normalizado);
  }
  return profile;
}

module.exports = {
  normalizePhone,
  create: async data => linkContacts(await repository.create({
    ...data,
    telefono_normalizado: normalizePhone(data.telefono)
  })),
  me: id => repository.findById(id),
  get: id => repository.findById(id),
  update: async (id, data) => linkContacts(await repository.update(id, {
    ...data,
    telefono_normalizado: normalizePhone(data.telefono)
  }))
};
