import fs from 'fs';
import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from 'pdf-lib';

const A4: [number, number] = [595.28, 841.89];
const MARGIN = 50;
const INK = rgb(0.1, 0.11, 0.16);
const MUTED = rgb(0.42, 0.44, 0.5);
const PRIMARY = rgb(0.07, 0.16, 0.96);
const SUCCESS = rgb(0.05, 0.62, 0.43);
const DANGER = rgb(0.84, 0.27, 0.27);
const BORDER = rgb(0.89, 0.9, 0.94);

export interface ManifestSigner {
  name: string;
  email: string;
  status: string;
  signedAt: Date | null;
  declinedAt: Date | null;
  signatureType: 'drawn' | 'typed' | null;
  signatureData: string | null;
  signatureIp: string | null;
  signatureUserAgent: string | null;
}

export interface ManifestDocument {
  title: string;
  fileName: string;
  fileHash: string;
  verificationCode: string;
  status: string;
  createdAt: Date;
  completedAt: Date | null;
  ownerName: string;
  filePath: string;
  verifyUrl: string;
}

function formatDate(value: Date | null): string {
  if (!value) return '-';
  return new Date(value).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) + ' (horario de Brasilia)';
}

// Helvetica usa WinAnsi: remove caracteres fora da tabela para nao quebrar o encode
function safe(text: string): string {
  return text.normalize('NFC').replace(/[^\u0020-\u00ff]/g, '?');
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = safe(text).split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Valida no upload que o PDF e interpretavel, para garantir que o
 * manifesto de assinaturas podera ser gerado depois.
 */
export async function isParseablePdf(filePath: string): Promise<boolean> {
  try {
    const bytes = await fs.promises.readFile(filePath);
    await PDFDocument.load(bytes, { ignoreEncryption: true });
    return true;
  } catch {
    return false;
  }
}

/**
 * Gera o PDF final: documento original + paginas de manifesto de assinaturas,
 * com hash do arquivo, codigo de verificacao e evidencias de cada assinatura.
 */
export async function buildSignedPdf(doc: ManifestDocument, signers: ManifestSigner[]): Promise<Uint8Array> {
  const original = await fs.promises.readFile(doc.filePath);
  const pdf = await PDFDocument.load(original, { ignoreEncryption: true });
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const contentWidth = A4[0] - MARGIN * 2;

  let page: PDFPage = pdf.addPage(A4);
  let y = A4[1] - MARGIN;

  const ensureSpace = (needed: number) => {
    if (y - needed < MARGIN) {
      page = pdf.addPage(A4);
      y = A4[1] - MARGIN;
    }
  };

  const drawLine = (text: string, options: { font?: PDFFont; size?: number; color?: ReturnType<typeof rgb>; gap?: number } = {}) => {
    const f = options.font ?? font;
    const size = options.size ?? 10;
    const lines = wrapText(text, f, size, contentWidth);
    for (const line of lines) {
      ensureSpace(size + 4);
      page.drawText(line, { x: MARGIN, y: y - size, size, font: f, color: options.color ?? INK });
      y -= size + (options.gap ?? 4);
    }
  };

  const drawDivider = () => {
    ensureSpace(16);
    page.drawLine({
      start: { x: MARGIN, y: y - 8 },
      end: { x: A4[0] - MARGIN, y: y - 8 },
      thickness: 0.7,
      color: BORDER,
    });
    y -= 20;
  };

  // Cabecalho do manifesto
  drawLine('MANIFESTO DE ASSINATURAS', { font: bold, size: 16, color: PRIMARY, gap: 8 });
  drawLine('Pagina de evidencias gerada automaticamente pelo sistema de assinatura de contratos.', {
    size: 9,
    color: MUTED,
    gap: 10,
  });
  drawDivider();

  drawLine(`Documento: ${doc.title}`, { font: bold, size: 11 });
  drawLine(`Arquivo original: ${doc.fileName}`);
  drawLine(`Hash SHA-256 do arquivo: ${doc.fileHash}`, { size: 8.5, color: MUTED });
  drawLine(`Codigo de verificacao: ${doc.verificationCode}`, { font: bold });
  drawLine(`Verificacao publica: ${doc.verifyUrl}`, { size: 9, color: PRIMARY });
  drawLine(`Enviado por: ${doc.ownerName}`);
  drawLine(`Criado em: ${formatDate(doc.createdAt)}`);
  if (doc.completedAt) {
    drawLine(`Concluido em: ${formatDate(doc.completedAt)}`, { color: SUCCESS });
  } else {
    drawLine(`Status atual: ${doc.status === 'pending' ? 'pendente (nem todos assinaram)' : doc.status}`, { color: MUTED });
  }
  drawDivider();

  drawLine(`Signatarios (${signers.length})`, { font: bold, size: 12, gap: 10 });

  for (const [index, signer] of signers.entries()) {
    ensureSpace(120);
    drawLine(`${index + 1}. ${signer.name}`, { font: bold, size: 11 });
    drawLine(`E-mail: ${signer.email}`, { size: 9.5 });

    if (signer.status === 'signed') {
      drawLine(`Status: ASSINADO em ${formatDate(signer.signedAt)}`, { color: SUCCESS, font: bold, size: 9.5 });
      if (signer.signatureIp) drawLine(`Endereco IP: ${signer.signatureIp}`, { size: 9, color: MUTED });
      if (signer.signatureUserAgent) {
        drawLine(`Navegador: ${signer.signatureUserAgent}`, { size: 8, color: MUTED });
      }

      if (signer.signatureType === 'drawn' && signer.signatureData?.startsWith('data:image/png;base64,')) {
        try {
          const pngBytes = Buffer.from(signer.signatureData.split(',')[1], 'base64');
          const image = await pdf.embedPng(pngBytes);
          const maxW = 180;
          const maxH = 60;
          const scale = Math.min(maxW / image.width, maxH / image.height, 1);
          const w = image.width * scale;
          const h = image.height * scale;
          ensureSpace(h + 16);
          page.drawRectangle({
            x: MARGIN,
            y: y - h - 8,
            width: w + 16,
            height: h + 8,
            borderColor: BORDER,
            borderWidth: 0.7,
          });
          page.drawImage(image, { x: MARGIN + 8, y: y - h - 4, width: w, height: h });
          y -= h + 20;
        } catch {
          drawLine('[assinatura desenhada - imagem indisponivel]', { size: 9, color: MUTED });
        }
      } else if (signer.signatureType === 'typed' && signer.signatureData) {
        drawLine(`Assinatura (nome digitado): ${signer.signatureData}`, { size: 12, font: bold });
      }
    } else if (signer.status === 'declined') {
      drawLine(`Status: RECUSADO em ${formatDate(signer.declinedAt)}`, { color: DANGER, font: bold, size: 9.5 });
    } else {
      drawLine('Status: PENDENTE (ainda nao assinou)', { color: MUTED, font: bold, size: 9.5 });
    }
    y -= 8;
  }

  drawDivider();
  drawLine(
    'Cada assinatura foi vinculada ao hash SHA-256 acima, que identifica de forma unica o conteudo do documento original. ' +
      'A trilha de auditoria completa (visualizacoes, e-mails, IPs e horarios) esta disponivel no painel do sistema.',
    { size: 8, color: MUTED }
  );

  return pdf.save();
}
