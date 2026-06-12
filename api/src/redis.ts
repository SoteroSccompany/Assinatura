import IORedis from 'ioredis';
import { config } from './config';

// Conexao para sessoes e cache geral
export const redis = new IORedis(config.redisUrl);

// BullMQ exige maxRetriesPerRequest: null em conexoes de worker.
// Passamos opcoes simples (e nao uma instancia) para evitar conflito
// de tipos com a versao de ioredis embutida no bullmq.
const redisUrl = new URL(config.redisUrl);
export const bullConnection = {
  host: redisUrl.hostname,
  port: Number(redisUrl.port || 6379),
  maxRetriesPerRequest: null,
};
