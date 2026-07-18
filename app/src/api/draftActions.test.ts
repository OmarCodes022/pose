import { approveDraft, rejectDraft, proposeDraft, regenerateDraft, sendDraft } from './draftActions';
import type { ApiClient } from './client';

describe('draftActions', () => {
  it('approveDraft posts booking_id to the approve endpoint', async () => {
    const client: ApiClient = {
      get: jest.fn(),
      post: jest.fn().mockResolvedValue({ status: 'accepted', action: 'approve' }),
      patch: jest.fn(),
      delete: jest.fn(),
    };

    const result = await approveDraft(client, 'c1', 'd1', 'b1');

    expect(client.post).toHaveBeenCalledWith('/conversations/c1/drafts/d1/approve', { booking_id: 'b1' });
    expect(result).toEqual({ status: 'accepted', action: 'approve' });
  });

  it('rejectDraft posts booking_id to the reject endpoint', async () => {
    const client: ApiClient = {
      get: jest.fn(),
      post: jest.fn().mockResolvedValue({ status: 'accepted', action: 'reject' }),
      patch: jest.fn(),
      delete: jest.fn(),
    };

    const result = await rejectDraft(client, 'c1', 'd1', 'b1');

    expect(client.post).toHaveBeenCalledWith('/conversations/c1/drafts/d1/reject', { booking_id: 'b1' });
    expect(result).toEqual({ status: 'accepted', action: 'reject' });
  });

  it('proposeDraft posts booking_id and new_starts_at to the propose endpoint', async () => {
    const client: ApiClient = {
      get: jest.fn(),
      post: jest.fn().mockResolvedValue({ status: 'accepted', action: 'propose' }),
      patch: jest.fn(),
      delete: jest.fn(),
    };

    const result = await proposeDraft(client, 'c1', 'd1', 'b1', '2026-01-02T10:00:00+00:00');

    expect(client.post).toHaveBeenCalledWith('/conversations/c1/drafts/d1/propose', {
      booking_id: 'b1',
      new_starts_at: '2026-01-02T10:00:00+00:00',
    });
    expect(result).toEqual({ status: 'accepted', action: 'propose' });
  });

  it('regenerateDraft posts instruction to the regenerate endpoint', async () => {
    const client: ApiClient = {
      get: jest.fn(),
      post: jest.fn().mockResolvedValue({ status: 'accepted', action: 'regenerate' }),
      patch: jest.fn(),
      delete: jest.fn(),
    };

    const result = await regenerateDraft(client, 'c1', 'd1', 'be more formal');

    expect(client.post).toHaveBeenCalledWith('/conversations/c1/drafts/d1/regenerate', {
      instruction: 'be more formal',
    });
    expect(result).toEqual({ status: 'accepted', action: 'regenerate' });
  });

  it('sendDraft posts final_text to the send endpoint', async () => {
    const client: ApiClient = {
      get: jest.fn(),
      post: jest.fn().mockResolvedValue({ status: 'accepted', action: 'send' }),
      patch: jest.fn(),
      delete: jest.fn(),
    };

    const result = await sendDraft(client, 'c1', 'd1', 'Parfait, merci !');

    expect(client.post).toHaveBeenCalledWith('/conversations/c1/drafts/d1/send', {
      final_text: 'Parfait, merci !',
    });
    expect(result).toEqual({ status: 'accepted', action: 'send' });
  });
});
