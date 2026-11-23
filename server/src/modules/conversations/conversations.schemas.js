module.exports = {
  message: {
    body: {
      type: 'object',
      required: ['texto'],
      properties: {
        texto: { type: 'string', minLength: 1 },
        task_id: { type: 'string', format: 'uuid' }
      }
    }
  }
};
