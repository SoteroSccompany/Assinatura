import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import { pool } from '../db';
import { RowDataPacket } from 'mysql2';
import { logEvent } from '../services/audit';
import { clientInfo, maskEmail, isValidPngSignature } from '../utils/helpers';
import { signLimiter } from '../middleware/security';
import { enqueueEmail, completedEmailHtml, declinedEmailHtml } from '../services/mail';

const router = Router();
router.use(signLimiter);

const TOKEN_RE = /^[a-f0-9]{64}$/;

interface SignerContext {
  signer: RowDataPacket;
  document: RowDataPacket;
}

async function loadByToken(token: string): Promise<SignerContext | null> {
  if (!TOKEN_RE.test(token)) return null;
  const [rows] = await pool.execute<RowDataPacket[]>(
    `SELECT s.*, d.id AS doc_id, d.title, d.description, d.status AS doc_status, d.file_path,
            d.file_name, d.file_hash, d.created_at AS doc_created_at, d.owner_id, d.verification_code
       FROM signers s
       JOIN documents d ON d.id = s.document_id
      WHERE s.token = ?`,
    [token]
  );
  if (rows.length === 0) return null;
  const row = rows[0];
  return { signer: row, document: row };
}

function tokenExpired(signer: RowDataPacket): boolean {
  return new Date(signer.token_expires_at).getTime() < Date.now();
}

// Dados da pagina de assinatura
router.get('/:token', async (req, res, next) => {
  try {
    const ctx = await loadByToken(req.params.token);
    if (!ctx) return res.status(404).json({ error: 'Link de assinatura invalido' });
    const { signer, document } = ctx;

    if (tokenExpired(signer) && signer.status === 'pending') {
      return res.status(410).json({ error: 'Este link de assinatura expirou. Solicite um novo ao remetente.' });
    }

    const { ip, userAgent } = clientInfo(req);
    await logEvent({
      event: 'SIGN_PAGE_VIEWED',
      documentId: document.doc_id,
      signerId: signer.id,
      ip,
      userAgent,
    });

    const [ownerRows] = await pool.execute<RowDataPacket[]>('SELECT name FROM users WHERE id = ?', [document.owner_id]);
    const [allSigners] = await pool.execute<RowDataPacket[]>(
      'SELECT name, email, status, signed_at FROM signers WHERE document_id = ? ORDER BY id ASC',
      [document.doc_id]
    );

    return res.json({
      document: {
        title: document.title,
        description: document.description,
        status: document.doc_status,
        fileName: document.file_name,
        fileHash: document.file_hash,
        createdAt: document.doc_created_at,
        ownerName: ownerRows[0]?.name ?? 'Remetente',
        verificationCode: document.verification_code,
      },
      signer: {
        name: signer.name,
        email: signer.email,
        status: signer.status,
        signedAt: signer.signed_at,
      },
      otherSigners: allSigners
        .filter((s) => s.email !== signer.email)
        .map((s) => ({ name: s.name, email: maskEmail(s.email), status: s.status, signedAt: s.signed_at })),
    });
  } catch (err) {
    return next(err);
  }
});

// PDF do documento para o signatario
router.get('/:token/file', async (req, res, next) => {
  try {
    const ctx = await loadByToken(req.params.token);
    if (!ctx) return res.status(404).json({ error: 'Link de assinatura invalido' });
    const { signer, document } = ctx;
    if (tokenExpired(signer) && signer.status === 'pending') {
      return res.status(410).json({ error: 'Link expirado' });
    }

    const { ip, userAgent } = clientInfo(req);
    await logEvent({
      event: 'DOCUMENT_FILE_VIEWED',
      documentId: document.doc_id,
      signerId: signer.id,
      ip,
      userAgent,
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(document.file_name)}"`);
    fs.createReadStream(path.resolve(document.file_path)).pipe(res);
  } catch (err) {
    return next(err);
  }
});

const signSchema = z.object({
  type: z.enum(['drawn', 'typed']),
  data: z.string().min(2).max(400_000),
  consent: z.literal(true),
});

// Assinar documento
router.post('/:token', async (req, res, next) => {
  try {
    const ctx = await loadByToken(req.params.token);
    if (!ctx) return res.status(404).json({ error: 'Link de assinatura invalido' });
    const { signer, document } = ctx;

    if (document.doc_status === 'cancelled') {
      return res.status(400).json({ error: 'Este documento foi cancelado pelo remetente' });
    }
    if (signer.status === 'signed') {
      return res.status(400).json({ error: 'Voce ja assinou este documento' });
    }
    if (signer.status === 'declined') {
      return res.status(400).json({ error: 'Voce recusou este documento anteriormente' });
    }
    if (tokenExpired(signer)) {
      return res.status(410).json({ error: 'Este link de assinatura expirou' });
    }

    const parsed = signSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Assinatura invalida. Confirme o aceite e forneca a assinatura.' });
    }
    const { type, data } = parsed.data;

    if (type === 'drawn') {
      if (!data.startsWith('data:image/png;base64,')) {
        return res.status(400).json({ error: 'Formato de assinatura desenhada invalido' });
      }
      const pngBuffer = Buffer.from(data.slice('data:image/png;base64,'.length), 'base64');
      if (!isValidPngSignature(pngBuffer)) {
        return res.status(400).json({ error: 'Imagem de assinatura invalida ou corrompida' });
      }
    }
    if (type === 'typed' && data.trim().length < 2) {
      return res.status(400).json({ error: 'Digite seu nome completo para assinar' });
    }

    const { ip, userAgent } = clientInfo(req);

    // Update condicional evita corrida: so assina quem ainda esta pendente
    const [updateResult] = await pool.execute<import('mysql2').ResultSetHeader>(
      `UPDATE signers SET status = 'signed', signed_at = NOW(3) WHERE id = ? AND status = 'pending'`,
      [signer.id]
    );
    if (updateResult.affectedRows === 0) {
      return res.status(409).json({ error: 'Assinatura ja registrada' });
    }

    await pool.execute(
      `INSERT INTO signatures (signer_id, type, data, ip, user_agent, document_hash)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [signer.id, type, type === 'typed' ? data.trim() : data, ip, userAgent, document.file_hash]
    );

    await logEvent({
      event: 'DOCUMENT_SIGNED',
      documentId: document.doc_id,
      signerId: signer.id,
      ip,
      userAgent,
      metadata: { type, documentHash: document.file_hash, signerEmail: signer.email },
    });

    // Verifica se todos assinaram
    const [pendingRows] = await pool.execute<RowDataPacket[]>(
      `SELECT COUNT(*) AS pending FROM signers WHERE document_id = ? AND status != 'signed'`,
      [document.doc_id]
    );
    let completed = false;
    if (pendingRows[0].pending === 0) {
      await pool.execute(
        `UPDATE documents SET status = 'completed', completed_at = NOW(3) WHERE id = ? AND status = 'pending'`,
        [document.doc_id]
      );
      completed = true;
      await logEvent({
        event: 'DOCUMENT_COMPLETED',
        documentId: document.doc_id,
        metadata: { documentHash: document.file_hash },
      });
      const [ownerRows] = await pool.execute<RowDataPacket[]>(
        'SELECT name, email FROM users WHERE id = ?',
        [document.owner_id]
      );
      if (ownerRows[0]) {
        await enqueueEmail({
          to: ownerRows[0].email,
          subject: `Documento concluido: ${document.title}`,
          html: completedEmailHtml(ownerRows[0].name, document.title, document.verification_code),
          documentId: document.doc_id,
          kind: 'completed',
        });
      }
    }

    return res.json({
      ok: true,
      completed,
      receipt: {
        signedAt: new Date().toISOString(),
        documentHash: document.file_hash,
        verificationCode: document.verification_code,
        ip,
      },
    });
  } catch (err) {
    return next(err);
  }
});

const declineSchema = z.object({
  reason: z.string().trim().max(500).optional().or(z.literal('')),
});

// Recusar assinatura
router.post('/:token/decline', async (req, res, next) => {
  try {
    const ctx = await loadByToken(req.params.token);
    if (!ctx) return res.status(404).json({ error: 'Link de assinatura invalido' });
    const { signer, document } = ctx;

    if (document.doc_status !== 'pending') {
      return res.status(400).json({ error: 'Documento nao esta mais pendente' });
    }
    if (signer.status !== 'pending') {
      return res.status(400).json({ error: 'Voce ja respondeu a este documento' });
    }

    const parsed = declineSchema.safeParse(req.body);
    const reason = parsed.success ? parsed.data.reason || null : null;
    const { ip, userAgent } = clientInfo(req);

    const [updateResult] = await pool.execute<import('mysql2').ResultSetHeader>(
      `UPDATE signers SET status = 'declined', declined_at = NOW(3), decline_reason = ? WHERE id = ? AND status = 'pending'`,
      [reason, signer.id]
    );
    if (updateResult.affectedRows === 0) {
      return res.status(409).json({ error: 'Resposta ja registrada' });
    }

    await logEvent({
      event: 'DOCUMENT_DECLINED',
      documentId: document.doc_id,
      signerId: signer.id,
      ip,
      userAgent,
      metadata: { reason },
    });

    const [ownerRows] = await pool.execute<RowDataPacket[]>('SELECT name, email FROM users WHERE id = ?', [document.owner_id]);
    if (ownerRows[0]) {
      await enqueueEmail({
        to: ownerRows[0].email,
        subject: `Assinatura recusada: ${document.title}`,
        html: declinedEmailHtml(ownerRows[0].name, signer.name, document.title),
        documentId: document.doc_id,
        signerId: signer.id,
        kind: 'declined',
      });
    }

    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

export default router;
