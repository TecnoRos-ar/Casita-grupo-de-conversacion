const repository = require('./tasks.repository');

async function create(request, reply) {
  if (!request.body.assignee_user_id && !request.body.assignee_group_id) {
    return reply.code(400).send({ error: 'Debe indicar persona o grupo' });
  }
  if (request.body.assignee_user_id && request.body.assignee_group_id) {
    return reply.code(400).send({ error: 'Indique solo un destinatario' });
  }
  if (!await repository.canAssign({ ...request.body, created_by: request.user.id })) {
    return reply.code(400).send({ error: 'La tarea debe asignarse en una conversación compartida con el destinatario' });
  }
  return reply.code(201).send(await repository.create({
    ...request.body,
    created_by: request.user.id
  }));
}

async function list(request) {
  return repository.listForUser(request.user.id);
}

async function take(request, reply) {
  const task = await repository.take(request.params.id, request.user.id);
  if (!task) return reply.code(404).send({ error: 'Tarea no disponible' });
  return task;
}

async function updateStatus(request, reply) {
  const task = await repository.updateStatus(
    request.params.id,
    request.user.id,
    request.body.estado
  );
  if (!task) return reply.code(404).send({ error: 'Tarea no encontrada' });
  return task;
}

async function remind(request, reply) {
  const task = await repository.remind(request.params.id, request.user.id);
  if (!task) return reply.code(404).send({ error: 'Tarea no encontrada' });
  return reply.send({ reminded: true });
}

module.exports = { create, list, take, updateStatus, remind };
