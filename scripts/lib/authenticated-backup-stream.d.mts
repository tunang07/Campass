import type { Readable, Writable } from 'node:stream';

export declare const BACKUP_FORMAT_MAGIC: Buffer;
export declare const DEFAULT_BACKUP_CHUNK_SIZE: number;
export declare const MIN_BACKUP_CHUNK_SIZE: number;
export declare const MAX_BACKUP_CHUNK_SIZE: number;

export interface BackupStreamStats {
  chunksProcessed: number;
  bytesIn: number;
  bytesOut: number;
  chunkSize: number;
}

export interface EncryptBackupStreamOptions {
  chunkSize?: number;
  endOutput?: boolean;
}

export interface DecryptBackupStreamOptions {
  endOutput?: boolean;
  expectMagic?: string | Buffer;
}

export declare function encryptBackupStream(
  inputStream: Readable,
  outputStream: Writable,
  passphrase: string | Buffer,
  options?: EncryptBackupStreamOptions
): Promise<BackupStreamStats>;

export declare function decryptBackupStream(
  inputStream: Readable,
  outputStream: Writable,
  passphrase: string | Buffer,
  options?: DecryptBackupStreamOptions
): Promise<BackupStreamStats>;

export declare function encryptBackupFile(params: {
  inputPath: string;
  outputPath: string;
  passphrase: string | Buffer;
  chunkSize?: number;
}): Promise<BackupStreamStats>;

export declare function decryptBackupFile(params: {
  inputPath: string;
  outputPath: string;
  passphrase: string | Buffer;
  expectMagic?: string | Buffer;
}): Promise<BackupStreamStats>;
