// Casos de pantalla de la versión corregida de Casita (PR #4, rama feat/version-corregida).
// Se corre dentro de 21.83-correr-navegador-version-corregida.sh: servidor, base temporal y pantalla
// quedan en un sandbox sin red; Chrome del sistema en modo headless.
// Sin proveedor de correo, el servidor escribe el link de ingreso en su registro y el guion lo lee de ahí.
// Los correos son inventados al azar en cada corrida. No se imprime ni se guarda ningún token.
// Cada línea: ID | paso | esperado | obtenido | PASA, FALLA o DATO (sin esperado definido).
//   BASE (pantalla), REGISTRO (registro del servidor), SALIDA (carpeta de capturas), PLAYWRIGHT (ruta de playwright-core).
const { chromium } = require(process.env.PLAYWRIGHT);
const fs = require('fs');
const path = require('path');

const BASE = process.env.BASE || 'http://127.0.0.1:5173';
const REGISTRO = process.env.REGISTRO || 'servidor.log';
const SALIDA = process.env.SALIDA || '.';
const CORRIDA = String(Math.floor(100000 + Math.random() * 900000));
const MOVIL = { width: 390, height: 844 };
const cuenta = { PASA: 0, FALLA: 0, DATO: 0 };
const VISTOS = new Set();
const EXTERNO = (url) => { try { return !['127.0.0.1', 'localhost'].includes(new URL(url).hostname); } catch { return false; } };

const ver = (caso, paso, esperado, obtenido, ok) => {
  const estado = ok === null ? 'DATO' : ok ? 'PASA' : 'FALLA';
  cuenta[estado]++;
  const limpio = String(obtenido).replace(/\s+/g, ' ').replace(/[A-Za-z0-9_-]{43}/g, '[token]').slice(0, 420);
  console.log(`${caso} | ${paso} | esperado: ${esperado} | obtenido: ${limpio} | ${estado}`);
};
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

function tokenDelRegistro(direccion, clave = 'login_token') {
  for (let i = 0; i < 40; i++) {
    let hallado = null;
    for (const linea of fs.readFileSync(REGISTRO, 'utf8').split('\n')) {
      if (linea.includes(`Email para ${direccion}`)) {
        const m = linea.match(new RegExp(`${clave}=([A-Za-z0-9_-]+)`));
        if (m) hallado = m[1];
      }
    }
    if (hallado && !VISTOS.has(hallado)) { VISTOS.add(hallado); return hallado; }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
  }
  return '';
}

(async () => {
  fs.mkdirSync(SALIDA, { recursive: true });
  const navegador = await chromium.launch({ channel: 'chrome', chromiumSandbox: false, headless: true });
  const problemas = { js: [], pedidos: [], externos: [] };
  const websockets = [];

  const nuevaPersona = async (rotulo, tam = MOVIL) => {
    const contexto = await navegador.newContext({ locale: 'es-AR', viewport: tam, baseURL: BASE });
    const p = await contexto.newPage();
    p.setDefaultTimeout(6000);
    p.rotulo = rotulo;
    p.respuestas = [];
    p.on('console', (m) => {
      if (m.type() !== 'error') return;
      const url = m.location().url || '';
      const t = m.text().slice(0, 160);
      if (EXTERNO(url) || /net::ERR_/.test(t)) problemas.externos.push(`${rotulo}: ${t} ${url ? new URL(url).hostname : ''}`);
      else if (/Failed to load resource/.test(t)) problemas.pedidos.push(`${rotulo}: ${t} ${new URL(url).pathname}`);
      else problemas.js.push(`${rotulo}: consola: ${t}`);
    });
    p.on('pageerror', (x) => problemas.js.push(`${rotulo}: excepción: ${String(x).slice(0, 160)}`));
    p.on('requestfailed', (r) => { if (EXTERNO(r.url())) problemas.externos.push(`${rotulo}: pedido fallido ${new URL(r.url()).hostname}`); });
    p.on('response', (r) => { if (r.url().includes('/api/')) p.respuestas.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
    p.ws = { abiertos: 0, tipos: [] };
    p.on('websocket', (ws) => {
      p.ws.abiertos++;
      ws.on('framereceived', (f) => { try { p.ws.tipos.push(JSON.parse(f.payload).type); } catch { /* binario */ } });
    });
    p.contexto = contexto;
    return p;
  };

  const foto = (p, nombre) => p.screenshot({ path: path.join(SALIDA, nombre + '.png') });
  const texto = async (p, sel) => (await p.locator(sel).first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  const hay = async (loc, ms = 6000) => loc.first().waitFor({ state: 'visible', timeout: ms }).then(() => true, () => false);
  // Dentro de un chat o de un grupo no hay barra de navegación: primero se vuelve con la flecha.
  const nav = async (p, rotulo) => {
    for (let i = 0; i < 3 && !(await p.locator('nav').count()); i++) await p.locator('button[aria-label="Volver"]').click();
    await p.locator('nav button', { hasText: rotulo }).click();
  };
  const aviso = async (p) => (await texto(p, '.toast')) || '(sin aviso)';
  const bloque = async (nombre, f) => {
    try { await f(); } catch (x) {
      cuenta.FALLA++;
      console.log(`${nombre} | ERROR DEL GUION: ${String(x).split('\n').slice(0, 2).join(' | ').slice(0, 300)} | FALLA`);
    }
  };

  const correoAna = `qa.ana.${CORRIDA}@casita.invalid`;
  const correoBeto = `qa.beto.${CORRIDA}@casita.invalid`;
  const TEL = '+54 9 11 0000-0001';
  let A; let B;
  const apiA = async (metodo, ruta) => A.contexto.request.fetch(`${BASE}/api${ruta}`, { method: metodo, headers: { Origin: BASE } });

  // ---------------------------------------------------------------- ingreso
  const ingresar = async (p, correo, caso) => {
    await p.goto('/');
    await p.waitForSelector('.setup-card');
    const titulo = await texto(p, 'h1');
    const campos = await p.locator('form input[type=email]').count();
    const boton = await p.getByRole('button', { name: 'Enviarme un link para entrar' }).count();
    const devLogin = await p.locator('.demo-users').count();
    ver(`${caso}-01`, `${p.rotulo}: pantalla de ingreso`, 'título "Casita", campo de correo, botón del link y sin acceso de desarrollo',
      `h1 "${titulo}"; correo=${campos}; botón=${boton}; acceso de desarrollo=${devLogin}`, titulo === 'Casita' && campos === 1 && boton === 1 && devLogin === 0);
    await foto(p, `pan01-ingreso-${p.rotulo.toLowerCase()}`);
    await p.locator('form input[type=email]').fill(correo);
    await p.getByRole('button', { name: 'Enviarme un link para entrar' }).click();
    const enviado = await hay(p.getByText('Revisá tu correo'));
    ver(`${caso}-02`, `${p.rotulo}: pedir el link`, 'aviso "Revisá tu correo" con la dirección', `${enviado ? await texto(p, '.login-sent') : await aviso(p)}`,
      enviado && (await texto(p, '.login-sent')).includes(correo));
    const token = tokenDelRegistro(correo);
    await p.goto(`/?login_token=${token}`);
    const dentro = await hay(p.locator('nav'));
    const url = new URL(p.url());
    ver(`${caso}-03`, `${p.rotulo}: abrir el link del correo`, 'entra a "Mi Casita" y el token sale de la barra de direcciones',
      `entró=${dentro}; título "${await texto(p, 'header h1')}"; token en la URL=${url.search.includes('login_token') ? 'sí' : 'no'}`,
      dentro && (await texto(p, 'header h1')) === 'Mi Casita' && !url.search.includes('login_token'));
    await foto(p, `pan02-inicio-vacio-${p.rotulo.toLowerCase()}`);
  };

  await bloque('VC-PAN-ING', async () => {
    A = await nuevaPersona('Ana');
    B = await nuevaPersona('Beto');
    await ingresar(A, correoAna, 'VC-PAN-ING-A');
    await ingresar(B, correoBeto, 'VC-PAN-ING-B');
    // link reutilizado: no debe volver a entrar
    const otra = await nuevaPersona('Ana2');
    await otra.goto('/?login_token=' + [...VISTOS][0]);
    const falla = await hay(otra.locator('.error'));
    ver('VC-PAN-ING-04', 'Abrir otra vez un link ya usado', 'no entra y avisa con un texto en español',
      `${falla ? await texto(otra, '.error') : 'sin aviso'}; navegación visible=${await otra.locator('nav').count()}`, falla && (await otra.locator('nav').count()) === 0);
    await foto(otra, 'pan03-link-usado');
    await otra.contexto.close();
  });

  // ---------------------------------------------------------------- perfil
  const editarPerfil = async (p, nombre) => {
    await p.locator('button[aria-label="Mi cuenta"]').click();
    await hay(p.locator('.sheet'));
    const inputs = p.locator('.sheet input');
    await inputs.nth(1).fill(nombre);
    await inputs.nth(2).fill(TEL);
    if (p.rotulo === 'Ana') await foto(p, 'pan04-mi-cuenta');
    await p.locator('.sheet button.primary', { hasText: 'Guardar' }).click();
    await hay(p.locator('header .title small', { hasText: nombre }), 4000);
    return texto(p, 'header .title small');
  };
  await bloque('VC-PAN-PER', async () => {
    const na = await editarPerfil(A, 'Ana QA');
    const nb = await editarPerfil(B, 'Beto QA');
    ver('VC-PAN-PER-01', 'Editar nombre y teléfono desde "Mi cuenta"', 'el encabezado muestra el nombre nuevo', `Ana: "${na}"; Beto: "${nb}"`, na === 'Ana QA' && nb === 'Beto QA');
    await A.reload(); await hay(A.locator('nav'));
    ver('VC-PAN-PER-02', 'Recargar la pantalla', 'la sesión sigue y el nombre se conserva', `"${await texto(A, 'header .title small')}"`, (await texto(A, 'header .title small')) === 'Ana QA');
    await A.locator('button[aria-label="Mi cuenta"]').click();
    await hay(A.locator('.sheet'));
    const tel = await A.locator('.sheet input').nth(2).inputValue();
    const mail = await A.locator('.sheet input').nth(0).inputValue();
    ver('VC-PAN-PER-03', 'Reabrir "Mi cuenta" después de recargar', 'el teléfono guardado y el correo principal (deshabilitado)', `teléfono=${tel === TEL ? 'guardado' : tel}; correo=${mail === correoAna ? 'el de la cuenta' : mail}`,
      tel === TEL && mail === correoAna);
    await A.locator('.sheet-backdrop').click({ position: { x: 5, y: 5 } });
  });

  // ---------------------------------------------------------------- contactos y solicitud
  await bloque('VC-PAN-CON', async () => {
    await nav(B, 'Contactos');
    await nav(A, 'Contactos');
    await A.getByRole('button', { name: 'Importar contactos' }).click();
    await A.locator('.sheet textarea').fill(`Beto QA, ${correoBeto}`);
    await foto(A, 'pan05-importar');
    await A.locator('.sheet button.primary').click();
    const avisoA = await hay(A.locator('.toast')) ? await aviso(A) : '(sin aviso)';
    const espera = await hay(A.locator('.card', { hasText: 'Esperando confirmación' }));
    ver('VC-PAN-CON-01', 'Ana agrega a Beto por correo', 'aviso "1 esperando confirmación" y el contacto queda "Esperando confirmación"', `aviso "${avisoA}"; tarjeta=${espera}`,
      /1 esperando confirmación/.test(avisoA) && espera);
    const llego = await hay(B.getByText('quiere agregarte'), 5000);
    ver('VC-PAN-CON-02', 'Beto ve la solicitud sin recargar (WebSocket)', 'aparece "Ana QA ... quiere agregarte" en menos de 5 segundos', `visible=${llego}; ${llego ? await texto(B, '.list .card') : ''}`, llego);
    await foto(B, 'pan06-solicitud');
    await B.getByRole('button', { name: 'Aceptar' }).click();
    const avisoB = await hay(B.locator('.toast')) ? await aviso(B) : '(sin aviso)';
    const vinculadoB = await hay(B.locator('.status.linked'));
    ver('VC-PAN-CON-03', 'Beto acepta la solicitud', 'aviso "Contacto aceptado" y Ana figura "En Casita"', `aviso "${avisoB}"; en Casita=${vinculadoB}`, /Contacto aceptado/.test(avisoB) && vinculadoB);
    const vinculadoA = await hay(A.locator('.status.linked'), 5000);
    ver('VC-PAN-CON-04', 'Ana ve a Beto "En Casita" sin recargar (WebSocket)', 'el estado cambia en menos de 5 segundos', `en Casita=${vinculadoA}`, vinculadoA);
    await foto(A, 'pan07-contacto-vinculado');
    const botones = await A.locator('.card', { hasText: 'Beto QA' }).locator('button').count();
    ver('VC-PAN-CON-05', 'Buscar cómo eliminar un contacto desde la pantalla', 'un botón para eliminar el contacto (el README dice que eliminarlo corta chat, grupos y tareas)', `botones en la tarjeta del contacto: ${botones}`, botones > 0);
  });

  // ---------------------------------------------------------------- chat directo y tiempo real
  await bloque('VC-PAN-CHA', async () => {
    await nav(A, 'Directos');
    await A.getByRole('button', { name: 'Nuevo chat' }).click();
    await A.locator('.sheet .card', { hasText: 'Beto QA' }).click();
    const abierto = await hay(A.locator('.chat-panel'));
    ver('VC-PAN-CHA-01', 'Ana abre un chat directo con Beto desde "Nuevo chat"', 'se abre el chat con el nombre de Beto en el título', `abierto=${abierto}; título "${await texto(A, 'header h1')}"`, abierto && (await texto(A, 'header h1')) === 'Beto QA');
    await nav(B, 'Directos');
    await A.locator('.composer input').fill('Hola Beto, ¿llegaste?');
    await A.locator('.composer input').press('Enter');
    const enviado = await hay(A.locator('.message.mine', { hasText: 'Hola Beto' }));
    ver('VC-PAN-CHA-02', 'Ana envía un mensaje', 'el mensaje aparece a la derecha, con hora', `visible=${enviado}`, enviado);
    const tarjeta = await hay(B.locator('.card.clickable', { hasText: 'Ana QA' }), 5000);
    const insignia = await texto(B, '.card.clickable .badge');
    ver('VC-PAN-CHA-03', 'Beto ve el chat nuevo y su contador sin recargar (WebSocket)', 'la conversación aparece con 1 mensaje sin leer en menos de 5 segundos', `tarjeta=${tarjeta}; contador="${insignia}"`, tarjeta && insignia === '1');
    await foto(B, 'pan08-directos-beto');
    await B.locator('.card.clickable', { hasText: 'Ana QA' }).click();
    const verloB = await hay(B.locator('.message', { hasText: 'Hola Beto' }));
    await B.locator('.composer input').fill('Sí, ya estoy');
    await B.locator('.composer input').press('Enter');
    const llegaA = await hay(A.locator('.message:not(.mine)', { hasText: 'Sí, ya estoy' }), 2500);
    ver('VC-PAN-CHA-04', 'Beto responde y Ana lo ve sin recargar (WebSocket)', 'el mensaje aparece en el chat abierto de Ana en menos de 2,5 segundos (la consulta periódica tarda 5)',
      `Beto ve el mensaje de Ana=${verloB}; Ana lo recibe=${llegaA}; tramas del servidor en Ana: ${[...new Set(A.ws.tipos)].join(', ') || 'ninguna'}`, verloB && llegaA && A.ws.tipos.includes('message'));
    await foto(A, 'pan09-chat-ana');
    await A.locator('.composer input').fill('   ');
    await A.locator('.composer input').press('Enter');
    await pausa(500);
    ver('VC-PAN-CHA-05', 'Ana intenta enviar un mensaje en blanco', 'no se envía nada', `mensajes en pantalla: ${await A.locator('.message').count()}`, (await A.locator('.message').count()) === 2);
  });

  // ---------------------------------------------------------------- grupo
  await bloque('VC-PAN-GRU', async () => {
    await nav(B, 'Casita');
    await nav(A, 'Casita');
    await A.locator('.bubble.add').click();
    await A.locator('.sheet input[maxlength="60"]').fill('Grupo QA');
    await A.locator('.sheet label.chip', { hasText: 'Beto QA' }).click();
    await foto(A, 'pan10-nuevo-grupo');
    await A.locator('.sheet button.primary').click();
    const dentro = await hay(A.locator('.group-detail'));
    ver('VC-PAN-GRU-01', 'Ana crea el grupo "Grupo QA" con Beto', 'se abre el grupo con el título y "2 miembros"', `título "${await texto(A, 'header h1')}"; "${await texto(A, 'header .title small')}"`,
      dentro && (await texto(A, 'header h1')).includes('Grupo QA') && (await texto(A, 'header .title small')) === '2 miembros');
    await A.locator('.composer input').fill('Bienvenido al grupo');
    await A.locator('.composer input').press('Enter');
    const alInstante = await hay(B.locator('.bubble', { hasText: 'Grupo QA' }), 4000);
    if (!alInstante) { await B.reload(); await hay(B.locator('nav')); }
    const enBeto = alInstante || await hay(B.locator('.bubble', { hasText: 'Grupo QA' }));
    const insignia = await texto(B, '.bubble .badge');
    ver('VC-PAN-GRU-02', 'Beto ve el grupo nuevo en su inicio sin recargar (WebSocket)', 'la burbuja "Grupo QA" aparece en menos de 4 segundos, con 1 mensaje sin leer', `sin recargar=${alInstante}; en Beto=${enBeto}; contador="${insignia}"`, alInstante && insignia === '1');
    await foto(B, 'pan11-inicio-beto-con-grupo');
  });

  // ---------------------------------------------------------------- tareas
  const delegar = async (p, titulo, aPersona) => {
    await p.locator('.task-fab').click();
    await p.locator('.sheet input[maxlength="140"]').fill(titulo);
    if (aPersona) {
      await p.locator('.target-options button', { hasText: 'Persona' }).click();
      await p.locator('.sheet select').selectOption({ label: aPersona });
    }
    await p.locator('.sheet button.primary', { hasText: 'Delegar' }).click();
    return hay(p.locator('.toast', { hasText: 'Tarea delegada' }));
  };
  await bloque('VC-PAN-TAR', async () => {
    // tarea a una persona
    await nav(A, 'Tareas');
    await foto(A, 'pan12-tareas-ana');
    const ok1 = await delegar(A, `Llevar pelotas ${CORRIDA}`, 'Beto QA');
    ver('VC-PAN-TAR-01', 'Ana delega una tarea a Beto', 'aviso "Tarea delegada"', `aviso=${ok1}`, ok1);
    await A.locator('.task-filters button', { hasText: 'Delegué' }).click();
    const enLista = await hay(A.locator('.task-card', { hasText: 'Llevar pelotas' }));
    ver('VC-PAN-TAR-02', 'Ana ve la tarea en "Delegué"', 'la tarjeta dice "Para Beto QA" y estado "Pendiente"', `"${await texto(A, '.task-card')}"`, enLista && /Para Beto QA/.test(await texto(A, '.task-card')) && /Pendiente/.test(await texto(A, '.task-card')));
    await nav(B, 'Tareas');
    const bTarea = await hay(B.locator('.task-card', { hasText: 'Llevar pelotas' }), 5000);
    ver('VC-PAN-TAR-03', 'Beto ve la tarea en "Para mí" sin recargar (WebSocket)', 'aparece con "de Ana QA" en menos de 5 segundos', `visible=${bTarea}; "${bTarea ? await texto(B, '.task-card') : ''}"`, bTarea && /de Ana QA/.test(await texto(B, '.task-card')));
    await foto(B, 'pan13-tarea-de-beto');
    await B.locator('.task-card', { hasText: 'Llevar pelotas' }).getByRole('button', { name: 'En curso' }).click();
    const enCurso = await hay(B.locator('.task-card .status.in_progress'));
    ver('VC-PAN-TAR-04', 'Beto pasa la tarea a "En curso"', 'el estado se ve como "En curso"', `"${await texto(B, '.task-card .status')}"`, enCurso && (await texto(B, '.task-card .status')) === 'En curso');
    await A.locator('.task-card', { hasText: 'Llevar pelotas' }).getByRole('button', { name: 'Recordar' }).click();
    const rec = await hay(A.locator('.toast', { hasText: 'Recordatorio enviado' }));
    ver('VC-PAN-TAR-05', 'Ana recuerda la tarea', 'aviso "Recordatorio enviado"', `aviso "${await aviso(A)}"`, rec);
    await A.locator('.task-card', { hasText: 'Llevar pelotas' }).getByRole('button', { name: 'Recordar' }).click();
    const rec2 = await hay(A.locator('.toast', { hasText: 'Ya enviaste un recordatorio' }));
    ver('VC-PAN-TAR-06', 'Ana vuelve a recordar enseguida', 'aviso en español "Ya enviaste un recordatorio hace poco"', `aviso "${await aviso(A)}"`, rec2);
    await pausa(400); await foto(A, 'pan14-recordatorio-repetido');
    await B.locator('.task-card', { hasText: 'Llevar pelotas' }).getByRole('button', { name: 'Hecha' }).click();
    await pausa(800);
    const salio = (await B.locator('.task-card', { hasText: 'Llevar pelotas' }).count()) === 0;
    await B.locator('.task-filters button', { hasText: 'Hechas' }).click();
    const enHechas = await hay(B.locator('.task-card', { hasText: 'Llevar pelotas' }));
    ver('VC-PAN-TAR-07', 'Beto marca la tarea como hecha', 'sale de "Para mí" y aparece en "Hechas"', `salió de "Para mí"=${salio}; en Hechas=${enHechas}; "${await texto(B, '.task-card .status')}"`, salio && enHechas);
    // tarea de grupo: tomar y terminar
    await nav(A, 'Casita');
    await A.locator('.bubble', { hasText: 'Grupo QA' }).click();
    await A.locator('.tabs button', { hasText: 'Tareas' }).click();
    const ok2 = await delegar(A, `Comprar agua ${CORRIDA}`, null);
    ver('VC-PAN-TAR-08', 'Ana delega una tarea al grupo desde la pestaña Tareas del grupo', 'aviso "Tarea delegada" y la tarjeta dice "Grupo Grupo QA"', `aviso=${ok2}; "${await texto(A, '.task-card')}"`, ok2 && /Grupo Grupo QA/.test(await texto(A, '.task-card')));
    await nav(B, 'Casita');
    await B.locator('.bubble', { hasText: 'Grupo QA' }).click();
    await B.locator('.tabs button', { hasText: 'Tareas' }).click();
    const bGrupo = await hay(B.locator('.task-card', { hasText: 'Comprar agua' }));
    await B.locator('.task-card', { hasText: 'Comprar agua' }).getByRole('button', { name: 'Tomar' }).click();
    const tomada = await hay(B.locator('.task-card', { hasText: 'lo tomó Beto QA' }));
    ver('VC-PAN-TAR-09', 'Beto toma la tarea del grupo', 'la tarjeta dice "lo tomó Beto QA" y ya no ofrece "Tomar"', `en el grupo=${bGrupo}; tomada=${tomada}; botón Tomar=${await B.getByRole('button', { name: 'Tomar' }).count()}`, bGrupo && tomada && (await B.getByRole('button', { name: 'Tomar' }).count()) === 0);
    await foto(B, 'pan15-tarea-tomada');
    await B.locator('.task-card', { hasText: 'Comprar agua' }).getByRole('button', { name: 'Hecha' }).click();
    const hecha = await hay(B.locator('.task-card .status.done'));
    ver('VC-PAN-TAR-10', 'Beto termina la tarea del grupo', 'el estado pasa a "Hecha"', `"${await texto(B, '.task-card .status')}"`, hecha);
    await A.locator('.tabs button', { hasText: 'Chat' }).click();
    await pausa(800);
    const eventos = await A.locator('.task-event').allInnerTexts();
    ver('VC-PAN-TAR-11', 'Ana lee los avisos de tareas en el chat del grupo', 'avisos de "Nueva tarea", "Tomé" y "Terminé" en español', `${eventos.map((e) => e.replace(/\s+/g, ' ')).join(' / ')}`,
      eventos.some((e) => /Nueva tarea/.test(e)) && eventos.some((e) => /Tom[eé] la tarea/.test(e)) && eventos.some((e) => /Termin[eé]/.test(e)));
    await foto(A, 'pan16-avisos-en-el-chat');
  });

  // ---------------------------------------------------------------- voz
  await bloque('VC-PAN-VOZ', async () => {
    await nav(B, 'Casita');
    await hay(B.locator('.bubble', { hasText: 'Grupo QA' }));
    await A.locator('.tabs button', { hasText: 'Voz' }).click();
    const canal = await hay(A.locator('.voice-panel .card'));
    await A.locator('.voice-panel .card').getByRole('button', { name: 'Entrar' }).click();
    const conectado = await hay(A.locator('.toast', { hasText: 'Conectado al canal' }));
    await foto(A, 'pan17-voz-ana');
    ver('VC-PAN-VOZ-01', 'Ana entra al canal de voz del grupo', 'el canal existe, aviso de conexión y Ana figura en el canal', `canal=${canal}; aviso=${conectado}; "${await texto(A, '.voice-panel .card')}"`, canal && conectado && /Ana/.test(await texto(A, '.voice-panel .card')));
    const contador = await hay(B.locator('.voice-dot', { hasText: '1' }), 5000);
    ver('VC-PAN-VOZ-02', 'Beto ve el contador de voz en el inicio sin recargar (cambio del parche en main.jsx)', 'la burbuja del grupo muestra "🔊1" en menos de 5 segundos', `visible=${contador}; "${contador ? await texto(B, '.voice-dot') : ''}"`, contador && (await texto(B, '.voice-dot')).includes('1'));
    await foto(B, 'pan18-contador-de-voz');
    await A.locator('.voice-panel .card').getByRole('button', { name: 'Salir' }).click();
    await pausa(1500);
    ver('VC-PAN-VOZ-03', 'Ana sale del canal y el contador desaparece en el inicio de Beto', 'la burbuja ya no muestra el contador', `contador visible=${await B.locator('.voice-dot').count()}`, (await B.locator('.voice-dot').count()) === 0);
  });

  // ---------------------------------------------------------------- eliminar el contacto
  await bloque('VC-PAN-DES', async () => {
    // Pantalla de Beto: abre el chat con Ana; Ana tiene dos tareas delegadas a Beto, una sin recordar todavía.
    await nav(A, 'Tareas');
    await delegar(A, `Aviso tras eliminar ${CORRIDA}`, 'Beto QA');
    await nav(B, 'Directos');
    await B.locator('.card.clickable', { hasText: 'Ana QA' }).click();
    await hay(B.locator('.chat-panel'));
    const lista = await apiA('GET', '/contacts').then((x) => x.json());
    const idContacto = lista.find((c) => c.email === correoBeto)?.id;
    const r = await apiA('DELETE', `/contacts/${idContacto}`);
    ver('VC-PAN-DES-01', 'Ana elimina a Beto de su libreta (por API: la pantalla no tiene el botón, ver VC-PAN-CON-05)', '204', `${r.status()}`, r.status() === 204);
    await B.locator('.composer input').fill('Sigo acá');
    await B.locator('.composer input').press('Enter');
    const err = await hay(B.locator('.toast.error'));
    const quedo = await B.locator('.message.mine', { hasText: 'Sigo acá' }).count();
    ver('VC-PAN-DES-02', 'Beto intenta escribir en el chat que ya tenía con Ana', 'aviso de error en español y el mensaje no se agrega al chat', `aviso "${await aviso(B)}"; mensajes propios con ese texto=${quedo}; texto devuelto al campo="${await B.locator('.composer input').inputValue()}"`,
      err && /contactos/.test(await aviso(B)) && quedo === 0);
    await pausa(400); await foto(B, 'pan19-escribir-sin-vinculo');
    const colores = await B.locator('.toast.error').first().evaluate((e) => { const c = getComputedStyle(e); return [c.color, c.backgroundColor]; }).catch(() => ['', '']);
    ver('VC-PAN-ERR-01', 'Leer el aviso de error de Beto (CAS-HAL-33)', 'texto blanco sobre el fondo rojo del aviso', `color del texto ${colores[0]} sobre ${colores[1]}`, colores[0] === 'rgb(255, 255, 255)');
    await nav(A, 'Tareas');
    await A.locator('.task-filters button', { hasText: 'Delegué' }).click();
    await A.locator('.task-card', { hasText: 'Aviso tras eliminar' }).getByRole('button', { name: 'Recordar' }).click();
    const rec = await hay(A.locator('.toast.error'));
    ver('VC-PAN-DES-03', 'Ana pulsa "Recordar" en una tarea delegada a Beto, ya sin vínculo (CAS-HAL-32)', 'aviso de error "Solo puedes recordar tareas a tus contactos" y ningún mensaje nuevo en el chat', `aviso "${await aviso(A)}"`, rec && /Solo puedes recordar tareas a tus contactos/.test(await aviso(A)));
    await pausa(400); await foto(A, 'pan20-recordar-sin-vinculo');
    await nav(B, 'Tareas');
    await B.locator('.task-filters button', { hasText: 'Para mí' }).click();
    await B.locator('.task-card', { hasText: 'Aviso tras eliminar' }).getByRole('button', { name: 'Hecha' }).click();
    await pausa(800);
    const salio = (await B.locator('.task-card', { hasText: 'Aviso tras eliminar' }).count()) === 0;
    const eventos = (await apiA('GET', '/conversations').then((x) => x.json())).filter((c) => c.tipo === 'direct');
    const msgs = eventos.length ? await apiA('GET', `/conversations/${eventos[0].id}/messages`).then((x) => x.json()) : [];
    const sinAviso = !msgs.some((m) => /Aviso tras eliminar/.test(m.texto) && /Termin/.test(m.texto));
    ver('VC-PAN-DES-04', 'Beto termina esa tarea sin vínculo', 'la tarea pasa a hecha y no se escribe ningún aviso en el chat directo', `salió de "Para mí"=${salio}; aviso de "Terminé" en el chat=${sinAviso ? 'no' : 'sí'}`, salio && sinAviso);
  });

  // ---------------------------------------------------------------- cerrar la sesión
  await bloque('VC-PAN-SES', async () => {
    await A.locator('button[aria-label="Cerrar sesión"]').click();
    const login = await hay(A.locator('.setup-card'));
    ver('VC-PAN-SES-01', 'Ana cierra la sesión', 'vuelve a la pantalla de ingreso', `ingreso=${login}; navegación=${await A.locator('nav').count()}`, login && (await A.locator('nav').count()) === 0);
    await foto(A, 'pan21-sesion-cerrada');
    await A.reload();
    const sigue = await hay(A.locator('.setup-card'));
    const me = await A.contexto.request.fetch(`${BASE}/api/me`);
    ver('VC-PAN-SES-02', 'Recargar y consultar el perfil después de cerrar la sesión', 'sigue en el ingreso y /me responde 401', `ingreso=${sigue}; /me ${me.status()}`, sigue && me.status() === 401);
    const sesionB = await B.contexto.request.fetch(`${BASE}/api/me`);
    ver('VC-PAN-SES-03', 'La sesión de Beto no se ve afectada', '/me de Beto responde 200', `${sesionB.status()}`, sesionB.status() === 200);
  });

  // ---------------------------------------------------------------- escritorio
  await bloque('VC-PAN-ESC', async () => {
    const D = await nuevaPersona('Beto escritorio', { width: 1366, height: 768 });
    // Se reutiliza la sesión de Beto con su cookie.
    await D.contexto.addCookies(await B.contexto.cookies());
    await D.goto('/');
    await hay(D.locator('nav'));
    await foto(D, 'pan22-escritorio');
    ver('VC-PAN-ESC-01', 'Inicio en pantalla de escritorio (1366 x 768)', 'se ve completo, sin desplazamiento horizontal', `ancho del documento=${await D.evaluate(() => document.documentElement.scrollWidth)} px`, (await D.evaluate(() => document.documentElement.scrollWidth)) <= 1366);
    await D.contexto.close();
  });

  console.log(`TRAMAS WS | Ana: ${A.ws.abiertos} conexión(es), tipos ${[...new Set(A.ws.tipos)].join(', ')} | Beto: ${B.ws.abiertos} conexión(es), tipos ${[...new Set(B.ws.tipos)].join(', ')}`);
  const unicos = (l) => [...new Set(l)];
  console.log(`CONSOLA | errores de JavaScript: ${problemas.js.length}${problemas.js.length ? ' -> ' + unicos(problemas.js).join(' ; ') : ''}`);
  console.log(`CONSOLA | pedidos locales rechazados (4xx o 5xx): ${problemas.pedidos.length}${problemas.pedidos.length ? ' -> ' + unicos(problemas.pedidos).join(' ; ') : ''}`);
  console.log(`CONSOLA | cargas externas que fallan sin red (esperado): ${problemas.externos.length}${problemas.externos.length ? ' -> ' + unicos(problemas.externos).join(' ; ') : ''}`);
  console.log(`TOTAL | PASA ${cuenta.PASA} | FALLA ${cuenta.FALLA} | DATO ${cuenta.DATO}`);
  await navegador.close();
})().catch((x) => { console.log(`ERROR FATAL DEL GUION | ${String(x).slice(0, 300)}`); process.exit(1); });
