import express, { Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import { config } from './config';
import { initDb } from './db';
import { sessionMiddleware } from './session';
import { originCheck } from './middleware/security';
import { startEmailWorker } from './services/mail';
import authRouter from './routes/auth';
import documentsRouter from './routes/documents';
import signRouter from './routes/sign';
import verifyRouter from './routes/verify';

async function main() {
  await initDb();

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(helmet());
  app.use(express.json({ limit: '1mb' }));
  app.use(sessionMiddleware());
  app.use(originCheck);

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/auth', authRouter);
  app.use('/api/documents', documentsRouter);
  app.use('/api/sign', signRouter);
  app.use('/api/verify', verifyRouter);

  app.use((_req, res) => res.status(404).json({ error: 'Rota nao encontrada' }));

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    if (err.message === 'Apenas arquivos PDF sao aceitos') {
      return res.status(400).json({ error: err.message });
    }
    if ((err as { code?: string }).code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'Arquivo excede o limite de 10 MB' });
    }
    console.error('[erro]', err);
    return res.status(500).json({ error: 'Erro interno do servidor' });
  });

  startEmailWorker();

  app.listen(config.port, () => {
    console.log(`[api] escutando na porta ${config.port}`);
  });
}

main().catch((err) => {
  console.error('[fatal] falha ao iniciar a aplicacao', err);
  process.exit(1);
});
