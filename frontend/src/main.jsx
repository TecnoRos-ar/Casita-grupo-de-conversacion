import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

const API = import.meta.env.VITE_API_URL || '/api';

function apiErrorMessage(status, body) {
  if (body.error && body.error !== 'Bad Request') return body.error;
  if (status === 400) return 'Revisá los datos ingresados e intentá nuevamente.';
  if (status === 401) return 'Tu sesión no es válida. Volvé a ingresar.';
  if (status === 403) return 'No tenés permiso para realizar esta acción.';
  if (status === 404) return 'No se encontró el elemento solicitado.';
  return body.message || `Error ${status}`;
}

async function request(path, options = {}) {
  const userId = localStorage.getItem('casita_user_id');
  let response;
  try {
    response = await fetch(`${API}${path}`, {
      ...options,
      headers: {
        ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(userId ? { 'x-user-id': userId } : {}),
        ...options.headers
      }
    });
  } catch {
    const message = 'No se pudo conectar con Casita. Revisá tu conexión e intentá de nuevo.';
    window.dispatchEvent(new CustomEvent('casita:api-error', { detail: message }));
    throw new Error(message);
  }

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const message = apiErrorMessage(response.status, body);
    window.dispatchEvent(new CustomEvent('casita:api-error', { detail: message }));
    throw new Error(message);
  }

  if (response.status === 204) return null;
  return response.json();
}

function ProfileSetup({ onReady }) {
  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  const [error, setError] = useState('');
  const [demoUsers, setDemoUsers] = useState([]);

  useEffect(() => {
    fetch(`${API}/profiles/demo`)
      .then(response => response.ok ? response.json() : [])
      .then(setDemoUsers)
      .catch(() => setDemoUsers([]));
  }, []);

  async function save(event) {
    event.preventDefault();
    setError('');
    try {
      const profile = await request('/profiles', {
        method: 'POST',
        body: JSON.stringify({ nombre, telefono })
      });
      localStorage.setItem('casita_user_id', profile.id);
      onReady(profile);
    } catch (cause) {
      setError(cause.message);
    }
  }

  return (
    <main className="setup">
      <div className="setup-card">
        <div className="house-logo">⌂</div>
        <h1>Casita</h1>
        <p>Crea tu perfil o entra con un usuario de prueba.</p>
        <form onSubmit={save}>
          <label>Nombre</label>
          <input value={nombre} onChange={event => setNombre(event.target.value)} required />
          <label>Telefono</label>
          <input value={telefono} onChange={event => setTelefono(event.target.value)} />
          {error && <div className="error">{error}</div>}
          <button className="primary" type="submit">Entrar</button>
        </form>
        {demoUsers.length > 0 && (
          <div className="demo-users">
            <p>Usuarios de prueba</p>
            <div className="demo-grid">
              {demoUsers.map(user => (
                <button
                  type="button"
                  key={user.id}
                  onClick={() => {
                    localStorage.setItem('casita_user_id', user.id);
                    onReady(user);
                  }}
                >
                  <strong>{user.nombre}</strong>
                  <small>{user.telefono}</small>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}

function taskStatusLabel(status) {
  return ({
    pending: 'Pendiente',
    in_progress: 'En curso',
    done: 'Hecha',
    overdue: 'Vencida'
  })[status] || status;
}

function App() {
  const [profile, setProfile] = useState(null);
  const [screen, setScreen] = useState('home');
  const [groups, setGroups] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [selectedGroup, setSelectedGroup] = useState(null);
  const [groupTab, setGroupTab] = useState('chat');
  const [messages, setMessages] = useState([]);
  const [messageText, setMessageText] = useState('');
  const [directMessages, setDirectMessages] = useState([]);
  const [directMessageText, setDirectMessageText] = useState('');
  const [selectedConversation, setSelectedConversation] = useState(null);
  const [voiceChannels, setVoiceChannels] = useState([]);
  const [taskFilter, setTaskFilter] = useState('mine');
  const [taskSheet, setTaskSheet] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDetail, setTaskDetail] = useState('');
  const [taskDue, setTaskDue] = useState('');
  const [taskTarget, setTaskTarget] = useState('group');
  const [taskAssignee, setTaskAssignee] = useState('');
  const [error, setError] = useState('');

  async function loadData() {
    const [groupData, taskData, contactData, conversationData] = await Promise.all([
      request('/groups'),
      request('/tasks'),
      request('/contacts'),
      request('/conversations')
    ]);
    setGroups(groupData);
    setTasks(taskData);
    setContacts(contactData);
    setConversations(conversationData);
  }

  useEffect(() => {
    const id = localStorage.getItem('casita_user_id');
    if (!id) return;
    request('/me')
      .then(setProfile)
      .catch(cause => {
        setError(cause.message);
        localStorage.removeItem('casita_user_id');
      });
  }, []);

  useEffect(() => {
    if (!profile) return;
    loadData().catch(cause => setError(cause.message));
  }, [profile]);

  useEffect(() => {
    function showApiError(event) {
      setError(event.detail);
    }
    window.addEventListener('casita:api-error', showApiError);
    return () => window.removeEventListener('casita:api-error', showApiError);
  }, []);

  async function openGroup(group) {
    setSelectedGroup(group);
    setScreen('group');
    setGroupTab('chat');
    await loadGroupChat(group);
  }

  async function loadGroupChat(group) {
    const conversation = conversations.find(
      item => item.tipo === 'group' && item.group_id === group.id
    );
    if (conversation) {
      const data = await request(`/conversations/${conversation.id}/messages`);
      setMessages(data);
      await request(`/conversations/${conversation.id}/read`, { method: 'POST' });
    } else {
      setMessages([]);
    }
  }

  async function openDirectConversation(conversation) {
    setSelectedConversation(conversation);
    setScreen('direct-chat');
    setDirectMessages(await request(`/conversations/${conversation.id}/messages`));
    await request(`/conversations/${conversation.id}/read`, { method: 'POST' });
  }

  async function sendDirectMessage(event) {
    event.preventDefault();
    if (!selectedConversation || !directMessageText.trim()) return;
    await request(`/conversations/${selectedConversation.id}/messages`, {
      method: 'POST',
      body: JSON.stringify({ texto: directMessageText.trim() })
    });
    setDirectMessageText('');
    setDirectMessages(await request(`/conversations/${selectedConversation.id}/messages`));
  }

  async function createGroup() {
    const nombre = window.prompt('Nombre del grupo');
    if (!nombre?.trim()) return;
    const emoji = window.prompt('Emoji', '🏠') || '🏠';
    const group = await request('/groups', {
      method: 'POST',
      body: JSON.stringify({ nombre: nombre.trim(), emoji })
    });
    await loadData();
    await openGroup(group);
  }

  async function startDirectChat(contact) {
    if (!contact?.linked_user_id) {
      setError('Este contacto todavía no tiene una cuenta vinculada.');
      return;
    }
    const created = await request(`/conversations/direct/${contact.linked_user_id}`, {
      method: 'POST'
    });
    await loadData();
    const conversation = conversations.find(item => item.id === created.id) || {
      ...created,
      other_user_id: contact.linked_user_id,
      other_nombre: contact.nombre
    };
    await openDirectConversation(conversation);
  }

  async function changeGroupTab(tab) {
    setGroupTab(tab);
    if (tab === 'voz' && selectedGroup) {
      const channels = await request(`/groups/${selectedGroup.id}/voice`);
      setVoiceChannels(channels);
    }
  }

  async function sendMessage(event) {
    event.preventDefault();
    if (!selectedGroup || !messageText.trim()) return;
    const conversation = conversations.find(
      item => item.tipo === 'group' && item.group_id === selectedGroup.id
    );
    if (!conversation) return;
    await request(`/conversations/${conversation.id}/messages`, {
      method: 'POST',
      body: JSON.stringify({ texto: messageText.trim() })
    });
    setMessageText('');
    setMessages(await request(`/conversations/${conversation.id}/messages`));
  }

  async function createTask(event) {
    event.preventDefault();
    if (!taskTitle.trim()) return;

    let assigneeUserId = null;
    let assigneeGroupId = null;
    let conversationId = null;

    if (taskTarget === 'group') {
      assigneeGroupId = taskAssignee || (selectedGroup?.id || groups[0]?.id);
      const groupExists = groups.some(item => item.id === assigneeGroupId);
      const conversation = conversations.find(
        item => item.tipo === 'group' && item.group_id === assigneeGroupId
      );
      conversationId = conversation?.id;
      if (groupExists && !conversation) conversationId = null;
    } else {
      assigneeUserId = taskAssignee;
      const conversation = await request(`/conversations/direct/${assigneeUserId}`, {
        method: 'POST'
      });
      conversationId = conversation.id;
    }

    if (!conversationId) {
      setError('No se encontró la conversacion del destinatario');
      return;
    }

    await request('/tasks', {
      method: 'POST',
      body: JSON.stringify({
        titulo: taskTitle,
        ...(taskDetail.trim() ? { detalle: taskDetail.trim() } : {}),
        ...(taskDue ? { due_date: taskDue } : {}),
        ...(assigneeUserId ? { assignee_user_id: assigneeUserId } : {}),
        ...(assigneeGroupId ? { assignee_group_id: assigneeGroupId } : {}),
        conversation_id: conversationId
      })
    });

    setTaskSheet(false);
    setTaskTitle('');
    setTaskDetail('');
    setTaskDue('');
    await loadData();
  }

  async function takeTask(taskId) {
    await request(`/tasks/${taskId}/take`, { method: 'POST' });
    await loadData();
  }

  async function changeTaskStatus(taskId, estado) {
    await request(`/tasks/${taskId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ estado })
    });
    await loadData();
  }

  async function remindTask(taskId) {
    await request(`/tasks/${taskId}/remind`, { method: 'POST' });
    setError('');
  }

  function logout() {
    localStorage.removeItem('casita_user_id');
    setProfile(null);
    setScreen('home');
  }

  if (!profile) return <ProfileSetup onReady={setProfile} />;

  const mineTasks = tasks.filter(task =>
    task.assignee_user_id === profile.id || task.taken_by === profile.id
  );
  const delegatedTasks = tasks.filter(task => task.created_by === profile.id);

  let displayedTasks = mineTasks;
  if (taskFilter === 'delegated') displayedTasks = delegatedTasks;
  if (taskFilter === 'late') {
    displayedTasks = mineTasks.filter(task => task.estado_visible === 'overdue');
  }
  if (taskFilter === 'done') {
    displayedTasks = tasks.filter(task => task.estado === 'done');
  }
  if (selectedGroup && screen === 'group' && groupTab === 'tareas') {
    displayedTasks = tasks.filter(task => task.assignee_group_id === selectedGroup.id);
  }

  const title = ({
    home: 'Mi Casita',
    tasks: 'Tareas',
    contacts: 'Contactos',
    direct: 'Mensajes directos',
    'direct-chat': selectedConversation?.other_nombre || 'Chat directo',
    group: `${selectedGroup?.emoji || ''} ${selectedGroup?.nombre || 'Grupo'}`
  })[screen] || 'Grupos';

  return (
    <div className="app">
      <header>
        <div>
          <h1>{title}</h1>
          <small>{profile.nombre}</small>
        </div>
        <div className="header-actions">
          <button className="icon logout" onClick={logout} title="Cerrar sesion">↪</button>
        </div>
      </header>

      {error && (
        <div className="app-error" role="alert">
          <span>{error}</span>
          <button type="button" aria-label="Cerrar aviso" onClick={() => setError('')}>×</button>
        </div>
      )}

      <main>
        {screen === 'home' && (
          <section className="house">
            <div className="center-house">
              <div className="house-mark">⌂</div>
              <strong>{profile.nombre}</strong>
            </div>
            <div className="orbits">
              {groups.map((group, index) => (
                <button
                  key={group.id}
                  className={`bubble bubble-${index % 4}`}
                  onClick={() => openGroup(group)}
                >
                  <span>{group.emoji || '●'}</span>
                  <small>{group.nombre}</small>
                </button>
              ))}
            </div>
              <button className="primary compact home-create-group" onClick={createGroup}>＋ Crear grupo</button>
          </section>
        )}

        {screen === 'groups' && (
          <section>
            <button className="primary compact" onClick={createGroup}>Crear grupo</button>
            <div className="list">
              {groups.map(group => (
                <button type="button" className="card group-card" key={group.id}
                  onClick={() => { void openGroup(group); }}>
                  <span className="emoji">{group.emoji || '●'}</span>
                  <div><strong>{group.nombre}</strong><small>Chat · Voz · Tareas</small></div>
                  <span className="chevron">›</span>
                </button>
              ))}
              {!groups.length && <p className="empty">Todavia no tienes grupos.</p>}
            </div>
          </section>
        )}

        {screen === 'group' && selectedGroup && (
          <section className="group-detail">
            <div className="tabs">
              {[
                ['chat', 'Chat'],
                ['voz', 'Voz'],
                ['tareas', 'Tareas']
              ].map(([id, label]) => (
                <button
                  key={id}
                  className={groupTab === id ? 'active' : ''}
                  onClick={() => changeGroupTab(id)}
                >
                  {label}
                </button>
              ))}
            </div>

            {groupTab === 'chat' && (
              <div className="chat-panel">
                <div className="chat-messages">
                  {messages.map(message => (
                    <article
                      className={`message ${message.sender_id === profile.id ? 'mine' : ''}`}
                      key={message.id}
                    >
                      {message.sender_id !== profile.id && (
                        <small>{message.sender_nombre}</small>
                      )}
                      <span>{message.texto}</span>
                    </article>
                  ))}
                  {!messages.length && <p className="empty">Escribi el primer mensaje.</p>}
                </div>
                <form className="composer" onSubmit={sendMessage}>
                  <input
                    value={messageText}
                    onChange={event => setMessageText(event.target.value)}
                    placeholder="Escribir mensaje"
                  />
                  <button type="submit">➤</button>
                </form>
              </div>
            )}

            {groupTab === 'voz' && (
              <div className="voice-panel">
                {voiceChannels.map(channel => (
                  <article className="card" key={channel.id}>
                    <span className="emoji">🔊</span>
                    <div>
                      <strong>{channel.nombre}</strong>
                      <small>{channel.participants?.length || 0} participantes</small>
                    </div>
                    <button
                      className="secondary"
                      onClick={async () => {
                        await request(`/voice/${channel.id}/join`, { method: 'POST' });
                        setVoiceChannels(await request(`/groups/${selectedGroup.id}/voice`));
                      }}
                    >
                      Entrar
                    </button>
                  </article>
                ))}
                {!voiceChannels.length && <p className="empty">No hay canales de voz.</p>}
              </div>
            )}

            {groupTab === 'tareas' && (
              <div className="task-list">
                {displayedTasks.map(task => (
                  <article className="card task-card" key={task.id}>
                    <div>
                      <strong>{task.titulo}</strong>
                      {task.detalle && <small>{task.detalle}</small>}
                      {task.due_date && <small>Vence: {new Date(`${task.due_date}T12:00:00`).toLocaleDateString('es-AR')}</small>}
                      {task.created_by_nombre && <small>De: {task.created_by_nombre}</small>}
                      {task.assignee_nombre && <small>Para: {task.assignee_nombre}</small>}
                      {task.taken_by_nombre && <small>Tomada por: {task.taken_by_nombre}</small>}
                    </div>
                    <div className="task-actions">
                      <span className={`status ${task.estado_visible || task.estado}`}>
                        {taskStatusLabel(task.estado_visible || task.estado)}
                      </span>
                      {task.assignee_group_id && !task.taken_by && (
                        <button className="secondary" onClick={() => takeTask(task.id)}>Tomar</button>
                      )}
                      {task.created_by === profile.id && (
                        <button className="secondary" onClick={() => remindTask(task.id)}>Recordar</button>
                      )}
                      {task.estado !== 'done' && task.taken_by === profile.id && (
                        <>
                          <button className="secondary" onClick={() => changeTaskStatus(task.id, 'in_progress')}>En curso</button>
                          <button className="secondary" onClick={() => changeTaskStatus(task.id, 'done')}>Hecha</button>
                        </>
                      )}
                    </div>
                  </article>
                ))}
                {!displayedTasks.length && <p className="empty">No hay tareas en este grupo.</p>}
              </div>
            )}
          </section>
        )}

        {screen === 'direct' && (
          <section>
            <button className="primary compact" onClick={async () => {
              if (!contacts.length) return setError('Importa un contacto primero');
              const contactChoices = contacts.map((item, index) => `${index + 1}. ${item.nombre}`).join('\n');
              const selected = window.prompt(
                `Elegí contacto por numero:\n${contactChoices}`
              );
              const contact = contacts[Number(selected) - 1];
              await startDirectChat(contact);
            }}>Nuevo chat</button>
            <div className="list">
              {conversations.filter(item => item.tipo === 'direct').map(conversation => (
                <button type="button" className="card group-card" key={conversation.id}
                  onClick={() => { void openDirectConversation(conversation); }}>
                  <span className="avatar">{(conversation.other_nombre || '?').slice(0, 1).toUpperCase()}</span>
                  <div><strong>{conversation.other_nombre || 'Chat directo'}</strong><small>Chat privado</small></div>
                </button>
              ))}
            </div>
          </section>
        )}

        {screen === 'direct-chat' && selectedConversation && (
          <section className="chat-panel">
            <div className="chat-messages">
              {directMessages.map(message => (
                <article className={`message ${message.sender_id === profile.id ? 'mine' : ''}`} key={message.id}>
                  {message.sender_id !== profile.id && <small>{message.sender_nombre}</small>}
                  <span>{message.texto}</span>
                </article>
              ))}
            </div>
            <form className="composer" onSubmit={sendDirectMessage}>
              <input value={directMessageText} onChange={event => setDirectMessageText(event.target.value)} placeholder="Escribir mensaje" />
              <button type="submit">➤</button>
            </form>
          </section>
        )}

        {screen === 'contacts' && (
          <section>
            <button className="primary compact" onClick={async () => {
              const telefono = window.prompt('Numero de telefono');
              if (!telefono) return;
              const nombre = window.prompt('Nombre') || telefono;
              const result = await request('/contacts/import', {
                method: 'POST',
                body: JSON.stringify({ contacts: [{ nombre, telefono }] })
              });
              if (result.skipped) setError(`No se importaron ${result.skipped} contactos por tener un teléfono inválido.`);
              await loadData();
            }}>Importar contacto</button>
            <div className="list">
              {contacts.map(contact => (
                <article className="card" key={contact.id}>
                  <span className="avatar">{contact.nombre.slice(0, 1).toUpperCase()}</span>
                  <div><strong>{contact.nombre}</strong><small>{contact.telefono}</small></div>
                  {contact.linked_user_id && <span className="status linked">En Casita</span>}
                </article>
              ))}
              {!contacts.length && <p className="empty">Todavia no tienes contactos.</p>}
            </div>
          </section>
        )}

        {screen === 'tasks' && (
          <section>
            <div className="task-filters">
              {[
                ['mine', 'Para mi'],
                ['delegated', 'Delegue'],
                ['late', 'Vencidas'],
                ['done', 'Hechas']
              ].map(([id, label]) => (
                <button
                  key={id}
                  className={taskFilter === id ? 'active' : ''}
                  onClick={() => setTaskFilter(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="task-list">
              {displayedTasks.map(task => (
                <article className="card task-card" key={task.id}>
                  <div>
                    <strong>{task.titulo}</strong>
                    {task.detalle && <small>{task.detalle}</small>}
                    {task.due_date && <small>Vence: {new Date(`${task.due_date}T12:00:00`).toLocaleDateString('es-AR')}</small>}
                    {task.created_by_nombre && <small>De: {task.created_by_nombre}</small>}
                    {task.assignee_nombre && <small>Para: {task.assignee_nombre}</small>}
                    {task.taken_by_nombre && <small>Tomada por: {task.taken_by_nombre}</small>}
                  </div>
                  <div className="task-actions">
                    <span className={`status ${task.estado_visible || task.estado}`}>
                      {taskStatusLabel(task.estado_visible || task.estado)}
                    </span>
                    {task.assignee_group_id && !task.taken_by && (
                      <button className="secondary" onClick={() => takeTask(task.id)}>Tomar</button>
                    )}
                    {task.created_by === profile.id && (
                      <button className="secondary" onClick={() => remindTask(task.id)}>Recordar</button>
                    )}
                    {(task.assignee_user_id === profile.id || task.taken_by === profile.id) &&
                      task.estado !== 'done' && (
                        <>
                          <button className="secondary" onClick={() => changeTaskStatus(task.id, 'in_progress')}>En curso</button>
                          <button className="secondary" onClick={() => changeTaskStatus(task.id, 'done')}>Hecha</button>
                        </>
                      )}
                  </div>
                </article>
              ))}
              {!displayedTasks.length && <p className="empty">No hay tareas en este filtro.</p>}
            </div>
          </section>
        )}
      </main>

      <button className="task-fab" onClick={() => setTaskSheet(true)}>＋</button>

      {taskSheet && (
        <div className="sheet-backdrop" onMouseDown={() => setTaskSheet(false)}>
          <form className="sheet" onSubmit={createTask} onMouseDown={event => event.stopPropagation()}>
            <h2>Delegar tarea</h2>
            <label>Titulo</label>
            <input value={taskTitle} onChange={event => setTaskTitle(event.target.value)} required />
            <label>Detalle</label>
            <textarea value={taskDetail} onChange={event => setTaskDetail(event.target.value)} />
            <label>Fecha de vencimiento</label>
            <input type="date" value={taskDue} onChange={event => setTaskDue(event.target.value)} />
            <label>Asignar a</label>
            <div className="target-options">
              <button type="button" className={taskTarget === 'group' ? 'active' : ''} onClick={() => setTaskTarget('group')}>Grupo</button>
              <button type="button" className={taskTarget === 'user' ? 'active' : ''} onClick={() => setTaskTarget('user')}>Persona</button>
            </div>
            {taskTarget === 'group' ? (
              <select value={taskAssignee} onChange={event => setTaskAssignee(event.target.value)}>
                <option value="">Seleccionar grupo</option>
                {groups.map(group => <option key={group.id} value={group.id}>{group.nombre}</option>)}
              </select>
            ) : (
              <select value={taskAssignee} onChange={event => setTaskAssignee(event.target.value)}>
                <option value="">Seleccionar persona</option>
                {contacts.filter(contact => contact.linked_user_id).map(contact => (
                  <option key={contact.id} value={contact.linked_user_id}>{contact.nombre}</option>
                ))}
              </select>
            )}
            <button className="primary" type="submit">Delegar</button>
          </form>
        </div>
      )}

      <nav>
        <button className={screen === 'home' ? 'active' : ''} onClick={() => { setSelectedGroup(null); setScreen('home'); }}>⌂<span>Casita</span></button>
        <button className={screen === 'direct' ? 'active' : ''} onClick={() => setScreen('direct')}>○<span>Directos</span></button>
        <button className={screen === 'tasks' ? 'active' : ''} onClick={() => setScreen('tasks')}>✓<span>Tareas</span></button>
        <button className={screen === 'contacts' ? 'active' : ''} onClick={() => setScreen('contacts')}>♟<span>Contactos</span></button>
      </nav>
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
