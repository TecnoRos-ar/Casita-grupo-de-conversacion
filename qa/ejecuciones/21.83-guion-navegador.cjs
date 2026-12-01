// Casos de pantalla de Casita (21.83-plan-de-pruebas.md, sección 7). Se corre con
// 21.83-correr-navegador.sh, con el túnel a la PC de prueba: BASE=http://localhost:5175.
// Usa los usuarios de prueba del README (datos inventados del repositorio). SOLO=inicio,grupo elige bloques.
const { chromium } = require(process.env.PLAYWRIGHT);
const path = require('path');

const BASE = process.env.BASE || 'http://localhost:5175';
const SALIDA = process.env.SALIDA;
const CORRIDA = String(Date.now()).slice(-5);
const corre = (n) => (process.env.SOLO ? process.env.SOLO.split(',').includes(n) : true);
const ver = (caso, paso, esperado, obtenido, ok) =>
  console.log(`${caso} | ${paso} | esperado: ${esperado} | obtenido: ${String(obtenido).replace(/\s+/g, ' ').slice(0, 420)} | ${ok === null ? 'DATO' : ok ? 'PASA' : 'FALLA'}`);

(async () => {
  const navegador = await chromium.launch({ channel: 'chrome', chromiumSandbox: false, headless: true });
  const problemas = [];
  const pagina = async (tam = { width: 1366, height: 768 }) => {
    const c = await navegador.newContext({ locale: 'es-AR', viewport: tam });
    const p = await c.newPage();
    p.setDefaultTimeout(8000);
    p.respuestas = [];
    p.on('console', (m) => { if (m.type() === 'error') problemas.push(`consola: ${m.text().slice(0, 140)}`); });
    p.on('pageerror', (x) => problemas.push(`excepción: ${String(x).slice(0, 140)}`));
    p.on('response', (r) => { if (r.url().includes('/api/')) p.respuestas.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
    return p;
  };
  // Los diálogos del navegador (prompt) se contestan en orden con la lista que se pasa.
  const responder = (p, respuestas) => { const cola = [...respuestas]; p.removeAllListeners('dialog'); p.on('dialog', (d) => d.accept(cola.length ? cola.shift() : '')); };
  const entrarComo = async (p, nombre) => { await p.goto(BASE); await p.locator('.demo-grid button', { hasText: nombre }).click(); await p.waitForSelector('nav'); await p.waitForTimeout(900); };
  const ir = async (p, rotulo) => { await p.locator('nav button', { hasText: rotulo }).click(); await p.waitForTimeout(700); };
  const texto = async (p, sel = 'main') => (await p.locator(sel).first().innerText()).replace(/\s+/g, ' ').trim();
  const foto = (p, nombre) => p.screenshot({ path: path.join(SALIDA, nombre + '.png'), fullPage: true });
  // Usuarios y grupo de ejemplo del repositorio (server/src/seed.js). Cuando la pantalla no logra crear
  // el dato, se crea por API para poder seguir con los casos que dependen de él; el caso de pantalla queda en FALLA.
  const ID = { Sofia: '10000000-0000-4000-8000-000000000001', Lucia: '10000000-0000-4000-8000-000000000002', Futbol: '20000000-0000-4000-8000-000000000003' };
  const api = async (p, metodo, ruta, quien, data) => {
    const r = await p.request.fetch(BASE + '/api' + ruta, { method: metodo, headers: { 'x-user-id': ID[quien] }, ...(data ? { data } : {}) });
    return r.json().catch(() => ({}));
  };
  const pedidosDesde = (p, n) => p.respuestas.slice(n).join(', ') || 'ninguno';
  const bloque = async (nombre, f) => { if (!corre(nombre)) return; try { await f(); } catch (x) { console.log(`ERROR DEL GUION en ${nombre}: ${String(x).split('\n').slice(0, 3).join(' | ').slice(0, 380)}`); } };

  // ------------------------------------------------------------ inicio y perfil
  await bloque('inicio', async () => {
    const p = await pagina();
    await p.goto(BASE);
    await p.waitForSelector('.setup-card');
    const demo = await p.locator('.demo-grid button strong').allInnerTexts();
    ver('CAS-INT-01', 'pantalla inicial', 'título "Casita", campos Nombre y Telefono, botón "Entrar" y los 4 usuarios de prueba del README', `h1 "${await p.locator('h1').innerText()}"; usuarios: ${demo.join(', ')}`,
      (await p.locator('h1').innerText()) === 'Casita' && demo.length === 4);
    const acceso = await texto(p, '.setup-card');
    ver('CAS-INT-02', 'acceso con Google o link mágico por email', 'la pantalla inicial ofrece entrar con Google o con un link por email', `texto de la pantalla: ${acceso.slice(0, 200)}`, /google|email|correo|link/i.test(acceso));
    await foto(p, 'int01-inicio');
    await p.locator('form input').nth(0).fill(`QA Pantalla ${CORRIDA}`);
    await p.locator('form input').nth(1).fill(`+54 9 11 3${CORRIDA.slice(0, 3)}-${CORRIDA.slice(1)}`);
    await p.getByRole('button', { name: 'Entrar' }).click();
    await p.waitForSelector('nav');
    await p.waitForTimeout(800);
    ver('CAS-INT-03', 'crear un perfil nuevo', 'entra a "Mi Casita" con el nombre del perfil y sin grupos', `título "${await p.locator('header h1').innerText()}"; nombre "${await p.locator('header small').innerText()}"; burbujas: ${await p.locator('.bubble').count()}`,
      (await p.locator('header h1').innerText()) === 'Mi Casita' && (await p.locator('header small').innerText()).includes('QA Pantalla') && (await p.locator('.bubble').count()) === 0);
    const vacio = await texto(p);
    ver('CAS-INT-04', 'casita sin grupos', 'un texto que explique que todavía no hay grupos y cómo crear el primero', `texto de la casita: "${vacio}"`, /grupo/i.test(vacio));
    const caminos = await p.locator('button, a').allInnerTexts();
    ver('CAS-INT-05', 'crear un grupo desde la aplicación', 'hay un botón o un menú visible para crear un grupo', `botones visibles: ${caminos.map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' · ')}`, caminos.some((x) => /grupo/i.test(x)));
    await foto(p, 'int04-casita-vacia');
    await p.reload();
    await p.waitForTimeout(1200);
    ver('CAS-INT-06', 'recargar la página', 'sigue la sesión del mismo perfil', `nombre "${(await p.locator('header small').count()) ? await p.locator('header small').innerText() : '(pantalla inicial)'}"`, (await p.locator('header small').count()) === 1);
    await p.locator('button.logout').click();
    await p.waitForTimeout(500);
    ver('CAS-INT-07', 'cerrar sesión', 'vuelve a la pantalla inicial', `pantalla inicial visible: ${(await p.locator('.setup-card').count()) === 1}`, (await p.locator('.setup-card').count()) === 1);
    await p.getByRole('button', { name: 'Entrar' }).click();
    await p.waitForTimeout(400);
    ver('CAS-INT-08', 'entrar sin nombre', 'no entra y el campo Nombre avisa que es obligatorio', `sigue en la pantalla inicial: ${(await p.locator('.setup-card').count()) === 1}`, (await p.locator('.setup-card').count()) === 1);
    await p.locator('form input').nth(0).fill('QA Repetido');
    await p.locator('form input').nth(1).fill('+54 9 11 5555-1001');
    await p.getByRole('button', { name: 'Entrar' }).click();
    await p.waitForTimeout(900);
    const aviso = (await p.locator('.error').count()) ? await p.locator('.error').innerText() : '(sin aviso)';
    ver('CAS-INT-09', 'crear un perfil con el teléfono de Sofia', 'un aviso en español que diga que el teléfono ya está en uso', `aviso: "${aviso}"`, /tel[eé]fono|n[uú]mero|uso|existe/i.test(aviso));
    await foto(p, 'int09-telefono-repetido');
    await p.context().close();
  });

  // ------------------------------------------------------------ casita, grupo, chat y voz
  await bloque('grupo', async () => {
    const p = await pagina();
    await entrarComo(p, 'Sofia');
    const burbujas = await p.locator('.bubble small').allInnerTexts();
    ver('CAS-INT-10', 'casita de Sofia', 'tres burbujas: Equipo Trabajo, Familia y Futbol Jueves', burbujas.join(', '), ['Equipo Trabajo', 'Familia', 'Futbol Jueves'].every((g) => burbujas.includes(g)));
    await foto(p, 'int10-casita');
    // Lucia escribe en "Familia" para que Sofia tenga un mensaje sin leer.
    const q = await pagina();
    await entrarComo(q, 'Lucia');
    await q.locator('.bubble', { hasText: 'Familia' }).click();
    await q.waitForTimeout(800);
    await q.locator('.composer input').fill(`Mensaje de Lucia ${CORRIDA}`);
    await q.locator('.composer button').click();
    await q.waitForTimeout(900);
    await p.reload();
    await p.waitForTimeout(1500);
    const burbuja = (await p.locator('.bubble', { hasText: 'Familia' }).innerText()).replace(/\s+/g, ' ');
    ver('CAS-INT-11', 'burbuja de "Familia" con un mensaje sin leer', 'la burbuja muestra el contador de mensajes sin leer', `texto de la burbuja: "${burbuja}"`, /\d/.test(burbuja));
    await foto(p, 'int11-no-leidos');
    await p.locator('.bubble', { hasText: 'Familia' }).click();
    await p.waitForTimeout(900);
    const pestanas = await p.locator('.tabs button').allInnerTexts();
    ver('CAS-INT-12', 'abrir el grupo', 'pestañas Chat, Voz y Tareas, y el mensaje de Lucia con su nombre', `pestañas: ${pestanas.join(', ')}; chat: ${(await texto(p, '.chat-messages')).slice(-90)}`,
      pestanas.join(',') === 'Chat,Voz,Tareas' && (await texto(p, '.chat-messages')).includes(`Mensaje de Lucia ${CORRIDA}`));
    await p.locator('.composer input').fill(`Respuesta de Sofia ${CORRIDA}`);
    await p.locator('.composer button').click();
    await p.waitForTimeout(900);
    const mio = await p.locator('.message.mine').last().innerText();
    ver('CAS-INT-13', 'Sofia envía un mensaje', 'aparece al final del chat como propio y el campo queda vacío', `último propio: "${mio}"; campo: "${await p.locator('.composer input').inputValue()}"`, mio.includes(`Respuesta de Sofia ${CORRIDA}`) && (await p.locator('.composer input').inputValue()) === '');
    // Lucia sigue con el chat abierto y no recarga.
    await q.waitForTimeout(8000);
    ver('CAS-INT-14', 'Lucia, con el chat abierto y sin recargar, 8 segundos después', 've la respuesta de Sofia (chat en tiempo real)', `chat de Lucia: ${(await texto(q, '.chat-messages')).slice(-80)}`, (await texto(q, '.chat-messages')).includes(`Respuesta de Sofia ${CORRIDA}`));
    await foto(q, 'int14-tiempo-real-lucia');
    await p.locator('.composer input').fill('   ');
    const antes = await p.locator('.message').count();
    await p.locator('.composer button').click();
    await p.waitForTimeout(500);
    ver('CAS-INT-15', 'enviar un mensaje con solo espacios', 'no se envía', `mensajes antes ${antes}, después ${await p.locator('.message').count()}`, (await p.locator('.message').count()) === antes);
    await p.locator('.tabs button', { hasText: 'Voz' }).click();
    await p.waitForTimeout(900);
    const canales = await texto(p, '.voice-panel');
    ver('CAS-INT-16', 'pestaña Voz', 'el canal "Sala general" con 0 participantes y el botón "Entrar"', canales, canales.includes('Sala general') && canales.includes('Entrar'));
    await p.locator('.voice-panel button', { hasText: 'Entrar' }).first().click();
    await p.waitForTimeout(1200);
    const n17 = p.respuestas.findIndex((x) => x.includes('/join'));
    const dentro = await texto(p, '.voice-panel') + `; pedido: ${n17 >= 0 ? p.respuestas[n17] : 'ninguno'}`;
    const controles = await p.locator('button').allInnerTexts();
    ver('CAS-INT-17', 'entrar al canal de voz', 'figura 1 participante, se ve quién está, y hay controles para silenciarse y salir', `canal: ${dentro}; botones: ${controles.map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' · ')}`,
      dentro.includes('1 participantes') && controles.some((x) => /salir|silenci/i.test(x)));
    await foto(p, 'int17-voz');
    await ir(p, 'Tareas');
    const barra = await texto(p, 'body');
    ver('CAS-INT-18', 'barra de voz al cambiar de pantalla', 'una barra indica que Sofia sigue conectada al canal', `texto de la pantalla Tareas: ${barra.slice(0, 160)}`, /sala general|conectad|canal/i.test(barra));
    await p.context().close();
    await q.context().close();
  });

  // ------------------------------------------------------------ contactos y directos
  await bloque('contactos', async () => {
    const p = await pagina();
    await entrarComo(p, 'Lucia');
    await ir(p, 'Contactos');
    const vacio = await texto(p);
    const botones = await p.locator('main button, main input, main textarea').count();
    ver('CAS-INT-20', 'pantalla Contactos de Lucia', 'lista vacía con su texto, y opciones para pegar una lista y para subir un archivo .vcf o .csv', `texto: "${vacio}"; controles en la pantalla: ${botones}; campo de archivo: ${await p.locator('input[type=file]').count()}`,
      vacio.includes('Todavia no tienes contactos') && (await p.locator('input[type=file]').count()) > 0);
    responder(p, ['+54 9 11 5555-1003', 'Martin del trabajo']);
    await p.locator('button', { hasText: 'Importar contacto' }).click();
    await p.waitForTimeout(1200);
    let lista = await texto(p);
    ver('CAS-INT-21', 'importar el número de Martin (tiene cuenta)', 'aparece "Martin del trabajo" con la marca "En Casita"', lista, lista.includes('Martin del trabajo') && lista.includes('En Casita'));
    responder(p, [`+54 9 11 2${CORRIDA.slice(0, 3)}-${CORRIDA.slice(1)}`, 'Sin cuenta QA']);
    await p.locator('button', { hasText: 'Importar contacto' }).click();
    await p.waitForTimeout(1200);
    lista = await texto(p);
    const fila = p.locator('article.card', { hasText: 'Sin cuenta QA' });
    ver('CAS-INT-22', 'importar un número sin cuenta', 'aparece sin la marca "En Casita" y con la opción de mandarle un link de invitación', `fila: "${(await fila.count()) ? (await fila.innerText()).replace(/\s+/g, ' ') : '(no aparece)'}"; botones o links en la fila: ${(await fila.count()) ? await fila.locator('button, a').count() : 0}`,
      (await fila.count()) === 1 && (await fila.locator('button, a').count()) > 0);
    responder(p, ['abc', 'Texto sin número']);
    await p.locator('button', { hasText: 'Importar contacto' }).click();
    await p.waitForTimeout(1200);
    const aviso = (await p.locator('[role="alert"]').count()) ? await p.locator('[role="alert"]').innerText() : (await p.locator('.error-icon').count()) ? await p.locator('.error-icon').getAttribute('title') : '(sin aviso)';
    ver('CAS-INT-23', 'importar "abc" como número', 'un aviso visible de que el número no es válido, y no se agrega', `aviso: "${aviso}"; en la lista: ${(await texto(p)).includes('Texto sin número')}`, aviso !== '(sin aviso)' && !(await texto(p)).includes('Texto sin número'));
    await foto(p, 'int21-contactos');
    const borrar = await p.locator('main article.card button').count();
    ver('CAS-INT-24', 'borrar o editar un contacto', 'cada contacto tiene una acción para borrarlo', `botones dentro de las filas: ${borrar}`, borrar > 0);
    await ir(p, 'Directos');
    responder(p, ['1']);
    await p.locator('button', { hasText: 'Nuevo chat' }).click();
    await p.waitForTimeout(1200);
    const directos = await texto(p);
    const n25 = p.respuestas.findIndex((x) => x.includes('/conversations/direct/'));
    ver('CAS-INT-25', 'nuevo chat directo con el contacto 1 (Martin)', 'aparece un chat nuevo en la lista', `lista: "${directos}"; pedido: ${n25 >= 0 ? p.respuestas[n25] : 'ninguno'}`, (await p.locator('article.card').count()) > 0);
    if (!(await p.locator('article.card').count())) {
      // La pantalla no pudo crear el chat: se crea por API para probar si se puede abrir.
      await api(p, 'POST', '/conversations/direct/10000000-0000-4000-8000-000000000003', 'Lucia');
      await p.reload(); await p.waitForTimeout(1200); await ir(p, 'Directos');
    }
    const fichas = await texto(p);
    ver('CAS-INT-25', 'chat directo ya creado (por API), en la lista "Directos"', 'la ficha dice con quién es el chat', fichas, /martin/i.test(fichas));
    await p.locator('article.card').first().click();
    await p.waitForTimeout(900);
    ver('CAS-INT-26', 'abrir el chat directo', 'se abre el chat con el campo para escribir', `campo para escribir: ${await p.locator('.composer input').count()}; texto: ${(await texto(p)).slice(0, 120)}`, (await p.locator('.composer input').count()) === 1);
    await foto(p, 'int25-directos');
    await p.context().close();
  });

  // ------------------------------------------------------------ tareas
  await bloque('tareas', async () => {
    const p = await pagina();
    await entrarComo(p, 'Sofia');
    await ir(p, 'Tareas');
    const filtros = await p.locator('.task-filters button').allInnerTexts();
    ver('CAS-INT-30', 'pantalla Tareas', 'filtros Para mí, Delegué, Vencidas y Hechas', filtros.join(', '), filtros.length === 4);
    await p.locator('.task-filters button', { hasText: 'Delegue' }).click();
    await p.waitForTimeout(500);
    const delegadas = await texto(p, '.task-list');
    ver('CAS-INT-31', 'filtro "Delegué" de Sofia', 'sus dos tareas de ejemplo, con el estado en español (Pendiente, En curso, Hecha o Vencida) y la fecha legible', delegadas,
      delegadas.includes('Revisar informe trimestral') && delegadas.includes('Enviar presupuesto') && !/pending|in_progress|done|T\d\d:\d\d/.test(delegadas));
    await foto(p, 'int31-delegue');
    const fila = p.locator('.task-card', { hasText: 'Revisar informe trimestral' });
    ver('CAS-INT-32', 'tarea delegada a una persona, vista por quien la delegó', 'dice a quién se delegó', `fila: "${(await fila.innerText()).replace(/\s+/g, ' ')}"`, /lucia/i.test(await fila.innerText()));
    await p.locator('.task-fab').click();
    await p.waitForSelector('.sheet');
    await p.locator('.sheet input').first().fill(`Tarea de pantalla ${CORRIDA}`);
    await p.locator('.sheet textarea').fill('detalle de prueba');
    await p.locator('.sheet input[type=date]').fill('2026-12-31');
    await p.locator('.target-options button', { hasText: 'Persona' }).click();
    await p.locator('.sheet select').selectOption({ label: 'Lucia Gomez' });
    const n33 = p.respuestas.length;
    await p.locator('.sheet button', { hasText: 'Delegar' }).click();
    await p.waitForTimeout(1500);
    const lista = await texto(p, '.task-list');
    const creada = (await p.locator('.sheet').count()) === 0 && lista.includes(`Tarea de pantalla ${CORRIDA}`);
    ver('CAS-INT-33', 'delegar una tarea a Lucia desde el botón +', 'la hoja se cierra y la tarea aparece en "Delegué"', `hoja abierta: ${(await p.locator('.sheet').count()) === 1}; aparece en la lista: ${lista.includes(`Tarea de pantalla ${CORRIDA}`)}; pedidos: ${pedidosDesde(p, n33)}`, creada);
    await foto(p, 'int33-delegar-a-persona');
    if (!creada) {
      const conv = await api(p, 'POST', '/conversations/direct/' + ID.Lucia, 'Sofia');
      await api(p, 'POST', '/tasks', 'Sofia', { titulo: `Tarea de pantalla ${CORRIDA}`, detalle: 'detalle de prueba', due_date: '2026-12-31', assignee_user_id: ID.Lucia, conversation_id: conv.id });
      await p.reload(); await p.waitForTimeout(1200); await ir(p, 'Tareas');
    }
    const q = await pagina();
    await entrarComo(q, 'Lucia');
    await ir(q, 'Tareas');
    const mia = q.locator('.task-card', { hasText: `Tarea de pantalla ${CORRIDA}` });
    ver('CAS-INT-34', 'Lucia abre Tareas, "Para mí"', 've la tarea con su vencimiento, quién la delegó y los botones En curso y Hecha', `fila: "${(await mia.count()) ? (await mia.innerText()).replace(/\s+/g, ' ') : '(no aparece)'}"`,
      (await mia.count()) === 1 && /Hecha/.test(await mia.innerText()) && /sofia/i.test(await mia.innerText()));
    const n35 = q.respuestas.length;
    await mia.locator('button', { hasText: 'Hecha' }).click();
    await q.waitForTimeout(1200);
    await q.locator('.task-filters button', { hasText: 'Hechas' }).click();
    await q.waitForTimeout(500);
    ver('CAS-INT-35', 'Lucia marca la tarea como Hecha', 'pasa al filtro "Hechas"', `pedidos: ${pedidosDesde(q, n35).slice(0, 90)}; en "Hechas": ${(await texto(q, '.task-list')).includes(`Tarea de pantalla ${CORRIDA}`)}`, (await texto(q, '.task-list')).includes(`Tarea de pantalla ${CORRIDA}`));
    await foto(q, 'int35-hechas-lucia');
    await q.locator('.task-filters button', { hasText: 'Vencidas' }).click();
    await q.waitForTimeout(500);
    const vencidas = await texto(q, '.task-list');
    ver('CAS-INT-36', 'filtro "Vencidas" de Lucia', '"Revisar informe trimestral" (vencía el 2026-11-20) con el estado Vencida', vencidas, vencidas.includes('Revisar informe trimestral') && vencidas.includes('Vencida'));
    // Destinatario sin elegir, y el cambio de Grupo a Persona con un grupo ya elegido.
    await p.reload(); await p.waitForTimeout(1200); await ir(p, 'Tareas');
    await p.locator('.task-fab').click();
    await p.locator('.sheet input').first().fill(`Sin destinatario ${CORRIDA}`);
    await p.locator('.target-options button', { hasText: 'Persona' }).click();
    const pedidos = p.respuestas.length;
    await p.locator('.sheet button', { hasText: 'Delegar' }).click();
    await p.waitForTimeout(1500);
    const visibles = await texto(p, 'body');
    ver('CAS-INT-37', 'delegar a "Persona" sin elegir a nadie', 'un aviso visible pide elegir a quién; no se envía nada', `pedidos enviados: ${p.respuestas.slice(pedidos).join(', ') || 'ninguno'}; aviso en pantalla: ${/eleg|selecc.*persona|destinat/i.test(visibles) ? 'sí' : 'no'}`,
      p.respuestas.slice(pedidos).length === 0 && /eleg|destinat/i.test(visibles));
    await foto(p, 'int37-sin-destinatario');
    await p.reload(); await p.waitForTimeout(1200);
    await p.locator('.task-fab').click();
    await p.locator('.sheet input').first().fill(`Grupo sin elegir ${CORRIDA}`);
    await p.locator('.sheet button', { hasText: 'Delegar' }).click();
    await p.waitForTimeout(1500);
    await p.reload(); await p.waitForTimeout(1200); await ir(p, 'Tareas');
    await p.locator('.task-filters button', { hasText: 'Delegue' }).click();
    await p.waitForTimeout(600);
    ver('CAS-INT-38', 'delegar a "Grupo" con "Seleccionar grupo" sin cambiar', 'un aviso pide elegir el grupo; la tarea no se crea', `la tarea se creó: ${(await texto(p, '.task-list')).includes(`Grupo sin elegir ${CORRIDA}`)}`, !(await texto(p, '.task-list')).includes(`Grupo sin elegir ${CORRIDA}`));
    await p.locator('.task-fab').click();
    await p.locator('.sheet input').first().fill(`Cambio de destino ${CORRIDA}`);
    await p.locator('.sheet select').selectOption({ label: 'Familia' });
    await p.locator('.target-options button', { hasText: 'Persona' }).click();
    const elegido = await p.locator('.sheet select').inputValue();
    const antes = p.respuestas.length;
    await p.locator('.sheet button', { hasText: 'Delegar' }).click();
    await p.waitForTimeout(1500);
    ver('CAS-INT-39', 'elegir el grupo "Familia", pasar a "Persona" y delegar sin elegir persona', 'la lista de personas queda en "Seleccionar persona" y no se envía nada', `valor de la lista al cambiar: "${elegido}"; pedidos: ${p.respuestas.slice(antes).join(', ') || 'ninguno'}`, p.respuestas.slice(antes).length === 0);
    await foto(p, 'int39-cambio-de-destino');
    await p.context().close();
    await q.context().close();
  });

  // ------------------------------------------------------------ tareas de grupo
  await bloque('tareasgrupo', async () => {
    const p = await pagina();
    await entrarComo(p, 'Sofia');
    await p.locator('.bubble', { hasText: 'Futbol Jueves' }).click();
    await p.waitForTimeout(800);
    await p.locator('.task-fab').click();
    await p.locator('.sheet input').first().fill(`Llevar la pelota ${CORRIDA}`);
    await p.locator('.sheet select').selectOption({ label: 'Futbol Jueves' });
    const n40 = p.respuestas.length;
    await p.locator('.sheet button', { hasText: 'Delegar' }).click();
    await p.waitForTimeout(1500);
    const cerrada = (await p.locator('.sheet').count()) === 0;
    ver('CAS-INT-40', 'delegar una tarea al grupo "Futbol Jueves" desde el botón +', 'la hoja se cierra y la tarea queda creada', `hoja abierta: ${!cerrada}; pedidos: ${pedidosDesde(p, n40)}`, cerrada && p.respuestas.slice(n40).some((x) => x.startsWith('POST /api/tasks 201')));
    await foto(p, 'int40-delegar-a-grupo');
    if (!cerrada) {
      const convs = await api(p, 'GET', '/conversations', 'Sofia');
      await api(p, 'POST', '/tasks', 'Sofia', { titulo: `Llevar la pelota ${CORRIDA}`, assignee_group_id: ID.Futbol, conversation_id: convs.find((x) => x.group_id === ID.Futbol).id });
    }
    const q = await pagina();
    await entrarComo(q, 'Diego');
    await q.locator('.bubble', { hasText: 'Futbol Jueves' }).click();
    await q.waitForTimeout(800);
    await q.locator('.tabs button', { hasText: 'Tareas' }).click();
    await q.waitForTimeout(700);
    const fila = q.locator('.task-card', { hasText: `Llevar la pelota ${CORRIDA}` });
    ver('CAS-INT-41', 'Diego abre la pestaña Tareas del grupo', 've la tarea con el botón "Tomar"', `fila: "${(await fila.count()) ? (await fila.innerText()).replace(/\s+/g, ' ') : '(no aparece)'}"`, (await fila.count()) === 1 && (await fila.innerText()).includes('Tomar'));
    const n42 = q.respuestas.length;
    await fila.locator('button', { hasText: 'Tomar' }).click();
    await q.waitForTimeout(1200);
    const tomada = (await fila.innerText()).replace(/\s+/g, ' ');
    ver('CAS-INT-42', 'Diego toma la tarea', 'queda asignada a Diego (se ve su nombre), sin "Tomar" y con En curso y Hecha', `fila: "${tomada}"; pedidos: ${pedidosDesde(q, n42).slice(0, 80)}`, !tomada.includes('Tomar') && tomada.includes('Hecha') && /diego/i.test(tomada));
    await foto(q, 'int42-tarea-tomada');
    await ir(q, 'Tareas');
    const general = await texto(q, '.task-list');
    ver('CAS-INT-43', 'Diego abre la pantalla Tareas (menú): tarea del grupo que nadie tomó', '"Para mí" la muestra, para poder tomarla desde ahí', general.slice(0, 200), general.includes(`Llevar la pelota ${CORRIDA}`));
    await p.context().close();
    await q.context().close();
  });

  // ------------------------------------------------------------ móvil, errores e instalación
  await bloque('general', async () => {
    const p = await pagina({ width: 390, height: 844 });
    await entrarComo(p, 'Sofia');
    const desborde = [];
    for (const r of ['Casita', 'Directos', 'Tareas', 'Contactos']) {
      await ir(p, r);
      if (await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2)) desborde.push(r);
      await foto(p, 'int50-movil-' + r.toLowerCase());
    }
    ver('CAS-INT-50', 'las cuatro pantallas del menú a 390 × 844', 'sin desplazamiento horizontal y con el menú visible', `desborde en: ${desborde.join(', ') || 'ninguna'}; menú visible: ${await p.locator('nav').isVisible()}`, desborde.length === 0 && (await p.locator('nav').isVisible()));
    const m = await p.request.get(BASE + '/manifest.json');
    const iconos = [];
    for (const i of ['icon-192.png', 'icon-512.png', 'icon.svg', 'sw.js']) iconos.push(`${i} ${(await p.request.get(BASE + '/' + i)).status()}`);
    ver('CAS-PWA-01', 'manifiesto e íconos de la aplicación instalable', '200 en el manifiesto, los íconos y el service worker', `manifest.json ${m.status()}; ${iconos.join('; ')}`, m.status() === 200 && iconos.every((x) => x.endsWith('200')));
    const sw = await p.evaluate(async () => ('serviceWorker' in navigator ? (await navigator.serviceWorker.getRegistrations()).length : -1));
    ver('CAS-PWA-02', 'service worker registrado en el entorno local', 'se registra el resultado: el código lo registra solo en la compilación de producción', `registros: ${sw}`, null);
    // Un fallo del servidor: el usuario tiene que enterarse.
    await p.route('**/api/tasks', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Internal Server Error"}' }));
    await p.reload();
    await p.waitForTimeout(1500);
    const cuerpo = await texto(p, 'body');
    const icono = (await p.locator('.error-icon').count()) ? await p.locator('.error-icon').getAttribute('title') : null;
    ver('CAS-INT-51', 'la carga de tareas falla con un error del servidor', 'un mensaje legible en pantalla, en español', `texto del error en pantalla: ${/error|no se pudo|intent/i.test(cuerpo) ? 'sí' : 'no'}; ícono "!" con el texto oculto: "${icono}"`, /no se pudo|intent|problema/i.test(cuerpo));
    await foto(p, 'int51-error-del-servidor');
    await p.context().close();
    ver('CAS-INT-52', 'errores de consola y excepciones en toda la corrida', 'ninguno fuera de los provocados', problemas.length ? [...new Set(problemas)].slice(0, 6).join(' // ') : 'ninguno', null);
  });

  await navegador.close();
  console.log('######## FIN');
})();
