import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { contactsToText, parseContactsFile, parseLines } from './importParsers.js';

const API = import.meta.env.VITE_API_URL || '/api';
const EMOJIS = ['🏠', '💼', '⚽', '🎸', '👨‍👩‍👧', '🍕', '🚀', '📚', '🎮', '💡', '🛠️', '❤️'];
const ESTADO_LABEL = { pending: 'Pendiente', in_progress: 'En curso', done: 'Hecha', overdue: 'Vencida' };

/* ------------------------------------------------------------------ utilidades */

async function request(path, options = {}) {
  const userId = localStorage.getItem('casita_user_id');
  const response = await fetch(`${API}${path}`, {
    ...options,
    credentials: 'include', // cookie de sesion HTTP-only
    headers: {
      'Content-Type': 'application/json',
      ...(userId ? { 'x-user-id': userId } : {}),
      ...options.headers
    }
  });

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    if (response.status === 401) window.dispatchEvent(new Event('casita:unauthorized'));
    throw new Error(body.error || `Error ${response.status}`);
  }

  if (response.status === 204) return null;
  return response.json();
}

const post = (path, body) =>
  request(path, { method: 'POST', ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

const initials = name =>
  (name || '?').split(' ').filter(Boolean).map(word => word[0]).slice(0, 2).join('').toUpperCase();

const formatTime = iso =>
  new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });

const formatDate = day =>
  day ? new Date(`${day}T12:00:00`).toLocaleDateString('es-AR', { day: 'numeric', month: 'short' }) : '';

/* ------------------------------------------------------------------ notificaciones push */

// CAS-HAL-31: el brief pide push de mensajes nuevos y de tareas asignadas.
const pushSupported = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function base64ToBytes(base64) {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
}

async function currentPushSubscription() {
  if (!pushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  return registration ? registration.pushManager.getSubscription() : null;
}

async function enablePush() {
  if (!pushSupported()) throw new Error('Este navegador no permite notificaciones push');
  const { publicKey } = await request('/push/key');
  if (!publicKey) throw new Error('El servidor todavía no tiene las notificaciones configuradas');
  if ((await Notification.requestPermission()) !== 'granted') {
    throw new Error('Las notificaciones están bloqueadas: habilitalas en el navegador');
  }
  const registration = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  const subscription = (await registration.pushManager.getSubscription())
    || await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64ToBytes(publicKey) });
  await post('/push/subscriptions', subscription.toJSON());
}

// Al salir o desactivarlas: este dispositivo deja de recibir las notificaciones de la cuenta.
async function disablePush() {
  const subscription = await currentPushSubscription().catch(() => null);
  if (!subscription) return;
  await request('/push/subscriptions', { method: 'DELETE', body: JSON.stringify({ endpoint: subscription.endpoint }) }).catch(() => {});
  await subscription.unsubscribe().catch(() => {});
}

/* ------------------------------------------------------------------ tiempo real */

// WebSocket con reconexion. En despliegues serverless (Vercel/Netlify) no existe:
// `connected` queda en false y los chats consultan cada pocos segundos.
function useRealtime(userId, onEvent) {
  const handler = useRef(onEvent);
  handler.current = onEvent;
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!userId) return undefined;
    let socket;
    let timer;
    let attempts = 0;
    let closed = false;
    const base = API.startsWith('http')
      ? API.replace(/^http/, 'ws')
      : `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}${API}`;

    const connect = () => {
      socket = new WebSocket(`${base}/ws?userId=${encodeURIComponent(userId)}`);
      socket.onopen = () => { attempts = 0; setConnected(true); };
      socket.onmessage = event => {
        try { handler.current(JSON.parse(event.data)); } catch { /* ignorar */ }
      };
      socket.onclose = () => {
        setConnected(false);
        if (!closed) timer = setTimeout(connect, Math.min(1000 * 2 ** attempts++, 15000));
      };
    };
    connect();
    return () => { closed = true; clearTimeout(timer); socket?.close(); };
  }, [userId]);

  return connected;
}

/* ------------------------------------------------------------------ componentes chicos */

function Avatar({ name, color }) {
  return <span className="avatar" style={{ background: color || '#8a7f76' }}>{initials(name)}</span>;
}

function Sheet({ title, onClose, children }) {
  return (
    <div className="sheet-backdrop" onClick={event => event.target === event.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-label={title}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ chat */

function ChatPanel({ conversationId, profile, event, connected, onRead, onError }) {
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(true);
  const endRef = useRef(null);
  const onReadRef = useRef(onRead);
  const onErrorRef = useRef(onError);
  onReadRef.current = onRead;
  onErrorRef.current = onError;

  const add = useCallback(list => {
    setMessages(previous => {
      const byId = new Map(previous.map(message => [message.id, message]));
      list.forEach(message => byId.set(message.id, message));
      return [...byId.values()].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    });
  }, []);

  const load = useCallback(async () => {
    add(await request(`/conversations/${conversationId}/messages`));
    await post(`/conversations/${conversationId}/read`);
    onReadRef.current?.();
  }, [conversationId, add]);

  useEffect(() => {
    let active = true;
    setMessages([]);
    setLoading(true);
    load()
      .catch(cause => onErrorRef.current?.(cause))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [load]);

  // Mensaje nuevo por WebSocket
  useEffect(() => {
    if (event?.type !== 'message' || event.conversationId !== conversationId) return;
    add([event.message]);
    if (event.message.sender_id !== profile.id) {
      post(`/conversations/${conversationId}/read`).then(() => onReadRef.current?.()).catch(() => {});
    }
  }, [event, conversationId, profile.id, add]);

  // Sin WebSocket: consulta periodica
  useEffect(() => {
    if (connected) return undefined;
    const timer = setInterval(() => {
      if (!document.hidden) load().catch(() => {});
    }, 5000);
    return () => clearInterval(timer);
  }, [connected, load]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length]);

  async function send(submitEvent) {
    submitEvent.preventDefault();
    const texto = text.trim();
    if (!texto) return;
    setText('');
    try {
      add([await post(`/conversations/${conversationId}/messages`, { texto })]);
    } catch (cause) {
      setText(texto);
      onErrorRef.current?.(cause);
    }
  }

  return (
    <div className="chat-panel">
      <div className="chat-messages">
        {messages.map(message => (
          message.es_evento_tarea ? (
            <div className="task-event" key={message.id}>
              📌 <strong>{message.sender_id === profile.id ? 'Vos' : message.sender_nombre}</strong>: {message.texto}
            </div>
          ) : (
            <article className={`message ${message.sender_id === profile.id ? 'mine' : ''}`} key={message.id}>
              {message.sender_id !== profile.id && <small className="who">{message.sender_nombre}</small>}
              <span>{message.texto}</span>
              <time>{formatTime(message.created_at)}</time>
            </article>
          )
        ))}
        {!loading && !messages.length && <p className="empty">Escribí el primer mensaje 👋</p>}
        <div ref={endRef} />
      </div>
      <form className="composer" onSubmit={send}>
        <input
          value={text}
          onChange={event_ => setText(event_.target.value)}
          placeholder="Escribir mensaje"
          autoComplete="off"
        />
        <button type="submit" aria-label="Enviar">➤</button>
      </form>
    </div>
  );
}

/* ------------------------------------------------------------------ tareas */

function TaskCard({ task, profile, onTake, onStatus, onRemind }) {
  const status = task.estado_visible || task.estado;
  const executor = task.assignee_user_id === profile.id || task.taken_by === profile.id;
  const target = task.assignee_group_id
    ? `Grupo ${task.assignee_group_nombre}${task.taken_by_nombre ? ` · lo tomó ${task.taken_by_nombre}` : ''}`
    : task.assignee_user_id === profile.id ? 'Para vos' : `Para ${task.assignee_user_nombre}`;

  return (
    <article className="card task-card">
      <div>
        <strong className={task.estado === 'done' ? 'done' : ''}>{task.titulo}</strong>
        {task.detalle && <small>{task.detalle}</small>}
        <small>
          {target}
          {task.created_by !== profile.id && ` · de ${task.created_by_nombre}`}
          {task.due_date && ` · vence ${formatDate(task.due_date)}`}
        </small>
      </div>
      <div className="task-actions">
        <span className={`status ${status}`}>{ESTADO_LABEL[status] || status}</span>
        {task.assignee_group_id && !task.taken_by && task.estado !== 'done' && (
          <button className="secondary" onClick={() => onTake(task.id)}>Tomar</button>
        )}
        {task.created_by === profile.id && task.estado !== 'done' && (
          <button className="secondary" onClick={() => onRemind(task.id)}>Recordar</button>
        )}
        {executor && task.estado !== 'done' && (
          <>
            {task.estado === 'pending' && (
              <button className="secondary" onClick={() => onStatus(task.id, 'in_progress')}>En curso</button>
            )}
            <button className="secondary" onClick={() => onStatus(task.id, 'done')}>Hecha</button>
          </>
        )}
      </div>
    </article>
  );
}

function TaskSheet({ groups, contacts, profile, defaultGroupId, onClose, onCreate }) {
  const [titulo, setTitulo] = useState('');
  const [detalle, setDetalle] = useState('');
  const [due, setDue] = useState('');
  const [target, setTarget] = useState('group');
  const [assignee, setAssignee] = useState(defaultGroupId || groups[0]?.id || '');
  const linked = contacts.filter(contact => contact.linked_user_id);

  function changeTarget(next) {
    setTarget(next);
    setAssignee(next === 'group' ? defaultGroupId || groups[0]?.id || '' : profile.id);
  }

  function submit(event) {
    event.preventDefault();
    if (!titulo.trim() || !assignee) return;
    onCreate({
      titulo: titulo.trim(),
      detalle: detalle.trim(),
      due_date: due || null,
      assignee_user_id: target === 'user' ? assignee : null,
      assignee_group_id: target === 'group' ? assignee : null
    });
  }

  return (
    <Sheet title="Delegar tarea" onClose={onClose}>
      <form onSubmit={submit}>
        <label>Título</label>
        <input value={titulo} onChange={event => setTitulo(event.target.value)} required maxLength={140} />
        <label>Detalle</label>
        <textarea value={detalle} onChange={event => setDetalle(event.target.value)} maxLength={1000} />
        <label>Fecha de vencimiento</label>
        <input type="date" value={due} onChange={event => setDue(event.target.value)} />
        <label>Asignar a</label>
        <div className="target-options">
          <button type="button" className={target === 'group' ? 'active' : ''} onClick={() => changeTarget('group')}>Grupo</button>
          <button type="button" className={target === 'user' ? 'active' : ''} onClick={() => changeTarget('user')}>Persona</button>
        </div>
        <select value={assignee} onChange={event => setAssignee(event.target.value)} required>
          {target === 'group' ? (
            <>
              <option value="">Seleccionar grupo</option>
              {groups.map(group => <option key={group.id} value={group.id}>{group.emoji} {group.nombre}</option>)}
            </>
          ) : (
            <>
              <option value="">Seleccionar persona</option>
              <option value={profile.id}>Yo mismo/a</option>
              {linked.map(contact => (
                <option key={contact.id} value={contact.linked_user_id}>{contact.nombre}</option>
              ))}
            </>
          )}
        </select>
        <button className="primary" type="submit">Delegar</button>
      </form>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ grupos y contactos */

function GroupSheet({ contacts, onClose, onCreate }) {
  const [nombre, setNombre] = useState('');
  const [emoji, setEmoji] = useState(EMOJIS[0]);
  const [selected, setSelected] = useState([]);
  const linked = contacts.filter(contact => contact.linked_user_id);

  const toggle = id =>
    setSelected(list => (list.includes(id) ? list.filter(item => item !== id) : [...list, id]));

  return (
    <Sheet title="Nuevo grupo" onClose={onClose}>
      <form onSubmit={event => { event.preventDefault(); onCreate({ nombre: nombre.trim(), emoji, memberIds: selected }); }}>
        <label>Nombre</label>
        <input value={nombre} onChange={event => setNombre(event.target.value)} required maxLength={60} placeholder="Ej: Amigos del club" />
        <label>Ícono</label>
        <div className="emoji-picker">
          {EMOJIS.map(item => (
            <button type="button" key={item} className={item === emoji ? 'active' : ''} onClick={() => setEmoji(item)}>{item}</button>
          ))}
        </div>
        <label>Miembros</label>
        <div className="pick">
          {linked.map(contact => (
            <label key={contact.id} className="chip">
              <input
                type="checkbox"
                checked={selected.includes(contact.linked_user_id)}
                onChange={() => toggle(contact.linked_user_id)}
              />
              {contact.nombre}
            </label>
          ))}
          {!linked.length && <p className="empty">Solo se pueden agregar contactos que ya usan Casita. Importá tus contactos primero.</p>}
        </div>
        <button className="primary" type="submit">Crear grupo</button>
      </form>
    </Sheet>
  );
}

function MembersSheet({ group, contacts, profile, onClose, onChanged, onError }) {
  const [members, setMembers] = useState([]);
  const [selected, setSelected] = useState([]);
  const isAdmin = group.role === 'admin';

  const load = useCallback(
    () => request(`/groups/${group.id}/members`).then(setMembers).catch(onError),
    [group.id, onError]
  );
  useEffect(() => { load(); }, [load]);

  const candidates = contacts.filter(
    contact => contact.linked_user_id && !members.some(member => member.id === contact.linked_user_id)
  );

  async function add() {
    try {
      await post(`/groups/${group.id}/members`, { userIds: selected });
      setSelected([]);
      await load();
      onChanged();
    } catch (cause) { onError(cause); }
  }

  // Sacar a alguien (admin) o salir uno mismo del grupo.
  async function takeOut(member) {
    const self = member.id === profile.id;
    const question = self ? `¿Salir del grupo "${group.nombre}"?` : `¿Sacar a ${member.nombre} del grupo?`;
    if (!window.confirm(question)) return;
    try {
      await request(`/groups/${group.id}/members/${member.id}`, { method: 'DELETE' });
      if (self) { onChanged(true); return; }
      await load();
      onChanged();
    } catch (cause) { onError(cause); }
  }

  async function remove() {
    if (!window.confirm(`¿Eliminar el grupo "${group.nombre}" para todos?`)) return;
    try {
      await request(`/groups/${group.id}`, { method: 'DELETE' });
      onChanged(true);
    } catch (cause) { onError(cause); }
  }

  return (
    <Sheet title={`${group.emoji} ${group.nombre}`} onClose={onClose}>
      <label>Miembros ({members.length})</label>
      <div className="list">
        {members.map(member => (
          <article className="card" key={member.id}>
            <Avatar name={member.nombre} color={member.color} />
            <div><strong>{member.nombre}</strong><small>{member.role === 'admin' ? 'Admin' : member.telefono || 'Miembro'}</small></div>
            {isAdmin && member.id !== profile.id && (
              <button className="secondary" onClick={() => takeOut(member)}>Sacar</button>
            )}
          </article>
        ))}
      </div>
      {isAdmin && candidates.length > 0 && (
        <>
          <label>Agregar</label>
          <div className="pick">
            {candidates.map(contact => (
              <label key={contact.id} className="chip">
                <input
                  type="checkbox"
                  checked={selected.includes(contact.linked_user_id)}
                  onChange={() => setSelected(list => (list.includes(contact.linked_user_id)
                    ? list.filter(id => id !== contact.linked_user_id)
                    : [...list, contact.linked_user_id]))}
                />
                {contact.nombre}
              </label>
            ))}
          </div>
          <button className="primary" disabled={!selected.length} onClick={add}>Agregar al grupo</button>
        </>
      )}
      <button className="secondary" onClick={() => takeOut({ id: profile.id, nombre: profile.nombre })}>Salir del grupo</button>
      {isAdmin && <button className="danger" onClick={remove}>Eliminar grupo</button>}
    </Sheet>
  );
}

function ImportSheet({ onClose, onImport }) {
  const [text, setText] = useState('');

  async function readFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setText(contactsToText(parseContactsFile(await file.text())));
  }

  const list = parseLines(text);

  return (
    <Sheet title="Importar contactos" onClose={onClose}>
      <p className="hint">Pegá un contacto por línea (nombre y email) o subí un archivo .vcf / .csv exportado del teléfono. Con el email se le envía una solicitud: el chat, los grupos y las tareas se activan cuando la otra persona acepta. El teléfono es opcional y solo sirve como dato.</p>
      <label>Pegar</label>
      <textarea
        value={text}
        onChange={event => setText(event.target.value)}
        placeholder={'Ana López, ana@correo.com, +54 9 11 4444-1111\nPedro, pedro@correo.com'}
      />
      <label>O subir archivo</label>
      <input type="file" accept=".vcf,.csv,.txt" onChange={readFile} />
      <button className="primary" disabled={!list.length} onClick={() => onImport(list)}>
        Importar {list.length ? `(${list.length})` : ''}
      </button>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ login */

// Alta/entrada SIN verificacion. Solo aparece si el servidor corre con ALLOW_DEV_AUTH=true.
function DevLogin({ onReady }) {
  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  const [error, setError] = useState('');
  const [demoUsers, setDemoUsers] = useState([]);

  useEffect(() => {
    fetch(`${API}/profiles/demo`, { credentials: 'include' })
      .then(response => (response.ok ? response.json() : []))
      .then(setDemoUsers)
      .catch(() => setDemoUsers([]));
  }, []);

  async function save(event) {
    event.preventDefault();
    setError('');
    try {
      const profile = await post('/profiles', { nombre, telefono });
      localStorage.setItem('casita_user_id', profile.id);
      onReady(profile);
    } catch (cause) {
      setError(cause.message);
    }
  }

  return (
    <div className="demo-users">
      <p>Solo desarrollo</p>
      <form onSubmit={save}>
        <label>Nombre</label>
        <input value={nombre} onChange={event => setNombre(event.target.value)} required />
        <label>Teléfono</label>
        <input value={telefono} onChange={event => setTelefono(event.target.value)} placeholder="+54 9 11 5555-0000" />
        {error && <div className="error">{error}</div>}
        <button className="primary" type="submit">Entrar sin verificar</button>
      </form>
      {demoUsers.length > 0 && (
        <div className="demo-grid" style={{ marginTop: 12 }}>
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
      )}
    </div>
  );
}

function Login({ onReady }) {
  const [config, setConfig] = useState(null);
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const googleSlot = useRef(null);

  useEffect(() => {
    fetch(`${API}/auth/config`, { credentials: 'include' })
      .then(response => (response.ok ? response.json() : Promise.reject()))
      .then(setConfig)
      .catch(() => setConfig({ magic_link: true }));
  }, []);

  // Llegada desde el link del email: ?login_token=...
  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('login_token');
    if (!token) return;
    window.history.replaceState({}, '', window.location.pathname); // el token no queda en la barra
    setBusy(true);
    post('/auth/magic/verify', { token })
      .then(onReady)
      .catch(cause => setError(cause.message))
      .finally(() => setBusy(false));
  }, [onReady]);

  // Boton oficial de Google Identity Services
  useEffect(() => {
    const clientId = config?.google_client_id;
    if (!clientId) return;
    const init = () => {
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: async response => {
          setError('');
          try {
            onReady(await post('/auth/google', { credential: response.credential }));
          } catch (cause) {
            setError(cause.message);
          }
        }
      });
      if (googleSlot.current) {
        window.google.accounts.id.renderButton(googleSlot.current, {
          theme: 'outline', size: 'large', width: 300, text: 'continue_with', locale: 'es'
        });
      }
    };
    if (window.google?.accounts?.id) { init(); return; }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = init;
    document.head.appendChild(script);
  }, [config, onReady]);

  async function sendLink(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      await post('/auth/magic/request', { email });
      setSentTo(email.trim());
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="setup">
      <div className="setup-card">
        <div className="house-logo">⌂</div>
        <h1>Casita</h1>
        <p>Entrá para ver tus grupos.</p>

        {sentTo ? (
          <div className="login-sent">
            <strong>Revisá tu correo</strong>
            <p>Te enviamos un link a <b>{sentTo}</b>. Vale 15 minutos y se usa una sola vez.</p>
            <button type="button" className="secondary" onClick={() => setSentTo('')}>Usar otro email</button>
          </div>
        ) : (
          <>
            {config?.google_client_id && (
              <>
                <div className="google-slot" ref={googleSlot} />
                <div className="login-sep"><span>o con tu email</span></div>
              </>
            )}
            <form onSubmit={sendLink}>
              <label>Email</label>
              <input
                type="email"
                value={email}
                onChange={event => setEmail(event.target.value)}
                placeholder="vos@ejemplo.com"
                autoComplete="email"
                required
              />
              <button className="primary" type="submit" disabled={busy}>
                {busy ? 'Un momento…' : 'Enviarme un link para entrar'}
              </button>
            </form>
          </>
        )}
        {error && <div className="error">{error}</div>}

        {config?.dev && <DevLogin onReady={onReady} />}
      </div>
    </main>
  );
}

// "Mi cuenta": nombre, telefono (solo informativo), correo de recuperacion y cierre de sesiones.
function AccountSheet({ profile, onClose, onProfile, onSignOutAll, onError }) {
  const [nombre, setNombre] = useState(profile.nombre || '');
  const [telefono, setTelefono] = useState(profile.telefono || '');
  const [recovery, setRecovery] = useState('');
  const [sent, setSent] = useState(false);

  const guard = action => async () => {
    try { await action(); } catch (cause) { onError(cause); }
  };
  const save = guard(async () => {
    onProfile(await request('/me', { method: 'PATCH', body: JSON.stringify({ nombre, telefono }) }));
    onClose();
  });
  const sendRecovery = guard(async () => {
    await post('/me/recovery-email', { email: recovery });
    setSent(true);
  });
  const removeRecovery = guard(async () => {
    onProfile(await request('/me/recovery-email', { method: 'DELETE' }));
  });

  const [pushOn, setPushOn] = useState(false);
  useEffect(() => { currentPushSubscription().then(sub => setPushOn(Boolean(sub))).catch(() => {}); }, []);
  const togglePush = guard(async () => {
    if (pushOn) { await disablePush(); setPushOn(false); return; }
    await enablePush();
    setPushOn(true);
  });

  return (
    <Sheet title="Mi cuenta" onClose={onClose}>
      <label>Email principal</label>
      <input value={profile.email || ''} disabled />
      <label>Nombre</label>
      <input value={nombre} onChange={event => setNombre(event.target.value)} />
      <label>Teléfono (opcional, solo como dato)</label>
      <input value={telefono} onChange={event => setTelefono(event.target.value)} placeholder="+54 9 11 5555-0000" />
      <button className="primary" onClick={save}>Guardar</button>

      <h2 className="section-title">Correo de recuperación</h2>
      {profile.recovery_email ? (
        <>
          <p className="hint">
            Verificado: <strong>{profile.recovery_email}</strong>. Con este correo también podés entrar si perdés el principal;
            cada vez que se use, avisamos al correo principal.
          </p>
          <button className="secondary" onClick={removeRecovery}>Quitar correo de recuperación</button>
        </>
      ) : (
        <>
          <p className="hint">Agregá un segundo correo para no perder tu cuenta. Te enviamos un link para confirmarlo.</p>
          <input type="email" value={recovery} onChange={event => { setRecovery(event.target.value); setSent(false); }} placeholder="otro@correo.com" />
          <button className="secondary" disabled={!recovery} onClick={sendRecovery}>Enviar link de confirmación</button>
          {sent && <p className="hint">Si el correo se puede usar, te llegará un link (vale 15 minutos).</p>}
        </>
      )}

      <h2 className="section-title">Notificaciones</h2>
      <p className="hint">Avisos en este dispositivo de mensajes nuevos y de tareas que te asignan.</p>
      <button className="secondary" disabled={!pushSupported()} onClick={togglePush}>
        {!pushSupported() ? 'Este navegador no permite notificaciones' : pushOn ? 'Desactivar notificaciones' : 'Activar notificaciones'}
      </button>

      <h2 className="section-title">Seguridad</h2>
      <button className="danger" onClick={onSignOutAll}>Cerrar todas las sesiones</button>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ app */

function App() {
  const [profile, setProfile] = useState(null);
  const [booting, setBooting] = useState(true);
  const [requests, setRequests] = useState([]);
  const [screen, setScreen] = useState('home');
  const [groups, setGroups] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [selectedGroupId, setSelectedGroupId] = useState(null);
  const [activeDmId, setActiveDmId] = useState(null);
  const [groupTab, setGroupTab] = useState('chat');
  const [voiceChannels, setVoiceChannels] = useState([]);
  const [taskFilter, setTaskFilter] = useState('mine');
  const [sheet, setSheet] = useState(null); // 'task' | 'group' | 'members' | 'import' | 'chat'
  const [toast, setToast] = useState(null);
  const [lastEvent, setLastEvent] = useState(null);

  const selectedGroup = groups.find(group => group.id === selectedGroupId) || null;
  const activeDm = conversations.find(conversation => conversation.id === activeDmId) || null;
  // CAS-HAL-29: si la otra persona me eliminó de sus contactos, el chat abierto deja de existir.
  const dmVisto = useRef(false);
  useEffect(() => {
    if (screen !== 'dm' || !activeDmId) { dmVisto.current = false; return; }
    if (activeDm) { dmVisto.current = true; return; }
    if (dmVisto.current) {
      dmVisto.current = false;
      setActiveDmId(null);
      setScreen('direct');
      setToast({ text: 'Este chat ya no está disponible: ya no son contactos.', kind: 'error', id: Date.now() });
    }
  }, [screen, activeDmId, activeDm]);
  const openConversationId =
    screen === 'group' && groupTab === 'chat' ? selectedGroup?.conversation_id
      : screen === 'dm' ? activeDm?.id : null;

  const notify = useCallback((text, kind = 'info') => setToast({ text, kind, id: Date.now() }), []);
  const fail = useCallback(cause => notify(cause?.message || 'Ocurrió un error', 'error'), [notify]);
  const run = action => async (...args) => {
    try { await action(...args); } catch (cause) { fail(cause); }
  };

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  const loadData = useCallback(async () => {
    const [groupData, taskData, contactData, conversationData, requestData] = await Promise.all([
      request('/groups'),
      request('/tasks'),
      request('/contacts'),
      request('/conversations'),
      request('/contacts/requests')
    ]);
    setRequests(requestData);
    setGroups(groupData);
    setTasks(taskData);
    setContacts(contactData);
    setConversations(conversationData);
  }, []);

  // Solo contadores de no leidos
  const refreshBadges = useCallback(async () => {
    const [groupData, conversationData] = await Promise.all([request('/groups'), request('/conversations')]);
    setGroups(groupData);
    setConversations(conversationData);
  }, []);

  const loadVoice = useCallback(async groupId => {
    setVoiceChannels(await request(`/groups/${groupId}/voice`));
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem('casita_user_id');
    setProfile(null);
    setScreen('home');
    setSelectedGroupId(null);
    setActiveDmId(null);
    setGroups([]); setTasks([]); setContacts([]); setConversations([]); setRequests([]);
  }, []);

  useEffect(() => {
    window.addEventListener('casita:unauthorized', logout);
    return () => window.removeEventListener('casita:unauthorized', logout);
  }, [logout]);

  useEffect(() => {
    request('/me')
      .then(setProfile)
      .catch(() => localStorage.removeItem('casita_user_id'))
      .finally(() => setBooting(false));
  }, []);

  const signOut = useCallback(async () => {
    await disablePush();
    await post('/auth/logout').catch(() => {});
    logout();
  }, [logout]);

  useEffect(() => {
    if (profile) loadData().catch(fail);
  }, [profile, loadData, fail]);

  // Link de confirmacion del correo de recuperacion (?verify_recovery=TOKEN): se guarda hasta tener sesion.
  useEffect(() => {
    const url = new URL(window.location.href);
    const token = url.searchParams.get('verify_recovery');
    if (!token) return;
    try { sessionStorage.setItem('casita_verify_recovery', token); } catch { /* sin storage */ }
    url.searchParams.delete('verify_recovery');
    window.history.replaceState({}, '', url.pathname + url.search + url.hash);
  }, []);

  useEffect(() => {
    if (!profile) return;
    let token = null;
    try { token = sessionStorage.getItem('casita_verify_recovery'); } catch { /* sin storage */ }
    if (!token) return;
    try { sessionStorage.removeItem('casita_verify_recovery'); } catch { /* sin storage */ }
    post('/me/recovery-email/verify', { token })
      .then(updated => { setProfile(updated); notify('Correo de recuperación confirmado'); })
      .catch(fail);
  }, [profile?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Eventos del servidor
  const stateRef = useRef({});
  const profileIdRef = useRef(null);
  profileIdRef.current = profile?.id;
  const goHomeRef = useRef(() => {});
  stateRef.current = { openConversationId, screen, groupTab, selectedGroupId };
  const connected = useRealtime(profile?.id, event => {
    setLastEvent(event);
    const state = stateRef.current;
    if (event.type === 'message') {
      if (event.conversationId !== state.openConversationId) refreshBadges().catch(() => {});
      if (event.message?.es_evento_tarea) request('/tasks').then(setTasks).catch(() => {});
    }
    if (event.type === 'contact_request' || event.type === 'contact_update') {
      loadData().catch(() => {});
    }
    if (event.type === 'group_update') {
      // Si me sacaron del grupo que tengo abierto, vuelvo al inicio.
      if (event.removedUserId === profileIdRef.current && state.selectedGroupId === event.groupId) goHomeRef.current();
      loadData().catch(() => {});
    }
    if (event.type === 'voice') {
      // Contador 🔊 de las burbujas del inicio (en_voz) y, si estoy en la pestaña Voz de ese grupo, la lista.
      refreshBadges().catch(() => {});
      if (state.screen === 'group' && state.groupTab === 'voz' && event.groupId === state.selectedGroupId) {
        loadVoice(event.groupId).catch(() => {});
      }
    }
  });

  /* ---- navegacion ---- */

  const goHome = () => { setSelectedGroupId(null); setActiveDmId(null); setScreen('home'); };
  goHomeRef.current = goHome;

  const openGroup = group => {
    setSelectedGroupId(group.id);
    setGroupTab('chat');
    setScreen('group');
  };

  const changeGroupTab = run(async tab => {
    setGroupTab(tab);
    if (tab === 'voz' && selectedGroup) await loadVoice(selectedGroup.id);
  });

  const openDirect = run(async userId => {
    const { id } = await post(`/conversations/direct/${userId}`);
    setConversations(await request('/conversations'));
    setActiveDmId(id);
    setSheet(null);
    setScreen('dm');
  });

  /* ---- acciones ---- */

  const createGroup = run(async data => {
    const group = await post('/groups', data);
    setSheet(null);
    setGroups(await request('/groups'));
    setConversations(await request('/conversations'));
    openGroup(group);
  });

  const createTask = run(async data => {
    await post('/tasks', data);
    setSheet(null);
    await loadData();
    notify('Tarea delegada');
  });

  const takeTask = run(async id => { await post(`/tasks/${id}/take`); await loadData(); });
  const changeTaskStatus = run(async (id, estado) => {
    await request(`/tasks/${id}/status`, { method: 'PATCH', body: JSON.stringify({ estado }) });
    await loadData();
  });
  const remindTask = run(async id => { await post(`/tasks/${id}/remind`); notify('Recordatorio enviado'); });

  const importContacts = run(async list => {
    const result = await post('/contacts/import', { contacts: list });
    setSheet(null);
    await loadData();
    const parts = [];
    if (result.vinculados) parts.push(`${result.vinculados} ya vinculados`);
    if (result.pendientes) parts.push(`${result.pendientes} esperando confirmación`);
    if (result.sin_email) parts.push(`${result.sin_email} sin email (no se pueden vincular)`);
    if (result.invalidos) parts.push(`${result.invalidos} omitidos`);
    notify(parts.join(' · ') || 'No se importó ningún contacto');
  });

  const answerRequest = run(async (id, accept) => {
    await post(`/contacts/requests/${id}/${accept ? 'accept' : 'decline'}`);
    await loadData();
    notify(accept ? 'Contacto aceptado' : 'Solicitud rechazada');
  });

  // CAS-HAL-12: eliminar un contacto. El vínculo es mutuo: se corta el chat directo y no se
  // pueden delegar tareas nuevas en ningún sentido (las tareas ya creadas se pueden terminar).
  const removeContact = run(async contact => {
    const aviso = contact.linked_user_id
      ? `¿Eliminar a ${contact.nombre} de tus contactos? Ya no van a poder chatear ni delegarse tareas nuevas.`
      : `¿Eliminar a ${contact.nombre} de tus contactos?`;
    if (!window.confirm(aviso)) return;
    await request(`/contacts/${contact.id}`, { method: 'DELETE' });
    await loadData();
    notify('Contacto eliminado');
  });

  const signOutAll = run(async () => {
    await disablePush();
    await post('/auth/logout-all');
    logout();
  });

  const joinVoice = run(async channelId => {
    await post(`/voice/${channelId}/join`);
    await loadVoice(selectedGroup.id);
    notify('Conectado al canal (el audio todavía no está activo)');
  });
  const leaveVoice = run(async () => { await post('/voice/leave'); await loadVoice(selectedGroup.id); });
  const createVoice = run(async () => {
    const nombre = window.prompt('Nombre del canal de voz');
    if (!nombre?.trim()) return;
    await post(`/groups/${selectedGroup.id}/voice`, { nombre: nombre.trim() });
    await loadVoice(selectedGroup.id);
  });

  if (booting) return null;
  if (!profile) return <Login onReady={setProfile} />;

  /* ---- derivados ---- */

  const mineTasks = tasks.filter(task => task.assignee_user_id === profile.id || task.taken_by === profile.id);
  const taskLists = {
    mine: mineTasks.filter(task => task.estado !== 'done'),
    delegated: tasks.filter(task => task.created_by === profile.id),
    late: mineTasks.filter(task => task.estado_visible === 'overdue'),
    done: tasks.filter(task => task.estado === 'done')
  };
  const groupTasks = selectedGroup ? tasks.filter(task => task.assignee_group_id === selectedGroup.id) : [];
  const directs = conversations.filter(conversation => conversation.tipo === 'direct');
  const unreadGroups = groups.reduce((sum, group) => sum + (group.no_leidos || 0), 0);
  const unreadDirect = directs.reduce((sum, conversation) => sum + (conversation.no_leidos || 0), 0);
  const myVoice = voiceChannels.find(channel => channel.participants?.some(p => p.id === profile.id));

  const isChat = (screen === 'group' && groupTab === 'chat') || screen === 'dm';
  const title = {
    home: 'Mi Casita', tasks: 'Tareas', contacts: 'Contactos', direct: 'Mensajes directos',
    group: `${selectedGroup?.emoji || ''} ${selectedGroup?.nombre || 'Grupo'}`,
    dm: activeDm?.peer_nombre || 'Chat'
  }[screen];
  const taskProps = { profile, onTake: takeTask, onStatus: changeTaskStatus, onRemind: remindTask };
  const showFab = screen === 'tasks' || screen === 'home' || (screen === 'group' && groupTab === 'tareas');

  return (
    <div className="app">
      <header>
        {(screen === 'group' || screen === 'dm') && (
          <button className="icon" onClick={() => (screen === 'dm' ? setScreen('direct') : goHome())} aria-label="Volver">←</button>
        )}
        <div className="title">
          <h1>{title}</h1>
          <small>{screen === 'group' && selectedGroup ? `${selectedGroup.miembros} miembros` : profile.nombre}</small>
        </div>
        <div className="header-actions">
          {screen === 'group' && (
            <button className="icon" onClick={() => setSheet('members')} aria-label="Miembros">👥</button>
          )}
          <button className="icon" onClick={() => setSheet('account')} title="Mi cuenta" aria-label="Mi cuenta">👤</button>
          <button className="icon logout" onClick={signOut} title="Cerrar sesión" aria-label="Cerrar sesión">↪</button>
        </div>
      </header>

      <main className={isChat ? 'main-chat' : ''}>
        {screen === 'home' && (
          <>
            <section className="house">
              <div className="orbit-ring" />
              <div className="center-house">
                <div className="house-mark">⌂</div>
                <strong>{profile.nombre}</strong>
              </div>
              {[...groups, null].map((group, index, all) => {
                const angle = -Math.PI / 2 + (index * 2 * Math.PI) / all.length;
                const style = { left: `${50 + 37 * Math.cos(angle)}%`, top: `${50 + 37 * Math.sin(angle)}%` };
                return group ? (
                  <button key={group.id} className="bubble" style={{ ...style, '--bg': group.bg }} onClick={() => openGroup(group)}>
                    <span className="bubble-icon">
                      {group.emoji || '●'}
                      {group.no_leidos > 0 && <i className="badge">{group.no_leidos}</i>}
                      {group.en_voz > 0 && <i className="voice-dot">🔊{group.en_voz}</i>}
                    </span>
                    <small>{group.nombre}</small>
                  </button>
                ) : (
                  <button key="new" className="bubble add" style={style} onClick={() => setSheet('group')}>
                    <span className="bubble-icon">＋</span>
                    <small>Nuevo</small>
                  </button>
                );
              })}
            </section>
            <h2 className="section-title">Tareas que te delegaron</h2>
            <div className="task-list">
              {taskLists.mine.slice(0, 3).map(task => <TaskCard key={task.id} task={task} {...taskProps} />)}
              {!taskLists.mine.length && <p className="empty">No tenés tareas pendientes 🎉</p>}
            </div>
          </>
        )}

        {screen === 'group' && selectedGroup && (
          <section className="group-detail">
            <div className="tabs">
              {[['chat', '💬 Chat'], ['voz', '🔊 Voz'], ['tareas', '✅ Tareas']].map(([id, label]) => (
                <button key={id} className={groupTab === id ? 'active' : ''} onClick={() => changeGroupTab(id)}>{label}</button>
              ))}
            </div>

            {groupTab === 'chat' && (
              <ChatPanel
                key={selectedGroup.conversation_id}
                conversationId={selectedGroup.conversation_id}
                profile={profile}
                event={lastEvent}
                connected={connected}
                onRead={refreshBadges}
                onError={fail}
              />
            )}

            {groupTab === 'voz' && (
              <div className="voice-panel">
                {voiceChannels.map(channel => {
                  const inside = channel.participants.some(person => person.id === profile.id);
                  return (
                    <article className={`card ${inside ? 'live' : ''}`} key={channel.id}>
                      <span className="emoji">🔊</span>
                      <div>
                        <strong>{channel.nombre}</strong>
                        <small>
                          {channel.participants.length
                            ? channel.participants.map(person => person.nombre.split(' ')[0]).join(', ')
                            : 'Vacío'}
                        </small>
                      </div>
                      {inside
                        ? <button className="secondary" onClick={leaveVoice}>Salir</button>
                        : <button className="secondary" onClick={() => joinVoice(channel.id)}>{myVoice ? 'Cambiar' : 'Entrar'}</button>}
                    </article>
                  );
                })}
                {!voiceChannels.length && <p className="empty">No hay canales de voz.</p>}
                <button className="secondary wide" onClick={createVoice}>＋ Crear canal de voz</button>
                <p className="hint">Hoy solo se registra quién está en cada canal. El audio en vivo (LiveKit) está pendiente.</p>
              </div>
            )}

            {groupTab === 'tareas' && (
              <div className="task-list">
                {groupTasks.map(task => <TaskCard key={task.id} task={task} {...taskProps} />)}
                {!groupTasks.length && <p className="empty">No hay tareas para este grupo.</p>}
              </div>
            )}
          </section>
        )}

        {screen === 'direct' && (
          <section>
            <button className="primary compact" onClick={() => setSheet('chat')}>Nuevo chat</button>
            <div className="list">
              {directs.map(conversation => (
                <article className="card clickable" key={conversation.id} onClick={() => { setActiveDmId(conversation.id); setScreen('dm'); }}>
                  <Avatar name={conversation.peer_nombre} color={conversation.peer_color} />
                  <div>
                    <strong>{conversation.peer_nombre}</strong>
                    <small>{conversation.ultimo_texto || 'Chat nuevo'}</small>
                  </div>
                  {conversation.no_leidos > 0 && <i className="badge static">{conversation.no_leidos}</i>}
                </article>
              ))}
              {!directs.length && <p className="empty">Todavía no tenés chats. Tocá “Nuevo chat”.</p>}
            </div>
          </section>
        )}

        {screen === 'dm' && activeDm && (
          <ChatPanel
            key={activeDm.id}
            conversationId={activeDm.id}
            profile={profile}
            event={lastEvent}
            connected={connected}
            onRead={refreshBadges}
            onError={fail}
          />
        )}

        {screen === 'contacts' && (
          <section>
            <button className="primary compact" onClick={() => setSheet('import')}>Importar contactos</button>
            {requests.length > 0 && (
              <>
                <h2 className="section-title">Solicitudes de contacto</h2>
                <div className="list">
                  {requests.map(item => (
                    <article className="card" key={item.id}>
                      <Avatar name={item.de_nombre} color={item.de_color} />
                      <div><strong>{item.de_nombre}</strong><small>{item.de_email} quiere agregarte</small></div>
                      <button className="secondary" onClick={() => answerRequest(item.id, true)}>Aceptar</button>
                      <button className="secondary" onClick={() => answerRequest(item.id, false)}>Rechazar</button>
                    </article>
                  ))}
                </div>
              </>
            )}
            <div className="list">
              {contacts.map(contact => (
                <article
                  className={`card ${contact.linked_user_id ? 'clickable' : ''}`}
                  key={contact.id}
                  onClick={() => contact.linked_user_id && openDirect(contact.linked_user_id)}
                >
                  <Avatar name={contact.nombre} />
                  <div><strong>{contact.nombre}</strong><small>{contact.email || contact.telefono}</small></div>
                  {contact.estado === 'linked' && <span className="status linked">En Casita</span>}
                  {contact.estado === 'invited' && <span className="status pending">Esperando confirmación</span>}
                  {contact.estado === 'no_email' && <span className="status pending">Sin email</span>}
                  <button
                    className="secondary"
                    aria-label={`Eliminar a ${contact.nombre}`}
                    onClick={event => { event.stopPropagation(); removeContact(contact); }}
                  >Eliminar</button>
                </article>
              ))}
              {!contacts.length && <p className="empty">Todavía no tenés contactos.</p>}
            </div>
          </section>
        )}

        {screen === 'tasks' && (
          <section>
            <div className="task-filters">
              {[['mine', 'Para mí'], ['delegated', 'Delegué'], ['late', 'Vencidas'], ['done', 'Hechas']].map(([id, label]) => (
                <button key={id} className={taskFilter === id ? 'active' : ''} onClick={() => setTaskFilter(id)}>
                  {label}{taskLists[id].length ? ` (${taskLists[id].length})` : ''}
                </button>
              ))}
            </div>
            <div className="task-list">
              {taskLists[taskFilter].map(task => <TaskCard key={task.id} task={task} {...taskProps} />)}
              {!taskLists[taskFilter].length && <p className="empty">No hay tareas en este filtro.</p>}
            </div>
          </section>
        )}
      </main>

      {showFab && <button className="task-fab" onClick={() => setSheet('task')} aria-label="Delegar tarea">＋</button>}

      {sheet === 'task' && (
        <TaskSheet
          groups={groups}
          contacts={contacts}
          profile={profile}
          defaultGroupId={screen === 'group' ? selectedGroupId : null}
          onClose={() => setSheet(null)}
          onCreate={createTask}
        />
      )}
      {sheet === 'group' && <GroupSheet contacts={contacts} onClose={() => setSheet(null)} onCreate={createGroup} />}
      {sheet === 'members' && selectedGroup && (
        <MembersSheet
          group={selectedGroup}
          contacts={contacts}
          profile={profile}
          onClose={() => setSheet(null)}
          onError={fail}
          onChanged={removed => {
            if (removed) { setSheet(null); goHome(); }
            loadData().catch(fail);
          }}
        />
      )}
      {sheet === 'account' && (
        <AccountSheet
          profile={profile}
          onClose={() => setSheet(null)}
          onProfile={setProfile}
          onSignOutAll={signOutAll}
          onError={fail}
        />
      )}
      {sheet === 'import' && <ImportSheet onClose={() => setSheet(null)} onImport={importContacts} />}
      {sheet === 'chat' && (
        <Sheet title="Nuevo chat" onClose={() => setSheet(null)}>
          <div className="list">
            {contacts.filter(contact => contact.linked_user_id).map(contact => (
              <article className="card clickable" key={contact.id} onClick={() => openDirect(contact.linked_user_id)}>
                <Avatar name={contact.nombre} />
                <div><strong>{contact.nombre}</strong><small>{contact.email || contact.telefono}</small></div>
              </article>
            ))}
            {!contacts.some(contact => contact.linked_user_id) && (
              <p className="empty">Ningún contacto usa Casita todavía.</p>
            )}
          </div>
        </Sheet>
      )}

      {toast && (
        <div className={`toast ${toast.kind}`} role="status" onClick={() => setToast(null)}>{toast.text}</div>
      )}

      {!isChat && (
        <nav>
          <button className={screen === 'home' || screen === 'group' ? 'active' : ''} onClick={goHome}>
            ⌂<span>Casita</span>{unreadGroups > 0 && <i className="badge nav">{unreadGroups}</i>}
          </button>
          <button className={screen === 'direct' ? 'active' : ''} onClick={() => setScreen('direct')}>
            💬<span>Directos</span>{unreadDirect > 0 && <i className="badge nav">{unreadDirect}</i>}
          </button>
          <button className={screen === 'tasks' ? 'active' : ''} onClick={() => setScreen('tasks')}>
            ✓<span>Tareas</span>{taskLists.mine.length > 0 && <i className="badge nav">{taskLists.mine.length}</i>}
          </button>
          <button className={screen === 'contacts' ? 'active' : ''} onClick={() => setScreen('contacts')}>
            ☺<span>Contactos</span>
          </button>
        </nav>
      )}
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
