module.exports = {
  import: {
    body: {
      type: 'object',
      required: ['contacts'],
      properties: {
        contacts: {
          type: 'array',
          items: {
            type: 'object',
            required: ['telefono'],
            properties: {
              nombre: { type: 'string', pattern: '\\S' },
              name: { type: 'string', pattern: '\\S' },
              telefono: { type: 'string', minLength: 1 }
            }
          }
        }
      }
    }
  }
};
