const { assertIntegrationEnabled } = require('./integrationAvailability');
const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
function message(to, otp, resetUrl, env = process.env) {
  const url = new URL(resetUrl);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || (env.NODE_ENV === 'production' && url.protocol !== 'https:')) throw new Error('Invalid reset URL');
  if (!/^\d{6}$/.test(String(otp))) throw new Error('Invalid OTP');
  const safe = escapeHtml(url.href);
  return { from: `${String(env.MAIL_FROM_NAME || 'Coffee Shop').replace(/[\r\n"<>]/g, '')} <${env.MAIL_FROM_ADDRESS}>`, to, subject: 'Reset Password OTP', text: `Kode OTP: ${otp}\nReset password: ${url.href}\nBerlaku 1 jam.`, html: `<p>Kode OTP: <b>${escapeHtml(otp)}</b></p><p><a href="${safe}">Reset password</a></p><p>Berlaku 1 jam.</p>` };
}
async function sendResetPasswordEmail(toEmail, otp, resetUrl, { env = process.env, fetcher = globalThis.fetch, transportFactory } = {}) {
  assertIntegrationEnabled('mail', env);
  const mail = message(toEmail, otp, resetUrl, env);
  if (env.MAIL_MAILER === 'resend') {
    if (!env.RESEND_API_KEY) throw new Error('Email service not configured');
    try {
      const response = await fetcher('https://api.resend.com/emails', { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000), headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ ...mail, to: [mail.to] }) });
      if (!response.ok) throw new Error();
    } catch { throw new Error('Email delivery failed'); }
    return;
  }
  const secure = env.MAIL_ENCRYPTION === 'ssl';
  const create = transportFactory || require('nodemailer').createTransport;
  const transporter = create({ host: env.MAIL_HOST, port: Number(env.MAIL_PORT), secure, requireTLS: !secure, tls: { rejectUnauthorized: true }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000, auth: { user: env.MAIL_USERNAME, pass: env.MAIL_PASSWORD } });
  try { await transporter.sendMail(mail); } catch { throw new Error('Email delivery failed'); }
}
module.exports = { sendResetPasswordEmail, message };
