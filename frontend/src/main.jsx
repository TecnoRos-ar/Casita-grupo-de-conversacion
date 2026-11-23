import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

const API = import.meta.env.VITE_API_URL || '/api';

async function request(path, options = {}) {
  const userId = localStorage.getItem('casita_user_id');
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      // Sin cuerpo no se anuncia JSON: el servidor rechaza un cuerpo JSON vacio.
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(userId ? { 'x-user-id': userId } : {}),
      ...options.headers
    }
  });

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.message || body.error || `Error ${response.status}`);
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

function App() {
  const [profile, setProfile] = useState(null);
  const [screen, setScreen] = useState('home');
  const [groups, setGroups] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [selectedGroup, setSelectedGroup] = useState(null);
  const [groupTab, setGroupTab] = useState('chat');
  const [chat, setChat] = useState(null);
  const [messages, setMessages] = useState([]);
  const [messageText, setMessageText] = useState('');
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
    return conversationData;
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

  // Los botones no capturan sus errores: se muestran todos desde un solo lugar.
  useEffect(() => {
    const show = event => setError(event.reason?.message || 'Ocurrio un error');
    window.addEventListener('unhandledrejection', show);
    return () => window.removeEventListener('unhandledrejection', show);
  }, []);

  useEffect(() => {
    if (!profile) return;
    loadData().catch(cause => setError(cause.message));
  }, [profile]);

  async function openGroup(group, list = conversations) {
    setSelectedGroup(group);
    setScreen('group');
    setGroupTab('chat');
    await openChat(list.find(item => item.tipo === 'group' && item.group_id === group.id));
  }

  async function openDirect(conversation) {
    setSelectedGroup(null);
    setScreen('chat');
    await openChat(conversation);
  }

  async function openChat(conversation) {
    setChat(conversation || null);
    if (conversation) {
      const data = await request(`/conversations/${conversation.id}/messages`);
      setMessages(data);
      await request(`/conversations/${conversation.id}/read`, { method: 'POST' });
    } else {
      setMessages([]);
    }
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
    const conversation = chat;
    if (!conversation || !messageText.trim()) return;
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

    if (!taskAssignee && !(taskTarget === 'group' && selectedGroup)) {
      setError(taskTarget === 'group' ? 'Elige un grupo' : 'Elige una persona');
      return;
    }

    if (taskTarget === 'group') {
      assigneeGroupId = taskAssignee || selectedGroup.id;
      const group = groups.find(item => item.id === assigneeGroupId);
      const conversation = conversations.find(
        item => item.tipo === 'group' && item.group_id === assigneeGroupId
      );
      conversationId = conversation?.id;
      if (group && !conversation) conversationId = null;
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
        detalle: taskDetail,
        // Los campos sin valor no se envian: el servidor no acepta null.
        due_date: taskDue || undefined,
        assignee_user_id: assigneeUserId || undefined,
        assignee_group_id: assigneeGroupId || undefined,
        conversation_id: conversationId
      })
    });

    setTaskSheet(false);
    setTaskTitle('');
    setTaskDetail('');
    setTaskDue('');
    setError('');
    await loadData();
    if (chat) await openChat(chat);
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

  async function createGroup() {
    const nombre = window.prompt('Nombre del grupo');
    if (!nombre) return;
    const emoji = window.prompt('Emoji', '🏠') || '🏠';
    const group = await request('/groups', {
      method: 'POST',
      body: JSON.stringify({ nombre, emoji })
    });
    await openGroup(group, await loadData());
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

  const title = screen === 'home' ? 'Mi Casita'
    : screen === 'tasks' ? 'Tareas'
    : screen === 'contacts' ? 'Contactos'
    : screen === 'direct' ? 'Mensajes directos'
    : screen === 'chat' ? chat?.other_nombre || 'Chat'
    : screen === 'group' ? `${selectedGroup?.emoji || ''} ${selectedGroup?.nombre || 'Grupo'}`
    : 'Grupos';

  const chatPanel = (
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
  );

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

      <main>
        {error && <p className="error" role="alert" onClick={() => setError('')}>{error}</p>}
        {screen === 'home' && (
          <button className="primary compact" onClick={createGroup}>Crear grupo</button>
        )}
        {screen === 'home' && (
          <section className="house">
            <div className="center-house">
              <div className="house-mark">⌂</div>
              <strong>{profile.nombre}</strong>
              {!groups.length && <small>Todavia no tienes grupos</small>}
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
          </section>
        )}

        {screen === 'groups' && (
          <section>
            <button className="primary compact" onClick={createGroup}>Crear grupo</button>
            <div className="list">
              {groups.map(group => (
                <article className="card group-card" key={group.id} onClick={() => openGroup(group)}>
                  <span className="emoji">{group.emoji || '●'}</span>
                  <div><strong>{group.nombre}</strong><small>Chat · Voz · Tareas</small></div>
                  <span className="chevron">›</span>
                </article>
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

            {groupTab === 'chat' && chatPanel}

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
                    </div>
                    <div className="task-actions">
                      <span className={`status ${task.estado_visible || task.estado}`}>
                        {task.estado_visible === 'overdue' ? 'Vencida' : task.estado}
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
              const selected = window.prompt(
                `Elegí contacto por numero:\n${contacts.map((item, index) => `${index + 1}. ${item.nombre}`).join('\n')}`
              );
              const contact = contacts[Number(selected) - 1];
              if (!contact?.linked_user_id) return setError('El contacto no tiene una cuenta vinculada');
              await request(`/conversations/direct/${contact.linked_user_id}`, { method: 'POST' });
              await loadData();
            }}>Nuevo chat</button>
            <div className="list">
              {conversations.filter(item => item.tipo === 'direct').map(conversation => (
                <article className="card" key={conversation.id} onClick={() => openDirect(conversation)}>
                  <span className="avatar">{(conversation.other_nombre || 'C').slice(0, 1).toUpperCase()}</span>
                  <div><strong>{conversation.other_nombre || 'Conversacion directa'}</strong><small>Chat privado</small></div>
                </article>
              ))}
            </div>
          </section>
        )}

        {screen === 'chat' && <section className="group-detail">{chatPanel}</section>}

        {screen === 'contacts' && (
          <section>
            <button className="primary compact" onClick={async () => {
              const telefono = window.prompt('Numero de telefono');
              if (!telefono) return;
              const nombre = window.prompt('Nombre') || telefono;
              await request('/contacts/import', {
                method: 'POST',
                body: JSON.stringify({ contacts: [{ nombre, telefono }] })
              });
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
                    {task.due_date && <small>Vence: {task.due_date}</small>}
                  </div>
                  <div className="task-actions">
                    <span className={`status ${task.estado_visible || task.estado}`}>
                      {task.estado_visible === 'overdue' ? 'Vencida' : task.estado}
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
              <button type="button" className={taskTarget === 'group' ? 'active' : ''} onClick={() => { setTaskTarget('group'); setTaskAssignee(''); }}>Grupo</button>
              <button type="button" className={taskTarget === 'user' ? 'active' : ''} onClick={() => { setTaskTarget('user'); setTaskAssignee(''); }}>Persona</button>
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
        <button className={screen === 'direct' || screen === 'chat' ? 'active' : ''} onClick={() => setScreen('direct')}>○<span>Directos</span></button>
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
