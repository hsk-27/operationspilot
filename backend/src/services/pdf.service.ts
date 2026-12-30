import path from 'node:path';
import { createRequire } from 'node:module';
import { Worker } from 'node:worker_threads';
import { AppError } from '../lib/errors.js';

interface PdfParseResult {
  text: string;
  numpages: number;
}

// Resolve pdf-parse's internal library entry directly to avoid the package's
// top-level index.js bug that reads a bundled sample PDF on import.
const require = createRequire(import.meta.url);
const PDF_PARSE_MODULE_PATH = require.resolve('pdf-parse/lib/pdf-parse.js');

const MAX_EXTRACTED_CHARS = 50_000;
const PDF_PARSE_TIMEOUT_MS = 10_000;
const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

// Runs pdf-parse inside a disposable Worker thread so a timed-out or stalled
// PDF is truly killed via worker.terminate() rather than lingering on the main loop.
// Inline eval avoids .ts vs .js worker path drift between Vitest/tsx and dist/.
const PDF_WORKER_SCRIPT = `
const { parentPort, workerData } = require('node:worker_threads');
const pdfParse = require(workerData.modulePath);
Promise.resolve()
  .then(() => pdfParse(workerData.bytes))
  .then((result) => parentPort.postMessage({ ok: true, text: result.text || '', numpages: result.numpages || 0 }))
  .catch((err) => parentPort.postMessage({ ok: false, message: err && err.message ? err.message : 'PDF parse error' }));
`;

function sanitizeFileName(rawName: string): string {
  const base = path.basename(rawName).replace(/[\u0000-\u001f\u007f]/g, '_').trim();
  return (base || 'uploaded-document').slice(0, 180);
}

export async function parsePdfWithTimeout(
  buffer: Buffer,
  timeoutMs = PDF_PARSE_TIMEOUT_MS,
): Promise<PdfParseResult> {
  // Pass a standalone unpooled Uint8Array copy: pdf-parse's bundled pdf.js v1.10.100
  // mishandles pooled Node Buffer views in modern Node.js runtimes.
  const isolatedBytes = Uint8Array.from(buffer);

  return new Promise<PdfParseResult>((resolve, reject) => {
    let settled = false;
    const worker = new Worker(PDF_WORKER_SCRIPT, {
      eval: true,
      workerData: { modulePath: PDF_PARSE_MODULE_PATH, bytes: isolatedBytes },
    });

    const finish = (err: Error | null, result?: PdfParseResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate();
      if (err) {
        reject(err);
      } else if (result) {
        resolve(result);
      }
    };

    const timer = setTimeout(() => {
      finish(new Error('PDF parse timeout'));
    }, timeoutMs);

    worker.once('message', (msg: { ok: boolean; text?: string; numpages?: number; message?: string }) => {
      if (msg.ok) {
        finish(null, { text: msg.text ?? '', numpages: msg.numpages ?? 0 });
      } else {
        finish(new Error(msg.message ?? 'PDF parse error'));
      }
    });
    worker.once('error', (err) => finish(err instanceof Error ? err : new Error(String(err))));
    worker.once('exit', (code) => {
      if (!settled) {
        finish(new Error(`PDF worker exited unexpectedly (code ${code})`));
      }
    });
  });
}

export async function extractTextFromUpload(file: Express.Multer.File): Promise<{
  text: string;
  fileName: string;
  mimeType: string;
  truncated: boolean;
}> {
  if (!file.buffer || file.buffer.length === 0) {
    throw new AppError(400, 'BAD_REQUEST', 'Uploaded file is empty');
  }

  const normalizedMime = file.mimetype.toLowerCase().split(';')[0]?.trim() ?? '';
  const ext = path.extname(file.originalname).toLowerCase();
  const isPdf = normalizedMime === 'application/pdf' || ext === '.pdf';

  let text = '';
  if (isPdf) {
    // Reject mismatched MIME/ext and verify actual PDF magic bytes before parsing.
    if (ext.length > 0 && ext !== '.pdf') {
      throw new AppError(400, 'BAD_REQUEST', 'PDF MIME type does not match file extension');
    }
    const header = file.buffer.subarray(0, 5).toString('ascii');
    if (header !== '%PDF-') {
      throw new AppError(400, 'BAD_REQUEST', 'Uploaded file is not a valid PDF document');
    }
    try {
      const parsed = await parsePdfWithTimeout(file.buffer);
      text = parsed.text.trim();
    } catch {
      throw new AppError(400, 'BAD_REQUEST', 'Failed to parse text from uploaded PDF file');
    }
  } else {
    if (file.buffer.includes(0)) {
      throw new AppError(400, 'BAD_REQUEST', 'Text upload contains binary null bytes');
    }
    try {
      text = utf8Decoder.decode(file.buffer).trim();
    } catch {
      throw new AppError(400, 'BAD_REQUEST', 'Text upload must be valid UTF-8');
    }
  }

  if (text.length < 10) {
    throw new AppError(
      400,
      'BAD_REQUEST',
      'Uploaded document contains insufficient extractable text (minimum 10 characters)',
    );
  }

  const truncated = text.length > MAX_EXTRACTED_CHARS;
  return {
    text: truncated ? text.slice(0, MAX_EXTRACTED_CHARS) : text,
    fileName: sanitizeFileName(file.originalname),
    mimeType: isPdf ? 'application/pdf' : 'text/plain',
    truncated,
  };
}
