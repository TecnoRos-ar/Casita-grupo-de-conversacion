const repository = require('./groups.repository');

async function requireAdmin(groupId, userId) {
  const group = await repository.getForUser(groupId, userId);
  if (!group) throw Object.assign(new Error('Acceso denegado'), { statusCode: 403 });
  if (group.rol !== 'admin') throw Object.assign(new Error('Se requiere administrador'), { statusCode: 403 });
  return group;
}

module.exports = { requireAdmin, repository };
