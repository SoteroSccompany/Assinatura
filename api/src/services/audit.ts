import { pool } from '../db';
import { RowDataPacket } from 'mysql2';

export type AuditEvent =
  | 'USER_REGISTERED'
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILED'
  | 'LOGOUT'
  | 'DOCUMENT_CREATED'
  | 'SIGNER_ADDED'
  | 'EMAIL_QUEUED'
  | 'EMAIL_SENT'
  | 'EMAIL_FAILED'
  | 'SIGN_PAGE_VIEWED'
  | 'DOCUMENT_FILE_VIEWED'
  | 'SIGNED_DOCUMENT_DOWNLOADED'
  | 'DOCUMENT_SIGNED'
  | 'DOCUMENT_DECLINED'
  | 'DOCUMENT_COMPLETED'
  | 'DOCUMENT_CANCELLED'
  | 'REMINDER_SENT'
  | 'VERIFICATION_CHECKED';

interface LogOptions {
  event: AuditEvent;
  documentId?: number | null;
  signerId?: number | null;
  userId?: number | null;
  ip?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown> | null;
}

export async function logEvent(opts: LogOptions): Promise<void> {
  await pool.execute(
    `INSERT INTO audit_events (document_id, signer_id, user_id, event, ip, user_agent, metadata)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      opts.documentId ?? null,
      opts.signerId ?? null,
      opts.userId ?? null,
      opts.event,
      opts.ip ?? null,
      opts.userAgent ?? null,
      opts.metadata ? JSON.stringify(opts.metadata) : null,
    ]
  );
}

export async function listDocumentAudit(documentId: number) {
  const [rows] = await pool.execute<RowDataPacket[]>(
    `SELECT a.id, a.event, a.ip, a.user_agent, a.metadata, a.created_at,
            s.name AS signer_name, s.email AS signer_email,
            u.name AS user_name
       FROM audit_events a
       LEFT JOIN signers s ON s.id = a.signer_id
       LEFT JOIN users u ON u.id = a.user_id
      WHERE a.document_id = ?
      ORDER BY a.created_at ASC, a.id ASC`,
    [documentId]
  );
  return rows;
}
