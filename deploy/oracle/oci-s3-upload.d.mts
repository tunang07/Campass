export interface FileHashAndSize {
  sha256Hex: string;
  contentLength: number;
}

export interface UploadOciS3Result {
  bucket: string;
  objectKey: string;
  bytesUploaded: number;
  sha256Hex: string;
  status: number;
}

export declare function computeFileSha256AndSize(
  filePath: string
): Promise<FileHashAndSize>;

export declare function uploadFileToOciS3(params: {
  filePath: string;
  objectKey: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: (
    input: string | URL | Request,
    init?: RequestInit & { duplex?: 'half' }
  ) => Promise<Response>;
  timeoutMs?: number;
}): Promise<UploadOciS3Result>;
