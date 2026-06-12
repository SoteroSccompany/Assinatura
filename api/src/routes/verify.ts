import { Router } from 'express';
import { pool } from '../db';
import { RowDataPacket } from 'mysql2';
import { logEvent } from '../services/audit';
import { clientInfo, maskEmail } from '../utils/helpers';
import { signLimiter } from '../middleware/security';

const router = Router();
router.use(signLimiter);

const CODE_RE = /^[A-F0-9]{12}$/i;

// Verificacao publica de autenticidade por codigo
router.get('/:code', async (req, res, next) => {
  try {
    const code = String(req.params.code).toUpperCase();
    if (!CODE_RE.test(code)) {
      return res.status(404).json({ error: 'Codigo de verificacao invalido' });
    }
    const [docs] = await pool.execute<RowDataPacket[]>(
      `SELECT d.id, d.title, d.status, d.file_hash, d.file_name, d.created_at, d.completed_at, u.name AS owner_name
         FROM documents d
         JOIN users u ON u.id = d.owner_id
        WHERE d.verification_code = ?`,
      [code]
    );
    const doc = docs[0];
    if (!doc) return res.status(404).json({ error: 'Nenhum documento encontrado para este codigo' });

    const [signers] = await pool.execute<RowDataPacket[]>(
      `SELECT s.name, s.email, s.status, s.signed_at, sig.type AS signature_type, sig.document_hash
         FROM signers s
         LEFT JOIN signatures sig ON sig.signer_id = s.id
        WHERE s.document_id = ?
        ORDER BY s.id ASC`,
      [doc.id]
    );

    const { ip, userAgent } = clientInfo(req);
    await logEvent({ event: 'VERIFICATION_CHECKED', documentId: doc.id, ip, userAgent, metadata: { code } });

    return res.json({
      document: {
        title: doc.title,
        status: doc.status,
        fileName: doc.file_name,
        fileHash: doc.file_hash,
        ownerName: doc.owner_name,
        createdAt: doc.created_at,
        completedAt: doc.completed_at,
      },
      signers: signers.map((s) => ({
        name: s.name,
        email: maskEmail(s.email),
        status: s.status,
        signedAt: s.signed_at,
        signatureType: s.signature_type,
        signedDocumentHash: s.document_hash,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
