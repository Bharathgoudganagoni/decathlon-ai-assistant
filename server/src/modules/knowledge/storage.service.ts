import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { env } from '../../config/env';
import { AppError } from '../../utils/errors';

export interface StoredObject {
  storageKey: string;
  sizeBytes: number;
}

export interface FileStorageProvider {
  save(params: { storeId: string; originalFilename: string; buffer: Buffer }): Promise<StoredObject>;
  read(storageKey: string): Promise<Buffer>;
  remove(storageKey: string): Promise<void>;
}

class LocalFileStorageProvider implements FileStorageProvider {
  private baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = path.resolve(process.cwd(), baseDir);
  }

  private resolveSafePath(storageKey: string): string {
    const normalized = storageKey.replace(/\\/g, '/').replace(/^\/+/, '');
    const fullPath = path.resolve(this.baseDir, normalized);
    if (!fullPath.startsWith(this.baseDir + path.sep) && fullPath !== this.baseDir) {
      throw new AppError('Invalid storage path', 400, 'INVALID_STORAGE_PATH');
    }
    return fullPath;
  }

  async save(params: {
    storeId: string;
    originalFilename: string;
    buffer: Buffer;
  }): Promise<StoredObject> {
    const ext = path.extname(params.originalFilename).toLowerCase().replace(/[^a-z0-9.]/g, '');
    const safeName = `${Date.now()}-${crypto.randomUUID()}${ext}`;
    const storageKey = path.posix.join(params.storeId, safeName);
    const fullPath = this.resolveSafePath(storageKey);

    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, params.buffer);

    return {
      storageKey,
      sizeBytes: params.buffer.length
    };
  }

  async read(storageKey: string): Promise<Buffer> {
    const fullPath = this.resolveSafePath(storageKey);
    return fs.readFile(fullPath);
  }

  async remove(storageKey: string): Promise<void> {
    const fullPath = this.resolveSafePath(storageKey);
    try {
      await fs.unlink(fullPath);
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        throw err;
      }
    }
  }
}

export function getFileStorageProvider(): FileStorageProvider {
  if (env.FILE_STORAGE_PROVIDER === 's3') {
    if (!env.S3_BUCKET || !env.S3_ACCESS_KEY_ID || !env.S3_SECRET_ACCESS_KEY) {
      throw new AppError(
        'S3 file storage selected but S3 credentials are not configured',
        500,
        'STORAGE_CONFIG_ERROR'
      );
    }
    // In production with S3, plug in @aws-sdk/client-s3 PutObject/GetObject/DeleteObject here
    throw new AppError(
      'S3 storage driver requires @aws-sdk/client-s3 installation; use FILE_STORAGE_PROVIDER=local or add S3 SDK',
      500,
      'STORAGE_NOT_IMPLEMENTED'
    );
  }

  return new LocalFileStorageProvider(env.FILE_STORAGE_LOCAL_DIR);
}
