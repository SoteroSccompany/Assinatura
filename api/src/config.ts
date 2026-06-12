export const config = {
  port: Number(process.env.PORT || 3000),
  sessionSecret: process.env.SESSION_SECRET || 'dev-secret-mude-em-producao',
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  appUrl: process.env.APP_URL || 'http://localhost:8080',
  uploadDir: process.env.UPLOAD_DIR || '/data/uploads',
  maxUploadBytes: 10 * 1024 * 1024,
  signTokenTtlDays: 30,
  db: {
    host: process.env.DB_HOST || 'mysql',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'assinatura',
    password: process.env.DB_PASSWORD || 'assinatura-db-pass',
    database: process.env.DB_NAME || 'assinatura',
  },
  redisUrl: process.env.REDIS_URL || 'redis://redis:6379',
  smtp: {
    host: process.env.SMTP_HOST || 'mailhog',
    port: Number(process.env.SMTP_PORT || 1025),
    from: process.env.SMTP_FROM || 'Assinatura <no-reply@local>',
  },
};
