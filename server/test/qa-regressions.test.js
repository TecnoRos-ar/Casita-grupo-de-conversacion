const { describe, test } = require('node:test');
const assert = require('node:assert/strict');

process.env.DATABASE_URL ||= 'postgresql://127.0.0.1:1/casita_test';
process.env.NODE_ENV = 'development';

const pool = require('../src/config/database');
const authenticate = require('../src/middleware/authenticate');
const contactsController = require('../src/modules/contacts/contacts.controller');
const contactsRepository = require('../src/modules/contacts/contacts.repository');
const contactsService = require('../src/modules/contacts/contacts.service');
const conversationsController = require('../src/modules/conversations/conversations.controller');
const conversationsRepository = require('../src/modules/conversations/conversations.repository');
const groupsRepository = require('../src/modules/groups/groups.repository');
const profilesRepository = require('../src/modules/profiles/profiles.repository');
const profilesService = require('../src/modules/profiles/profiles.service');
const pushController = require('../src/modules/push/push.controller');
const pushRepository = require('../src/modules/push/push.repository');
const tasksController = require('../src/modules/tasks/tasks.controller');
const tasksRepository = require('../src/modules/tasks/tasks.repository');
const contactSchemas = require('../src/modules/contacts/contacts.schemas');
const conversationSchemas = require('../src/modules/conversations/conversations.schemas');
const groupSchemas = require('../src/modules/groups/groups.schemas');
const profileSchemas = require('../src/modules/profiles/profiles.schemas');
const taskSchemas = require('../src/modules/tasks/tasks.schemas');

const testUserId = '10000000-0000-4000-8000-000000000001';

async function withStub(target, key, value, run) {
  const original = target[key];
  target[key] = value;
  try {
    return await run();
  } finally {
    target[key] = original;
  }
}

function makeReply() {
  return {
    statusCode: 200,
    code(statusCode) {
      this.statusCode = statusCode;
      return this;
    },
    send(payload) {
      this.payload = payload;
      return this;
    }
  };
}

function makeClient(query) {
  return {
    queries: [],
    async query(sql, params) {
      this.queries.push({ sql, params });
      return query(sql, params);
    },
    release() {}
  };
}

describe('regresiones de QA', { concurrency: false }, () => {
  test('rechaza autenticación sin encabezado', async () => {
    const reply = makeReply();
    await authenticate({ headers: {} }, reply);
    assert.equal(reply.statusCode, 401);
  });

  test('rechaza un UUID de usuario mal formado', async () => {
    const reply = makeReply();
    await authenticate({ headers: { 'x-user-id': 'no-es-uuid' } }, reply);
    assert.equal(reply.statusCode, 401);
  });

  test('rechaza un perfil inexistente', async () => {
    await withStub(pool, 'query', async () => ({ rowCount: 0, rows: [] }), async () => {
      const request = { headers: { 'x-user-id': testUserId } };
      const reply = makeReply();
      await authenticate(request, reply);
      assert.equal(reply.statusCode, 401);
    });
  });

  test('crear un perfil vincula contactos pendientes por teléfono', async () => {
    let linked;
    await withStub(profilesRepository, 'create', async data => ({ ...data, id: testUserId }), async () => {
      await withStub(contactsService, 'linkPending', async (phone, userId) => {
        linked = { phone, userId };
      }, async () => {
        const profile = await profilesService.create({ nombre: 'Nueva persona', telefono: '+54 11 1234' });
        assert.equal(profile.id, testUserId);
      });
    });
    assert.deepEqual(linked, { phone: '54111234', userId: testUserId });
  });

  test('importar contactos informa los registros omitidos', async () => {
    await withStub(contactsService, 'importContacts', async () => ({
      contacts: [{ id: 'contact-1' }],
      skipped: 1
    }), async () => {
      const reply = makeReply();
      await contactsController.importContacts({
        user: { id: testUserId },
        body: { contacts: [] }
      }, reply);
      assert.equal(reply.payload.imported, 1);
      assert.equal(reply.payload.skipped, 1);
    });
  });

  test('un usuario ajeno no puede marcar una conversación como leída', async () => {
    await withStub(conversationsRepository, 'canAccess', async () => false, async () => {
      await withStub(conversationsRepository, 'markRead', async () => {
        assert.fail('No debe registrar una lectura sin acceso');
      }, async () => {
        const reply = makeReply();
        await conversationsController.read({ params: { id: 'conversation-id' }, user: { id: testUserId } }, reply);
        assert.equal(reply.statusCode, 404);
      });
    });
  });

  test('el esquema de perfiles rechaza nombres en blanco', () => {
    const pattern = new RegExp(profileSchemas.profile.body.properties.nombre.pattern);
    assert.equal(pattern.test('   '), false);
    assert.equal(pattern.test('Ana'), true);
  });

  test('el esquema de grupos rechaza nombres en blanco', () => {
    const pattern = new RegExp(groupSchemas.create.body.properties.nombre.pattern);
    assert.equal(pattern.test('\t '), false);
    assert.equal(pattern.test('Familia'), true);
  });

  test('el esquema de mensajes rechaza texto en blanco', () => {
    const pattern = new RegExp(conversationSchemas.message.body.properties.texto.pattern);
    assert.equal(pattern.test('  '), false);
    assert.equal(pattern.test('Hola'), true);
  });

  test('el esquema de tareas rechaza títulos en blanco', () => {
    const pattern = new RegExp(taskSchemas.create.body.properties.titulo.pattern);
    assert.equal(pattern.test('\n '), false);
    assert.equal(pattern.test('Enviar informe'), true);
    assert.equal(taskSchemas.create.body.properties.detalle.pattern, undefined);
  });

  test('el esquema de contactos rechaza nombres opcionales en blanco', () => {
    const pattern = new RegExp(contactSchemas.import.body.properties.contacts.items.properties.nombre.pattern);
    assert.equal(pattern.test(' '), false);
  });

  test('no crea tareas cuando el destinatario no comparte conversación', async () => {
    await withStub(tasksRepository, 'canAssign', async () => false, async () => {
      await withStub(tasksRepository, 'create', async () => assert.fail('No debe persistir la tarea'), async () => {
        const reply = makeReply();
        await tasksController.create({
          body: { titulo: 'Tarea', assignee_user_id: testUserId, conversation_id: 'conversation-id' },
          user: { id: testUserId }
        }, reply);
        assert.equal(reply.statusCode, 400);
      });
    });
  });

  test('la asignación a grupo exige su conversación grupal y membresía', async () => {
    let statement;
    await withStub(pool, 'query', async (sql, params) => {
      statement = { sql, params };
      return { rowCount: 1, rows: [{}] };
    }, async () => {
      const allowed = await tasksRepository.canAssign({
        conversation_id: 'conversation-id',
        assignee_group_id: 'group-id',
        created_by: testUserId
      });
      assert.equal(allowed, true);
    });
    assert.match(statement.sql, /c\.tipo = 'group'/);
    assert.match(statement.sql, /group_members/);
  });

  test('la asignación personal exige una conversación directa compartida', async () => {
    let statement;
    await withStub(pool, 'query', async (sql, params) => {
      statement = { sql, params };
      return { rowCount: 0, rows: [] };
    }, async () => {
      const allowed = await tasksRepository.canAssign({
        conversation_id: 'conversation-id',
        assignee_user_id: '20000000-0000-4000-8000-000000000001',
        created_by: testUserId
      });
      assert.equal(allowed, false);
    });
    assert.match(statement.sql, /c\.tipo = 'direct'/);
    assert.match(statement.sql, /conversation_members/);
  });

  test('el listado de tareas proyecta fechas y nombres de participantes', async () => {
    let statement;
    await withStub(pool, 'query', async sql => {
      statement = sql;
      return { rows: [] };
    }, async () => tasksRepository.listForUser(testUserId));
    assert.match(statement, /to_char\(t\.due_date, 'YYYY-MM-DD'\) AS due_date/);
    assert.match(statement, /created_by_nombre/);
    assert.match(statement, /assignee_nombre/);
    assert.match(statement, /taken_by_nombre/);
  });

  test('tomar una tarea publica el aviso en el chat', async () => {
    const statements = [];
    await withStub(pool, 'query', async sql => {
      statements.push(sql);
      return sql.startsWith('UPDATE tasks')
        ? { rows: [{ id: 'task-id' }] }
        : { rows: [] };
    }, async () => tasksRepository.take('task-id', testUserId));
    assert.ok(statements.some(sql => sql.includes('Tomó la tarea:')));
  });

  test('reabrir una tarea publica el aviso con el título', async () => {
    const statements = [];
    await withStub(pool, 'query', async sql => {
      statements.push(sql);
      return sql.includes('WITH previous')
        ? { rows: [{ id: 'task-id', estado: 'in_progress', estado_anterior: 'done' }] }
        : { rows: [] };
    }, async () => tasksRepository.updateStatus('task-id', testUserId, 'in_progress'));
    assert.ok(statements.some(sql => sql.includes('Reabrió la tarea:')));
  });

  test('crear un grupo crea también su sala de voz inicial', async () => {
    const client = makeClient(sql => sql.includes('INSERT INTO groups')
      ? { rows: [{ id: 'group-id', nombre: 'Equipo' }] }
      : { rows: [] });
    await withStub(pool, 'connect', async () => client, async () => {
      await groupsRepository.create({ nombre: 'Equipo', created_by: testUserId });
    });
    assert.ok(client.queries.some(query => query.sql.includes("INSERT INTO voice_channels") && query.sql.includes('Sala general')));
  });

  test('no se puede eliminar al único administrador del grupo', async () => {
    const client = makeClient(sql => {
      if (sql.includes('SELECT rol')) return { rowCount: 1, rows: [{ rol: 'admin' }] };
      if (sql.includes('count(*)')) return { rows: [{ count: 1 }] };
      return { rows: [] };
    });
    await withStub(pool, 'connect', async () => client, async () => {
      await assert.rejects(groupsRepository.removeMember('group-id', testUserId), error => error.statusCode === 409);
    });
    assert.ok(client.queries.some(query => query.sql === 'ROLLBACK'));
    assert.equal(client.queries.some(query => query.sql.startsWith('DELETE FROM group_members')), false);
  });

  test('el único miembro administrador no puede dejar un grupo sin sucesor', async () => {
    const client = makeClient(sql => {
      if (sql.includes('SELECT rol')) return { rowCount: 1, rows: [{ rol: 'admin' }] };
      if (sql.includes('user_id <> $2 LIMIT 1')) return { rowCount: 0, rows: [] };
      if (sql.includes('ORDER BY joined_at')) return { rowCount: 0, rows: [] };
      return { rows: [] };
    });
    await withStub(pool, 'connect', async () => client, async () => {
      await assert.rejects(groupsRepository.leave('group-id', testUserId), error => error.statusCode === 409);
    });
    assert.ok(client.queries.some(query => query.sql === 'ROLLBACK'));
  });

  test('una suscripción push existente no se transfiere entre usuarios', async () => {
    let statement;
    await withStub(pool, 'query', async sql => {
      statement = sql;
      return { rows: [], rowCount: 0 };
    }, async () => {
      await pushRepository.subscribe(testUserId, {
        endpoint: 'https://push.example/subscription',
        keys: { p256dh: 'public', auth: 'secret' }
      });
    });
    assert.match(statement, /WHERE push_subscriptions\.profile_id = EXCLUDED\.profile_id/);
    assert.doesNotMatch(statement, /SET profile_id = EXCLUDED\.profile_id/);
  });

  test('el endpoint push informa conflicto cuando la suscripción es de otra persona', async () => {
    await withStub(pushRepository, 'subscribe', async () => null, async () => {
      const reply = makeReply();
      await pushController.subscribe({ user: { id: testUserId }, body: {} }, reply);
      assert.equal(reply.statusCode, 409);
    });
  });
});