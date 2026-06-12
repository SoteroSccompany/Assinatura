import crypto from 'crypto';
import fs from 'fs';
import zlib from 'zlib';
import { Request } from 'express';

export function randomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function newVerificationCode(): string {
  return crypto.randomBytes(6).toString('hex').toUpperCase();
}

export async function sha256File(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

export function clientInfo(req: Request): { ip: string; userAgent: string } {
  return {
    ip: req.ip || 'desconhecido',
    userAgent: (req.get('user-agent') || 'desconhecido').slice(0, 500),
  };
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_CHANNELS: Record<number, number> = { 0: 1, 2: 3, 4: 2, 6: 4 };

/**
 * Validacao estrita de PNG vindo do cliente (confianca zero):
 * percorre os chunks, exige IHDR sano (8 bits, nao entrelacado, ate 4096px)
 * e confere que o IDAT descomprime exatamente para o tamanho esperado.
 * Evita que um PNG corrompido trave o parser na geracao do PDF assinado.
 */
export function isValidPngSignature(buf: Buffer): boolean {
  if (buf.length < 8 + 25 + 12 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) return false;

  let offset = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  let seenIHDR = false;
  let seenIEND = false;
  const idatParts: Buffer[] = [];

  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString('latin1', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (length > buf.length || dataEnd + 4 > buf.length) return false;

    if (type === 'IHDR') {
      if (length !== 13) return false;
      width = buf.readUInt32BE(dataStart);
      height = buf.readUInt32BE(dataStart + 4);
      const bitDepth = buf[dataStart + 8];
      const colorType = buf[dataStart + 9];
      const interlace = buf[dataStart + 12];
      channels = PNG_CHANNELS[colorType] ?? 0;
      if (
        width === 0 || height === 0 || width > 4096 || height > 4096 ||
        bitDepth !== 8 || channels === 0 || interlace !== 0
      ) {
        return false;
      }
      seenIHDR = true;
    } else if (type === 'IDAT') {
      idatParts.push(buf.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      seenIEND = true;
      break;
    }
    offset = dataEnd + 4; // pula o CRC
  }

  if (!seenIHDR || !seenIEND || idatParts.length === 0) return false;

  const expectedBytes = height * (1 + width * channels);
  try {
    const inflated = zlib.inflateSync(Buffer.concat(idatParts), {
      maxOutputLength: expectedBytes,
    });
    return inflated.length === expectedBytes;
  } catch {
    return false;
  }
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  const visible = local.slice(0, 2);
  return `${visible}${'*'.repeat(Math.max(local.length - 2, 1))}@${domain}`;
}
