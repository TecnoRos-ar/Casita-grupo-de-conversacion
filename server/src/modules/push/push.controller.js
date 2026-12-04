const repository = require('./push.repository');

async function subscribe(request, reply) {
  const subscription = await repository.subscribe(
    request.user.id,
    request.body
  );
  if (!subscription) {
    return reply.code(409).send({ error: 'La suscripción ya pertenece a otro usuario' });
  }
  return reply.code(201).send(subscription);
}

async function unsubscribe(request, reply) {
  const removed = await repository.unsubscribe(request.user.id, request.params.endpoint);
  if (!removed) return reply.code(404).send({ error: 'Suscripcion no encontrada' });
  return reply.code(204).send();
}

module.exports = { subscribe, unsubscribe };
