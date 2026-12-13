import "server-only";
import nodemailer from "nodemailer";
import { env } from "../env";

export interface EmailTransport {
  send(msg: { to: string; subject: string; text: string }): Promise<void>;
}

class ConsoleTransport implements EmailTransport {
  async send(msg: { to: string; subject: string; text: string }) {
    if (!env.isProduction) console.info(`[email:dev] to=${msg.to} subject="${msg.subject}"\n${msg.text}`);
    else console.warn(`[email] SMTP not configured; email "${msg.subject}" was not sent.`);
  }
}

class SmtpTransport implements EmailTransport {
  private transporter = nodemailer.createTransport({
    host: env.smtp.host,
    port: env.smtp.port,
    secure: env.smtp.port === 465,
    auth: env.smtp.user ? { user: env.smtp.user, pass: env.smtp.pass } : undefined,
  });
  async send(msg: { to: string; subject: string; text: string }) {
    await this.transporter.sendMail({ from: env.smtp.from, ...msg });
  }
}

export function emailTransport(): EmailTransport {
  return env.smtp.host ? new SmtpTransport() : new ConsoleTransport();
}

export function isEmailConfigured() {
  return !!env.smtp.host;
}
