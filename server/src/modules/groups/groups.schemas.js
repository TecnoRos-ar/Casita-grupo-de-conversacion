module.exports = {
  create: {
    body: {
      type: 'object',
      required: ['nombre'],
      properties: {
        nombre: { type: 'string', minLength: 1, pattern: '\\S' },
        emoji: { type: 'string' },
        color: { type: 'string' }
      }
    }
  },
  member: {
    body: {
      type: 'object',
      required: ['user_id'],
      properties: {
        user_id: { type: 'string', format: 'uuid' },
        rol: { type: 'string', enum: ['admin', 'member'] }
      }
    }
  }
};
