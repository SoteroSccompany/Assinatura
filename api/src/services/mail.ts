import { Queue, Worker, Job } from 'bullmq';
import nodemailer from 'nodemailer';
import { bullConnection } from '../redis';
import { config } from '../config';
import { logEvent } from './audit';

export interface EmailJobData {
  to: string;
  subject: string;
  html: string;
  documentId?: number;
  signerId?: number;
  kind: 'invite' | 'reminder' | 'completed' | 'declined';
}

export const emailQueue = new Queue('emails', {
  connection: bullConnection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 5000 },
    removeOnComplete: 100,
    removeOnFail: 500,
  },
});

const transporter = nodemailer.createTransport({
  host: config.smtp.host,
  port: config.smtp.port,
  secure: false,
});

export async function enqueueEmail(data: EmailJobData): Promise<void> {
  await emailQueue.add(data.kind, data);
  await logEvent({
    event: 'EMAIL_QUEUED',
    documentId: data.documentId ?? null,
    signerId: data.signerId ?? null,
    metadata: { to: data.to, kind: data.kind },
  });
}

export function startEmailWorker(): Worker<EmailJobData> {
  const worker = new Worker<EmailJobData>(
    'emails',
    async (job: Job<EmailJobData>) => {
      const { to, subject, html } = job.data;
      await transporter.sendMail({ from: config.smtp.from, to, subject, html });
    },
    { connection: bullConnection, concurrency: 5 }
  );

  worker.on('completed', (job) => {
    void logEvent({
      event: 'EMAIL_SENT',
      documentId: job.data.documentId ?? null,
      signerId: job.data.signerId ?? null,
      metadata: { to: job.data.to, kind: job.data.kind },
    });
  });

  worker.on('failed', (job, err) => {
    if (!job || job.attemptsMade < (job.opts.attempts ?? 1)) return;
    void logEvent({
      event: 'EMAIL_FAILED',
      documentId: job.data.documentId ?? null,
      signerId: job.data.signerId ?? null,
      metadata: { to: job.data.to, kind: job.data.kind, error: err.message },
    });
  });

  return worker;
}

const emailLayout = (content: string) => `
  <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #1a1d29;">
    <h2 style="color: #1228f5; margin-bottom: 4px;">Assinatura de Contratos</h2>
    <hr style="border: none; border-top: 1px solid #e3e6f0; margin: 16px 0;" />
    ${content}
    <hr style="border: none; border-top: 1px solid #e3e6f0; margin: 24px 0 12px;" />
    <p style="font-size: 12px; color: #8a8fa3;">
      Este e-mail foi enviado automaticamente pelo sistema de assinatura de contratos.
      Todas as acoes realizadas atraves do link sao registradas em trilha de auditoria.
    </p>
  </div>
`;

export function inviteEmailHtml(signerName: string, ownerName: string, title: string, signUrl: string): string {
  return emailLayout(`
    <p>Ola, <strong>${signerName}</strong>!</p>
    <p><strong>${ownerName}</strong> enviou o documento <strong>"${title}"</strong> para sua assinatura.</p>
    <p>Voce nao precisa de cadastro: basta acessar o link abaixo, revisar o documento e assinar.</p>
    <p style="margin: 24px 0;">
      <a href="${signUrl}" style="background: #1228f5; color: #fff; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold;">
        Revisar e assinar documento
      </a>
    </p>
    <p style="font-size: 13px; color: #555;">Ou copie e cole no navegador: <br/>${signUrl}</p>
  `);
}

export function completedEmailHtml(ownerName: string, title: string, code: string): string {
  return emailLayout(`
    <p>Ola, <strong>${ownerName}</strong>!</p>
    <p>O documento <strong>"${title}"</strong> foi assinado por todos os signatarios e esta <strong>concluido</strong>.</p>
    <p>Codigo de verificacao do documento: <strong>${code}</strong></p>
  `);
}

export function declinedEmailHtml(ownerName: string, signerName: string, title: string): string {
  return emailLayout(`
    <p>Ola, <strong>${ownerName}</strong>!</p>
    <p><strong>${signerName}</strong> recusou a assinatura do documento <strong>"${title}"</strong>.</p>
    <p>Acesse o painel para mais detalhes na trilha de auditoria.</p>
  `);
}
