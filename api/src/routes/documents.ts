import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { z } from 'zod';
import { pool } from '../db';
import { RowDataPacket, ResultSetHeader } from 'mysql2';
import { config } from '../config';
import { requireAuth } from '../middleware/security';
import { logEvent, listDocumentAudit } from '../services/audit';
import { sha256File, randomToken, newVerificationCode, clientInfo } from '../utils/helpers';
import { enqueueEmail, inviteEmailHtml } from '../services/mail';
import { buildSignedPdf, isParseablePdf } from '../services/signedPdf';

const router = Router();
router.use(requireAuth);

fs.mkdirSync(config.uploadDir, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: config.uploadDir,
    filename: (_req, _file, cb) => cb(null, `${randomToken(16)}.pdf`),
  }),
  limits: { fileSize: config.maxUploadBytes, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype !== 'application/pdf') {
      return cb(new Error('Apenas arquivos PDF sao aceitos'));
    }
    cb(null, true);
  },
});

const signersSchema = z
  .array(
    z.object({
      name: z.string().trim().min(2).max(120),
      email: z.string().trim().toLowerCase().email().max(190),
    })
  )
  .min(1, 'Informe ao menos um signatario')
  .max(20, 'Maximo de 20 signatarios')
  .refine(
    (arr) => new Set(arr.map((s) => s.email)).size === arr.length,
    'E-mails de signatarios devem ser unicos'
  );

const createSchema = z.object({
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().max(2000).optional().or(z.literal('')),
});

async function isPdfFile(filePath: string): Promise<boolean> {
  const fd = await fs.promises.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(5);
    await fd.read(buf, 0, 5, 0);
    return buf.toString('latin1') === '%PDF-';
  } finally {
    await fd.close();
  }
}

function canAccess(doc: RowDataPacket, userId: number, role?: string): boolean {
  return doc.owner_id === userId || role === 'admin';
}

async function loadDocument(id: number): Promise<RowDataPacket | null> {
  const [rows] = await pool.execute<RowDataPacket[]>('SELECT * FROM documents WHERE id = ?', [id]);
  return rows[0] ?? null;
}

// Criar documento com signatarios
router.post('/', upload.single('file'), async (req, res, next) => {
  const cleanup = () => {
    if (req.file) fs.promises.unlink(req.file.path).catch(() => undefined);
  };
  try {
    if (!req.file) return res.status(400).json({ error: 'Arquivo PDF obrigatorio' });

    const parsedBody = createSchema.safeParse(req.body);
    if (!parsedBody.success) {
      cleanup();
      return res.status(400).json({ error: 'Titulo invalido (minimo 3 caracteres)' });
    }

    let signersRaw: unknown;
    try {
      signersRaw = JSON.parse(req.body.signers ?? '[]');
    } catch {
      cleanup();
      return res.status(400).json({ error: 'Lista de signatarios invalida' });
    }
    const parsedSigners = signersSchema.safeParse(signersRaw);
    if (!parsedSigners.success) {
      cleanup();
      return res.status(400).json({ error: parsedSigners.error.issues[0]?.message || 'Signatarios invalidos' });
    }

    if (!(await isPdfFile(req.file.path)) || !(await isParseablePdf(req.file.path))) {
      cleanup();
      return res.status(400).json({ error: 'O arquivo enviado nao e um PDF valido' });
    }

    const userId = req.session.userId!;
    const fileHash = await sha256File(req.file.path);
    const verificationCode = newVerificationCode();
    const { ip, userAgent } = clientInfo(req);

    const [result] = await pool.execute<ResultSetHeader>(
      `INSERT INTO documents (owner_id, title, description, file_path, file_name, file_size, file_hash, verification_code)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        userId,
        parsedBody.data.title,
        parsedBody.data.description || null,
        req.file.path,
        req.file.originalname,
        req.file.size,
        fileHash,
        verificationCode,
      ]
    );
    const documentId = result.insertId;

    await logEvent({
      event: 'DOCUMENT_CREATED',
      documentId,
      userId,
      ip,
      userAgent,
      metadata: { title: parsedBody.data.title, fileHash, fileName: req.file.originalname },
    });

    const [ownerRows] = await pool.execute<RowDataPacket[]>('SELECT name FROM users WHERE id = ?', [userId]);
    const ownerName = ownerRows[0].name as string;

    const expiresAt = new Date(Date.now() + config.signTokenTtlDays * 24 * 60 * 60 * 1000);
    for (const signer of parsedSigners.data) {
      const token = randomToken(32);
      const [signerResult] = await pool.execute<ResultSetHeader>(
        `INSERT INTO signers (document_id, name, email, token, token_expires_at) VALUES (?, ?, ?, ?, ?)`,
        [documentId, signer.name, signer.email, token, expiresAt]
      );
      await logEvent({
        event: 'SIGNER_ADDED',
        documentId,
        signerId: signerResult.insertId,
        userId,
        ip,
        userAgent,
        metadata: { name: signer.name, email: signer.email },
      });
      const signUrl = `${config.appUrl}/sign/${token}`;
      await enqueueEmail({
        to: signer.email,
        subject: `Documento para assinatura: ${parsedBody.data.title}`,
        html: inviteEmailHtml(signer.name, ownerName, parsedBody.data.title, signUrl),
        documentId,
        signerId: signerResult.insertId,
        kind: 'invite',
      });
    }

    return res.status(201).json({ document: { id: documentId, verificationCode } });
  } catch (err) {
    cleanup();
    return next(err);
  }
});

// Listar documentos do usuario (admin ve todos)
router.get('/', async (req, res, next) => {
  try {
    const userId = req.session.userId!;
    const isAdmin = req.session.role === 'admin';
    const sql = `
      SELECT d.id, d.title, d.status, d.created_at, d.completed_at, d.verification_code,
             u.name AS owner_name,
             COUNT(s.id) AS total_signers,
             SUM(s.status = 'signed') AS signed_count,
             SUM(s.status = 'declined') AS declined_count
        FROM documents d
        JOIN users u ON u.id = d.owner_id
        LEFT JOIN signers s ON s.document_id = d.id
       ${isAdmin ? '' : 'WHERE d.owner_id = ?'}
       GROUP BY d.id
       ORDER BY d.created_at DESC`;
    const [rows] = await pool.execute<RowDataPacket[]>(sql, isAdmin ? [] : [userId]);
    return res.json({ documents: rows });
  } catch (err) {
    return next(err);
  }
});

// Detalhe do documento
router.get('/:id(\\d+)', async (req, res, next) => {
  try {
    const doc = await loadDocument(Number(req.params.id));
    if (!doc || !canAccess(doc, req.session.userId!, req.session.role)) {
      return res.status(404).json({ error: 'Documento nao encontrado' });
    }
    const [signers] = await pool.execute<RowDataPacket[]>(
      `SELECT s.id, s.name, s.email, s.status, s.signed_at, s.declined_at, s.decline_reason, s.token,
              sig.type AS signature_type, sig.ip AS signature_ip, sig.created_at AS signature_at
         FROM signers s
         LEFT JOIN signatures sig ON sig.signer_id = s.id
        WHERE s.document_id = ?
        ORDER BY s.id ASC`,
      [doc.id]
    );
    return res.json({
      document: {
        id: doc.id,
        title: doc.title,
        description: doc.description,
        fileName: doc.file_name,
        fileSize: doc.file_size,
        fileHash: doc.file_hash,
        verificationCode: doc.verification_code,
        status: doc.status,
        createdAt: doc.created_at,
        completedAt: doc.completed_at,
      },
      signers: signers.map((s) => ({
        id: s.id,
        name: s.name,
        email: s.email,
        status: s.status,
        signedAt: s.signed_at,
        declinedAt: s.declined_at,
        declineReason: s.decline_reason,
        signUrl: `${config.appUrl}/sign/${s.token}`,
        signatureType: s.signature_type,
        signatureIp: s.signature_ip,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

// Download/visualizacao do PDF pelo dono
router.get('/:id(\\d+)/file', async (req, res, next) => {
  try {
    const doc = await loadDocument(Number(req.params.id));
    if (!doc || !canAccess(doc, req.session.userId!, req.session.role)) {
      return res.status(404).json({ error: 'Documento nao encontrado' });
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(doc.file_name)}"`);
    fs.createReadStream(path.resolve(doc.file_path)).pipe(res);
  } catch (err) {
    return next(err);
  }
});

// Download do documento assinado (PDF original + manifesto de assinaturas)
router.get('/:id(\\d+)/signed-file', async (req, res, next) => {
  try {
    const doc = await loadDocument(Number(req.params.id));
    if (!doc || !canAccess(doc, req.session.userId!, req.session.role)) {
      return res.status(404).json({ error: 'Documento nao encontrado' });
    }

    const [ownerRows] = await pool.execute<RowDataPacket[]>('SELECT name FROM users WHERE id = ?', [doc.owner_id]);
    const [signerRows] = await pool.execute<RowDataPacket[]>(
      `SELECT s.name, s.email, s.status, s.signed_at, s.declined_at,
              sig.type AS signature_type, sig.data AS signature_data,
              sig.ip AS signature_ip, sig.user_agent AS signature_user_agent
         FROM signers s
         LEFT JOIN signatures sig ON sig.signer_id = s.id
        WHERE s.document_id = ?
        ORDER BY s.id ASC`,
      [doc.id]
    );

    const pdfBytes = await buildSignedPdf(
      {
        title: doc.title,
        fileName: doc.file_name,
        fileHash: doc.file_hash,
        verificationCode: doc.verification_code,
        status: doc.status,
        createdAt: doc.created_at,
        completedAt: doc.completed_at,
        ownerName: ownerRows[0]?.name ?? 'Remetente',
        filePath: doc.file_path,
        verifyUrl: `${config.appUrl}/verify/${doc.verification_code}`,
      },
      signerRows.map((s) => ({
        name: s.name,
        email: s.email,
        status: s.status,
        signedAt: s.signed_at,
        declinedAt: s.declined_at,
        signatureType: s.signature_type,
        signatureData: s.signature_data,
        signatureIp: s.signature_ip,
        signatureUserAgent: s.signature_user_agent,
      }))
    );

    const { ip, userAgent } = clientInfo(req);
    await logEvent({
      event: 'SIGNED_DOCUMENT_DOWNLOADED',
      documentId: doc.id,
      userId: req.session.userId,
      ip,
      userAgent,
    });

    const baseName = doc.file_name.replace(/\.pdf$/i, '');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(baseName)}-assinado.pdf"`);
    return res.send(Buffer.from(pdfBytes));
  } catch (err) {
    return next(err);
  }
});

// Trilha de auditoria
router.get('/:id(\\d+)/audit', async (req, res, next) => {
  try {
    const doc = await loadDocument(Number(req.params.id));
    if (!doc || !canAccess(doc, req.session.userId!, req.session.role)) {
      return res.status(404).json({ error: 'Documento nao encontrado' });
    }
    const events = await listDocumentAudit(doc.id);
    return res.json({ events });
  } catch (err) {
    return next(err);
  }
});

// Cancelar documento
router.post('/:id(\\d+)/cancel', async (req, res, next) => {
  try {
    const doc = await loadDocument(Number(req.params.id));
    if (!doc || !canAccess(doc, req.session.userId!, req.session.role)) {
      return res.status(404).json({ error: 'Documento nao encontrado' });
    }
    if (doc.status !== 'pending') {
      return res.status(400).json({ error: 'Apenas documentos pendentes podem ser cancelados' });
    }
    await pool.execute('UPDATE documents SET status = ? WHERE id = ?', ['cancelled', doc.id]);
    const { ip, userAgent } = clientInfo(req);
    await logEvent({ event: 'DOCUMENT_CANCELLED', documentId: doc.id, userId: req.session.userId, ip, userAgent });
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

// Reenviar convite para um signatario
router.post('/:id(\\d+)/signers/:signerId(\\d+)/remind', async (req, res, next) => {
  try {
    const doc = await loadDocument(Number(req.params.id));
    if (!doc || !canAccess(doc, req.session.userId!, req.session.role)) {
      return res.status(404).json({ error: 'Documento nao encontrado' });
    }
    if (doc.status !== 'pending') {
      return res.status(400).json({ error: 'Documento nao esta pendente' });
    }
    const [signers] = await pool.execute<RowDataPacket[]>(
      'SELECT * FROM signers WHERE id = ? AND document_id = ?',
      [Number(req.params.signerId), doc.id]
    );
    const signer = signers[0];
    if (!signer) return res.status(404).json({ error: 'Signatario nao encontrado' });
    if (signer.status !== 'pending') {
      return res.status(400).json({ error: 'Signatario ja respondeu ao documento' });
    }

    const [ownerRows] = await pool.execute<RowDataPacket[]>('SELECT name FROM users WHERE id = ?', [doc.owner_id]);
    const signUrl = `${config.appUrl}/sign/${signer.token}`;
    await enqueueEmail({
      to: signer.email,
      subject: `Lembrete - documento aguardando assinatura: ${doc.title}`,
      html: inviteEmailHtml(signer.name, ownerRows[0].name, doc.title, signUrl),
      documentId: doc.id,
      signerId: signer.id,
      kind: 'reminder',
    });
    const { ip, userAgent } = clientInfo(req);
    await logEvent({
      event: 'REMINDER_SENT',
      documentId: doc.id,
      signerId: signer.id,
      userId: req.session.userId,
      ip,
      userAgent,
    });
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

export default router;
