import "server-only";

import nodemailer from "nodemailer";

// Plain-text email over SMTP. Works with any provider (Resend, SendGrid, Amazon
// SES, Gmail, ...). Settings come from SMTP_* and MAIL_FROM environment
// variables, which are secrets and must never be sent to the browser.
export class MailNotConfiguredError extends Error {}

export async function sendMail(message: {
  to: string;
  subject: string;
  text: string;
}): Promise<void> {
  const host = process.env.SMTP_HOST;
  const from = process.env.MAIL_FROM;
  if (!host || !from) throw new MailNotConfiguredError("SMTP_HOST and MAIL_FROM are required");

  const port = Number(process.env.SMTP_PORT ?? 587);
  const user = process.env.SMTP_USER;
  const transport = nodemailer.createTransport({
    host,
    port,
    // Port 465 is implicit TLS; other ports upgrade with STARTTLS when offered.
    secure: port === 465,
    auth: user ? { user, pass: process.env.SMTP_PASSWORD ?? "" } : undefined,
    connectionTimeout: 10_000,
    socketTimeout: 15_000,
  });
  try {
    await transport.sendMail({ from, ...message });
  } finally {
    transport.close();
  }
}
