module.exports = {
  message: {
    body: {
      type: 'object',
      required: ['texto'],
      properties: {
        texto: { type: 'string', minLength: 1, pattern: '\\S' },
        task_id: { type: 'string', format: 'uuid' }
      }
    }
  }
};
