module.exports = {
  create: {
    body: {
      type: 'object',
      required: ['titulo', 'conversation_id'],
      properties: {
        titulo: { type: 'string', minLength: 1, pattern: '\\S' },
        detalle: { type: 'string' },
        assignee_user_id: { type: 'string', format: 'uuid' },
        assignee_group_id: { type: 'string', format: 'uuid' },
        conversation_id: { type: 'string', format: 'uuid' },
        due_date: { type: 'string', format: 'date' }
      }
    }
  },
  status: {
    body: {
      type: 'object',
      required: ['estado'],
      properties: {
        estado: { type: 'string', enum: ['pending', 'in_progress', 'done'] }
      }
    }
  }
};
