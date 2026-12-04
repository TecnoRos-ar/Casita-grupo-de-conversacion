const repository = require('./profiles.repository');

function normalizePhone(phone) {
  if (!phone) return null;
  return String(phone).replace(/\D/g, '') || null;
}

async function create(data) {
  const phone = normalizePhone(data.telefono);
  const profile = await repository.create({
    ...data,
    telefono_normalizado: phone
  });
  await require('../contacts/contacts.service').linkPending(phone, profile.id);
  return profile;
}

module.exports = {
  normalizePhone,
  create,
  me: id => repository.findById(id),
  get: id => repository.findById(id),
  update: (id, data) => repository.update(id, {
    ...data,
    telefono_normalizado: normalizePhone(data.telefono)
  })
};
