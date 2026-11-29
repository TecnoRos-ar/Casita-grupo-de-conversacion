// CAS-HAL-09, 16 y 17: destino de una tarea, fecha y nombres, y avisos en el chat.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start, stop, call, profile, group, messages } = require('./helpers');

before(start);
after(stop);

test('CAS-HAL-09: no se delega una tarea a un grupo ajeno ni se avisa en un chat ajeno', async () => {
  const ana = await profile('Ana');
  const beto = await profile('Beto');
  const dani = await profile('Dani');
  const ajeno = await group(dani);

  const aGrupoAjeno = await call('POST', '/tasks', {
    user: ana.id,
    body: { titulo: 'Colada', assignee_group_id: ajeno.id, conversation_id: ajeno.conversationId }
  });
  assert.equal(aGrupoAjeno.status, 403);

  const avisoAjeno = await call('POST', '/tasks', {
    user: ana.id,
    body: { titulo: 'Aviso cruzado', assignee_user_id: beto.id, conversation_id: ajeno.conversationId }
  });
  assert.equal(avisoAjeno.status, 403);
  assert.deepEqual(await messages(ajeno.conversationId, dani), []);
});

test('CAS-HAL-09: delegar a un grupo propio y a una persona sigue funcionando', async () => {
  const ana = await profile('Ana');
  const beto = await profile('Beto');
  const propio = await group(ana, [beto]);
  const directo = await call('POST', `/conversations/direct/${beto.id}`, { user: ana.id });

  const aGrupo = await call('POST', '/tasks', {
    user: ana.id,
    body: { titulo: 'Regar', assignee_group_id: propio.id, conversation_id: propio.conversationId }
  });
  assert.equal(aGrupo.status, 201);
  const aPersona = await call('POST', '/tasks', {
    user: ana.id,
    body: { titulo: 'Comprar pan', assignee_user_id: beto.id, conversation_id: directo.body.id }
  });
  assert.equal(aPersona.status, 201);
  assert.equal((await messages(directo.body.id, beto)).at(-1).texto, 'Nueva tarea: "Comprar pan"');

  // El chat del grupo no sirve de aviso para una tarea a otro grupo.
  const otro = await group(ana);
  const cruzada = await call('POST', '/tasks', {
    user: ana.id,
    body: { titulo: 'Cruzada', assignee_group_id: otro.id, conversation_id: propio.conversationId }
  });
  assert.equal(cruzada.status, 403);
});

test('CAS-HAL-16: la fecha vuelve como se envio y la tarea dice quien la delego y a quien', async () => {
  const ana = await profile('Ana');
  const beto = await profile('Beto');
  const directo = await call('POST', `/conversations/direct/${beto.id}`, { user: ana.id });
  const creada = await call('POST', '/tasks', {
    user: ana.id,
    body: { titulo: 'Con fecha', due_date: '2026-12-31', assignee_user_id: beto.id, conversation_id: directo.body.id }
  });
  assert.equal(creada.body.due_date, '2026-12-31');

  const lista = await call('GET', '/tasks', { user: beto.id });
  const tarea = lista.body.find(item => item.id === creada.body.id);
  assert.equal(tarea.due_date, '2026-12-31');
  assert.equal(tarea.created_by_nombre, 'Ana');
  assert.equal(tarea.assignee_nombre, 'Beto');
  assert.equal(tarea.estado_visible, 'pending');
});

test('CAS-HAL-17: tomar y reabrir una tarea avisan en el chat con el texto que corresponde', async () => {
  const ana = await profile('Ana');
  const beto = await profile('Beto');
  const grupo = await group(ana, [beto]);
  const creada = await call('POST', '/tasks', {
    user: ana.id,
    body: { titulo: 'Regar', assignee_group_id: grupo.id, conversation_id: grupo.conversationId }
  });
  const id = creada.body.id;
  const ultimo = async () => (await messages(grupo.conversationId, ana)).at(-1);

  assert.equal((await call('POST', `/tasks/${id}/take`, { user: beto.id })).status, 200);
  assert.equal((await ultimo()).texto, 'Tarea tomada');
  assert.equal((await ultimo()).sender_id, beto.id);
  assert.equal((await ultimo()).task_id, id);

  await call('PATCH', `/tasks/${id}/status`, { user: beto.id, body: { estado: 'done' } });
  assert.equal((await ultimo()).texto, 'Tarea terminada');
  await call('PATCH', `/tasks/${id}/status`, { user: beto.id, body: { estado: 'pending' } });
  assert.equal((await ultimo()).texto, 'Tarea pendiente de nuevo');
  await call('PATCH', `/tasks/${id}/status`, { user: beto.id, body: { estado: 'in_progress' } });
  assert.equal((await ultimo()).texto, 'Tarea en curso');
});
