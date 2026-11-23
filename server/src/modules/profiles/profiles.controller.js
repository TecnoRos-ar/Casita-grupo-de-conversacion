const service = require('./profiles.service');

async function create(request, reply) {
  return reply.code(201).send(await service.create(request.body));
}

async function me(request, reply) {
  const profile = await service.me(request.user.id);
  if (!profile) return reply.code(404).send({ error: 'Perfil no encontrado' });
  return profile;
}

async function get(request, reply) {
  const profile = await service.get(request.params.id);
  if (!profile) return reply.code(404).send({ error: 'Perfil no encontrado' });
  return profile;
}

async function update(request, reply) {
  const profile = await service.update(request.user.id, request.body);
  if (!profile) return reply.code(404).send({ error: 'Perfil no encontrado' });
  return profile;
}

module.exports = { create, me, get, update };
