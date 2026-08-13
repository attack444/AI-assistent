// =============================================================================
//  ОТПРАВКА EMAIL. Раньше в проекте не было НИКАКОЙ email-инфраструктуры —
//  это единственный способ действительно доставить пользователю ссылку для
//  восстановления пароля без ручного участия админа.
//
//  Настраивается через SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS/SMTP_FROM в
//  .env (см. .env.example). Подходит ЛЮБОЙ SMTP: Яндекс 365, Gmail (с
//  паролем приложения), Mailgun/SendGrid/Postmark в SMTP-режиме — провайдер
//  не важен, код один.
//
//  Если SMTP не настроен — sendMail() возвращает {sent:false}, ничего не
//  выдумывая: вызывающий код (authController.forgotPassword) в этом случае
//  шлёт ссылку админу через notify.js, чтобы восстановление пароля работало
//  даже до того, как выбран email-провайдер — просто не автоматически.
// =============================================================================
const nodemailer = require("nodemailer");

let transporter = null;
function getTransporter() {
  if (transporter) return transporter;
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) return null;
  transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT || 587),
    secure: Number(SMTP_PORT) === 465,
    auth: { user: SMTP_USER, pass: SMTP_PASS },
  });
  return transporter;
}

function isConfigured() {
  return !!getTransporter();
}

async function sendMail({ to, subject, html, text }) {
  const t = getTransporter();
  if (!t) {
    console.warn(`[mailer] SMTP не настроен — письмо на ${to} НЕ отправлено ("${subject}")`);
    return { sent: false, reason: "smtp_not_configured" };
  }
  try {
    await t.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to,
      subject,
      html,
      text: text || html.replace(/<[^>]+>/g, " "),
    });
    return { sent: true };
  } catch (err) {
    console.error("[mailer] ошибка отправки:", err.message);
    return { sent: false, reason: err.message };
  }
}

module.exports = { sendMail, isConfigured };
