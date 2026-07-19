import { requestMediaUploadUrl, uploadMediaFile } from './media';
import type { ApiClient } from './client';

describe('requestMediaUploadUrl', () => {
  it('posts the content type and returns the media key and upload url', async () => {
    const client: ApiClient = {
      get: jest.fn(),
      post: jest.fn().mockResolvedValue({ media_s3_key: 'tenants/t1/outbound/img1', upload_url: 'https://example.test/upload' }),
      patch: jest.fn(),
      delete: jest.fn(),
    };

    const result = await requestMediaUploadUrl(client, 'c1', 'image/jpeg');

    expect(client.post).toHaveBeenCalledWith('/conversations/c1/media-upload-url', { content_type: 'image/jpeg' });
    expect(result).toEqual({ media_s3_key: 'tenants/t1/outbound/img1', upload_url: 'https://example.test/upload' });
  });
});

describe('uploadMediaFile', () => {
  it('fetches the local file as a blob and PUTs it to the upload url', async () => {
    const blob = { size: 123 };
    const fetchFn = jest
      .fn()
      .mockResolvedValueOnce({ blob: jest.fn().mockResolvedValue(blob) })
      .mockResolvedValueOnce({ ok: true });

    await uploadMediaFile('https://example.test/upload', 'file:///tmp/photo.jpg', 'image/jpeg', fetchFn);

    expect(fetchFn).toHaveBeenNthCalledWith(1, 'file:///tmp/photo.jpg');
    expect(fetchFn).toHaveBeenNthCalledWith(2, 'https://example.test/upload', {
      method: 'PUT',
      headers: { 'Content-Type': 'image/jpeg' },
      body: blob,
    });
  });

  it('throws when the upload PUT does not succeed', async () => {
    const fetchFn = jest
      .fn()
      .mockResolvedValueOnce({ blob: jest.fn().mockResolvedValue({}) })
      .mockResolvedValueOnce({ ok: false, status: 500 });

    await expect(uploadMediaFile('https://example.test/upload', 'file:///tmp/photo.jpg', 'image/jpeg', fetchFn)).rejects.toThrow();
  });
});
