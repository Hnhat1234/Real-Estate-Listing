const nodemailer = require('nodemailer');

let transport;

function getConfig() {
  return {
    user: process.env.GMAIL_USER,
    appPassword: process.env.GMAIL_APP_PASSWORD,
  };
}

function isConfigured() {
  const { user, appPassword } = getConfig();
  return Boolean(user && appPassword);
}

function getTransport() {
  const { user, appPassword } = getConfig();
  if (!user || !appPassword) throw new Error('Gmail SMTP is not configured.');
  if (!transport) {
    transport = nodemailer.createTransport({
      service: 'gmail',
      auth: { user, pass: appPassword },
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
