const service = require('./contacts.service');

async function importContacts(request, reply) {
  const result = await service.importContacts(request.user.id, request.body.contacts);
  return reply.code(201).send({
    imported: result.contacts.length,
    skipped: result.skipped,
    contacts: result.contacts
  });
}

async function list(request) {
  return service.list(request.user.id);
}

async function remove(request, reply) {
  const removed = await service.remove(request.user.id, request.params.id);
  if (!removed) return reply.code(404).send({ error: 'Contacto no encontrado' });
  return reply.code(204).send();
}

module.exports = { importContacts, list, remove };
