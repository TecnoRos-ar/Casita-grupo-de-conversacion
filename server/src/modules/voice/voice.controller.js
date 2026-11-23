const repository = require('./voice.repository');

async function list(request, reply) {
  const result = await repository.list(request.params.groupId, request.user.id);
  if (result === null) return reply.code(403).send({ error: 'Acceso denegado' });
  return result;
}

async function create(request, reply) {
  const result = await repository.create(
    request.params.groupId,
    request.user.id,
    request.body.nombre
  );
  if (!result) return reply.code(403).send({ error: 'Acceso denegado' });
  return reply.code(201).send(result);
}

async function join(request, reply) {
  const result = await repository.join(request.params.id, request.user.id);
  if (!result) return reply.code(403).send({ error: 'Acceso denegado' });
  return result;
}

async function mute(request, reply) {
  const result = await repository.mute(
    request.params.id,
    request.user.id,
    request.body.muted
  );
  if (!result) return reply.code(404).send({ error: 'Participante no encontrado' });
  return result;
}

async function leave(request, reply) {
  const result = await repository.leave(request.params.id, request.user.id);
  if (!result) return reply.code(404).send({ error: 'Participante no encontrado' });
  return reply.code(204).send();
}

module.exports = { list, create, join, mute, leave };
