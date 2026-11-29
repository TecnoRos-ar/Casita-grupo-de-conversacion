const service = require('./groups.service');
const repository = service.repository;

async function create(request, reply) {
  const group = await repository.create({
    ...request.body,
    created_by: request.user.id
  });
  return reply.code(201).send(group);
}

async function list(request) {
  return repository.listForUser(request.user.id);
}

async function get(request, reply) {
  const group = await repository.getForUser(request.params.id, request.user.id);
  if (!group) return reply.code(404).send({ error: 'Grupo no encontrado' });
  return { ...group, members: await repository.members(request.params.id) };
}

async function addMember(request, reply) {
  await service.requireAdmin(request.params.id, request.user.id);
  const member = await repository.addMember(
    request.params.id,
    request.body.user_id,
    request.body.rol || 'member'
  );
  if (member === 'last_admin') {
    return reply.code(409).send({ error: 'El grupo no puede quedar sin administrador' });
  }
  return reply.code(201).send(member);
}

async function removeMember(request, reply) {
  // Cada miembro puede salir por su cuenta; sacar a otro requiere ser administrador.
  if (request.params.userId.toLowerCase() !== request.user.id.toLowerCase()) {
    await service.requireAdmin(request.params.id, request.user.id);
  }
  const removed = await repository.removeMember(request.params.id, request.params.userId);
  if (removed === 'last_admin') {
    return reply.code(409).send({ error: 'El grupo no puede quedar sin administrador' });
  }
  if (!removed) return reply.code(404).send({ error: 'Miembro no encontrado' });
  return reply.code(204).send();
}

module.exports = { create, list, get, addMember, removeMember };
