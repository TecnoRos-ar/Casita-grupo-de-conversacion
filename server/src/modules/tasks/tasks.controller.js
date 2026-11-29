const repository = require('./tasks.repository');
const conversations = require('../conversations/conversations.repository');

async function create(request, reply) {
  if (!request.body.assignee_user_id && !request.body.assignee_group_id) {
    return reply.code(400).send({ error: 'Debe indicar persona o grupo' });
  }
  if (request.body.assignee_user_id && request.body.assignee_group_id) {
    return reply.code(400).send({ error: 'Indique solo un destinatario' });
  }
  // El aviso va a un chat de quien delega, y quien recibe la tarea tiene que poder verlo.
  const { assignee_user_id: person, assignee_group_id: group, conversation_id: chat } = request.body;
  const conversation = await conversations.canAccess(chat, request.user.id);
  const allowed = conversation && (group
    ? conversation.group_id === group
    : await conversations.canAccess(chat, person));
  if (!allowed) {
    return reply.code(403).send({ error: 'No se puede delegar una tarea en ese chat' });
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
