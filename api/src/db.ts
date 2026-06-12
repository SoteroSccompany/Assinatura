import mysql from 'mysql2/promise';
import { config } from './config';

export const pool = mysql.createPool({
  host: config.db.host,
  port: config.db.port,
  user: config.db.user,
  password: config.db.password,
  database: config.db.database,
  waitForConnections: true,
  connectionLimit: 10,
  namedPlaceholders: false,
  timezone: 'Z',
});

const MIGRATIONS = [
  `CREATE TABLE IF NOT EXISTS users (
    id INT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
    name VARCHAR(120) NOT NULL,
    email VARCHAR(190) NOT NULL UNIQUE,
    password_hash VARCHAR(100) NOT NULL,
    role ENUM('admin','user') NOT NULL DEFAULT 'user',
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

  `CREATE TABLE IF NOT EXISTS documents (
    id INT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
    owner_id INT UNSIGNED NOT NULL,
    title VARCHAR(200) NOT NULL,
    description TEXT NULL,
    file_path VARCHAR(255) NOT NULL,
    file_name VARCHAR(255) NOT NULL,
    file_size INT UNSIGNED NOT NULL,
    file_hash CHAR(64) NOT NULL,
    verification_code CHAR(12) NOT NULL UNIQUE,
    status ENUM('pending','completed','cancelled') NOT NULL DEFAULT 'pending',
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    completed_at DATETIME(3) NULL,
    CONSTRAINT fk_documents_owner FOREIGN KEY (owner_id) REFERENCES users(id),
    INDEX idx_documents_owner (owner_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

  `CREATE TABLE IF NOT EXISTS signers (
    id INT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
    document_id INT UNSIGNED NOT NULL,
    name VARCHAR(120) NOT NULL,
    email VARCHAR(190) NOT NULL,
    token CHAR(64) NOT NULL UNIQUE,
    token_expires_at DATETIME(3) NOT NULL,
    status ENUM('pending','signed','declined') NOT NULL DEFAULT 'pending',
    signed_at DATETIME(3) NULL,
    declined_at DATETIME(3) NULL,
    decline_reason VARCHAR(500) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    CONSTRAINT fk_signers_document FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
    INDEX idx_signers_document (document_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

  `CREATE TABLE IF NOT EXISTS signatures (
    id INT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
    signer_id INT UNSIGNED NOT NULL UNIQUE,
    type ENUM('drawn','typed') NOT NULL,
    data LONGTEXT NOT NULL,
    ip VARCHAR(64) NULL,
    user_agent VARCHAR(512) NULL,
    document_hash CHAR(64) NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    CONSTRAINT fk_signatures_signer FOREIGN KEY (signer_id) REFERENCES signers(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

  `CREATE TABLE IF NOT EXISTS audit_events (
    id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
    document_id INT UNSIGNED NULL,
    signer_id INT UNSIGNED NULL,
    user_id INT UNSIGNED NULL,
    event VARCHAR(64) NOT NULL,
    ip VARCHAR(64) NULL,
    user_agent VARCHAR(512) NULL,
    metadata JSON NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX idx_audit_document (document_id),
    INDEX idx_audit_event (event)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
];

export async function initDb(): Promise<void> {
  const maxAttempts = 30;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const conn = await pool.getConnection();
      try {
        for (const sql of MIGRATIONS) {
          await conn.query(sql);
        }
      } finally {
        conn.release();
      }
      console.log('[db] migracoes aplicadas com sucesso');
      return;
    } catch (err) {
      console.log(`[db] aguardando MySQL (tentativa ${attempt}/${maxAttempts})...`);
      if (attempt === maxAttempts) throw err;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}
