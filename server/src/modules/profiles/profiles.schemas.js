module.exports = {
  profile: {
    body: {
      type: 'object',
      required: ['nombre'],
      properties: {
        nombre: { type: 'string', minLength: 1, pattern: '\\S' },
        telefono: { type: 'string' },
        color: { type: 'string' },
        avatar: { type: 'string' }
      }
    }
  }
};
