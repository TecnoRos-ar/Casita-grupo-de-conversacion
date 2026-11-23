const repository = require('./push.repository');

async function subscribe(request, reply) {
  return reply.code(201).send(await repository.subscribe(
    request.user.id,
    request.body
  ));
}

async function unsubscribe(request, reply) {
  const removed = await repository.unsubscribe(request.user.id, request.params.endpoint);
  if (!removed) return reply.code(404).send({ error: 'Suscripcion no encontrada' });
  return reply.code(204).send();
}

module.exports = { subscribe, unsubscribe };
