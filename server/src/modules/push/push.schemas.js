module.exports = {
  subscribe: {
    body: {
      type: 'object',
      required: ['endpoint', 'keys'],
      properties: {
        endpoint: { type: 'string', minLength: 1 },
        keys: {
          type: 'object',
          required: ['p256dh', 'auth'],
          properties: {
            p256dh: { type: 'string' },
            auth: { type: 'string' }
          }
        }
      }
    }
  }
};
