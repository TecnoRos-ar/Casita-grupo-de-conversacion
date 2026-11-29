module.exports = {
  channel: {
    body: {
      type: 'object',
      required: ['nombre'],
      properties: { nombre: { type: 'string', minLength: 1, pattern: '\\S' } }
    }
  },
  mute: {
    body: {
      type: 'object',
      required: ['muted'],
      properties: { muted: { type: 'boolean' } }
    }
  }
};
