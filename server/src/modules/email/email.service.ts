import nodemailer from 'nodemailer';
import { Resend } from 'resend';
import { env } from '../../config/env';
import { logger } from '../../config/logger';

export interface SendEmailPayload {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface SendEmailResult {
  providerMessageId: string;
}

export interface EmailProvider {
  send(payload: SendEmailPayload): Promise<SendEmailResult>;
}

class ResendEmailProvider implements EmailProvider {
  private resend: Resend;

  constructor(apiKey: string) {
    this.resend = new Resend(apiKey);
  }

  async send(payload: SendEmailPayload): Promise<SendEmailResult> {
    const response = await this.resend.emails.send({
      from: env.EMAIL_FROM,
      to: payload.to,
      subject: payload.subject,
      text: payload.text,
      html: payload.html
    });

    if (response.error) {
      throw new Error(response.error.message || 'Resend API rejected email');
    }

    return {
      providerMessageId: response.data?.id || `resend-${Date.now()}`
    };
  }
}

class SmtpEmailProvider implements EmailProvider {
  async send(payload: SendEmailPayload): Promise<SendEmailResult> {
    if (!env.SMTP_HOST) {
      throw new Error('SMTP_HOST is not configured');
    }
    const transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth:
        env.SMTP_USER && env.SMTP_PASS
          ? { user: env.SMTP_USER, pass: env.SMTP_PASS }
          : undefined
    });

    const info = await transporter.sendMail({
      from: env.EMAIL_FROM,
      to: payload.to,
      subject: payload.subject,
      text: payload.text,
      html: payload.html
    });

    return {
      providerMessageId: info.messageId || `smtp-${Date.now()}`
    };
  }
}

class ConsoleEmailProvider implements EmailProvider {
  async send(payload: SendEmailPayload): Promise<SendEmailResult> {
    logger.info('Email sent via console provider (no external email key configured)', {
      to: payload.to,
      subject: payload.subject
    });
    return {
      providerMessageId: `local-${Date.now()}`
    };
  }
}

let customEmailProviderOverride: EmailProvider | null = null;

export function setEmailProviderForTesting(provider: EmailProvider | null): void {
  customEmailProviderOverride = provider;
}

export function getEmailProvider(): EmailProvider {
  if (customEmailProviderOverride) {
    return customEmailProviderOverride;
  }

  if (env.EMAIL_PROVIDER === 'smtp') {
    return new SmtpEmailProvider();
  }

  if (env.EMAIL_PROVIDER === 'resend') {
    if (env.RESEND_API_KEY) {
      return new ResendEmailProvider(env.RESEND_API_KEY);
    }
    // If SMTP is configured as fallback, use it; otherwise console provider in dev/test
    if (env.SMTP_HOST) {
      return new SmtpEmailProvider();
    }
    if (env.NODE_ENV === 'production') {
      throw new Error('RESEND_API_KEY is required when EMAIL_PROVIDER=resend in production');
    }
    return new ConsoleEmailProvider();
  }

  return new ConsoleEmailProvider();
}
