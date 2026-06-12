import session from 'express-session';
import RedisStore from 'connect-redis';
import { redis } from './redis';
import { config } from './config';

declare module 'express-session' {
  interface SessionData {
    userId?: number;
    role?: 'admin' | 'user';
  }
}

export function sessionMiddleware() {
  return session({
    name: 'sid',
    store: new RedisStore({ client: redis, prefix: 'sess:' }),
    secret: config.sessionSecret,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      secure: config.cookieSecure,
      sameSite: 'strict',
      maxAge: 1000 * 60 * 60 * 8, // 8 horas
      path: '/',
    },
  });
}
