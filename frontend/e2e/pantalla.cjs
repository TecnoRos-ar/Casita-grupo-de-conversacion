// Prueba en el navegador de lo agregado al integrar los PR #3 y #4:
// eliminar un contacto desde la pantalla (CAS-HAL-12) y el aviso del chat que desaparece (CAS-HAL-29),
// sacar a alguien y salir de un grupo (CAS-HAL-14) y el botón de notificaciones (CAS-HAL-31).
// Uso: servidor en modo desarrollo sin proveedor de correo (escribe el link en su registro) y la
// pantalla compilada servida con `vite preview` y el proxy /api:
//   PLAYWRIGHT=/ruta/playwright-core [CHROMIUM=/ruta/chrome] BASE=http://127.0.0.1:5173 \
//   REGISTRO=/ruta/servidor.log node frontend/e2e/pantalla.cjs
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright-core');
const fs = require('fs');

const BASE = process.env.BASE || 'http://127.0.0.1:5173';
const REGISTRO = process.env.REGISTRO || 'servidor.log';
const CORRIDA = String(Math.floor(100000 + Math.random() * 900000));
const fallas = [];
const paso = (n, ok, d = '') => { console.log((ok ? 'PASA ' : 'FALLA') + ' | ' + n + (ok ? '' : ' | ' + d)); if (!ok) fallas.push(n); };
const usados = new Set();

async function tokenDe(correo) {
  for (let i = 0; i < 40; i++) {
    let hallado = null;
    for (const linea of fs.readFileSync(REGISTRO, 'utf8').split('\n')) {
      if (linea.includes(`Email para ${correo}`)) {
        const m = linea.match(/login_token=([A-Za-z0-9_-]+)/);
        if (m) hallado = m[1];
      }
    }
    if (hallado && !usados.has(hallado)) { usados.add(hallado); return hallado; }
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('no llegó el link de ' + correo);
}

(async () => {
  const navegador = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const hay = (loc, ms = 6000) => loc.first().waitFor({ state: 'visible', timeout: ms }).then(() => true, () => false);
  const api = async (p, metodo, ruta, data) => {
    const r = await p.request.fetch(BASE + '/api' + ruta, { method: metodo, data });
    return { status: r.status(), json: await r.json().catch(() => null) };
  };
  const persona = async nombre => {
    const ctx = await navegador.newContext({ baseURL: BASE, viewport: { width: 390, height: 844 } });
    const p = await ctx.newPage();
    p.on('dialog', d => d.accept());
    const correo = `e2e.${nombre.toLowerCase()}.${CORRIDA}@casita.invalid`;
    await p.goto('/');
    await p.locator('form input[type=email]').fill(correo);
    await p.getByRole('button', { name: 'Enviarme un link para entrar' }).click();
    await p.getByText('Revisá tu correo').waitFor();
    await p.goto(`/?login_token=${await tokenDe(correo)}`);
    await p.locator('nav').waitFor();
    await api(p, 'PATCH', '/me', { nombre: `${nombre} E2E` });
    p.datos = { correo, nombre: `${nombre} E2E`, id: (await api(p, 'GET', '/me')).json.id };
    return p;
  };
  const vincular = async (a, b) => {
    await api(a, 'POST', '/contacts/import', { contacts: [{ nombre: b.datos.nombre, email: b.datos.correo }] });
    const pedido = (await api(b, 'GET', '/contacts/requests')).json.find(x => x.de_email === a.datos.correo);
    await api(b, 'POST', `/contacts/requests/${pedido.id}/accept`);
  };
  const nav = async (p, rotulo) => {
    for (let i = 0; i < 3 && !(await p.locator('nav').count()); i++) await p.locator('button[aria-label="Volver"]').click();
    await p.locator('nav button', { hasText: rotulo }).click();
  };

  const A = await persona('Ana'), B = await persona('Beto'), C = await persona('Caro');
  await vincular(A, B);
  await vincular(A, C);

  // ---- Grupos: sacar a alguien y salir
  const g = (await api(A, 'POST', '/groups', { nombre: `Grupo ${CORRIDA}`, memberIds: [B.datos.id, C.datos.id] })).json;
  await A.reload(); await A.locator('nav').waitFor();
  await A.locator('.bubble', { hasText: `Grupo ${CORRIDA}` }).click();
  await A.getByRole('button', { name: 'Miembros' }).click();
  const filaCaro = A.locator('.sheet .card', { hasText: 'Caro E2E' });
  paso('La admin ve «Sacar» en cada miembro', await hay(filaCaro.getByRole('button', { name: 'Sacar' })));
  await C.reload(); await C.locator('nav').waitFor();
  paso('Caro ve el grupo antes de que la saquen', await hay(C.locator('.bubble', { hasText: `Grupo ${CORRIDA}` })));
  await filaCaro.getByRole('button', { name: 'Sacar' }).click();
  await filaCaro.waitFor({ state: 'detached', timeout: 6000 });
  paso('Al sacarla, Caro desaparece de la lista de miembros', true);
  const sinGrupo = await C.locator('.bubble', { hasText: `Grupo ${CORRIDA}` }).waitFor({ state: 'detached', timeout: 6000 }).then(() => true, () => false);
  paso('A Caro se le va el grupo del inicio sin recargar (tiempo real)', sinGrupo);
  await B.reload(); await B.locator('nav').waitFor();
  await B.locator('.bubble', { hasText: `Grupo ${CORRIDA}` }).click();
  await B.getByRole('button', { name: 'Miembros' }).click();
  paso('Un miembro común no ve «Sacar» en los demás', (await B.locator('.sheet').getByRole('button', { name: 'Sacar' }).count()) === 0);
  await B.locator('.sheet').getByRole('button', { name: 'Salir del grupo' }).click();
  paso('Beto sale del grupo y vuelve al inicio', await hay(B.locator('nav')) &&
    await B.locator('.bubble', { hasText: `Grupo ${CORRIDA}` }).waitFor({ state: 'detached', timeout: 6000 }).then(() => true, () => false));
  const miembros = (await api(A, 'GET', `/groups/${g.id}/members`)).json;
  paso('En el grupo queda solo la admin', miembros.length === 1 && miembros[0].role === 'admin', JSON.stringify(miembros));
  await A.keyboard.press('Escape').catch(() => {});

  // ---- Notificaciones en «Mi cuenta»
  await A.goto('/'); await A.locator('nav').waitFor();
  await A.getByRole('button', { name: 'Mi cuenta' }).click();
  paso('«Mi cuenta» tiene la sección de notificaciones', await hay(A.locator('.sheet').getByText('Notificaciones')) &&
    await hay(A.locator('.sheet').getByRole('button', { name: /notificaciones/i })));
  await A.goto('/'); await A.locator('nav').waitFor();

  // ---- Eliminar un contacto desde la pantalla, con el chat abierto del otro lado
  const { id: chat } = (await api(A, 'POST', `/conversations/direct/${B.datos.id}`)).json;
  await api(A, 'POST', `/conversations/${chat}/messages`, { texto: 'hola' });
  await nav(B, 'Directos');
  await B.locator('.card.clickable', { hasText: 'Ana E2E' }).click();
  paso('Beto tiene abierto el chat con Ana', await hay(B.locator('.chat-panel')));
  await nav(A, 'Contactos');
  const tarjeta = A.locator('.card', { hasText: 'Beto E2E' });
  await tarjeta.getByRole('button', { name: 'Eliminar a Beto E2E' }).click();
  paso('Ana elimina a Beto con el botón y se avisa', await hay(A.locator('.toast', { hasText: 'Contacto eliminado' })));
  paso('Beto ya no está en los contactos de Ana', await tarjeta.waitFor({ state: 'detached', timeout: 6000 }).then(() => true, () => false));
  paso('A Beto se le cierra el chat con un aviso (CAS-HAL-29)',
    await hay(B.locator('.toast', { hasText: 'ya no son contactos' }), 8000) && (await B.locator('.chat-panel').count()) === 0);
  await nav(A, 'Directos');
  paso('Ana tampoco ve el chat con Beto', (await A.locator('.card', { hasText: 'Beto E2E' }).count()) === 0);

  await navegador.close();
  console.log(fallas.length ? 'FALLAS: ' + fallas.length : '\nOK');
  process.exit(fallas.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
