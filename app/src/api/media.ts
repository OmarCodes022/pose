import type { ApiClient } from './client';

// Matches services/api's media_routes.py exactly (SPEC.md section 9.6).
export interface MediaUploadUrl {
  media_s3_key: string;
  upload_url: string;
}

export async function requestMediaUploadUrl(
  client: ApiClient,
  conversationId: string,
  contentType: string,
): Promise<MediaUploadUrl> {
  return client.post<MediaUploadUrl>(`/conversations/${conversationId}/media-upload-url`, { content_type: contentType });
}

// Uploads straight to S3 with the presigned url - not through ApiClient,
// which always sends JSON and expects a JSON response back.
export async function uploadMediaFile(uploadUrl: string, fileUri: string, contentType: string, fetchFn: typeof fetch = fetch): Promise<void> {
  const fileResponse = await fetchFn(fileUri);
  const blob = await fileResponse.blob();
  const putResponse = await fetchFn(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': contentType },
    body: blob,
  });
  if (!putResponse.ok) {
    throw new Error(`media upload failed with status ${putResponse.status}`);
  }
}
