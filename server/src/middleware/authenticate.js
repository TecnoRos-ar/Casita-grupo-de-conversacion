async function authenticate(request, reply) {
  if (process.env.NODE_ENV === 'production') {
    return reply.code(501).send({ error: 'Login real pendiente de configurar' });
  }

  const userId = request.headers['x-user-id'];
  if (!userId) {
    return reply.code(401).send({ error: 'Falta el encabezado x-user-id' });
  }

  request.user = { id: userId };
}

module.exports = authenticate;
