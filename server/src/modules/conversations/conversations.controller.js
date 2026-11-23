const repository = require('./conversations.repository');

async function list(request) {
  return repository.listForUser(request.user.id);
}

async function createDirect(request, reply) {
  if (request.params.userId.toLowerCase() === request.user.id.toLowerCase()) {
    return reply.code(400).send({ error: 'No se puede abrir un chat con uno mismo' });
  }
  return reply.code(201).send(await repository.createDirect(
    request.user.id,
    request.params.userId
  ));
}

async function getMessages(request, reply) {
  if (!await repository.canAccess(request.params.id, request.user.id)) {
    return reply.code(404).send({ error: 'Conversacion no encontrada' });
  }
  return repository.messages(request.params.id);
}

async function send(request, reply) {
  if (!await repository.canAccess(request.params.id, request.user.id)) {
    return reply.code(404).send({ error: 'Conversacion no encontrada' });
  }
  return reply.code(201).send(await repository.send(
    request.params.id,
    request.user.id,
    request.body
  ));
}

async function read(request, reply) {
  if (!await repository.canAccess(request.params.id, request.user.id)) {
    return reply.code(404).send({ error: 'Conversacion no encontrada' });
  }
  await repository.markRead(request.params.id, request.user.id);
  return { ok: true };
}

module.exports = { list, createDirect, getMessages, send, read };
