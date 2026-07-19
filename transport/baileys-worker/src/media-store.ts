/**
 * S3-backed media storage (SPEC.md section 9.6: "Media stored in S3,
 * referenced from messages"), behind a small interface so
 * BaileysTransport is testable with an in-memory fake - same posture
 * as queue.ts's SqsLike/SqsQueueClient split.
 */
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';

export interface S3Like {
  send(command: unknown): Promise<any>;
}

export interface MediaStore {
  upload(key: string, bytes: Buffer, contentType: string): Promise<void>;
  download(key: string): Promise<Buffer>;
}

export class S3MediaStore implements MediaStore {
  constructor(
    private readonly client: S3Like,
    private readonly bucket: string,
  ) {}

  async upload(key: string, bytes: Buffer, contentType: string): Promise<void> {
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: bytes, ContentType: contentType }));
  }

  async download(key: string): Promise<Buffer> {
    const response = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    const bytes = await response.Body.transformToByteArray();
    return Buffer.from(bytes);
  }
}
