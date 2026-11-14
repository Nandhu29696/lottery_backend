import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import { AppError } from './errors.js';
import { env } from '../config/env.js';

/**
 * Uploads (profile images, deposit proofs). Files are written to
 * UPLOAD_ROOT/<folder> with the PHP naming scheme (`user_<uniqid>_<name>`,
 * `proof_<uniqid>_<name>`) so the PHP admin panel finds them where it expects.
 *
 * Unlike PHP (extension check only), the real file type is verified from the
 * first bytes, and the size is capped (UPLOAD_MAX_FILE_MB).
 */

/** multer: keep the file in memory (small, capped) so it can be checked before anything is written. */
export const singleFile = (field: string) =>
  multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: env.UPLOAD_MAX_FILE_MB * 1024 * 1024, files: 1, fields: 20 },
  }).single(field);

const SIGNATURES: { ext: string[]; test: (b: Buffer) => boolean }[] = [
  { ext: ['jpg', 'jpeg'], test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: ['png'], test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: ['gif'], test: (b) => b.subarray(0, 4).toString('ascii') === 'GIF8' },
  {
    ext: ['webp'],
    test: (b) => b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP',
  },
  { ext: ['pdf'], test: (b) => b.subarray(0, 5).toString('ascii') === '%PDF-' },
];

/** Detected type of the file content ('jpg', 'png', …) or null. */
export function detectType(buffer: Buffer): string | null {
  return SIGNATURES.find((s) => s.test(buffer))?.ext[0] ?? null;
}

/** PHP uniqid(): 13 hex characters derived from the current time. */
export function uniqid(prefix = ''): string {
  const micros = BigInt(Date.now()) * 1000n + BigInt(randomBytes(2).readUInt16BE() % 1000);
  return `${prefix}${micros.toString(16).padStart(13, '0').slice(-13)}`;
}

/** PHP: preg_replace('/[^a-zA-Z0-9\._-]/', '', $originalName) */
export const safeName = (name: string) => name.replace(/[^a-zA-Z0-9._-]/g, '').slice(-100);

export interface StoredFile {
  fileName: string;
  folder: string;
  size: number;
  type: string;
}

/**
 * Validates and writes an uploaded file. `allowed` lists accepted types
 * (e.g. UPLOAD_ALLOWED_PROOF_TYPES). Throws 422 INVALID_FILE.
 */
/** PHP naming schemes: CodeIgniter `encrypt_name` (32 hex + extension) and banners (`<unix time>_<name>`). */
export const encryptedName = (_base: string, type: string, extension: string) =>
  `${randomBytes(16).toString('hex')}.${extension || type}`;
export const timestampedName = (base: string) => `${Math.floor(Date.now() / 1000)}_${base}`;

export async function storeUpload(
  file: Express.Multer.File,
  folder: string,
  prefix: 'user_' | 'proof_' | ((base: string, type: string, extension: string) => string),
  allowed: string[],
): Promise<StoredFile> {
  const type = detectType(file.buffer);
  const extension = path.extname(file.originalname).slice(1).toLowerCase();
  const accepted = (t: string) => allowed.includes(t) || (t === 'jpg' && allowed.includes('jpeg'));
  if (!type || !accepted(type)) {
    throw new AppError(422, 'INVALID_FILE', `File type not allowed. Accepted: ${allowed.join(', ')}`);
  }
  if (extension && !accepted(extension === 'jpeg' ? 'jpg' : extension)) {
    throw new AppError(422, 'INVALID_FILE', `File extension not allowed. Accepted: ${allowed.join(', ')}`);
  }

  let base = safeName(file.originalname) || `upload.${type}`;
  if (!path.extname(base)) base = `${base}.${type}`;
  const directory = path.resolve(env.UPLOAD_ROOT, folder);
  await mkdir(directory, { recursive: true });
  let fileName = typeof prefix === 'function' ? prefix(base, type, extension) : `${uniqid(prefix)}_${base}`;
  try {
    await writeFile(path.join(directory, fileName), file.buffer, { flag: 'wx' });
  } catch (error) {
    // Same name already taken (e.g. two banners with the same name in one second): never overwrite.
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    fileName = `${uniqid()}_${fileName}`;
    await writeFile(path.join(directory, fileName), file.buffer, { flag: 'wx' });
  }
  return { fileName, folder, size: file.size, type };
}

/** multer errors (e.g. file too large) -> 413 / 422 instead of 500. */
export function uploadError(error: unknown): AppError | null {
  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      return new AppError(413, 'FILE_TOO_LARGE', `File is larger than ${env.UPLOAD_MAX_FILE_MB} MB`);
    }
    return new AppError(422, 'INVALID_FILE', error.message);
  }
  return null;
}
