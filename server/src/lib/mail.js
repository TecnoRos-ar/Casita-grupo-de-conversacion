const { env } = require('../config/env');

// Envia un email con la API HTTP de Resend (https://resend.com, plan gratis), sin dependencias extra.
// Para otro proveedor, reemplazar solo esta funcion.
// Sin RESEND_API_KEY en desarrollo, el mensaje se imprime en la consola del servidor.
async function sendMail({ to, subject, text, html }, log) {
  if (!env.mail.resendApiKey) {
    if (env.isProd) throw Object.assign(new Error('El envio de emails no esta configurado'), { statusCode: 503 });
    log.warn(`[DEV] Email para ${to} — ${subject}\n${text}`);
    return;
  }
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.mail.resendApiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.mail.from, to: [to], subject, text, html })
  });
  if (!response.ok) {
    log.error({ status: response.status, body: await response.text().catch(() => '') }, 'fallo el envio del email');
    throw Object.assign(new Error('No pudimos enviar el email. Intentá de nuevo en unos minutos.'), { statusCode: 502 });
  }
}

// Los links son tokens base64url generados por el servidor: no llevan caracteres especiales de HTML.
function linkMail({ intro, link, button, footer }) {
  return {
    text: `${intro}\n\n${link}\n\n${footer}`,
    html: `<p>${intro}</p><p><a href="${link}">${button}</a></p><p style="color:#888">${footer}</p>`
  };
}

function sendLoginEmail(to, link, log) {
  const body = linkMail({
    intro: 'Entrá a Casita con este link (vale 15 minutos y se usa una sola vez):',
    link,
    button: 'Entrar a Casita',
    footer: 'Si no lo pediste vos, ignorá este mensaje.'
  });
  return sendMail({ to, subject: 'Tu link para entrar a Casita', ...body }, log);
}

function sendRecoveryVerifyEmail(to, link, log) {
  const body = linkMail({
    intro: 'Pediste usar este correo como respaldo de tu cuenta de Casita. Confirmalo con este link (vale 15 minutos):',
    link,
    button: 'Confirmar correo de recuperación',
    footer: 'Si no fuiste vos, ignorá este mensaje: no se agrega nada.'
  });
  return sendMail({ to, subject: 'Confirmá tu correo de recuperación de Casita', ...body }, log);
}

// Aviso de seguridad al correo principal cuando alguien entra con el de recuperacion.
function sendRecoveryUsedNotice(to, recoveryEmail, log) {
  const text = `Se inició sesión en tu cuenta de Casita usando tu correo de recuperación (${recoveryEmail}).\n\n`
    + 'Si fuiste vos, no hace falta que hagas nada. Si no, entrá a Mi cuenta y tocá "Cerrar todas las sesiones", '
    + 'y quitá ese correo de recuperación.';
  return sendMail({ to, subject: 'Entraron a tu cuenta con el correo de recuperación', text,
    html: `<p>${text.replace(/\n\n/g, '</p><p>')}</p>` }, log);
}

module.exports = { sendMail, sendLoginEmail, sendRecoveryVerifyEmail, sendRecoveryUsedNotice };
