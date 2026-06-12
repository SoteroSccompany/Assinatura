import { Router, Request } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { pool } from '../db';
import { RowDataPacket, ResultSetHeader } from 'mysql2';
import { logEvent } from '../services/audit';
import { clientInfo } from '../utils/helpers';
import { requireAuth, authLimiter } from '../middleware/security';

const router = Router();

const registerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(190),
  password: z.string().min(8).max(100),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(100),
});

function regenerateSession(req: Request): Promise<void> {
  return new Promise((resolve, reject) =>
    req.session.regenerate((err) => (err ? reject(err) : resolve()))
  );
}

router.post('/register', authLimiter, async (req, res, next) => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Dados invalidos. Verifique nome, e-mail e senha (minimo 8 caracteres).' });
    }
    const { name, email, password } = parsed.data;

    const [existing] = await pool.execute<RowDataPacket[]>('SELECT id FROM users WHERE email = ?', [email]);
    if (existing.length > 0) {
      return res.status(409).json({ error: 'E-mail ja cadastrado' });
    }

    const [countRows] = await pool.execute<RowDataPacket[]>('SELECT COUNT(*) AS total FROM users');
    const role = countRows[0].total === 0 ? 'admin' : 'user';

    const passwordHash = await bcrypt.hash(password, 12);
    const [result] = await pool.execute<ResultSetHeader>(
      'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
      [name, email, passwordHash, role]
    );

    const { ip, userAgent } = clientInfo(req);
    await logEvent({ event: 'USER_REGISTERED', userId: result.insertId, ip, userAgent });

    await regenerateSession(req);
    req.session.userId = result.insertId;
    req.session.role = role as 'admin' | 'user';

    return res.status(201).json({ user: { id: result.insertId, name, email, role } });
  } catch (err) {
    return next(err);
  }
});

router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Credenciais invalidas' });
    }
    const { email, password } = parsed.data;
    const { ip, userAgent } = clientInfo(req);

    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, name, email, password_hash, role FROM users WHERE email = ?',
      [email]
    );

    const user = rows[0];
    const valid = user ? await bcrypt.compare(password, user.password_hash) : false;
    if (!user || !valid) {
      await logEvent({ event: 'LOGIN_FAILED', ip, userAgent, metadata: { email } });
      return res.status(401).json({ error: 'E-mail ou senha incorretos' });
    }

    await regenerateSession(req);
    req.session.userId = user.id;
    req.session.role = user.role;

    await logEvent({ event: 'LOGIN_SUCCESS', userId: user.id, ip, userAgent });
    return res.json({ user: { id: user.id, name: user.name, email: user.email, role: user.role } });
  } catch (err) {
    return next(err);
  }
});

router.post('/logout', requireAuth, async (req, res) => {
  const { ip, userAgent } = clientInfo(req);
  const userId = req.session.userId;
  req.session.destroy(() => {
    res.clearCookie('sid', { path: '/' });
    void logEvent({ event: 'LOGOUT', userId, ip, userAgent });
    res.json({ ok: true });
  });
});

router.get('/me', async (req, res, next) => {
  try {
    if (!req.session.userId) return res.status(401).json({ error: 'Nao autenticado' });
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, name, email, role FROM users WHERE id = ?',
      [req.session.userId]
    );
    if (rows.length === 0) {
      req.session.destroy(() => undefined);
      return res.status(401).json({ error: 'Sessao invalida' });
    }
    return res.json({ user: rows[0] });
  } catch (err) {
    return next(err);
  }
});

export default router;
