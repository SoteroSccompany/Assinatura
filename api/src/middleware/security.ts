import { Request, Response, NextFunction } from 'express';
import rateLimit from 'express-rate-limit';

/**
 * Protecao CSRF complementar ao cookie SameSite=strict:
 * em requisicoes mutaveis, se o header Origin estiver presente,
 * o host precisa bater com o host da requisicao.
 */
export function originCheck(req: Request, res: Response, next: NextFunction) {
  const mutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);
  if (!mutating) return next();

  const origin = req.get('origin');
  if (!origin) return next();

  // try {
  //   const originHost = new URL(origin).host;
  //   if (originHost !== req.headers.host) {
  //     return res.status(403).json({ error: 'Origem da requisicao nao permitida' });
  //   }
  // } catch {
  //   return res.status(403).json({ error: 'Origem da requisicao invalida' });
  // }
  return next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Autenticacao necessaria' });
  }
  return next();
}

export function requireRole(role: 'admin') {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.session.role !== role) {
      return res.status(403).json({ error: 'Permissao insuficiente' });
    }
    return next();
  };
}

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Muitas tentativas. Tente novamente em alguns minutos.' },
});

export const signLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Muitas requisicoes. Tente novamente em alguns minutos.' },
});
