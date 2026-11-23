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
              nombre: { type: 'string' },
              name: { type: 'string' },
              telefono: { type: 'string', minLength: 1 }
            }
          }
        }
      }
    }
  }
};
