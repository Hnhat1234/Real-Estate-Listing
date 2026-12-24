const nodemailer = require('nodemailer');

let transport;

const DEFAULT_CONNECTION_TIMEOUT_MS = 15000;
const DEFAULT_GREETING_TIMEOUT_MS = 15000;
const DEFAULT_SOCKET_TIMEOUT_MS = 30000;

function timeoutFromEnv(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function getConfig() {
  return {
    user: process.env.GMAIL_USER,
    appPassword: process.env.GMAIL_APP_PASSWORD,
    connectionTimeout: timeoutFromEnv('EMAIL_CONNECTION_TIMEOUT_MS', DEFAULT_CONNECTION_TIMEOUT_MS),
    greetingTimeout: timeoutFromEnv('EMAIL_GREETING_TIMEOUT_MS', DEFAULT_GREETING_TIMEOUT_MS),
    socketTimeout: timeoutFromEnv('EMAIL_SOCKET_TIMEOUT_MS', DEFAULT_SOCKET_TIMEOUT_MS),
  };
}

function isConfigured() {
  const { user, appPassword } = getConfig();
  return Boolean(user && appPassword);
}

function getTransport() {
  const { user, appPassword, connectionTimeout, greetingTimeout, socketTimeout } = getConfig();
  if (!user || !appPassword) throw new Error('Gmail SMTP is not configured.');
  if (!transport) {
    transport = nodemailer.createTransport({
      service: 'gmail',
      auth: { user, pass: appPassword },
      connectionTimeout,
      greetingTimeout,
      socketTimeout,
    });
  }
  return transport;
}

async function sendEmail({ to, subject, text, html }) {
  const { user, appPassword } = getConfig();
  if (!user || !appPassword) throw new Error('Gmail SMTP is not configured.');
  const result = await getTransport().sendMail({
    from: user,
    to,
    subject,
    text,
    ...(html ? { html } : {}),
  });
  return { messageId: result.messageId };
}

module.exports = { isConfigured, sendEmail };
