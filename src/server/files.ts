import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RoomError } from './core.js';

/**
 * The bytes of uploaded files, kept on disk under ids the server makes. The database holds
 * what a file is and who may read it; this only stores and reads bytes.
 */

export const FILE_LIMITS = {
  /** Bytes per message file. */
  messageBytes: 20 * 1024 * 1024,
  /** Bytes per profile photo. */
  avatarBytes: 5 * 1024 * 1024,
  /** Files per message. */
  perMessage: 10,
  /** Characters of a text document an agent gets inline. */
  inlineTextChars: 100_000,
  /** Bytes of a file an agent's program may fetch as base64 in a JSON answer. */
  base64Bytes: 2.5 * 1024 * 1024,
};

export type FileKind = 'image' | 'document';

export interface Detected {
  mime: string;
  kind: FileKind;
  /** True for a format whose text an agent can be handed directly. */
  isText: boolean;
}

const TEXT_TYPES: Record<string, string> = {
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  json: 'application/json',
  log: 'text/plain',
};

const ZIP_TYPES: Record<string, string> = {
  zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

function startsWith(bytes: Buffer, ...sig: number[]): boolean {
  return sig.every((b, i) => bytes[i] === b);
}

/**
 * What a file is, decided from its first bytes and its name, never from what the client says.
 * Anything else (SVG, HTML, scripts, executables) is refused.
 */
export function detectType(name: string, bytes: Buffer): Detected {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (startsWith(bytes, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return { mime: 'image/png', kind: 'image', isText: false };
  if (startsWith(bytes, 0xff, 0xd8, 0xff)) return { mime: 'image/jpeg', kind: 'image', isText: false };
  if (bytes.subarray(0, 6).toString('latin1') === 'GIF87a' || bytes.subarray(0, 6).toString('latin1') === 'GIF89a') {
    return { mime: 'image/gif', kind: 'image', isText: false };
  }
  if (bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP') {
    return { mime: 'image/webp', kind: 'image', isText: false };
  }
  if (bytes.subarray(0, 5).toString('latin1') === '%PDF-') return { mime: 'application/pdf', kind: 'document', isText: false };
  if (startsWith(bytes, 0x50, 0x4b, 0x03, 0x04) && ZIP_TYPES[ext]) return { mime: ZIP_TYPES[ext]!, kind: 'document', isText: false };
  if (TEXT_TYPES[ext] && !bytes.includes(0)) {
    const text = bytes.toString('utf8');
    // Bytes that are not UTF-8 come back with replacement characters; such a file is not text.
    if (!text.includes('\uFFFD')) return { mime: TEXT_TYPES[ext]!, kind: 'document', isText: true };
  }
  throw new RoomError(
    415,
    'bad_type',
    'Only images (PNG, JPEG, GIF, WebP) and documents (PDF, text, Markdown, CSV, JSON, logs, ZIP, Word, Excel, PowerPoint) can be shared.',
  );
}

/** A name that is safe to show and to put in a download header. */
export function cleanName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const clean = base.replace(/[\u0000-\u001f\u007f"<>]/g, '').trim().slice(0, 200);
  return clean || 'file';
}

export class FileStore {
  constructor(private readonly dir: string) {
    mkdirSync(dir, { recursive: true });
  }

  private pathOf(id: string): string {
    if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new RoomError(404, 'not_found', 'No such file.');
    return join(this.dir, id);
  }

  /** Stores bytes under a new id and says what they are. */
  put(bytes: Buffer): { id: string; sha256: string } {
    const id = `f${randomBytes(12).toString('base64url')}`;
    const tmp = `${this.pathOf(id)}.part`;
    writeFileSync(tmp, bytes, { mode: 0o600 });
    renameSync(tmp, this.pathOf(id));
    return { id, sha256: createHash('sha256').update(bytes).digest('hex') };
  }

  read(id: string): Buffer {
    try {
      return readFileSync(this.pathOf(id));
    } catch {
      throw new RoomError(404, 'not_found', 'No such file.');
    }
  }

  remove(id: string): void {
    rmSync(this.pathOf(id), { force: true });
  }
}
