const repository = require('./profiles.repository');

function normalizePhone(phone) {
  if (!phone) return null;
  return String(phone).replace(/\D/g, '') || null;
}

module.exports = {
  normalizePhone,
  create: data => repository.create({
    ...data,
    telefono_normalizado: normalizePhone(data.telefono)
  }),
  me: id => repository.findById(id),
  get: id => repository.findById(id),
  update: (id, data) => repository.update(id, {
    ...data,
    telefono_normalizado: normalizePhone(data.telefono)
  })
};
